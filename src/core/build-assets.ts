import { mkdir, mkdtemp, writeFile, rm, rename } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import type { Registry } from './registry.ts';
import { planAssets } from './assets.ts';
/** Serialize publication, stage outside the public directory, and preserve the last valid build. */
export async function buildAssets(
  registry: Registry,
  publicDirectory = 'public',
  log: (message: string) => void = () => {},
) {
  const root = resolve(publicDirectory),
    parent = dirname(root),
    name = basename(root),
    destination = join(root, 'generated');
  const lock = join(parent, `.${name}-profile-forge-build.lock`);
  await mkdir(root, { recursive: true });
  try {
    await mkdir(lock);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST')
      throw new Error('Another asset build is active or its lock needs recovery');
    throw error;
  }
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
