import test from 'node:test';
import assert from 'node:assert/strict';
import {
  Registry,
  componentOptions,
  canonicalParams,
  definePixelComponent,
  themeNames,
} from '../src/index.ts';
import { handle } from '../src/api/handler.ts';
import { createWorker, limiterKey } from '../src/api/worker.ts';
import type { WorkerEnv, ImageCache } from '../src/api/worker.ts';
import { memoizeValue } from '../src/core/cache.ts';
import { parseInvocation } from '../src/core/cli-options.ts';
import { planAssets } from '../src/core/assets.ts';
import { githubProvider, GitHubError, normalizeCalendar, cachedProvider } from '../src/providers/github.ts';
import { readBoundedJson } from '../src/providers/bounded-json.ts';
import { encodeGif } from '../src/renderers/gif.ts';
import { encodePng } from '../src/renderers/png.ts';
import { pixelSvg } from '../src/renderers/svg.ts';
import type { Component, ProfileData, DataProvider } from '../src/core/types.ts';
import { extensionFixture } from './fixtures/extension.ts';

const request = (path: string, init?: RequestInit) => new Request(`https://forge.test${path}`, init);
const profile: ProfileData = {
  login: 'Test',
  total: 3,
  days: [{ date: '2025-01-01', count: 3, level: 4 }],
  followers: 2,
  repositories: 1,
  stars: 5,
  languages: [{ name: 'TypeScript', repositories: 1 }],
};
function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (reason: unknown) => void;
  const promise = new Promise<T>((a, b) => {
    resolve = a;
    reject = b;
  });
  return { promise, resolve, reject };
}
const tick = async () => {
  await Promise.resolve();
  await Promise.resolve();
};

test('extension works across registry, CLI, manifest, gallery, HTTP, asset planning and Worker without special-case routes', async () => {
  const r = new Registry().register(extensionFixture());
  const invocation = parseInvocation(r, [
    'extension-fixture',
    '--offset=-3',
    '--layout',
    'wide',
    '--visible',
    'false',
    '--message',
    '<hello>',
  ]);
  assert.equal(invocation.kind, 'render');
  if (invocation.kind !== 'render') throw Error('Missing render invocation');
  const { options } = invocation;
  assert.equal(options.params?.offset, -3);
  assert.equal(options.params?.visible, false);
  const local = await r.render('extension-fixture', { options });
  const http = await handle(
    request('/api/extension-fixture?offset=-3&layout=wide&visible=false&message=%3Chello%3E'),
    { registry: r, allowPixelRender: true },
  );
  assert.equal(http.status, 200);
  assert.equal(await http.text(), local.body);
  const manifest = (await (await handle(request('/api/components'), { registry: r })).json()) as {
    id: string;
    parameters: Record<string, unknown>;
  }[];
  assert.deepEqual(
    manifest.map((c) => c.id),
    ['extension-fixture'],
  );
  assert.equal(Object.keys(manifest[0].parameters).length, 4);
  const gallery = await (await handle(request('/'), { registry: r })).text();
  for (const name of ['offset', 'layout', 'visible', 'message'])
    assert.ok(gallery.includes(`data-param="${name}"`));
  const variants = planAssets(r);
  assert.deepEqual(
    variants.map((v) => v.path),
    themeNames.map((name) => `/generated/extension-fixture-${name}.svg`),
  );
  for (const v of variants)
    assert.equal((await r.render(v.id, { options: v.options })).contentType, 'image/svg+xml');
  const worker = createWorker({ registry: r, getCache: () => undefined });
  const env: WorkerEnv = {
    ASSETS: {
      fetch: async (req) => {
        assert.equal(new URL(req.url).pathname, '/generated/extension-fixture-dark.svg');
        return new Response('<svg></svg>', { headers: { 'content-type': 'image/svg+xml' } });
      },
    },
  };
  assert.equal(
    (await worker.fetch(request('/api/extension-fixture?theme=dark'), env, { waitUntil() {} })).status,
    200,
  );
  assert.equal(
    (await worker.fetch(request('/api/extension-fixture?offset=-1'), env, { waitUntil() {} })).status,
    422,
  );
  assert.throws(() => parseInvocation(r, ['extension-fixture', '--offset=1', '--offset=2']));
});

