import type { CalendarData, Component, OverviewData, RenderContext, ParameterSpec } from '../core/types.ts';
import { InputError } from '../core/options.ts';
import { DataError } from '../core/data.ts';
import { escapeXml, textWidth } from '../renderers/svg.ts';
import { streaks } from '../core/statistics.ts';
import {
  calendarFor,
  requestedYear,
  calendarGrid,
  monthColumns,
  periodLabel,
  periodEnd,
  yearParameter,
} from '../core/calendar.ts';
import { cardKit, cardParameters } from './kit.ts';
import type { CardKit } from './kit.ts';

const svgResult = (body: string) => ({ contentType: 'image/svg+xml', body });
const labelsParameter = {
  type: 'boolean',
  label: 'Month and weekday labels',
  default: true,
  group: 'content',
} as const satisfies ParameterSpec;

function overviewFor(c: RenderContext): Promise<OverviewData> {
  const provider = c.provider!;
  return provider.overview ? provider.overview(c.options.username!) : provider.profile(c.options.username!);
}
function historical(p: CalendarData) {
  return p.year !== undefined && p.year < new Date().getUTCFullYear();
}
/** "Mar 3 – Apr 9", with years when the range crosses one, or a single day. */
function range(k: CardKit, start: string | undefined, end: string | undefined): string {
  if (!start || !end) return '';
  const years = start.slice(0, 4) !== end.slice(0, 4);
  return start === end ? k.date(start, years) : `${k.date(start, years)} – ${k.date(end, years)}`;
}

// --- Statistics -------------------------------------------------------------------------------------

type StatRow =
  | 'contributions'
  | 'commits'
  | 'pull_requests'
  | 'issues'
  | 'reviews'
  | 'private'
  | 'repositories'
  | 'stars'
  | 'followers';
const statRows: readonly StatRow[] = [
  'contributions',
  'commits',
  'pull_requests',
  'issues',
  'reviews',
  'private',
  'repositories',
  'stars',
  'followers',
];
const calendarRows = new Set<StatRow>([
  'contributions',
  'commits',
  'pull_requests',
  'issues',
  'reviews',
  'private',
]);

export const stats: Component = {
  id: 'stats',
  title: 'GitHub statistics',
  description: 'Contributions by kind, public repositories, stars and followers; choose the rows to show.',
  category: 'data',
  formats: ['svg'],
  requiresProfile: true,
  dataNeeds: ['calendar', 'overview'],
  parameters: {
    year: yearParameter,
    show: {
      type: 'set',
      label: 'Rows',
      default: 'contributions,repositories,stars,followers',
      values: statRows,
      group: 'content',
    },
    ...cardParameters({ colors: ['bg', 'fg', 'muted', 'border'] }),
  },
  revision: 3,
  async render(c) {
    const k = cardKit(c);
    const rows = String(c.options.params?.show ?? '')
      .split(',')
      .filter(Boolean) as StatRow[];
    if (!rows.length) throw new InputError('show needs at least one row');
    requestedYear(c); // An impossible year fails before any request, whichever rows are shown.
    // Load only the data the chosen rows need.
    const [calendar, overview] = await Promise.all([
      rows.some((r) => calendarRows.has(r)) ? calendarFor(c) : undefined,
      rows.some((r) => !calendarRows.has(r)) ? overviewFor(c) : undefined,
    ]);
    const login = calendar?.login ?? overview!.login;
    const summary = calendar?.summary;
    const value = (row: StatRow): [string, number | undefined] => {
      switch (row) {
        case 'contributions':
          return [k.m.contributionsIn(periodLabel(calendar!, k.m.pastYear)), calendar!.total];
        case 'commits':
          return [k.m.commits, summary?.commits];
        case 'pull_requests':
          return [k.m.pullRequests, summary?.pullRequests];
        case 'issues':
          return [k.m.issues, summary?.issues];
        case 'reviews':
          return [k.m.reviews, summary?.reviews];
        case 'private':
          return [k.m.privateContributions, summary?.private];
        case 'repositories':
          return [k.m.repositories, overview!.repositories];
        case 'stars':
          return [k.m.stars, overview!.stars];
        case 'followers':
          return [k.m.followers, overview!.followers];
      }
    };
    const heading = k.heading(`${login} · ${k.m.statsTitle}`);
    const first = heading === undefined ? 34 : 66;
    const height = first + 36 * (rows.length - 1) + 38;
    let body = heading === undefined ? '' : k.fitted(20, 32, heading, 17, 380, 'font-weight="600"');
    rows.forEach((row, i) => {
      const [label, n] = value(row);
      const shown = n === undefined ? '—' : k.number(n);
      const y = first + 36 * i;
      body +=
        k.fitted(20, y, label, 13, 380 - textWidth(shown, 19) - 16, `fill="${k.palette.muted}"`) +
        k.text(400, y, shown, 19, 'text-anchor="end" font-weight="600"');
    });
    return svgResult(k.card(420, height, `${login} ${k.m.statsAria}`, body));
  },
};

