import type { ContributionDay } from './types.ts';
const DAY = 86400000;
const iso = (time: number) => new Date(time).toISOString().slice(0, 10);
export interface Streaks {
  /** Days in the streak that ends today (or yesterday, with grace), within the given days. */
  current: number;
  longest: number;
  /** First and last day (YYYY-MM-DD) of the current streak; absent when it is 0. */
  currentStart?: string;
  currentEnd?: string;
  /** First and last day of the longest streak; the most recent one when several are equally long. */
  longestStart?: string;
  longestEnd?: string;
}
export function streaks(
  days: readonly ContributionDay[],
  today = new Date().toISOString().slice(0, 10),
  allowYesterdayGrace = true,
): Streaks {
  const end = Date.parse(`${today}T00:00:00Z`),
    dates = new Map(days.map((d) => [Date.parse(`${d.date}T00:00:00Z`), d.count]));
  const positive = [...dates]
    .filter(([d, n]) => Number.isFinite(d) && d <= end && n > 0)
    .map(([d]) => d)
    .sort((a, b) => a - b);
  let longest = 0,
    longestEnd = 0,
    run = 0,
    prev = -Infinity;
  for (const d of positive) {
    run = d - prev === DAY ? run + 1 : 1;
    if (run >= longest) {
      longest = run;
      longestEnd = d;
    }
    prev = d;
  }
  let cursor = (dates.get(end) ?? 0) > 0 || !allowYesterdayGrace ? end : end - DAY,
    current = 0;
  const currentEnd = cursor;
  while ((dates.get(cursor) ?? 0) > 0) {
    current++;
    cursor -= DAY;
  }
  const result: Streaks = { current, longest };
  if (current) {
    result.currentStart = iso(cursor + DAY);
    result.currentEnd = iso(currentEnd);
  }
  if (longest) {
    result.longestStart = iso(longestEnd - (longest - 1) * DAY);
    result.longestEnd = iso(longestEnd);
  }
  return result;
}
export function contributionLevel(count: number, max: number): number {
  return count <= 0 ? 0 : Math.min(4, Math.max(1, Math.ceil((count / Math.max(1, max)) * 4)));
}
