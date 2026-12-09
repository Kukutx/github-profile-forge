import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { registry, Registry, themeNames, themes, renderProvider, DataError } from '../src/index.ts';
import { planAssets } from '../src/core/assets.ts';
import { handle } from '../src/api/handler.ts';
import { type manifest, componentManifest } from '../src/core/manifest.ts';
import { VERSION } from '../src/core/version.ts';
import type { DataSource, CalendarData, OverviewData, Format } from '../src/core/types.ts';
const username = 'Test',
  now = new Date(),
  year = now.getUTCFullYear() - 1;
const request = (path: string) => new Request(`https://profileforge.test${path}`);
const calendar = (year?: number): CalendarData => ({
  login: username,
  year,
  total: 5,
  days: [
    { date: `${year ?? now.getUTCFullYear()}-01-01`, count: 3, level: 4 },
    { date: `${year ?? now.getUTCFullYear()}-01-02`, count: 2, level: 2 },
  ],
});
const overview: OverviewData = {
  login: username,
  followers: 20,
  repositories: 8,
  stars: 42,
  languages: [
    { name: 'TypeScript', repositories: 5, color: '#3178c6' },
    { name: 'Rust', repositories: 2, color: '#dea584' },
  ],
};
const provider: DataSource = { calendar: async (_name, y) => calendar(y), overview: async () => overview };
const oldFormats: Record<string, readonly Format[]> = {
  balote: ['png', 'gif', 'svg'],
  laundry: ['png', 'gif', 'svg'],
  stats: ['svg'],
  streak: ['svg'],
  heatmap: ['svg'],
  activity: ['svg'],
  languages: ['svg'],
  snake: ['svg'],
  typing: ['svg'],
};
const legacyParams: Record<string, string[]> = {
  balote: ['seed', 'frames', 'fps', 'start'],
  laundry: ['seed', 'frames', 'fps', 'start'],
  stats: ['year'],
  streak: ['year'],
  heatmap: ['year'],
  activity: ['year'],
  languages: ['limit'],
  snake: ['year', 'duration', 'motion'],
  typing: ['text', 'duration', 'motion'],
};

test('legacy component IDs, formats, parameter names and default routes remain available', async () => {
  for (const [id, formats] of Object.entries(oldFormats)) {
    const c = registry.get(id);
    assert.ok(c, id);
    for (const format of formats) assert.ok(c.formats.includes(format), `${id}:${format}`);
    for (const param of legacyParams[id]) assert.ok(c.parameters?.[param], `${id}:${param}`);
    for (const theme of ['light', 'dark']) {
      const p = new URLSearchParams({ theme });
      if (c.requiresProfile) p.set('username', username);
      const opts = registry.options(id, p);
      assert.equal(opts.format, formats[0]);
    }
  }
  const old = await (await handle(request('/api/components'))).json();
  assert.deepEqual(old, JSON.parse(JSON.stringify(componentManifest(registry))));
  const m = (await (await handle(request('/api/manifest'))).json()) as ReturnType<typeof manifest>;
  assert.equal(m.schemaVersion, 1);
  assert.equal(m.version, VERSION);
  assert.deepEqual(m.components, old);
  assert.deepEqual(
    m.themes.map((t) => t.id),
    themeNames,
  );
  assert.equal(
    JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')).version,
    VERSION,
  );
  const c = { ...registry.get('typing')!, id: 'manifest' };
  assert.throws(() => new Registry().register(c), /reserved/);
});

