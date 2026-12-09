import type { CalendarData, ContributionDay, RenderContext, RenderOptions, ParameterSpec } from './types.ts';
import { MAX_CALENDAR_DAYS } from './types.ts';
import { InputError } from './options.ts';
import { contributionLevel } from './statistics.ts';
export const yearParameter = {
  type: 'string',
  label: 'Calendar year (rolling or YYYY)',
  default: 'rolling',
  maxLength: 7,
  pattern: '^(rolling|20[0-9]{2})$',
} as const satisfies ParameterSpec;
export function requestedYear(context: { options: Pick<RenderOptions, 'params'> }): number | undefined {
  const raw = context.options.params?.year ?? 'rolling';
  if (raw === 'rolling') return undefined;
  const year = Number(raw);
  if (!Number.isInteger(year) || year < 2008 || year > new Date().getUTCFullYear())
    throw new InputError('Year must be between 2008 and the current year');
  return year;
}
export async function calendarFor(c: RenderContext): Promise<CalendarData> {
  const year = requestedYear(c),
    provider = c.provider!,
    username = c.options.username!;
  if (provider.calendar) return provider.calendar(username, year);
  if (year !== undefined) throw new InputError('Selected provider does not support historical years');
  return provider.profile(username);
}
/** The calendar period: the year, or the rolling period in the given words (English by default). */
export function periodLabel(p: CalendarData, pastYear = 'past year') {
  return p.year === undefined ? pastYear : String(p.year);
}
export function periodEnd(p: CalendarData) {
  const today = new Date().toISOString().slice(0, 10);
  return p.year !== undefined && p.year < new Date().getUTCFullYear() ? `${p.year}-12-31` : today;
}
const DAY = 86400000;
export interface CalendarCell {
  date: string;
  count: number;
  level: number;
  week: number;
  weekday: number;
}
export function calendarGrid(days: readonly ContributionDay[]): {
  cells: CalendarCell[];
  weeks: number;
  totals: number[];
  /** The first displayed day (YYYY-MM-DD) of each week column: its Sunday, or the period's first day. */
  weekStarts: string[];
} {
  if (!days.length) return { cells: [], weeks: 0, totals: [], weekStarts: [] };
  const sorted = [...days].sort((a, b) => a.date.localeCompare(b.date)),
    first = Date.parse(`${sorted[0].date}T00:00:00Z`),
    last = Date.parse(`${sorted.at(-1)!.date}T00:00:00Z`);
  if (!Number.isFinite(first) || !Number.isFinite(last) || last - first >= MAX_CALENDAR_DAYS * DAY)
    throw new Error('Invalid calendar range');
  const start = first - new Date(first).getUTCDay() * DAY,
    max = Math.max(1, ...sorted.map((d) => d.count));
  const weeks = Math.floor((last - start) / (7 * DAY)) + 1,
    totals = Array<number>(weeks).fill(0),
    cells: CalendarCell[] = [];
  for (const d of sorted) {
    const i = Math.round((Date.parse(`${d.date}T00:00:00Z`) - start) / DAY),
      week = Math.floor(i / 7),
      weekday = i % 7;
    totals[week] += d.count;
    cells.push({
      date: d.date,
      count: d.count,
      level: d.level ?? contributionLevel(d.count, max),
      week,
      weekday,
    });
  }
  const weekStarts = totals.map((_, w) =>
    new Date(Math.max(first, start + w * 7 * DAY)).toISOString().slice(0, 10),
  );
  return { cells, weeks, totals, weekStarts };
}
/**
 * Columns that start a new month, for month labels: the first column showing the month. When two labels
 * would sit within `gap` columns, the earlier (partial) month is dropped, as GitHub does.
 */
export function monthColumns(weekStarts: readonly string[], gap = 3): { week: number; date: string }[] {
  const out: { week: number; date: string }[] = [];
  let previous = '';
  weekStarts.forEach((date, week) => {
    const month = date.slice(0, 7);
    if (month === previous) return;
    previous = month;
    if (out.length && week - out[out.length - 1].week < gap) out.pop();
    out.push({ week, date });
  });
  return out;
}
