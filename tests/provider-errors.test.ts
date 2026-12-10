import test from 'node:test';
import assert from 'node:assert/strict';
import { githubProvider, GitHubError, retryAfter } from '../src/providers/github.ts';

const reply =
  (status: number, headers: Record<string, string> = {}) =>
  async () =>
    new Response('{}', { status, headers: { 'content-type': 'application/json', ...headers } });
const failure = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    assert.ok(error instanceof GitHubError);
    return error;
  }
  assert.fail('expected a GitHubError');
};

test('a rejected token is reported as such, not as an outage', async () => {
  const error = await failure(githubProvider('expired', reply(401)).calendar!('octocat'));
  assert.equal(error.status, 503);
  assert.match(error.message, /GITHUB_TOKEN/);
  const outage = await failure(githubProvider('t', reply(500)).calendar!('octocat'));
  assert.equal(outage.status, 502);
  assert.equal(outage.retryAfter, undefined);
});

test('requests use a redirect mode the Workers runtime accepts, and a redirect is an error', async () => {
  let init: RequestInit | undefined;
  const fetcher = (async (_url: RequestInfo | URL, options?: RequestInit) => {
    init = options;
    return new Response(null, { status: 302, headers: { location: 'https://example.com/' } });
  }) as typeof fetch;
  const error = await failure(githubProvider('t', fetcher).calendar!('octocat'));
  // Workers refuse redirect 'error' unless a compatibility flag is set: every request failed there.
  assert.equal(init?.redirect, 'manual');
  assert.equal(error.status, 502);
});