test('entire built-in component × theme × output format matrix produces valid HTTP images', async () => {
  let count = 0;
  for (const c of registry.list())
    for (const theme of themeNames)
      for (const format of c.formats) {
        const params = new URLSearchParams({ theme, format });
        if (c.requiresProfile) params.set('username', username);
        if (format === 'gif') params.set('frames', '2');
        const res = await handle(request(`/api/${c.id}?${params}`), {
          provider,
          allowPixelRender: true,
        });
        assert.equal(res.status, 200, `${c.id} ${theme} ${format}`);
        assert.ok(res.headers.get('etag'));
        assert.equal(res.headers.get('content-type'), format === 'svg' ? 'image/svg+xml' : `image/${format}`);
        if (format === 'svg') {
          const body = await res.text();
          assert.match(body, /^<svg /);
          assert.match(body, /<\/svg>$/);
          assert.doesNotMatch(body, /undefined|NaN|Infinity/);
        } else {
          const body = new Uint8Array(await res.arrayBuffer());
          assert.ok(body.length > 100);
          if (format === 'png') assert.deepEqual([...body.slice(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
          else assert.equal(new TextDecoder().decode(body.slice(0, 6)), 'GIF89a');
        }
        count++;
      }
  assert.equal(
    count,
    registry.list().reduce((n, c) => n + c.formats.length * themeNames.length, 0),
  );
  console.log(`Component/theme/format matrix: ${count} image combinations passed`);
});

test('theme catalog is immutable and automatically reaches gallery, manifest and static asset planner', async () => {
  assert.equal(Object.isFrozen(themes), true);
  assert.equal(Object.isFrozen(themes.nord.levels), true);
  const variants = planAssets(registry);
  assert.equal(
    variants.length,
    registry
      .list()
      .filter((c) => c.execution === 'pre-rendered')
      .reduce((n, c) => n + c.formats.length * themeNames.length, 0),
  );
  assert.ok(variants.some((v) => v.path === '/generated/balote-nord.gif'));
  const gallery = await (await handle(request('/'))).text();
  assert.match(gallery, /<option>nord<\/option>/);
  const nord = await (await handle(request('/api/stats?username=Test&theme=nord'), { provider })).text();
  assert.match(nord, /fill="#2e3440"/);
});

test('partial data sources can power only their supported components without mandatory profile implementation', async () => {
  let calendarCalls = 0,
    overviewCalls = 0;
  const calendarOnly: DataSource = {
    calendar: async (_name, y) => {
      calendarCalls++;
      return calendar(y);
    },
  };
  const overviewOnly: DataSource = {
    overview: async () => {
      overviewCalls++;
      return overview;
    },
  };
  for (const id of ['heatmap', 'streak', 'activity', 'snake'])
    assert.equal(
      (await handle(request(`/api/${id}?username=Test&year=${year}`), { provider: calendarOnly })).status,
      200,
    );
  assert.equal(calendarCalls, 4);
  assert.equal(
    (await handle(request('/api/languages?username=Test'), { provider: overviewOnly })).status,
    200,
  );
  assert.equal(overviewCalls, 1);
  assert.equal((await handle(request('/api/stats?username=Test'), { provider: calendarOnly })).status, 422);
  assert.equal((await handle(request('/api/heatmap?username=Test'), { provider: overviewOnly })).status, 422);
});

test('provider adapter validates identity, date range, duplicate days and language totals before rendering', async () => {
  const invalidCalendars = [
    { ...calendar(), login: 'Other' },
    { ...calendar(), total: 99 },
    { ...calendar(), days: [...calendar().days, calendar().days[0]] },
    { ...calendar(), days: [{ date: '2025-02-30', count: 5 }] },
    { ...calendar(), days: [{ date: '2025-01-01', count: 5, level: 9 }] },
    { ...calendar(), year: year },
  ];
  for (const c of invalidCalendars) {
    const res = await handle(request('/api/heatmap?username=Test'), {
      provider: { calendar: async () => c as CalendarData },
    });
    assert.equal(res.status, 502);
    assert.equal(res.headers.get('cache-control'), 'no-store');
  }
  const bad = { ...overview, languages: [{ name: 'TypeScript', repositories: 9 }] };
  assert.equal(
    (await handle(request('/api/languages?username=Test'), { provider: { overview: async () => bad } }))
      .status,
    502,
  );
  const historical = await handle(request(`/api/heatmap?username=Test&year=${year}`), {
    provider: { calendar: async () => calendar() },
  });
  assert.equal(historical.status, 502);
});

test('legacy combined data sources are fetched once per render and returned snapshots are isolated', async () => {
  let calls = 0;
  const source: DataSource = {
    profile: async () => {
      calls++;
      return { ...overview, ...calendar() };
    },
  };
  const p = renderProvider(source, 'test');
  const [a, b] = await Promise.all([p.calendar!('test'), p.overview!('TEST')]);
  assert.equal(calls, 1);
  (a.days[0] as { count: number }).count = 100;
  assert.equal((await p.calendar!('test')).days[0].count, 3);
  assert.equal(b.stars, 42);
  await assert.rejects(p.calendar!('other'), DataError);
  const res = await handle(request('/api/stats?username=Test'), { provider: source });
  assert.equal(res.status, 200);
  assert.equal(calls, 2);
});