// --- Streak -----------------------------------------------------------------------------------------

export const streak: Component = {
  id: 'streak',
  title: 'Contribution streak',
  description: 'Total, current and longest streak within the selected calendar, with their dates.',
  category: 'data',
  formats: ['svg'],
  requiresProfile: true,
  dataNeeds: ['calendar'],
  parameters: {
    year: yearParameter,
    dates: { type: 'boolean', label: 'Show dates', default: true, group: 'content' },
    ...cardParameters({ colors: ['bg', 'fg', 'muted', 'border', 'accent'] }),
  },
  revision: 3,
  async render(c) {
    const p = await calendarFor(c);
    const k = cardKit(c);
    const past = historical(p);
    const s = streaks(p.days, periodEnd(p), !past);
    const period = periodLabel(p, k.m.pastYear);
    const heading = k.heading(`${p.login} · ${k.m.streakTitle} · ${period}`);
    const shift = heading === undefined ? -18 : 0;
    const dates = c.options.params?.dates !== false;
    const columns = [
      [k.m.totalContributions, p.total, range(k, p.days[0]?.date, p.days.at(-1)?.date)],
      [past ? k.m.endOfYearStreak : k.m.currentStreak, s.current, range(k, s.currentStart, s.currentEnd)],
      [k.m.longestStreak, s.longest, range(k, s.longestStart, s.longestEnd)],
    ] as const;
    let body = heading === undefined ? '' : k.fitted(18, 25, heading, 14, 474, `fill="${k.palette.muted}"`);
    columns.forEach(([label, n, when], i) => {
      const x = 85 + 170 * i;
      if (i) body += `<path d="M${x - 85} ${41 + shift}v75" stroke="${k.palette.border}"/>`;
      body +=
        k.text(
          x,
          77 + shift,
          k.number(n),
          27,
          `text-anchor="middle" font-weight="700" fill="${i === 1 ? k.palette.accent : k.palette.fg}"`,
        ) + k.fitted(x, 104 + shift, label, 12, 156, 'text-anchor="middle"');
      if (dates && when)
        body += k.fitted(x, 121 + shift, when, 10, 156, `text-anchor="middle" fill="${k.palette.muted}"`);
    });
    return svgResult(k.card(510, 140 + shift, `${p.login} ${k.m.streakAria}`, body));
  },
};

// --- Calendar heatmap -------------------------------------------------------------------------------