test('registration rejects malformed runtime declarations and strips non-public metadata', async () => {
  const base = extensionFixture();
  const invalid = [
    { id: 'components' },
    { id: '../component' },
    { id: 'ABC' },
    { title: '' },
    { requiresProfile: 'false' },
    { formats: [] },
    { formats: ['svg', 'svg'] },
    { defaultFormat: 'png' },
    { execution: 'unknown' },
    { execution: 'pre-rendered', requiresProfile: true },
    { revision: 0 },
    { cacheMaxAgeSeconds: -1 },
    { dimensions: { width: 0, height: 10 } },
    { parameters: { out: { type: 'string', label: 'Out', default: 'x', maxLength: 1 } } },
    { parameters: { bad: { type: 'integer', label: 'Bad', default: 3, min: 9, max: 2 } } },
    { parameters: { bad: { type: 'enum', label: 'Bad', default: 'c', values: ['a', 'b'] } } },
    { parameters: { bad: { type: 'string', label: 'Bad', default: 'x', maxLength: 10000 } } },
    { parameters: { bad: { type: 'future-type', label: 'Bad', default: 'x' } } },
    { dataNeeds: ['unknown'] },
    { edgeCache: 1 },
  ];
  for (const patch of invalid)
    assert.throws(
      () => new Registry().register({ ...base, ...patch } as unknown as Component),
      JSON.stringify(patch),
    );
  const spec = {
    type: 'string' as const,
    label: 'Text',
    default: 'x',
    maxLength: 12,
    internalMarker: 'not-public',
  };
  const r = new Registry().register({
    ...base,
    internalMarker: 'not-public',
    parameters: { message: spec },
  } as Component);
  spec.default = 'changed';
  const c = r.get(base.id)!;
  assert.equal(c.parameters?.message.default, 'x');
  assert.equal(Object.isFrozen(c.parameters?.message), true);
  const body = await (await handle(request('/api/components'), { registry: r })).text();
  assert.doesNotMatch(body, /not-public|internalMarker/);
});

test('schema and output contracts reject invalid or oversized outputs', async () => {
  for (const [fmt, body] of [
    ['svg', 'not svg'],
    ['svg', ''],
    ['png', new Uint8Array(64)],
    ['gif', new Uint8Array(32)],
  ] as const) {
    const c: Component = {
      id: 'bad-output',
      title: 'Bad output',
      formats: [fmt],
      requiresProfile: false,
      render: () => ({ contentType: fmt === 'svg' ? 'image/svg+xml' : `image/${fmt}`, body }),
    };
    const r = new Registry().register(c);
    await assert.rejects(
      r.render(c.id, { options: r.options(c.id, new URLSearchParams()) }),
      /invalid|budget/,
    );
    const response = await handle(request('/api/bad-output'), { registry: r, allowPixelRender: true });
    assert.equal(response.status, 502);
    assert.equal(response.headers.get('cache-control'), 'no-store');
  }
  assert.throws(
    () =>
      definePixelComponent({
        id: 'invalid-scene',
        title: 'Invalid scene',
        description: 'Test',
        parameters: { seed: { type: 'integer', label: 'Seed', default: 0, min: 0, max: 1 } },
        create() {
          throw Error('not called');
        },
      }),
    /Reserved pixel parameter/,
  );
  const source = Uint32Array.of(0xffffffff, 0xff123456);
  const r = new Registry().register(
    definePixelComponent({
      id: 'isolated-scene',
      title: 'Isolated scene',
      description: 'Test',
      dimensions: { width: 2, height: 1 },
      create: () => ({ width: 2, height: 1, advance() {}, render: () => source }),
    }),
  );
  await r.render('isolated-scene', {
    options: r.options('isolated-scene', new URLSearchParams('theme=dark&format=png')),
  });
  assert.equal(source[0], 0xffffffff);
});

test('HTTP parameter boundary corpus rejects ambiguity and preserves safe text', async () => {
  const provider: DataProvider = { profile: async () => profile };
  const invalid = [
    '/api/stats?username=',
    '/api/stats?username=a--b',
    '/api/stats?username=test&username=other',
    '/api/stats?username=test&format=png',
    '/api/stats?username=test&theme=',
    '/api/typing?duration=NaN',
    '/api/typing?duration=2.5',
    '/api/typing?duration=1e2',
    '/api/typing?motion=on',
    `/api/typing?text=${'x'.repeat(81)}`,
    `/api/typing?text=${'x'.repeat(5000)}`,
    '/api/balote?seed=4294967296',
    '/api/balote?format=gif&frames=1',
    '/api/balote?format=gif&fps=-1',
  ];
  for (const path of invalid) {
    const res = await handle(request(path), { provider, allowPixelRender: true });
    assert.equal(res.status, 400, path);
    assert.equal(res.headers.get('cache-control'), 'no-store');
  }
  const good = await handle(
    request(`/api/typing?motion=false&text=${encodeURIComponent('<tag attr="value">&\u0000你好')}`),
  );
  assert.equal(good.status, 200);
  const body = await good.text();
  assert.doesNotMatch(body, /<tag /);
  assert.match(body, /&lt;tag attr=&quot;value&quot;&gt;&amp;�你好/);
});

