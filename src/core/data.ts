import { isUsername } from './options.ts';
import type {
  CalendarData,
  OverviewData,
  ProfileData,
  DataProvider,
  DataSource,
  ContributionDay,
  LanguageCount,
} from './types.ts';
import { MAX_CALENDAR_DAYS } from './types.ts';
export class DataError extends Error {
  readonly status: number;
  constructor(message: string, status = 502) {
    super(message);
    this.status = status;
  }
}
function bad(message: string): never {
  throw new DataError(message);
}
function nonnegative(value: unknown): value is number {
  return Number.isSafeInteger(value) && Number(value) >= 0;
}
function date(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(`${value}T00:00:00Z`)) &&
    new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value
  );
}
function login(value: unknown, expected: string): string {
  if (!isUsername(value) || value.toLowerCase() !== expected.toLowerCase())
    return bad('Provider returned an unexpected profile identity');
  return value;
}
export function validateCalendar(raw: CalendarData, username: string, year?: number): CalendarData {
  if (!raw || !Array.isArray(raw.days) || raw.days.length > MAX_CALENDAR_DAYS || !nonnegative(raw.total))
    return bad('Invalid provider calendar');
  const name = login(raw.login, username);
  if (raw.year !== year) return bad('Provider returned an unexpected calendar period');
  let total = 0;
  const seen = new Set<string>(),
    days: ContributionDay[] = [];
  for (const d of raw.days) {
    if (
      !d ||
      !date(d.date) ||
      seen.has(d.date) ||
      !nonnegative(d.count) ||
      (year !== undefined && !d.date.startsWith(`${String(year)}-`))
    )
      return bad('Invalid provider contribution day');
    if (
      d.level !== undefined &&
      (!Number.isInteger(d.level) || d.level < 0 || d.level > 4 || (d.count === 0) !== (d.level === 0))
    )
      return bad('Invalid provider contribution level');
    seen.add(d.date);
    total += d.count;
    days.push({ date: d.date, count: d.count, level: d.level });
  }
  days.sort((a, b) => a.date.localeCompare(b.date));
  if (
    !nonnegative(total) ||
    total !== raw.total ||
    (days.length > 1 &&
      Date.parse(days.at(-1)!.date) - Date.parse(days[0].date) >= MAX_CALENDAR_DAYS * 86400000)
  )
    return bad('Invalid provider contribution total or range');
  if (raw.summary === undefined) return { login: name, total, days, year };
  const s = raw.summary;
  if (
    !s ||
    typeof s !== 'object' ||
    ![s.commits, s.pullRequests, s.issues, s.reviews, s.private].every(nonnegative)
  )
    return bad('Invalid provider contribution summary');
  const summary = {
    commits: s.commits,
    pullRequests: s.pullRequests,
    issues: s.issues,
    reviews: s.reviews,
    private: s.private,
  };
  return { login: name, total, days, year, summary };
}
export function validateOverview(raw: OverviewData, username: string): OverviewData {
  if (!raw || !nonnegative(raw.followers) || !nonnegative(raw.repositories) || !nonnegative(raw.stars))
    return bad('Invalid provider overview');
  const name = login(raw.login, username);
  let languages: LanguageCount[] | undefined;
  if (raw.languages !== undefined) {
    if (!Array.isArray(raw.languages) || raw.languages.length > 2000)
      return bad('Invalid provider language data');
    const seen = new Set<string>();
    let sum = 0;
    languages = [];
    for (const l of raw.languages) {
      if (
        !l ||
        typeof l.name !== 'string' ||
        !l.name.trim() ||
        l.name.length > 120 ||
        seen.has(l.name) ||
        !nonnegative(l.repositories) ||
        l.repositories === 0 ||
        (l.color !== undefined && (typeof l.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(l.color)))
      )
        return bad('Invalid provider language entry');
      seen.add(l.name);
      sum += l.repositories;
      languages.push({ name: l.name, repositories: l.repositories, color: l.color });
    }
    if (!nonnegative(sum) || sum > raw.repositories) return bad('Invalid provider language totals');
    languages.sort((a, b) => b.repositories - a.repositories || a.name.localeCompare(b.name));
  }
  return {
    login: name,
    followers: raw.followers,
    repositories: raw.repositories,
    stars: raw.stars,
    languages,
  };
}
/** A new adapter per render; promise coalescing never crosses requests. */
export function renderProvider(source: DataSource, username: string): DataProvider {
  if (!isUsername(username)) throw new DataError('Invalid username', 400);
  const entries = new Map<string, Promise<unknown>>();
  function check(name: string) {
    if (typeof name !== 'string' || name.toLowerCase() !== username.toLowerCase())
      throw new DataError('Provider request does not match render username', 400);
  }
  function once<T>(key: string, load: () => Promise<T>): Promise<T> {
    const existing = entries.get(key);
    if (existing) return existing as Promise<T>;
    if (entries.size >= 32) throw new DataError('Per-render data request limit exceeded', 422);
    const task = Promise.resolve().then(load);
    entries.set(key, task);
    return task;
  }
  const combined = () =>
    once('profile', async () => {
      if (!source.profile) throw new DataError('Provider does not implement profile data', 422);
      return source.profile(username);
    });
  const calendar = async (name: string, year?: number): Promise<CalendarData> => {
    check(name);
    if (year !== undefined && (!Number.isInteger(year) || year < 2008 || year > new Date().getUTCFullYear()))
      throw new DataError('Invalid calendar year', 400);
    return structuredClone(
      await once(`calendar:${String(year)}`, async () => {
        if (!source.calendar && year !== undefined)
          throw new DataError('Provider does not support historical calendar data', 422);
        const raw = source.calendar ? await source.calendar(username, year) : await combined();
        return validateCalendar(raw, username, year);
      }),
    );
  };
  const overview = async (name: string): Promise<OverviewData> => {
    check(name);
    return structuredClone(
      await once('overview', async () =>
        validateOverview(source.overview ? await source.overview(username) : await combined(), username),
      ),
    );
  };
  return {
    calendar,
    overview,
    async profile(name): Promise<ProfileData> {
      check(name);
      const [a, b] = await Promise.all([calendar(name), overview(name)]);
      return { ...b, ...a };
    },
  };
}
