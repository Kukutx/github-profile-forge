import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveImage } from '../src/api/handler.ts';
import { costly, limiterKey } from '../src/api/worker.ts';
import { cachedProvider } from '../src/providers/github.ts';
import { memoizeValue } from '../src/core/cache.ts';
import type { DataProvider, ProfileData } from '../src/core/types.ts';

const profile = (login: string): ProfileData => ({
  login,
  total: 1,
  days: [{ date: '2025-01-01', count: 1, level: 1 }],
  followers: 1,
  repositories: 1,
  stars: 1,
});
const source: DataProvider = {
  profile: async (u) => profile(u),
  calendar: async (u, year) => ({ ...profile(u), year }),
  overview: async (u) => profile(u),
};
const resolved = (path: string) => {
  const result = resolveImage(new URL(`https://forge.test${path}`), {
    provider: source,
    assets: { fetch: async () => new Response('') },
    allowPixelRender: true,
  });
  assert.ok(result, path);
  return result;
};

test('only GitHub requests and heavy renders spend the budget', async () => {
  const provider = cachedProvider(source);
  // Light components and default pre-rendered scenes are free; custom pixel renders are not.
  assert.equal(costly(resolved('/api/typing?text=hi'), true, provider), false);
  assert.equal(costly(resolved('/api/balote'), true, provider), false);
  assert.equal(costly(resolved('/api/balote'), false, provider), true);
  assert.equal(costly(resolved('/api/balote?seed=7'), true, provider), true);
  // A profile costs until its data is in memory; then every theme, language and color is free.
  assert.equal(costly(resolved('/api/stats?username=Octo'), true, provider), true);
  await provider.calendar!('octo');
  assert.equal(costly(resolved('/api/heatmap?username=octo&theme=dark&locale=de'), true, provider), false);
  assert.equal(costly(resolved('/api/heatmap?username=octo&year=2025'), true, provider), true);
  assert.equal(costly(resolved('/api/stats?username=octo'), true, provider), true);
  await provider.overview!('OCTO');
  assert.equal(costly(resolved('/api/stats?username=octo&show=stars'), true, provider), false);
  assert.equal(costly(resolved('/api/languages?username=octo'), true, provider), false);
  assert.equal(costly(resolved('/api/stats?username=other'), true, provider), true);
  // Without a way to tell, a profile always costs.
  assert.equal(costly(resolved('/api/stats?username=octo'), true, source), true);
  assert.equal(costly(resolved('/api/stats?username=octo'), true, undefined), true);
  // An impossible year fails before any request.
  assert.equal(costly(resolved('/api/heatmap?username=octo&year=2001'), true, provider), false);
});

test('memoized values report whether they are fresh without loading', async () => {
  let clock = 0;
  const get = memoizeValue(async (key) => key.length, { ttl: 10, now: () => clock });
  assert.equal(get.has('abc'), false);
  await get('abc');
  assert.equal(get.has('abc'), true);
  clock = 10;
  assert.equal(get.has('abc'), false);
});

test('IPv4-mapped IPv6 addresses get their IPv4 budget', () => {
  const key = (ip: string) =>
    limiterKey(new Request('https://forge.test/', { headers: { 'cf-connecting-ip': ip } }));
  assert.equal(key('::ffff:192.0.2.1'), 'render:192.0.2.1');
  assert.equal(key('0:0:0:0:0:ffff:192.0.2.1'), 'render:192.0.2.1');
  assert.notEqual(key('::ffff:192.0.2.1'), key('::ffff:192.0.2.2'));
});
