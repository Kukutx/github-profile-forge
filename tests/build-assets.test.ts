import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, readdir, rm } from 'node:fs/promises';
import { tmpdir, hostname } from 'node:os';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { Registry, themeNames } from '../src/index.ts';
import type { Component } from '../src/core/types.ts';
import { buildAssets } from '../src/core/build-assets.ts';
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
    // A process that has already exited stands in for a killed build.
    const ended = spawnSync(process.execPath, ['-e', '']).pid;
    await mkdir(lock);
    await writeFile(join(lock, 'owner.json'), JSON.stringify({ pid: ended, host: hostname(), started: 'x' }));
    await mkdir(join(root, '.public-pf-stage-left'));
    await buildAssets(good, pub);
    assert.deepEqual((await readdir(root)).sort(), ['public']);
    // A running owner, another machine, or no owner record: refused, naming the lock.
    for (const owner of [
      { pid: process.pid, host: hostname(), started: 'x' },
      { pid: ended, host: 'another-machine', started: 'x' },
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
test('two builds that find the same stale lock never build at the same time', async () => {
  const root = await mkdtemp(join(tmpdir(), 'pf-race-')),
    pub = join(root, 'public'),
    lock = join(root, '.public-profile-forge-build.lock');
  const ended = spawnSync(process.execPath, ['-e', '']).pid;
  let active = 0,
    overlap = 0;
  const registry = new Registry().register(
    component(async () => {
      if (++active > 1) overlap++;
      await new Promise((r) => setTimeout(r, 2));
      active--;
      return { contentType: 'image/svg+xml', body: svg };
    }),
  );
  try {
    for (let round = 0; round < 25; round++) {
      await mkdir(lock);
      await writeFile(
        join(lock, 'owner.json'),
        JSON.stringify({ pid: ended, host: hostname(), started: 'x' }),
      );
      const results = await Promise.allSettled([buildAssets(registry, pub), buildAssets(registry, pub)]);
      assert.ok(results.some((r) => r.status === 'fulfilled'));
      for (const r of results)
        if (r.status === 'rejected') assert.match((r.reason as Error).message, /Another asset build/);
      assert.deepEqual((await readdir(root)).sort(), ['public']);
    }
    assert.equal(overlap, 0);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
