import type { CalendarData, ContributionDay, RenderContext, ParameterSpec } from './types.ts';
import { InputError } from './options.ts';
import { contributionLevel } from './statistics.ts';
export const yearParameter = {
  type: 'string',
  label: 'Calendar year (rolling or YYYY)',
  default: 'rolling',
  maxLength: 7,
  pattern: '^(rolling|20[0-9]{2})$',
} as const satisfies ParameterSpec;
export function requestedYear(context: RenderContext): number | undefined {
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
export function periodLabel(p: CalendarData) {
  return p.year === undefined ? 'past year' : String(p.year);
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
} {
  if (!days.length) return { cells: [], weeks: 0, totals: [] };
  const sorted = [...days].sort((a, b) => a.date.localeCompare(b.date)),
    first = Date.parse(`${sorted[0].date}T00:00:00Z`),
    last = Date.parse(`${sorted.at(-1)!.date}T00:00:00Z`);
  if (!Number.isFinite(first) || !Number.isFinite(last) || last - first > 367 * DAY)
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
  return { cells, weeks, totals };
}
