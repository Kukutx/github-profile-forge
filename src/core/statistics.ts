import type { ContributionDay } from './types.ts';
const DAY = 86400000;
export function streaks(
  days: readonly ContributionDay[],
  today = new Date().toISOString().slice(0, 10),
  allowYesterdayGrace = true,
) {
  const end = Date.parse(`${today}T00:00:00Z`),
    dates = new Map(days.map((d) => [Date.parse(`${d.date}T00:00:00Z`), d.count]));
  const positive = [...dates]
    .filter(([d, n]) => Number.isFinite(d) && d <= end && n > 0)
    .map(([d]) => d)
    .sort((a, b) => a - b);
  let longest = 0,
    run = 0,
    prev = -Infinity;
  for (const d of positive) {
    run = d - prev === DAY ? run + 1 : 1;
    longest = Math.max(longest, run);
    prev = d;
  }
  let cursor = (dates.get(end) ?? 0) > 0 || !allowYesterdayGrace ? end : end - DAY,
    current = 0;
  while ((dates.get(cursor) ?? 0) > 0) {
    current++;
    cursor -= DAY;
  }
  return { current, longest };
}
export function contributionLevel(count: number, max: number): number {
  return count <= 0 ? 0 : Math.min(4, Math.max(1, Math.ceil((count / Math.max(1, max)) * 4)));
}