test('deterministic parameter fuzz: 2000 generated cases normalize idempotently or reject cleanly', () => {
  let rng = 0x5eed1234,
    accepted = 0,
    rejected = 0;
  const next = () => {
    rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
    return rng;
  };
  const r = new Registry().register(extensionFixture()),
    c = r.get('extension-fixture')!;
  const keys = ['offset', 'layout', 'visible', 'message', 'theme', 'format', 'constructor', 'unknown'];
  const corpus = [
    '',
    '0',
    '-0',
    '-10',
    '10',
    '11',
    '-11',
    '0002',
    '+2',
    '2.1',
    '1e2',
    'NaN',
    'Infinity',
    'true',
    'false',
    '1',
    'wide',
    'compact',
    'dark',
    'light',
    'svg',
    'gif',
    '你好',
    '<text>&',
    'x'.repeat(101),
  ];
  for (let i = 0; i < 2000; i++) {
    const p = new URLSearchParams();
    if (i % 4 === 0) {
      p.set('offset', String((next() % 21) - 10));
      p.set('layout', next() % 2 ? 'wide' : 'compact');
      p.set('visible', next() % 2 ? 'true' : 'false');
      p.set('message', `Case ${i}`);
    } else
      for (let j = 0, n = 1 + (next() % 5); j < n; j++)
        p.append(keys[next() % keys.length], corpus[next() % corpus.length]);
    try {
      const normalized = componentOptions(c, p),
        canonical = canonicalParams(c, normalized),
        again = componentOptions(c, canonical);
      assert.deepEqual(again, normalized);
      assert.equal(canonicalParams(c, again).toString(), canonical.toString());
      assert.equal(Object.isFrozen(normalized.params), true);
      accepted++;
    } catch (error) {
      if ((error as Error).name === 'AssertionError') throw error;
      assert.ok(error instanceof Error);
      rejected++;
    }
  }
  assert.ok(accepted >= 500);
  assert.ok(rejected >= 500);
  assert.equal(accepted + rejected, 2000);
});

test('completed-data cache handles TTL, LRU, mutation, pending saturation and rejected loaders', async () => {
  let time = 0,
    calls = 0;
  const memo = memoizeValue(async (key) => ({ key, version: ++calls }), {
    ttl: 10,
    max: 2,
    now: () => time,
    clone: true,
  });
  const a = await memo('a');
  a.version = 999;
  assert.equal((await memo('a')).version, 1);
  await memo('b');
  await memo('a');
  await memo('c');
  assert.equal((await memo('a')).version, 1);
  assert.equal((await memo('b')).version, 4);
  time = 11;
  assert.notEqual((await memo('a')).version, 1);
  const pending = deferred<number>();
  let loads = 0;
  const bounded = memoizeValue(
    async (key) => {
      loads++;
      if (key === 'a') return pending.promise;
      if (key === 'fail') throw Error('loader failure');
      return 2;
    },
    { maxPending: 1 },
  );
  const first = bounded('a'),
    same = bounded('a');
  await tick();
  await assert.rejects(bounded('b'), /Concurrent load limit/);
  assert.equal(loads, 1);
  pending.resolve(1);
  assert.deepEqual(await Promise.all([first, same]), [1, 1]);
  await assert.rejects(bounded('fail'), /loader failure/);
  assert.equal(await bounded('b'), 2);
});

