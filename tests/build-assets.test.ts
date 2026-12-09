import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Registry } from '../src/index.ts';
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
    assert.equal(variants.length, 3);
    assert.equal((await readdir(dest)).length, 3);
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
