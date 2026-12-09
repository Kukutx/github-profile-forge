import test from 'node:test';
import assert from 'node:assert/strict';
import {
  Registry,
  registry,
  componentOptions,
  canonicalParams,
  assetPath,
  definePixelComponent,
  InputError,
} from '../src/index.ts';
import { handle, resolveImage } from '../src/api/handler.ts';
import worker from '../src/api/worker.ts';
import type { Component, DataProvider, CalendarData } from '../src/core/types.ts';
import { calendarGrid } from '../src/core/calendar.ts';
const req = (path: string, init?: RequestInit) => new Request(`https://profile-forge.test${path}`, init);
const cal: CalendarData = {
  login: 'Test',
  total: 3,
  days: [
    { date: '2026-01-01', count: 1, level: 4 },
    { date: '2026-01-20', count: 2, level: 1 },
  ],
};
const provider: DataProvider = {
  profile: async () => ({ ...cal, followers: 1, repositories: 1, stars: 0 }),
  calendar: async (_u, year) => ({
    ...cal,
    year,
    days:
      year === undefined ? cal.days : cal.days.map((d) => ({ ...d, date: String(year) + d.date.slice(4) })),
  }),
  overview: async () => ({
    login: 'Test',
    followers: 1,
    repositories: 2,
    stars: 3,
    languages: [{ name: 'TypeScript', repositories: 1, color: '#3178c6' }],
  }),
};
test('registry-driven API accepts a new component without routing edits', async () => {
  const component: Component = {
    id: 'example',
    title: '<Example>',
    category: 'decoration',
    formats: ['svg'],
    requiresProfile: false,
    parameters: { value: { type: 'integer', label: 'Value', default: 7, min: 1, max: 10 } },
    render: ({ options }) => ({
      contentType: 'image/svg+xml',
      body: `<svg xmlns="http://www.w3.org/2000/svg"><text>${options.params?.value}</text></svg>`,
    }),
  };
  const r = new Registry().register(component);
  const manifest = (await (await handle(req('/api/components'), { registry: r })).json()) as { id: string }[];
  assert.deepEqual(
    manifest.map((x) => x.id),
    ['example'],
  );
  assert.match(await (await handle(req('/'), { registry: r })).text(), /&lt;Example&gt;/);
  const a = await handle(req('/api/example?value=8'), { registry: r });
  assert.equal(a.status, 200);
  assert.match(await a.text(), />8<\/text>/);
  assert.equal((await handle(req('/api/example?value=11'), { registry: r })).status, 400);
  assert.equal((await handle(req('/api/example?value=8&value=9'), { registry: r })).status, 400);
  // Unknown names (cache busters, parameters copied from other tools) are ignored and stay out of the key.
  for (const extra of ['unused=1', 'v=2', '__proto__=x', 'constructor=x', 'v=1&v=2']) {
    const res = await handle(req(`/api/example?value=8&${extra}`), { registry: r });
    assert.equal(res.status, 200, extra);
    assert.equal(res.headers.get('etag'), a.headers.get('etag'), extra);
  }
  const plain = resolveImage(new URL(req('/api/example?value=8').url), { registry: r })!;
  const busted = resolveImage(new URL(req('/api/example?value=8&v=2').url), { registry: r })!;
  assert.equal(busted.key.toString(), plain.key.toString());
});
test('GIF-only parameters are ignored for PNG and SVG and stay out of the key', () => {
  const c = registry.get('balote')!;
  for (const format of ['png', 'svg']) {
    const plain = componentOptions(c, new URLSearchParams(`format=${format}`));
    const extra = componentOptions(c, new URLSearchParams(`format=${format}&frames=10&fps=12`));
    assert.equal(canonicalParams(c, extra).toString(), canonicalParams(c, plain).toString());
    assert.equal(assetPath(c, extra), assetPath(c, plain));
  }
  // Invalid values still fail for GIF, where the parameters apply.
  assert.throws(() => componentOptions(c, new URLSearchParams('format=gif&frames=1')), InputError);
  const gif = componentOptions(c, new URLSearchParams('format=gif&frames=10'));
  assert.equal(gif.frames, 10);
  assert.equal(canonicalParams(c, gif).get('frames'), '10');
});
test('cache key normalizes defaults, order, case and integer syntax', () => {
  const a = resolveImage(new URL(req('/api/heatmap?username=Test').url), { provider })!;
  const b = resolveImage(new URL(req('/api/heatmap?year=rolling&format=svg&theme=light&username=test').url), {
    provider,
  })!;
  assert.equal(a.key.toString(), b.key.toString());
  const c = registry.get('laundry')!,
    opts = componentOptions(c, new URLSearchParams('seed=0001'));
  assert.equal(canonicalParams(c, opts).has('seed'), false);
  assert.equal(assetPath(c, opts), '/generated/laundry-light.png');
  assert.equal(assetPath(c, componentOptions(c, new URLSearchParams('seed=2'))), undefined);
});
test('conditional requests, HEAD, invalid methods, and profile access policy', async () => {
  const image = await handle(req('/api/typing?motion=false'));
  const etag = image.headers.get('etag');
  assert.ok(etag);
  const notModified = await handle(req('/api/typing?motion=false', { headers: { 'if-none-match': etag! } }));
  assert.equal(notModified.status, 304);
  assert.equal(await notModified.text(), '');
  const head = await handle(req('/api/typing', { method: 'HEAD' }));
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
  assert.equal((await handle(req('/api/typing', { method: 'POST' }))).headers.get('allow'), 'GET, HEAD');
  assert.equal(
    (await handle(req('/api/heatmap?username=test'), { provider, profileAllowlist: new Set(['other']) }))
      .status,
    403,
  );
});
test('calendar uses original contribution levels, preserves empty weeks and historical period', async () => {
  const grid = calendarGrid(cal.days);
  assert.deepEqual(grid.totals, [1, 0, 0, 2]);
  assert.equal(grid.cells[0].level, 4);
  const response = await handle(req('/api/streak?username=test&year=2025'), { provider });
  assert.equal(response.status, 200);
  assert.match(await response.text(), /End-of-year streak/);
});
test('new components support static animation alternatives and escaped content', async () => {
  const snake = await handle(req('/api/snake?username=test&motion=false'), { provider });
  assert.equal(snake.status, 200);
  assert.doesNotMatch(await snake.text(), /<animate/);
  const animated = await handle(req('/api/snake?username=test'), { provider });
  assert.match(await animated.text(), /<animateMotion/);
  const typing = await handle(req('/api/typing?text=%3Cscript%3E%00&motion=false'));
  const text = await typing.text();
  assert.doesNotMatch(text, /<script>/);
  assert.match(text, /&lt;script&gt;�/);
  const langs = await handle(req('/api/languages?username=test'), { provider });
  assert.equal(langs.status, 200);
  assert.match(await langs.text(), /TypeScript/);
});
test('Worker serves new pre-rendered components and rate limits uncached dynamic requests', async () => {
  const env = {
    GITHUB_TOKEN: 'test-token',
    ASSETS: {
      fetch: async (request: Request) => {
        assert.equal(new URL(request.url).pathname, '/generated/laundry-dark.gif');
        return new Response('asset', { headers: { etag: '"asset"', 'content-type': 'image/gif' } });
      },
    },
    RENDER_LIMITER: { limit: async () => ({ success: false }) },
  };
  const ctx = { waitUntil() {} };
  const res = await worker.fetch(req('/api/laundry?theme=dark&format=gif'), env, ctx);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'image/gif');
  assert.equal((await worker.fetch(req('/api/stats?username=test'), env, ctx)).status, 429);
  assert.equal((await worker.fetch(req('/api/laundry?seed=2'), env, ctx)).status, 422);
});
test('general pixel factory supports profile-driven async scenes and dimensions', async () => {
  const component = definePixelComponent({
    id: 'data-scene',
    title: 'Data scene',
    description: 'Test',
    requiresProfile: true,
    dataNeeds: ['calendar'],
    dimensions: { width: 2, height: 1 },
    parameters: { shade: { type: 'integer', label: 'Shade', default: 1, min: 1, max: 4 } },
    async create(c) {
      const p = await c.provider!.calendar!(c.options.username!);
      return {
        width: 2,
        height: 1,
        advance() {},
        render() {
          return Uint32Array.of(0xffffffff, 0xff000000 | p.total | Number(c.options.params?.shade));
        },
      };
    },
  });
  const r = new Registry().register(component);
  assert.equal((await handle(req('/api/data-scene?username=test'), { registry: r, provider })).status, 422);
  const local = await handle(req('/api/data-scene?username=test&shade=3&format=png'), {
    registry: r,
    provider,
    allowPixelRender: true,
  });
  assert.equal(local.status, 200);
  assert.equal(local.headers.get('content-type'), 'image/png');
});
test('historical streak does not grant yesterday grace and typing fits non-Latin glyphs', async () => {
  const { streaks } = await import('../src/core/statistics.ts');
  assert.equal(
    streaks(
      [
        { date: '2025-12-30', count: 1 },
        { date: '2025-12-31', count: 0 },
      ],
      '2025-12-31',
      false,
    ).current,
    0,
  );
  assert.equal(
    streaks(
      [
        { date: '2025-12-30', count: 1 },
        { date: '2025-12-31', count: 0 },
      ],
      '2025-12-31',
      true,
    ).current,
    1,
  );
  const image = await handle(req(`/api/typing?text=${encodeURIComponent('你好 GitHub')}`));
  assert.equal(image.status, 200);
  assert.match(await image.text(), /textLength="\d+"/);
});
