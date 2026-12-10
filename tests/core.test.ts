import test from 'node:test';
import assert from 'node:assert/strict';
import { registry, Registry, optionsFrom } from '../src/index.ts';
import { streaks, contributionLevel } from '../src/core/statistics.ts';
import { escapeXml } from '../src/renderers/svg.ts';
import { githubProvider, cachedProvider } from '../src/providers/github.ts';
import { handle } from '../src/api/handler.ts';
import type { DataProvider, ProfileData } from '../src/core/types.ts';
const sample: ProfileData = {
  login: 'Test',
  total: 7,
  days: [
    { date: '2026-01-01', count: 1 },
    { date: '2026-01-02', count: 2 },
    { date: '2026-01-03', count: 0 },
    { date: '2026-01-04', count: 4 },
  ],
  followers: 4,
  repositories: 5,
  stars: 12,
};
const provider: DataProvider = { profile: async () => sample };
test('registry and validated options', async () => {
  // Built-in images are checked by id in compatibility.test.ts; adding an image must not break a test.
  assert.ok(registry.list().every((c) => registry.get(c.id) === c));
  assert.throws(() => optionsFrom(new URLSearchParams('username=<script>')));
  assert.throws(() => optionsFrom(new URLSearchParams('frames=49')));
  assert.throws(() => optionsFrom(new URLSearchParams('theme=unknown')));
  assert.throws(() => new Registry().register(registry.get('stats')!).register(registry.get('stats')!));
  await assert.rejects(registry.render('stats', { options: optionsFrom(new URLSearchParams()) }));
  assert.equal(escapeXml('<x>&"'), '&lt;x&gt;&amp;&quot;');
});
test('streak handles gaps, yesterday grace, and UTC month boundaries', () => {
  assert.deepEqual(streaks(sample.days, '2026-01-05'), {
    current: 1,
    longest: 2,
    currentStart: '2026-01-04',
    currentEnd: '2026-01-04',
    longestStart: '2026-01-01',
    longestEnd: '2026-01-02',
  });
  assert.deepEqual(streaks(sample.days, '2026-01-07'), {
    current: 0,
    longest: 2,
    longestStart: '2026-01-01',
    longestEnd: '2026-01-02',
  });
  assert.deepEqual(
    streaks(
      [
        { date: '2026-01-31', count: 1 },
        { date: '2026-02-01', count: 1 },
      ],
      '2026-02-01',
    ),
    {
      current: 2,
      longest: 2,
      currentStart: '2026-01-31',
      currentEnd: '2026-02-01',
      longestStart: '2026-01-31',
      longestEnd: '2026-02-01',
    },
  );
  assert.equal(contributionLevel(0, 10), 0);
  assert.equal(contributionLevel(10, 10), 4);
});
test('cards reject invalid provider identity and render validated data', async () => {
  const mock: DataProvider = { profile: async () => ({ ...sample, login: '<bad>&' }) };
  for (const id of ['stats', 'streak', 'heatmap', 'activity']) {
    const options = optionsFrom(new URLSearchParams('username=Test&theme=dark'));
    await assert.rejects(registry.render(id, { options, provider: mock }), /unexpected profile identity/);
    const result = await registry.render(id, { options, provider });
    assert.equal(result.contentType, 'image/svg+xml');
    assert.equal(typeof result.body, 'string');
    assert.match(result.body as string, /^<svg /);
    assert.doesNotMatch(result.body as string, /<bad>/);
    assert.match(result.body as string, /Test/);
  }
});
test('GitHub provider separates calendar and public repository pagination', async () => {
  let calendarCalls = 0,
    overviewCalls = 0,
    pageCalls = 0;
  const mock: typeof fetch = async (_input, init) => {
    const body = JSON.parse(String(init?.body));
    assert.equal(body.variables.login, 'test');
    if (body.query.includes('contributionsCollection')) {
      calendarCalls++;
      assert.match(body.query, /contributionLevel/);
      return Response.json({
        data: {
          user: {
            login: 'Test',
            contributionsCollection: {
              contributionCalendar: {
                totalContributions: 3,
                weeks: [
                  {
                    contributionDays: [
                      { date: '2026-01-01', contributionCount: 3, contributionLevel: 'FOURTH_QUARTILE' },
                    ],
                  },
                ],
              },
            },
          },
        },
      });
    }
    assert.match(body.query, /privacy:PUBLIC/);
    if (!body.variables.cursor) {
      overviewCalls++;
      return Response.json({
        data: {
          user: {
            login: 'Test',
            followers: { totalCount: 4 },
            repositories: {
              totalCount: 2,
              nodes: [
                {
                  id: 'repo-1',
                  stargazerCount: 2,
                  isFork: false,
                  primaryLanguage: { name: 'TypeScript', color: '#3178c6' },
                },
              ],
              pageInfo: { hasNextPage: true, endCursor: 'next' },
            },
          },
        },
      });
    }
    pageCalls++;
    assert.equal(body.variables.cursor, 'next');
    return Response.json({
      data: {
        user: {
          repositories: {
            totalCount: 2,
            nodes: [
              {
                id: 'repo-2',
                stargazerCount: 5,
                isFork: true,
                primaryLanguage: { name: 'Rust', color: '#dea584' },
              },
            ],
            pageInfo: { hasNextPage: false, endCursor: null },
          },
        },
      },
    });
  };
  const provider = cachedProvider(githubProvider('test-token', mock));
  const cal = await provider.calendar!('Test');
  assert.equal(cal.total, 3);
  assert.equal(cal.days[0].level, 4);
  assert.equal(overviewCalls, 0);
  const p = await provider.profile('Test');
  assert.equal(p.stars, 7);
  assert.equal(p.total, 3);
  assert.deepEqual(p.languages, [{ name: 'TypeScript', repositories: 1, color: '#3178c6' }]);
  assert.equal(calendarCalls, 1);
  assert.equal(overviewCalls, 1);
  assert.equal(pageCalls, 1);
});
test('provider caches concurrent requests and does not cache failures', async () => {
  let calls = 0;
  const p = cachedProvider({
    profile: async () => {
      calls++;
      return sample;
    },
  });
  await Promise.all([p.profile('Test'), p.profile('test')]);
  assert.equal(calls, 1);
  let failed = 0;
  const bad = cachedProvider({
    profile: async () => {
      failed++;
      throw Error('fail');
    },
  });
  await assert.rejects(bad.profile('x'));
  await assert.rejects(bad.profile('x'));
  assert.equal(failed, 2);
});
test('HTTP gallery, metadata, cards, and validation', async () => {
  const req = (path: string) => new Request(`http://localhost${path}`);
  assert.equal((await handle(req('/'))).status, 200);
  assert.equal((await handle(req('/health'))).status, 200);
  assert.equal((await handle(req('/api/components'))).status, 200);
  assert.equal((await handle(req('/api/nope'))).status, 404);
  assert.equal((await handle(req('/api/stats?username=Test'))).status, 503);
  assert.equal((await handle(req('/api/stats'), { provider })).status, 400);
  const good = await handle(req('/api/stats?username=Test'), { provider });
  assert.equal(good.status, 200);
  assert.equal(good.headers.get('content-type'), 'image/svg+xml');
  assert.equal((await handle(req('/api/balote?seed=9'))).status, 422);
  const asset = await handle(req('/api/balote?format=gif'), {
    assets: {
      fetch: async (r) => {
        assert.equal(new URL(r.url).pathname, '/generated/balote-light.gif');
        return new Response('asset', { headers: { 'content-type': 'image/gif' } });
      },
    },
  });
  assert.equal(asset.status, 200);
  assert.equal(asset.headers.get('content-type'), 'image/gif');
});
