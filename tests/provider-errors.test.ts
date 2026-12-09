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
