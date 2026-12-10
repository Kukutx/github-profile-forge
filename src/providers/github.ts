import { readBoundedJson } from './bounded-json.ts';
import { memoizeValue } from '../core/cache.ts';
import type { CacheOptions } from '../core/cache.ts';
import { isUsername } from '../core/options.ts';
import type {
  DataProvider,
  ProfileData,
  CalendarData,
  OverviewData,
  ContributionDay,
  LanguageCount,
} from '../core/types.ts';
import { MAX_CALENDAR_DAYS } from '../core/types.ts';
export class GitHubError extends Error {
  readonly status: number;
  readonly retryAfter?: number;
  constructor(message: string, status = 502, retryAfter?: number) {
    super(message);
    this.status = status;
    this.retryAfter = retryAfter;
  }
}
interface Repo {
  id: string;
  stargazerCount: number;
  isFork: boolean;
  primaryLanguage: { name: string; color: string | null } | null;
}
interface RepositoryPage {
  totalCount: number;
  nodes: (Repo | null)[];
  pageInfo: { hasNextPage: boolean; endCursor: string | null };
}
interface CalendarUser {
  login: string;
  contributionsCollection: {
    totalCommitContributions?: number;
    totalPullRequestContributions?: number;
    totalIssueContributions?: number;
    totalPullRequestReviewContributions?: number;
    restrictedContributionsCount?: number;
    contributionCalendar: {
      totalContributions: number;
      weeks: {
        contributionDays: { date: string; contributionCount: number; contributionLevel?: string }[];
      }[];
    };
  };
}
const repositoryFields =
  'totalCount nodes{id stargazerCount isFork primaryLanguage{name color}} pageInfo{hasNextPage endCursor}';
// Totals by kind are scalar fields of the same collection, so they cost no extra request.
const collectionFields =
  'totalCommitContributions totalPullRequestContributions totalIssueContributions totalPullRequestReviewContributions restrictedContributionsCount contributionCalendar{totalContributions weeks{contributionDays{date contributionCount contributionLevel}}}';
const calendarQuery = `query($login:String!,$from:DateTime,$to:DateTime){user(login:$login){login contributionsCollection(from:$from,to:$to){${collectionFields}}}}`;
const rollingCalendarQuery = `query($login:String!){user(login:$login){login contributionsCollection{${collectionFields}}}}`;
const overviewQuery =
  'query($login:String!){user(login:$login){login followers{totalCount} repositories(first:100,ownerAffiliations:[OWNER],privacy:PUBLIC){' +
  repositoryFields +
  '}}}';
const pageQuery =
  'query($login:String!,$cursor:String!){user(login:$login){repositories(first:100,after:$cursor,ownerAffiliations:[OWNER],privacy:PUBLIC){' +
  repositoryFields +
  '}}}';