test('rate limits wait for Retry-After or the quota reset', async () => {
  const now = Date.parse('2026-12-09T12:00:00Z');
  const h = (values: Record<string, string>) => new Headers(values);
  assert.equal(retryAfter(h({ 'retry-after': '120' }), now), 120);
  assert.equal(retryAfter(h({ 'retry-after': '999999' }), now), 3600);
  const reset = String(now / 1000 + 1800);
  assert.equal(retryAfter(h({ 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': reset }), now), 1800);
  assert.equal(retryAfter(h({ 'x-ratelimit-remaining': '5', 'x-ratelimit-reset': reset }), now), 60);
  assert.equal(
    retryAfter(h({ 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(now / 1000 - 5) }), now),
    60,
  );
  assert.equal(retryAfter(h({ 'retry-after': 'soon' }), now), 60);
  assert.equal(retryAfter(h({}), now), 60);
  const limited = await failure(
    githubProvider('t', reply(429, { 'retry-after': '30' })).calendar!('octocat'),
  );
  assert.equal(limited.status, 503);
  assert.equal(limited.retryAfter, 30);
  const primary = await failure(
    githubProvider(
      't',
      reply(403, {
        'x-ratelimit-remaining': '0',
        'x-ratelimit-reset': String(Math.floor(Date.now() / 1000) + 600),
      }),
    ).calendar!('octocat'),
  );
  assert.equal(primary.status, 503);
  assert.ok(primary.retryAfter! > 500 && primary.retryAfter! <= 601, String(primary.retryAfter));
});

test('a repository created between pages asks for a retry instead of failing', async () => {
  let call = 0;
  const repo = (id: string) => ({ id, stargazerCount: 1, isFork: false, primaryLanguage: null });
  const fetcher = async () => {
    call++;
    const page =
      call === 1
        ? {
            totalCount: 101,
            nodes: Array.from({ length: 100 }, (_, i) => repo(`r${i}`)),
            pageInfo: { hasNextPage: true, endCursor: 'c1' },
          }
        : { totalCount: 102, nodes: [repo('r100')], pageInfo: { hasNextPage: true, endCursor: 'c2' } };
    const user =
      call === 1
        ? { login: 'octocat', followers: { totalCount: 1 }, repositories: page }
        : { repositories: page };
    return new Response(JSON.stringify({ data: { user } }), {
      headers: { 'content-type': 'application/json' },
    });
  };
  const error = await failure(githubProvider('t', fetcher).overview!('octocat'));
  assert.equal(error.status, 503);
  assert.equal(error.retryAfter, 60);
  assert.match(error.message, /retry later/);
});

test('a 403 is a rate limit only when GitHub says so; Retry-After may be a date', async () => {
  const now = Date.parse('2026-12-09T12:00:00Z');
  assert.equal(retryAfter(new Headers({ 'retry-after': 'Wed, 09 Dec 2026 12:10:00 GMT' }), now), 600);
  assert.equal(retryAfter(new Headers({ 'retry-after': '0x10' }), now), 60);
  assert.equal(retryAfter(new Headers({ 'retry-after': '1e3' }), now), 60);
  const refused = await failure(githubProvider('t', reply(403)).calendar!('octocat'));
  assert.equal(refused.status, 503);
  assert.match(refused.message, /refused.*GITHUB_TOKEN/);
  const secondary = async () =>
    new Response(JSON.stringify({ message: 'You have exceeded a secondary rate limit.' }), {
      status: 403,
      headers: { 'content-type': 'application/json' },
    });
  const limited = await failure(githubProvider('t', secondary).calendar!('octocat'));
  assert.match(limited.message, /rate limited/);
  assert.equal(limited.retryAfter, 60);
  const withHeader = await failure(
    githubProvider('t', reply(403, { 'retry-after': '45' })).calendar!('octocat'),
  );
  assert.match(withHeader.message, /rate limited/);
  assert.equal(withHeader.retryAfter, 45);
});

test("GraphQL's own rate-limit answer waits for the quota reset", async () => {
  const reset = String(Math.floor(Date.now() / 1000) + 1800);
  const limited = async () =>
    new Response(JSON.stringify({ errors: [{ type: 'RATE_LIMITED', message: 'API rate limit exceeded' }] }), {
      status: 200,
      headers: {
        'content-type': 'application/json',
        'x-ratelimit-remaining': '0',
        'x-ratelimit-reset': reset,
      },
    });
  const error = await failure(githubProvider('t', limited).calendar!('octocat'));
  assert.equal(error.status, 503);
  assert.ok(error.retryAfter! > 1700 && error.retryAfter! <= 1801, String(error.retryAfter));
});

test('a rolling year of up to 54 weeks is accepted and every calendar card stays inside its frame', async () => {
  const { normalizeCalendar } = await import('../src/providers/github.ts');
  const { registry } = await import('../src/index.ts');
  // GitHub's rolling year starts on the Sunday before the date one year ago: 372 days at most.
  const start = Date.UTC(2025, 11, 7);
  const days = Array.from({ length: 372 }, (_, i) => ({
    date: new Date(start + i * 86400000).toISOString().slice(0, 10),
    contributionCount: i % 5,
    contributionLevel: ['NONE', 'FIRST_QUARTILE', 'SECOND_QUARTILE', 'THIRD_QUARTILE', 'FOURTH_QUARTILE'][
      i % 5
    ],
  }));
  const weeks = Array.from({ length: 54 }, (_, w) => ({ contributionDays: days.slice(w * 7, w * 7 + 7) }));
  const total = days.reduce((n, d) => n + d.contributionCount, 0);
  const calendar = normalizeCalendar({
    login: 'octo',
    contributionsCollection: { contributionCalendar: { totalContributions: total, weeks } },
  });
  assert.equal(calendar.days.length, 372);
  const provider = {
    profile: async () => ({ ...calendar, followers: 1, repositories: 1, stars: 1 }),
    calendar: async () => calendar,
    overview: async () => ({ login: 'octo', followers: 1, repositories: 1, stars: 1 }),
  };
  for (const id of ['stats', 'streak', 'heatmap', 'activity', 'snake']) {
    const options = registry.options(id, new URLSearchParams({ username: 'octo' }));
    const svg = String((await registry.render(id, { options, provider })).body);
    if (!['heatmap', 'activity', 'snake'].includes(id)) continue;
    // Every cell or bar, the frame (x=0.5) aside, ends at least 8 units inside the width.
    const width = Number(/viewBox="0 0 ([\d.]+) /.exec(svg)?.[1]);
    const ends = Array.from(svg.matchAll(/<rect x="([\d.]+)"[^>]*? width="([\d.]+)"/g))
      .filter((m) => m[1] !== '.5' && m[1] !== '0.5')
      .map((m) => Number(m[1]) + Number(m[2]));
    assert.ok(ends.length >= 54, `${id}: ${ends.length} cells`);
    assert.ok(Math.max(...ends) <= width - 8, `${id}: a cell ends at ${Math.max(...ends)} of ${width}`);
  }
});

test('bodies GitHub sends with a failure are released, so their connections are not held open', async () => {
  // An endless body: only a cancel ends it. Node keeps an unread body's connection open until garbage
  // collection (measured against a local server: three failed requests left three sockets streaming).
  const endless = (first: Uint8Array) => {
    const state = { cancelled: false };
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(first);
      },
      pull(controller) {
        controller.enqueue(new Uint8Array(1024).fill(32));
      },
      cancel() {
        state.cancelled = true;
      },
    });
    return { body, state };
  };
  const text = (value: string) => new TextEncoder().encode(value);
  const cases: [string, number, Record<string, string>, Uint8Array][] = [
    ['rejected token', 401, {}, text('{"message":"Bad credentials"')],
    ['rate limit by header', 403, { 'x-ratelimit-remaining': '0' }, text('{')],
    ['rate limit', 429, { 'retry-after': '5' }, text('{')],
    ['outage', 502, {}, text('<html>')],
    ['token with repo scope', 200, { 'x-oauth-scopes': 'repo' }, text('{"data":')],
    ['not UTF-8', 200, {}, Uint8Array.of(0x7b, 0xff, 0xfe)],
  ];
  for (const [name, status, headers, first] of cases) {
    const { body, state } = endless(first);
    const fetcher = (async () => new Response(body, { status, headers })) as typeof fetch;
    await failure(githubProvider('t', fetcher).calendar!('octocat'));
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.ok(state.cancelled, `${name}: body not released`);
  }
});