test('a load that never settles (its request cancelled) frees its slot after pendingTtl, once', async () => {
  let time = 0;
  const stuck = deferred<number>();
  let calls = 0;
  const memo = memoizeValue(async () => (++calls === 1 ? stuck.promise : 7), {
    coalesce: false,
    maxPending: 1,
    pendingTtl: 1000,
    now: () => time,
  });
  const first = memo('a');
  await tick();
  await assert.rejects(memo('b'), /Concurrent load limit/);
  time = 1001;
  // The stuck load is older than any load can run: its slot is free again.
  assert.equal(await memo('b'), 7);
  // A slot held now is not freed twice when the stuck load finally settles.
  const held = deferred<number>();
  const second = memoizeValue(async (key) => (key === 'x' ? stuck.promise : held.promise), {
    coalesce: false,
    maxPending: 1,
    pendingTtl: 1000,
    now: () => time,
  });
  const x = second('x');
  await tick();
  time = 2002;
  const y = second('y');
  await tick();
  stuck.resolve(1);
  assert.equal(await first, 1);
  assert.equal(await x, 1);
  await assert.rejects(second('z'), /Concurrent load limit/);
  held.resolve(3);
  assert.equal(await y, 3);
  assert.throws(() => memoizeValue(async () => 1, { pendingTtl: 0 }), /Invalid cache configuration/);
});

test('Worker-mode cache does not share pending operations and older completions cannot overwrite newer data', async () => {
  const a = deferred<number>(),
    b = deferred<number>();
  let calls = 0;
  const memo = memoizeValue(async () => (++calls === 1 ? a.promise : b.promise), {
    coalesce: false,
    maxPending: 2,
  });
  const first = memo('same'),
    second = memo('same');
  await tick();
  assert.equal(calls, 2);
  b.resolve(2);
  assert.equal(await second, 2);
  a.resolve(1);
  assert.equal(await first, 1);
  assert.equal(await memo('same'), 2);
});

test('cached provider isolates returned objects from subsequent components', async () => {
  const p = cachedProvider({ profile: async () => structuredClone(profile) });
  const first = await p.profile('Test');
  (first.days[0] as { count: number }).count = 999;
  assert.equal((await p.profile('test')).days[0].count, 3);
  await assert.rejects(
    p.profile('invalid:name'),
    (e: unknown) => e instanceof GitHubError && e.status === 400,
  );
});

