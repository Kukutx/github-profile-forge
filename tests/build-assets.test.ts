import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, readdir, rm } from 'node:fs/promises';
import { tmpdir, hostname } from 'node:os';
import { join } from 'node:path';
import { Registry, themeNames } from '../src/index.ts';
import type { Component } from '../src/core/types.ts';
import { buildAssets, type TakeoverStep } from '../src/core/build-assets.ts';
function component(render: Component['render']): Component {
  return {
    id: 'fixture',
    title: 'Fixture',
    formats: ['svg'],
    requiresProfile: false,
    execution: 'pre-rendered',
    render,
  };
}
const svg = '<svg xmlns="http://www.w3.org/2000/svg"></svg>';
/**
 * The owner of a lock left by a build that has ended: a process id above every platform's limit, so no
 * process has it. A real process that has exited would do until its id is given to a new process.
 */
const ENDED = 2147483644;
async function staleLock(lock: string) {
  await mkdir(lock);
  await writeFile(join(lock, 'owner.json'), JSON.stringify({ pid: ENDED, host: hostname(), started: 'x' }));
}
test('asset build preserves previous output on failure and cleans staging and lock', async () => {
  const root = await mkdtemp(join(tmpdir(), 'pf-build-')),
    pub = join(root, 'public'),
    dest = join(pub, 'generated');
  try {
    await mkdir(dest, { recursive: true });
    await writeFile(join(dest, 'old.svg'), 'old output');
    const bad = new Registry().register(
      component(({ options }) => {
        if (options.theme === 'dark') throw Error('fixture failure');
        return { contentType: 'image/svg+xml', body: svg };
      }),
    );
    await assert.rejects(buildAssets(bad, pub), /fixture failure/);
    assert.equal(await readFile(join(dest, 'old.svg'), 'utf8'), 'old output');
    assert.deepEqual(await readdir(root), ['public']);
    const good = new Registry().register(component(() => ({ contentType: 'image/svg+xml', body: svg })));
    const variants = await buildAssets(good, pub);
    assert.equal(variants.length, themeNames.length);
    assert.equal((await readdir(dest)).length, themeNames.length);
    assert.equal(await readFile(join(dest, 'fixture-nord.svg'), 'utf8'), svg);
    assert.deepEqual(await readdir(root), ['public']);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
test('concurrent asset publication is rejected without disturbing the active build', async () => {
  const root = await mkdtemp(join(tmpdir(), 'pf-lock-')),
    pub = join(root, 'public');
  let release!: () => void, started!: () => void;
  const gate = new Promise<void>((r) => (release = r)),
    ready = new Promise<void>((r) => (started = r));
  const registry = new Registry().register(
    component(async () => {
      started();
      await gate;
      return { contentType: 'image/svg+xml', body: svg };
    }),
  );
  const first = buildAssets(registry, pub);
  try {
    await ready;
    await assert.rejects(buildAssets(registry, pub), /Another asset build/);
  } finally {
    release();
    try {
      await first;
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }
});
test('a lock left by an ended build is recovered; a live or unknown one is reported with its path', async () => {
  const root = await mkdtemp(join(tmpdir(), 'pf-stale-')),
    pub = join(root, 'public'),
    lock = join(root, '.public-profile-forge-build.lock');
  const good = new Registry().register(component(() => ({ contentType: 'image/svg+xml', body: svg })));
  try {
    await staleLock(lock);
    await mkdir(join(root, '.public-pf-stage-left'));
    await buildAssets(good, pub);
    assert.deepEqual((await readdir(root)).sort(), ['public']);
    // A running owner, another machine, or no owner record: refused, naming the lock.
    for (const owner of [
      { pid: process.pid, host: hostname(), started: 'x' },
      { pid: ENDED, host: 'another-machine', started: 'x' },
      undefined,
    ]) {
      await mkdir(lock);
      if (owner) await writeFile(join(lock, 'owner.json'), JSON.stringify(owner));
      await assert.rejects(buildAssets(good, pub), (error: Error) => error.message.includes(lock));
      await rm(lock, { recursive: true, force: true });
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
/** Settles when told to. */
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => (resolve = r));
  return { promise, resolve };
}
type Signal = ReturnType<typeof deferred>;
/** Holds a build at the given takeover steps: at(step) settles when it gets there, go(step) lets it on. */
function pauses(...steps: TakeoverStep[]) {
  const points = new Map(steps.map((s) => [s, { reached: deferred(), go: deferred() }]));
  return {
    step: async (point: TakeoverStep) => {
      const p = points.get(point);
      if (!p) return;
      p.reached.resolve();
      await p.go.promise;
    },
    at: (point: TakeoverStep) => points.get(point)!.reached.promise,
    go: (point: TakeoverStep) => points.get(point)!.go.resolve(),
    /** Lets every step on, so a failed assertion cannot leave a build waiting. */
    free: () => {
      for (const p of points.values()) p.go.resolve();
    },
  };
}
/** Waits for a point a build should reach; a build that ends first fails the wait instead of hanging it. */
function reach(point: Promise<unknown>, ...builds: Promise<unknown>[]) {
  const ended = builds.map((build) =>
    build.then(() => {
      throw new Error('a build ended before the step the test waits for');
    }),
  );
  return Promise.race([point, ...ended]);
}
/**
 * Two builds of the same folder whose steps the test orders, so each ordering is tested every time rather
 * than when the scheduler happens to produce it. A build's renders can be held at a gate; any render that
 * starts while another build is rendering counts as an overlap.
 */
async function race(
  scenario: (s: {
    pub: string;
    lock: string;
    registry: (gate?: Signal, started?: Signal) => Registry;
  }) => Promise<void>,
) {
  const root = await mkdtemp(join(tmpdir(), 'pf-race-')),
    pub = join(root, 'public'),
    lock = join(root, '.public-profile-forge-build.lock');
  let active = 0,
    overlap = 0;
  const registry = (gate?: Signal, started?: Signal) =>
    new Registry().register(
      component(async () => {
        if (++active > 1) overlap++;
        started?.resolve();
        await gate?.promise;
        active--;
        return { contentType: 'image/svg+xml', body: svg };
      }),
    );
  try {
    await staleLock(lock);
    await scenario({ pub, lock, registry });
    assert.equal(overlap, 0, 'both builds rendered at the same time');
    // No lock, takeover folder or staging folder is left, and one build was published.
    assert.deepEqual((await readdir(root)).sort(), ['public']);
    assert.equal((await readdir(join(pub, 'generated'))).length, themeNames.length);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}
const holds = (lock: string) => (error: Error) =>
  /^Another asset build holds/.test(error.message) && error.message.includes(lock);
test('two builds that find the same stale lock: the second to take it over is refused', () =>
  race(async ({ pub, registry }) => {
    const a = pauses('stale', 'recovering'),
      b = pauses('stale');
    const first = buildAssets(registry(), pub, undefined, a.step),
      second = buildAssets(registry(), pub, undefined, b.step);
    try {
      await reach(Promise.all([a.at('stale'), b.at('stale')]), first, second);
      a.go('stale');
      await reach(a.at('recovering'), first, second);
      b.go('stale');
      await assert.rejects(second, /^Error: Another asset build .*is taking over/);
      a.go('recovering');
      await first;
    } finally {
      a.free();
      b.free();
      await Promise.allSettled([first, second]);
    }
  }));
test('a build that saw a stale lock another build has since taken over never removes it', () =>
  race(async ({ pub, lock, registry }) => {
    const a = pauses('stale'),
      b = pauses('stale'),
      gate = deferred(),
      building = deferred();
    const first = buildAssets(registry(gate, building), pub, undefined, a.step),
      second = buildAssets(registry(), pub, undefined, b.step);
    try {
      await reach(Promise.all([a.at('stale'), b.at('stale')]), first, second);
      a.go('stale');
      await reach(building.promise, first, second); // The first took the lock over and is building.
      b.go('stale');
      await assert.rejects(second, holds(lock));
      gate.resolve();
      await first;
    } finally {
      a.free();
      b.free();
      gate.resolve();
      await Promise.allSettled([first, second]);
    }
  }));
test('a build that takes the lock between a takeover removing and remaking it keeps it', () =>
  race(async ({ pub, lock, registry }) => {
    const a = pauses('removed'),
      gate = deferred(),
      building = deferred();
    const first = buildAssets(registry(), pub, undefined, a.step);
    let second: Promise<unknown> | undefined;
    try {
      await reach(a.at('removed'), first); // The ended build's lock is gone and the new one not made yet.
      second = buildAssets(registry(gate, building), pub);
      await reach(building.promise, first, second); // The second took the free lock and is building.
      a.go('removed');
      await assert.rejects(first, holds(lock));
      gate.resolve();
      await second;
    } finally {
      a.free();
      gate.resolve();
      await Promise.allSettled([first, second]);
    }
  }));
