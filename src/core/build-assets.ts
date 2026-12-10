import { mkdir, mkdtemp, writeFile, readFile, readdir, rm, rename } from 'node:fs/promises';
import { hostname } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import type { Registry } from './registry.ts';
import { planAssets } from './assets.ts';
interface LockOwner {
  pid: number;
  host: string;
  started: string;
}
function running(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}
async function ownerOf(lock: string): Promise<Partial<LockOwner> | undefined> {
  return readFile(join(lock, 'owner.json'), 'utf8')
    .then((text) => JSON.parse(text) as Partial<LockOwner>)
    .catch(() => undefined);
}
function isStale(owner: Partial<LockOwner> | undefined): boolean {
  return Number.isSafeInteger(owner?.pid) && owner?.host === hostname() && !running(owner?.pid as number);
}
function held(lock: string, owner: Partial<LockOwner> | undefined): Error {
  return new Error(
    `Another asset build holds ${lock}${owner?.pid ? ` (process ${owner.pid} on ${owner.host}, started ${owner.started})` : ''}. If no build is running, delete that folder and retry.`,
  );
}
/** Create a lock folder with this process as its owner; false when it already exists. */
async function claim(folder: string): Promise<boolean> {
  try {
    await mkdir(folder);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') return false;
    throw error;
  }
  const owner: LockOwner = { pid: process.pid, host: hostname(), started: new Date().toISOString() };
  await writeFile(join(folder, 'owner.json'), JSON.stringify(owner));
  return true;
}
/**
 * Points of a lock takeover: the lock of an ended build was found, the takeover folder is held, the
 * ended build's lock is removed and the new one not made yet.
 */
export type TakeoverStep = 'stale' | 'recovering' | 'removed';
/**
 * Take the build lock. A lock left by a build on this machine whose process has ended is taken over,
 * then that build's staging folders are removed; any other held lock fails with its path and owner.
 * Takeovers are serialized by a second folder held for a few milliseconds, and each checks that the
 * lock still has the ended owner it saw, so two builds that find the same stale lock never both hold it.
 * `step` is awaited at each point of a takeover, so a test can order two builds' steps.
 */
async function acquire(
  lock: string,
  parent: string,
  name: string,
  log: (message: string) => void,
  step: (point: TakeoverStep) => unknown,
) {
  if (await claim(lock)) return;
  const seen = await ownerOf(lock);
  if (!isStale(seen)) throw held(lock, seen);
  await step('stale');
  const recovering = `${lock}.recovering`;
  if (!(await claim(recovering))) {
    const other = await ownerOf(recovering);
    throw new Error(
      `Another asset build${other?.pid ? ` (process ${other.pid})` : ''} is taking over ${lock}. If no build is running, delete ${recovering} and retry.`,
    );
  }
  try {
    await step('recovering');
    const now = await ownerOf(lock);
    if (!isStale(now) || now?.pid !== seen?.pid || now?.started !== seen?.started) throw held(lock, now);
    log(`Recovering the lock of ended build process ${seen?.pid}`);
    await rm(lock, { recursive: true, force: true });
    await step('removed');
    if (!(await claim(lock))) throw held(lock, await ownerOf(lock));
  } finally {
    await rm(recovering, { recursive: true, force: true });
  }
  // Only builds holding the lock stage files, so every staging folder left now is the ended build's.
  for (const entry of await readdir(parent))
    if (entry.startsWith(`.${name}-pf-stage-`))
      await rm(join(parent, entry), { recursive: true, force: true });
}
/** Serialize publication, stage outside the public directory, and preserve the last valid build. */
export async function buildAssets(
  registry: Registry,
  publicDirectory = 'public',
  log: (message: string) => void = () => {},
  step: (point: TakeoverStep) => unknown = () => {},
) {
  const root = resolve(publicDirectory),
    parent = dirname(root),
    name = basename(root),
    destination = join(root, 'generated');
  const lock = join(parent, `.${name}-profile-forge-build.lock`);
  await mkdir(root, { recursive: true });
  await acquire(lock, parent, name, log, step);
  let staging: string | undefined,
    backup: string | undefined,
    preserveBackup = false;
  try {
    staging = await mkdtemp(join(parent, `.${name}-pf-stage-`));
    const variants = planAssets(registry);
    for (const variant of variants) {
      const result = await registry.render(variant.id, { options: variant.options });
      await writeFile(join(staging, basename(variant.path)), result.body);
      log(`Wrote ${variant.path}`);
    }
    backup = await mkdtemp(join(parent, `.${name}-pf-backup-`));
    const previous = join(backup, 'previous');
    let moved = false;
    try {
      await rename(destination, previous);
      moved = true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    try {
      await rename(staging, destination);
    } catch (error) {
      if (moved) {
        try {
          await rename(previous, destination);
        } catch (rollback) {
          preserveBackup = true;
          throw new AggregateError(
            [error, rollback],
            `Asset publication and rollback failed; previous build preserved at ${previous}`,
          );
        }
      }
      throw error;
    }
    return variants;
  } finally {
    try {
      if (staging) await rm(staging, { recursive: true, force: true });
      if (backup && !preserveBackup) await rm(backup, { recursive: true, force: true });
    } finally {
      await rm(lock, { recursive: true, force: true });
    }
  }
}