const levels = new Map<string, 0 | 1 | 2 | 3 | 4>([
  ['NONE', 0],
  ['FIRST_QUARTILE', 1],
  ['SECOND_QUARTILE', 2],
  ['THIRD_QUARTILE', 3],
  ['FOURTH_QUARTILE', 4],
]);
function validCount(n: unknown): n is number {
  return Number.isSafeInteger(n) && Number(n) >= 0;
}
function count(n: unknown): number {
  if (!validCount(n)) throw new GitHubError('Invalid numeric GitHub response');
  return n;
}
function validDay(s: string): boolean {
  return (
    typeof s === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(s) &&
    Number.isFinite(Date.parse(`${s}T00:00:00Z`)) &&
    new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s
  );
}
export function normalizeCalendar(user: CalendarUser, year?: number): CalendarData {
  if (!isUsername(user?.login)) throw new GitHubError('Invalid GitHub login');
  const c = user.contributionsCollection?.contributionCalendar,
    days: ContributionDay[] = [],
    seen = new Set<string>();
  if (!c || !Array.isArray(c.weeks) || c.weeks.length > 54)
    throw new GitHubError('Invalid contribution calendar');
  let computed = 0;
  for (const week of c.weeks) {
    if (!Array.isArray(week?.contributionDays) || week.contributionDays.length > 7)
      throw new GitHubError('Invalid contribution week');
    for (const d of week.contributionDays) {
      if (!d || !validDay(d.date) || seen.has(d.date) || days.length >= MAX_CALENDAR_DAYS)
        throw new GitHubError('Invalid or duplicate contribution date');
      seen.add(d.date);
      const n = count(d.contributionCount);
      const level = d.contributionLevel === undefined ? undefined : levels.get(d.contributionLevel);
      if (d.contributionLevel !== undefined && level === undefined)
        throw new GitHubError('Invalid contribution level');
      if (level !== undefined && (n === 0) !== (level === 0))
        throw new GitHubError('Contribution level does not match count');
      computed = count(computed + n);
      days.push({ date: d.date, count: n, level });
    }
  }
  days.sort((a, b) => a.date.localeCompare(b.date));
  if (days.length > MAX_CALENDAR_DAYS) throw new GitHubError('Contribution calendar exceeds annual range');
  if (
    days.length > 1 &&
    (Date.parse(days.at(-1)!.date) - Date.parse(days[0].date)) / 86400000 >= MAX_CALENDAR_DAYS
  )
    throw new GitHubError('Contribution calendar exceeds annual range');
  const total = count(c.totalContributions);
  if (computed !== total) throw new GitHubError('Contribution total does not match daily counts');
  const collection = user.contributionsCollection;
  const kinds = [
    collection.totalCommitContributions,
    collection.totalPullRequestContributions,
    collection.totalIssueContributions,
    collection.totalPullRequestReviewContributions,
    collection.restrictedContributionsCount,
  ];
  // Totals by kind are optional (older responses and test doubles omit them), but all or none.
  if (kinds.every((n) => n === undefined)) return { login: user.login, total, days, year };
  const [commits, pullRequests, issues, reviews, restricted] = kinds.map(count);
  return {
    login: user.login,
    total,
    days,
    year,
    summary: { commits, pullRequests, issues, reviews, private: restricted },
  };
}
/**
 * Seconds to wait after a rate-limit response: Retry-After when given, otherwise the time until the
 * reported reset when the quota is spent, otherwise a minute. Bounded to 1 s – 1 h.
 */
export function retryAfter(headers: Headers, now = Date.now()): number {
  const bounded = (n: number) => Math.min(3600, Math.max(1, Math.ceil(n)));
  // Retry-After is either whole seconds or an HTTP date.
  const raw = headers.get('retry-after')?.trim();
  if (raw) {
    const seconds = /^\d+$/.test(raw) ? Number(raw) : (Date.parse(raw) - now) / 1000;
    if (Number.isFinite(seconds) && seconds > 0) return bounded(seconds);
  }
  const reset = Number(headers.get('x-ratelimit-reset'));
  if (headers.get('x-ratelimit-remaining') === '0' && Number.isFinite(reset) && reset * 1000 > now)
    return bounded(reset - now / 1000);
  return 60;
}
/**
 * Release the body of a response that is not read. Node keeps the connection of an unread body open
 * until garbage collection, however long the body is; Workers close it when the request ends.
 */
