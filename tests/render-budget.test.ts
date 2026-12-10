import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveImage } from '../src/api/handler.ts';
import { registry } from '../src/index.ts';
import { costly, createWorker, limiterKey } from '../src/api/worker.ts';
import type { RateLimiter, WorkerEnv } from '../src/api/worker.ts';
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
  // When in doubt, such as an impossible year, the request is charged.
  assert.equal(costly(resolved('/api/heatmap?username=octo&year=2001'), true, provider), true);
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

test('an impossible year never reaches GitHub, whichever stats rows are shown', async () => {
  let calls = 0;
  const count = <T>(value: T): T => {
    calls++;
    return value;
  };
  const counting: DataProvider = {
    profile: async (u) => count(profile(u)),
    calendar: async (u, year) => count({ ...profile(u), year }),
    overview: async (u) => count(profile(u)),
  };
  for (const show of ['repositories', 'contributions,stars']) {
    const options = resolved(`/api/stats?username=octo&show=${show}&year=2099`).options;
    await assert.rejects(registry.render('stats', { options, provider: counting }), /Year must be between/);
  }
  assert.equal(calls, 0);
});

test("a global ceiling limits costly work from all clients, after each client's own budget", async () => {
  const counts = new Map<string, number>();
  const counter = (max: number): RateLimiter => ({
    limit: async ({ key }) => {
      counts.set(key, (counts.get(key) ?? 0) + 1);
      return { success: (counts.get(key) ?? 0) <= max };
    },
  });
  const worker = createWorker({
    getCache: () => undefined,
    createProvider: () => ({ profile: async (u) => profile(u) }),
  });
  const env: WorkerEnv = {
    GITHUB_TOKEN: 't',
    ASSETS: { fetch: async () => new Response('') },
    RENDER_LIMITER: counter(2),
    GLOBAL_LIMITER: counter(3),
  };
  const get = async (path: string, ip: string) => {
    const res = await worker.fetch(
      new Request(`https://forge.test${path}`, { headers: { 'cf-connecting-ip': ip } }),
      env,
      { waitUntil() {} },
    );
    return [res.status, /ProfileForge error: ([^<]*)/.exec(await res.text())?.[1] ?? ''] as const;
  };
  assert.deepEqual(await get('/api/streak?username=one', '192.0.2.1'), [200, '']);
  assert.deepEqual(await get('/api/streak?username=two', '192.0.2.1'), [200, '']);
  // Over its own budget: refused without spending the shared one.
  assert.equal((await get('/api/streak?username=three', '192.0.2.1'))[0], 429);
  assert.equal(counts.get('render:all'), 2);
  assert.deepEqual(await get('/api/streak?username=four', '192.0.2.2'), [200, '']);
  assert.deepEqual(await get('/api/streak?username=five', '192.0.2.3'), [
    429,
    'The service is busy; try again in a minute',
  ]);
  // Free work is never refused.
  assert.equal((await get('/api/streak?username=one&theme=dark', '192.0.2.3'))[0], 200);
  assert.equal((await get('/api/typing', '192.0.2.3'))[0], 200);
});

test('a render outlives a client that leaves: it is handed to waitUntil before its GitHub load ends', async () => {
  let release!: () => void, started!: () => void;
  const gate = new Promise<void>((r) => (release = r)),
    loading = new Promise<void>((r) => (started = r));
  const stored: string[] = [];
  const worker = createWorker({
    getCache: () => ({
      match: async () => undefined,
      put: async (key) => {
        stored.push(new URL(key.url).searchParams.get('username') ?? '');
      },
    }),
    createProvider: () => ({
      profile: async (u) => {
        started();
        await gate; // GitHub is slow to answer.
        return profile(u);
      },
    }),
  });
  const waits: Promise<unknown>[] = [];
  const env: WorkerEnv = {
    GITHUB_TOKEN: 't',
    ASSETS: { fetch: async () => new Response('') },
    RENDER_LIMITER: { limit: async () => ({ success: true }) },
  };
  const answer = worker.fetch(new Request('https://forge.test/api/streak?username=slow'), env, {
    waitUntil: (p) => waits.push(p),
  });
  await loading;
  // Workers cancel what a request still awaits when its client disconnects, unless waitUntil holds it.
  assert.equal(waits.length, 1, 'the render is held by waitUntil while GitHub is loading');
  release();
  assert.equal((await answer).status, 200);
  await Promise.all(waits);
  assert.deepEqual(stored, ['slow'], 'the image went into the edge cache');
});

test('a HEAD or 304 answer to a cache miss still stores the whole image', async () => {
  const stored: number[] = [];
  const worker = createWorker({
    getCache: () => ({
      match: async () => undefined,
      put: async (_key, response) => {
        stored.push((await response.arrayBuffer()).byteLength);
      },
    }),
    createProvider: () => ({ profile: async (u) => profile(u) }),
  });
  const env: WorkerEnv = {
    GITHUB_TOKEN: 't',
    ASSETS: { fetch: async () => new Response('') },
    RENDER_LIMITER: { limit: async () => ({ success: true }) },
  };
  // The answer drops the body; the copy for the cache is taken before that.
  for (const [init, status] of [
    [{ method: 'HEAD' }, 200],
    [{ headers: { 'if-none-match': '*' } }, 304],
  ] as const) {
    const waits: Promise<unknown>[] = [];
    const response = await worker.fetch(
      new Request('https://forge.test/api/streak?username=one', init),
      env,
      {
        waitUntil: (p) => waits.push(p),
      },
    );
    assert.equal(response.status, status);
    assert.equal(response.body, null);
    await Promise.all(waits);
  }
  assert.equal(stored.length, 2);
  assert.ok(
    stored.every((bytes) => bytes > 500),
    String(stored),
  );
});