export const heatmap: Component = {
  id: 'heatmap',
  title: 'Contribution calendar',
  description: 'Daily contribution levels as GitHub reports them, with month and weekday labels.',
  category: 'data',
  formats: ['svg'],
  requiresProfile: true,
  dataNeeds: ['calendar'],
  parameters: {
    year: yearParameter,
    labels: labelsParameter,
    ...cardParameters({ colors: ['bg', 'fg', 'muted', 'border'], levels: true }),
  },
  revision: 3,
  async render(c) {
    const p = await calendarFor(c);
    const k = cardKit(c);
    const grid = calendarGrid(p.days);
    const labels = c.options.params?.labels !== false;
    const left = 18 + (labels ? 30 : 0);
    const heading = k.heading(
      `${p.login} · ${k.m.contributions(p.total, k.number(p.total))} · ${periodLabel(p, k.m.pastYear)}`,
    );
    const top = (heading === undefined ? 18 : 44) + (labels ? 14 : 0);
    const width = Math.max(690 + (labels ? 12 : 0), left + 18 + grid.weeks * 12);
    const muted = `fill="${k.palette.muted}"`;
    let body = heading === undefined ? '' : k.fitted(18, 27, heading, 15, width - 36, 'font-weight="600"');
    if (labels && grid.weeks) {
      for (const { week, date } of monthColumns(grid.weekStarts))
        body += k.text(left + week * 12, top - 5, k.month(date), 10, muted);
      for (const row of [1, 3, 5]) body += k.fitted(18, top + row * 12 + 9, k.weekday(row), 9, 26, muted);
    }
    body +=
      grid.cells
        .map(
          (d) =>
            `<rect x="${left + d.week * 12}" y="${top + d.weekday * 12}" width="10" height="10" rx="2" fill="${k.palette.levels[d.level]}"><title>${escapeXml(`${d.date}: ${d.count}`)}</title></rect>`,
        )
        .join('') || k.text(18, top + 40, k.m.noDays, 13, muted);
    // Legend: "Less ■■■■■ More", placed after the localized word.
    const legend = top + 99;
    const boxes = Math.round(18 + textWidth(k.m.less, 10) + 6);
    body +=
      k.text(18, legend, k.m.less, 10, muted) +
      k.palette.levels
        .map(
          (color, i) =>
            `<rect x="${boxes + i * 12}" y="${legend - 9}" width="10" height="10" rx="2" fill="${color}"/>`,
        )
        .join('') +
      k.text(boxes + 64, legend, k.m.more, 10, muted);
    return svgResult(k.card(width, legend + 13, `${p.login} ${k.m.calendarAria}`, body));
  },
};

// --- Weekly activity --------------------------------------------------------------------------------

export const activity: Component = {
  id: 'activity',
  title: 'Weekly contribution activity',
  description: 'Weekly totals, including zero-contribution weeks, with month labels.',
  category: 'data',
  formats: ['svg'],
  requiresProfile: true,
  dataNeeds: ['calendar'],
  parameters: {
    year: yearParameter,
    labels: { ...labelsParameter, label: 'Month labels' },
    ...cardParameters({ colors: ['bg', 'fg', 'muted', 'border', 'accent'] }),
  },
  revision: 3,
  async render(c) {
    const p = await calendarFor(c);
    const k = cardKit(c);
    const grid = calendarGrid(p.days);
    const max = Math.max(1, ...grid.totals);
    const width = Math.max(690, 36 + grid.weeks * 12);
    const heading = k.heading(`${p.login} · ${k.m.activityTitle} · ${periodLabel(p, k.m.pastYear)}`);
    const shift = heading === undefined ? -18 : 0;
    const base = 120 + shift;
    const labels = c.options.params?.labels !== false;
    const bars = grid.totals
      .map((n, i) => {
        const h = (n / max) * 76;
        return `<rect x="${18 + i * 12}" y="${base - h}" width="9" height="${h}" rx="1" fill="${k.palette.accent}"><title>${escapeXml(k.m.contributions(n, k.number(n)))}</title></rect>`;
      })
      .join('');
    let body = heading === undefined ? '' : k.fitted(18, 26, heading, 15, width - 36, 'font-weight="600"');
    body += `<path d="M18 ${base}H${width - 18}" stroke="${k.palette.border}"/>`;
    body += bars || k.text(18, base - 36, k.m.noDays, 13, `fill="${k.palette.muted}"`);
    if (labels)
      for (const { week, date } of monthColumns(grid.weekStarts))
        body += k.text(18 + week * 12, base + 16, k.month(date), 10, `fill="${k.palette.muted}"`);
    return svgResult(k.card(width, 152 + shift + (labels ? 0 : -12), `${p.login} ${k.m.activityAria}`, body));
  },
};

// --- Languages --------------------------------------------------------------------------------------

/** Percentages with one decimal that add up to exactly 100 (largest remainder). */
export function percentages(values: readonly number[]): number[] {
  const total = values.reduce((a, b) => a + b, 0);
  if (!total) return values.map(() => 0);
  const raw = values.map((v) => (v / total) * 1000);
  const floors = raw.map(Math.floor);
  let rest = 1000 - floors.reduce((a, b) => a + b, 0);
  const order = raw.map((v, i) => [v - floors[i], i] as const).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (const [, i] of order) {
    if (rest <= 0) break;
    floors[i]++;
    rest--;
  }
  return floors.map((n) => n / 10);
}