test('Worker edge-cache fault injection: policy before cache, invalid hit recovery, namespace and conditional response', async () => {
  const values = new Map<string, Response>(),
    waits: Promise<unknown>[] = [],
    keys: string[] = [];
  let limitCalls = 0,
    providerCalls = 0,
    puts = 0,
    lookups = 0,
    failRead = false,
    failWrite = false;
  const cache: ImageCache = {
    async match(key) {
      lookups++;
      keys.push(key.url);
      if (failRead) throw Error('read fault');
      return values.get(key.url)?.clone();
    },
    async put(key, value) {
      puts++;
      if (failWrite) throw Error('write fault');
      values.set(key.url, value.clone());
    },
  };
  const worker = createWorker({
    getCache: () => cache,
    createProvider: () => ({
      profile: async (username) => {
        providerCalls++;
        return { ...structuredClone(profile), login: username };
      },
    }),
  });
  const env: WorkerEnv = {
    GITHUB_TOKEN: 'fixture-token',
    CACHE_NAMESPACE: 'fixture-1',
    ASSETS: { fetch: async () => new Response('not image') },
    RENDER_LIMITER: {
      limit: async () => {
        limitCalls++;
        return { success: true };
      },
    },
  };
  const ctx = {
    waitUntil(p: Promise<unknown>) {
      waits.push(p);
    },
  };
  const flush = async () => {
    await Promise.all(waits.splice(0));
  };
  const run = async (path: string, override: Partial<WorkerEnv> = {}, init?: RequestInit) => {
    const res = await worker.fetch(request(path, init), { ...env, ...override }, ctx);
    await flush();
    return res;
  };
  const first = await run('/api/heatmap?username=Test');
  assert.equal(first.status, 200);
  assert.equal(providerCalls, 1);
  assert.equal(limitCalls, 1);
  assert.equal(puts, 1);
  const hit = await run('/api/heatmap?username=test&theme=light&format=svg');
  assert.equal(hit.status, 200);
  assert.equal(limitCalls, 1);
  const denied = await run('/api/heatmap?username=test', { PROFILE_ALLOWLIST: 'other' });
  assert.equal(denied.status, 403);
  assert.equal(limitCalls, 1);
  // A wrong-type hit is rendered again; the profile is already in memory, so that costs nothing.
  const oldKey = keys[0];
  values.set(oldKey, new Response('wrong', { headers: { 'content-type': 'text/plain' } }));
  assert.equal((await run('/api/heatmap?username=test')).status, 200);
  assert.equal(limitCalls, 1);
  assert.equal(providerCalls, 1);
  const changed = await run('/api/heatmap?username=test', { CACHE_NAMESPACE: 'fixture-2' });
  assert.equal(changed.status, 200);
  assert.equal(limitCalls, 1);
  assert.notEqual(keys.at(-1), oldKey);
  // Another theme or language of a loaded profile is free too; a profile not yet loaded is charged.
  assert.equal((await run('/api/heatmap?username=test&theme=dark&locale=de')).status, 200);
  assert.equal(limitCalls, 1);
  assert.equal((await run('/api/heatmap?username=second')).status, 200);
  assert.equal(limitCalls, 2);
  const conditional = await run(
    '/api/heatmap?username=test',
    { CACHE_NAMESPACE: 'fixture-2' },
    { headers: { 'if-none-match': changed.headers.get('etag')! } },
  );
  assert.equal(conditional.status, 304);
  assert.equal(await conditional.text(), '');
  failRead = true;
  failWrite = true;
  assert.equal((await run('/api/heatmap?username=test')).status, 200);
  // Work that costs fails closed without a working limiter; loaded profiles still render.
  const refusing: WorkerEnv['RENDER_LIMITER'] = { limit: async () => ({ success: false }) };
  const failing: WorkerEnv['RENDER_LIMITER'] = {
    limit: async () => {
      throw Error('fault');
    },
  };
  assert.equal((await run('/api/heatmap?username=fresh', { RENDER_LIMITER: undefined })).status, 503);
  assert.equal((await run('/api/heatmap?username=fresh', { RENDER_LIMITER: refusing })).status, 429);
  assert.equal((await run('/api/heatmap?username=fresh', { RENDER_LIMITER: failing })).status, 503);
  assert.equal(providerCalls, 2);
  for (const limiter of [undefined, refusing, failing])
    assert.equal((await run('/api/heatmap?username=test', { RENDER_LIMITER: limiter })).status, 200);
  const before = lookups;
  assert.equal((await run('/api/typing?text=custom')).status, 200);
  assert.equal(lookups, before);
  assert.equal((await run('/api/laundry?format=png')).status, 502);
  assert.equal((await run('/api/typing', { CACHE_NAMESPACE: 'invalid space' })).status, 503);
  // Each client has its own budget: one client running out does not block another.
  const spent = new Map<string, number>();
  const perClient: WorkerEnv['RENDER_LIMITER'] = {
    limit: async ({ key }) => {
      spent.set(key, (spent.get(key) ?? 0) + 1);
      return { success: (spent.get(key) ?? 0) <= 2 };
    },
  };
  const from = (ip: string, user: string) =>
    run(
      `/api/streak?username=${user}`,
      { RENDER_LIMITER: perClient },
      { headers: { 'cf-connecting-ip': ip } },
    );
  for (const user of ['client-a', 'client-b']) assert.equal((await from('192.0.2.1', user)).status, 200);
  assert.equal((await from('192.0.2.1', 'client-c')).status, 429);
  assert.equal((await from('192.0.2.2', 'client-d')).status, 200);
  // The typing banner is light and never charged.
  assert.equal((await run('/api/typing?text=free', { RENDER_LIMITER: refusing })).status, 200);
});
test('rate-limit keys group clients by address, and IPv6 by /64', () => {
  const key = (ip?: string) =>
    limiterKey(
      new Request('https://forge.test/', ip === undefined ? {} : { headers: { 'cf-connecting-ip': ip } }),
    );
  assert.equal(key('192.0.2.1'), 'render:192.0.2.1');
  assert.notEqual(key('192.0.2.1'), key('192.0.2.2'));
  assert.equal(key('2001:db8:1:2:3:4:5:6'), 'render:2001:db8:1:2::/64');
  assert.equal(key('2001:0db8:0001:0002::9'), 'render:2001:db8:1:2::/64');
  assert.equal(key('2001:db8::1'), 'render:2001:db8:0:0::/64');
  assert.equal(key('::1'), 'render:0:0:0:0::/64');
  assert.notEqual(key('2001:db8:1:2::1'), key('2001:db8:1:3::1'));
  assert.equal(key(), 'render:unknown');
  assert.equal(key('not an address'), 'render:unknown');
  assert.equal(key('1'.repeat(65)), 'render:unknown');
});