function discard(response: Response) {
  void response.body?.cancel().catch(() => {});
}
async function rateLimited(response: Response): Promise<boolean> {
  if (response.headers.has('retry-after') || response.headers.get('x-ratelimit-remaining') === '0')
    return true;
  try {
    const body = (await readBoundedJson(response, 65536)) as { message?: unknown } | null;
    return /rate limit/i.test(String(body?.message ?? ''));
  } catch {
    return false;
  }
}
export function githubProvider(token: string, fetcher: typeof fetch = fetch): DataProvider {
  if (!token) throw new GitHubError('GITHUB_TOKEN is not configured', 503);
  async function query<T>(
    query: string,
    variables: Record<string, string | null>,
    deadline = Date.now() + 30000,
  ): Promise<T> {
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new GitHubError('GitHub operation deadline exceeded', 503, 60);
    let response: Response;
    try {
      response = await fetcher('https://api.github.com/graphql', {
        method: 'POST',
        // Workers refuse 'error' unless the fetch_redirect_error flag is on (default from the 2026-12-22
        // compatibility date): the request then fails before it leaves. With 'manual' a redirect comes
        // back unfollowed and fails the status check below, on Workers and on Node.
        redirect: 'manual',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          'User-Agent': 'github-profile-forge',
        },
        body: JSON.stringify({ query, variables }),
        signal: AbortSignal.timeout(Math.min(remaining, 15000)),
      });
    } catch {
      throw new GitHubError('GitHub API request failed or timed out', 503, 60);
    }
    if (!response.ok) {
      // GitHub answers rate limits with 429, or with 403 plus a rate-limit header or message; any other
      // 403 is a refusal that waiting does not fix.
      const limited = response.status === 429 || (response.status === 403 && (await rateLimited(response)));
      discard(response);
      // A rejected token does not recover on retry: say so, so the operator can replace it.
      if (response.status === 401)
        throw new GitHubError('GitHub rejected the server token; GITHUB_TOKEN needs replacing', 503, 3600);
      if (response.status === 403 && !limited)
        throw new GitHubError('GitHub refused the request (403); check GITHUB_TOKEN', 503, 3600);
      if (limited)
        throw new GitHubError('GitHub API rate limited; try again later', 503, retryAfter(response.headers));
      throw new GitHubError('GitHub API unavailable', 502);
    }
    if ((response.headers.get('x-oauth-scopes') ?? '').split(',').some((scope) => scope.trim() === 'repo')) {
      discard(response);
      throw new GitHubError('Use a token without private repository access', 503);
    }
    let json: { data?: T; errors?: { type?: string }[] };
    try {
      json = (await readBoundedJson(response, 2 * 1024 * 1024)) as typeof json;
    } catch {
      throw new GitHubError('Invalid or oversized GitHub response');
    }
    if (
      !json ||
      typeof json !== 'object' ||
      Array.isArray(json) ||
      (json.errors !== undefined && !Array.isArray(json.errors))
    )
      throw new GitHubError('Invalid GitHub response');
    if (json.errors?.length) {
      if (json.errors.every((e) => e?.type === 'NOT_FOUND'))
        throw new GitHubError('GitHub user not found', 404);
      if (json.errors.some((e) => e?.type === 'RATE_LIMITED'))
        throw new GitHubError('GitHub API rate limited', 503, retryAfter(response.headers));
      throw new GitHubError('GitHub GraphQL request failed');
    }
    if (!json.data) throw new GitHubError('Invalid GitHub response');
    return json.data;
  }
  const calendar = async (username: string, year?: number): Promise<CalendarData> => {
    if (!isUsername(username)) throw new GitHubError('Invalid GitHub username', 400);
    const now = new Date();
    if (year !== undefined && (!Number.isInteger(year) || year < 2008 || year > now.getUTCFullYear()))
      throw new GitHubError('Year must be between 2008 and the current year', 400);
    const from = year === undefined ? null : new Date(Date.UTC(year, 0, 1)).toISOString();
    const to =
      year === undefined
        ? null
        : new Date(Math.min(now.getTime(), Date.UTC(year, 11, 31, 23, 59, 59))).toISOString();
    const { user } = await query<{ user: CalendarUser | null }>(
      year === undefined ? rollingCalendarQuery : calendarQuery,
      year === undefined ? { login: username } : { login: username, from, to },
    );
    if (!user) throw new GitHubError('GitHub user not found', 404);
    return normalizeCalendar(user, year);
  };
  const overview = async (username: string): Promise<OverviewData> => {
    if (!isUsername(username)) throw new GitHubError('Invalid GitHub username', 400);
    const deadline = Date.now() + 30000;
    const { user } = await query<{
      user: { login: string; followers: { totalCount: number }; repositories: RepositoryPage } | null;
    }>(overviewQuery, { login: username }, deadline);
    if (!user) throw new GitHubError('GitHub user not found', 404);
    if (!isUsername(user.login) || !user.repositories) throw new GitHubError('Invalid repository overview');
    const total = count(user.repositories.totalCount);
    if (total > 2000) throw new GitHubError('Repository pagination limit exceeded', 422);
    let page = user.repositories,
      stars = 0,
      seenRepositories = 0;
    const repositoryIds = new Set<string>();
    const languageCounts = new Map<string, LanguageCount>(),
      cursors = new Set<string>();
    for (let i = 0; ; i++) {
      if (
        !page ||
        !Array.isArray(page.nodes) ||
        page.nodes.length > 100 ||
        typeof page.pageInfo?.hasNextPage !== 'boolean'
      )
        throw new GitHubError('Invalid repository page');
      // A repository created or removed between pages changes the count: a retry will be consistent.
      if (count(page.totalCount) !== total)
        throw new GitHubError('Public repository data changed during pagination; retry later', 503, 60);
      for (const r of page.nodes) {
        if (
          !r ||
          typeof r.id !== 'string' ||
          !r.id ||
          r.id.length > 256 ||
          repositoryIds.has(r.id) ||
          seenRepositories >= total ||
          typeof r.isFork !== 'boolean'
        )
          throw new GitHubError('Incomplete or duplicate public repository data');
        repositoryIds.add(r.id);
        seenRepositories++;
        stars = count(stars + count(r.stargazerCount));
        if (r.isFork || !r.primaryLanguage) continue;
        const { name, color } = r.primaryLanguage;
        if (
          typeof name !== 'string' ||
          !name ||
          name.length > 120 ||
          (color !== null && typeof color !== 'string')
        )
          throw new GitHubError('Invalid primary language data');
        const entry = languageCounts.get(name) ?? {
          name,
          repositories: 0,
          color: color && /^#[0-9a-f]{6}$/i.test(color) ? color : undefined,
        };
        entry.repositories++;
        languageCounts.set(name, entry);
      }
      if (!page.pageInfo.hasNextPage) break;
      const cursor = page.pageInfo.endCursor;
      if (
        i >= 19 ||
        typeof cursor !== 'string' ||
        !cursor ||
        cursor.length > 2048 ||
        cursors.has(cursor) ||
        seenRepositories >= total
      )
        throw new GitHubError('Repository pagination limit exceeded or repeated cursor', 422);
      cursors.add(cursor);
      const next = await query<{ user: { repositories: RepositoryPage } | null }>(
        pageQuery,
        { login: username, cursor },
        deadline,
      );
      if (!next.user) throw new GitHubError('GitHub user not found', 404);
      page = next.user.repositories;
    }
    if (seenRepositories !== count(user.repositories.totalCount))
      throw new GitHubError('Public repository data changed during pagination; retry later', 503, 60);
    return {
      login: user.login,
      followers: count(user.followers.totalCount),
      repositories: count(user.repositories.totalCount),
      stars,
      languages: [...languageCounts.values()].sort(
        (a, b) => b.repositories - a.repositories || a.name.localeCompare(b.name),
      ),
    };
  };
  return {
    calendar,
    overview,
    async profile(username) {
      const [a, b] = await Promise.all([calendar(username), overview(username)]);
      return { ...b, ...a };
    },
  };
}
export function memoize<T>(
  load: (key: string) => Promise<T>,
  ttl = 900000,
  max = 128,
): (key: string) => Promise<T> {
  return memoizeValue(load, { ttl, max });
}
export function cachedProvider(
  provider: DataProvider,
  ttl = 900000,
  max = 128,
  options: Pick<CacheOptions, 'coalesce' | 'maxPending'> = {},
): DataProvider {
  const config = {
    ttl,
    max,
    clone: true,
    ...options,
    busy: () => new GitHubError('GitHub request concurrency limit exceeded', 503, 5),
  };
  const profiles = memoizeValue((key) => provider.profile(key), config);
  const calendars = provider.calendar
    ? memoizeValue((key) => {
        const [login, year] = key.split(':');
        return provider.calendar!(login, year === 'rolling' ? undefined : Number(year));
      }, config)
    : undefined;
  const overviews = provider.overview ? memoizeValue((key) => provider.overview!(key), config) : undefined;
  function normalized(username: string) {
    if (!isUsername(username)) throw new GitHubError('Invalid GitHub username', 400);
    return username.toLowerCase();
  }
  const calendar = calendars
    ? async (username: string, year?: number) => calendars(`${normalized(username)}:${year ?? 'rolling'}`)
    : undefined;
  const overview = overviews ? async (username: string) => overviews(normalized(username)) : undefined;
  return {
    calendar,
    overview,
    ready(needs, username, year) {
      if (!isUsername(username)) return false;
      const login = username.toLowerCase();
      return needs.every((need) =>
        need === 'calendar'
          ? calendars
            ? calendars.has(`${login}:${year ?? 'rolling'}`)
            : year === undefined && profiles.has(login)
          : overviews
            ? overviews.has(login)
            : profiles.has(login),
      );
    },
    profile:
      calendar && overview
        ? async (username): Promise<ProfileData> => {
            const [a, b] = await Promise.all([calendar(username), overview(username)]);
            return { ...b, ...a };
          }
        : async (username) => profiles(normalized(username)),
  };
}