export const languages: Component = {
  id: 'languages',
  title: 'Primary languages',
  description:
    'Repository-count distribution by primary language; excludes forks and unclassified repositories.',
  category: 'data',
  formats: ['svg'],
  requiresProfile: true,
  dataNeeds: ['overview'],
  parameters: {
    limit: { type: 'integer', label: 'Maximum languages', default: 6, min: 3, max: 10, group: 'content' },
    exclude: {
      type: 'string',
      label: 'Languages to leave out (comma-separated)',
      default: '',
      maxLength: 200,
      group: 'content',
    },
    layout: { type: 'enum', label: 'Layout', default: 'list', values: ['list', 'compact'], group: 'content' },
    ...cardParameters({ colors: ['bg', 'fg', 'muted', 'border', 'accent'] }),
  },
  revision: 2,
  async render(c) {
    const p = await overviewFor(c);
    const k = cardKit(c);
    if (!p.languages) throw new DataError('Provider does not supply language data', 422);
    const excluded = new Set(
      String(c.options.params?.exclude ?? '')
        .split(',')
        .map((name) => name.trim().toLowerCase())
        .filter(Boolean),
    );
    const all = p.languages.filter((l) => !excluded.has(l.name.toLowerCase()));
    const total = all.reduce((n, l) => n + l.repositories, 0);
    const limit = Number(c.options.params?.limit ?? 6);
    const rows: { name: string; repositories: number; color?: string }[] = all
      .slice(0, limit)
      .map((x) => ({ ...x }));
    const rest = all.slice(limit).reduce((n, l) => n + l.repositories, 0);
    if (rest) rows.push({ name: k.m.other, repositories: rest, color: k.palette.muted });
    const color = (x: { color?: string }) =>
      x.color && /^#[0-9a-f]{6}$/i.test(x.color) ? x.color : k.palette.accent;
    const shares = percentages(rows.map((r) => r.repositories));
    const compact = c.options.params?.layout === 'compact';
    const heading = k.heading(`${p.login} · ${k.m.languagesTitle}`);
    const shift = heading === undefined ? -20 : 0;
    let x = 20;
    const segments = total
      ? rows
          .map((l) => {
            const w = (l.repositories / total) * 380,
              start = x;
            x += w;
            return `<rect x="${start}" y="${48 + shift}" width="${w}" height="12" fill="${color(l)}"/>`;
          })
          .join('')
      : '';
    const rowHeight = compact ? 22 : 24;
    const perColumn = compact ? Math.ceil(rows.length / 2) : rows.length;
    const legend = rows
      .map((l, i) => {
        const column = compact ? Math.floor(i / perColumn) : 0;
        const y = 84 + shift + (i % perColumn) * rowHeight;
        const left = 25 + column * 195;
        const right = compact ? 190 + column * 210 : 400;
        const share = compact
          ? `${shares[i].toFixed(1)}%`
          : `${shares[i].toFixed(1)}% · ${k.number(l.repositories)}`;
        return (
          `<circle cx="${left}" cy="${y - 4}" r="5" fill="${color(l)}"/>` +
          k.fitted(left + 13, y, l.name, 12, right - left - 13 - textWidth(share, 12) - 10) +
          k.text(right, y, share, 12, 'text-anchor="end"')
        );
      })
      .join('');
    const footerY = Math.max(108, 96 + perColumn * rowHeight) + shift;
    const body =
      (heading === undefined ? '' : k.fitted(20, 28, heading, 17, 380, 'font-weight="600"')) +
      segments +
      (rows.length ? legend : k.text(20, 80 + shift, k.m.noLanguages, 13, `fill="${k.palette.muted}"`)) +
      k.fitted(20, footerY, k.m.languagesFooter(k.number(total)), 10, 380, `fill="${k.palette.muted}"`);
    return svgResult(
      k.card(
        420,
        Math.max(124, 112 + perColumn * rowHeight) + shift,
        `${p.login} ${k.m.languagesAria}`,
        body,
      ),
    );
  },
};