test('Worker default static image remains available when limiter is missing even with custom rendering enabled', async () => {
  const worker = createWorker({ getCache: () => undefined });
  const env: WorkerEnv = {
    ALLOW_PIXEL_RENDER: '1',
    ASSETS: {
      fetch: async () =>
        new Response(Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10), {
          headers: { 'content-type': 'image/png' },
        }),
    },
  };
  assert.equal((await worker.fetch(request('/api/balote'), env, { waitUntil() {} })).status, 200);
  assert.equal((await worker.fetch(request('/api/balote?seed=2'), env, { waitUntil() {} })).status, 503);
});

test('malformed upstream calendars fail closed instead of becoming valid-looking cards', () => {
  const day = { date: '2025-01-01', contributionCount: 1, contributionLevel: 'FIRST_QUARTILE' };
  const user = (days: unknown[], total = 1) => ({
    login: 'Test',
    contributionsCollection: {
      contributionCalendar: { totalContributions: total, weeks: [{ contributionDays: days }] },
    },
  });
  for (const bad of [
    user([{ ...day, date: '2025-02-30' }]),
    user([day, day], 2),
    user([{ ...day, contributionCount: -1 }]),
    user([{ ...day, contributionCount: 1.5 }]),
    user([{ ...day, contributionLevel: 'constructor' }]),
    user([{ ...day, contributionLevel: 'NONE' }]),
    user([day], 2),
    user([null]),
    user(Array(8).fill(day), 8),
  ])
    assert.throws(() => normalizeCalendar(bad as Parameters<typeof normalizeCalendar>[0]), GitHubError);
  const good = normalizeCalendar(user([day]) as Parameters<typeof normalizeCalendar>[0]);
  assert.equal(good.total, 1);
});

test('GitHub failure response corpus: malformed JSON, body limits, errors, unavailable upstream and duplicates', async () => {
  const check = async (fetcher: typeof fetch, status: number) =>
    assert.rejects(
      githubProvider('fixture-token', fetcher).calendar!('test'),
      (e: unknown) => e instanceof GitHubError && e.status === status,
    );
  await check(async () => new Response('invalid json'), 502);
  await check(async () => Response.json(null), 502);
  await check(async () => new Response('{}', { headers: { 'content-length': '9999999' } }), 502);
  await check(async () => Response.json({ errors: [{ type: 'NOT_FOUND' }] }), 404);
  await check(async () => Response.json({ errors: [{ type: 'RATE_LIMITED' }] }), 503);
  await check(async () => new Response(null, { status: 429, headers: { 'retry-after': '90' } }), 503);
  await check(async () => {
    throw Error('simulated network error');
  }, 503);
  const r = { id: 'duplicate', stargazerCount: 1, isFork: false, primaryLanguage: null };
  const bad = githubProvider('fixture-token', async () =>
    Response.json({
      data: {
        user: {
          login: 'Test',
          followers: { totalCount: 0 },
          repositories: { totalCount: 2, nodes: [r, r], pageInfo: { hasNextPage: false, endCursor: null } },
        },
      },
    }),
  );
  await assert.rejects(bad.overview!('test'), GitHubError);
  const huge = githubProvider('fixture-token', async () =>
    Response.json({
      data: {
        user: {
          login: 'Test',
          followers: { totalCount: 0 },
          repositories: { totalCount: 2001, nodes: [], pageInfo: { hasNextPage: true, endCursor: 'next' } },
        },
      },
    }),
  );
  await assert.rejects(huge.overview!('test'), (e: unknown) => e instanceof GitHubError && e.status === 422);
});

test('bounded JSON reader enforces actual streamed bytes even without Content-Length', async () => {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array(8));
      controller.enqueue(new Uint8Array(8));
      controller.close();
    },
  });
  await assert.rejects(readBoundedJson(new Response(stream), 12), /size budget/);
  assert.deepEqual(await readBoundedJson(new Response('{"ok":true}'), 32), { ok: true });
});

test('encoder boundary tests prevent malformed or unbounded raster requests', async () => {
  const px = Uint32Array.of(0xffffffff);
  await assert.rejects(encodePng(px, 0, 1));
  await assert.rejects(encodePng(px, 1, 2));
  assert.throws(() => pixelSvg(px, 1, 2, 'Invalid'));
  assert.throws(() => encodeGif([], 1, 1));
  assert.throws(() => encodeGif([px], 1, 2));
  assert.throws(
    () =>
      encodeGif(
        Array.from({ length: 121 }, () => px),
        1,
        1,
      ),
    /frame budget/,
  );
  assert.throws(() => encodeGif([px], 1, 1, 0));
});
