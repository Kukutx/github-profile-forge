import type { Component, ProfileData, CalendarData, OverviewData, RenderContext } from '../core/types.ts';
import { card, escapeXml } from '../renderers/svg.ts';
import { theme } from '../themes/index.ts';
import { streaks } from '../core/statistics.ts';
import { calendarFor, calendarGrid, periodLabel, periodEnd, yearParameter } from '../core/calendar.ts';
const num = (n: number) => n.toLocaleString('en-US');
const text = (x: number, y: number, value: string, size = 14, extra = '') =>
  `<text x="${x}" y="${y}" font-size="${size}" ${extra}>${escapeXml(value)}</text>`;
const svgResult = (body: string) => ({ contentType: 'image/svg+xml', body });
function calendarCard(
  id: string,
  title: string,
  description: string,
  draw: (p: CalendarData, c: RenderContext) => string,
): Component {
  return {
    id,
    title,
    description,
    category: 'data',
    formats: ['svg'],
    requiresProfile: true,
    dataNeeds: ['calendar'],
    parameters: { year: yearParameter },
    revision: 2,
    async render(c) {
      return svgResult(draw(await calendarFor(c), c));
    },
  };
}
function overviewFor(c: RenderContext): Promise<OverviewData> {
  const provider = c.provider!;
  return provider.overview ? provider.overview(c.options.username!) : provider.profile(c.options.username!);
}
export const stats: Component = {
  id: 'stats',
  title: 'GitHub statistics',
  description: 'Contributions, public repository count, repository stars and followers.',
  category: 'data',
  formats: ['svg'],
  requiresProfile: true,
  dataNeeds: ['calendar', 'overview'],
  parameters: { year: yearParameter },
  revision: 2,
  async render(c) {
    const [overview, calendar] = await Promise.all([overviewFor(c), calendarFor(c)]);
    const p: ProfileData = { ...overview, ...calendar };
    const t = theme(c.options.theme),
      metrics = [
        [`Contributions (${periodLabel(p)})`, p.total],
        ['Public repositories', p.repositories],
        ['Stars on public repositories', p.stars],
        ['Followers', p.followers],
      ] as const;
    return svgResult(
      card(
        420,
        212,
        `${p.login} GitHub statistics`,
        c.options.theme,
        text(20, 32, `${p.login} · GitHub statistics`, 17, 'font-weight="600"') +
          metrics
            .map(
              ([label, n], i) =>
                text(20, 66 + 36 * i, label, 13, `fill="${t.muted}"`) +
                text(400, 66 + 36 * i, num(n), 19, 'text-anchor="end" font-weight="600"'),
            )
            .join(''),
      ),
    );
  },
};
export const streak = calendarCard(
  'streak',
  'Contribution streak',
  'Current and longest streak within the selected calendar.',
  (p, c) => {
    const t = theme(c.options.theme),
      historical = p.year !== undefined && p.year < new Date().getUTCFullYear(),
      s = streaks(p.days, periodEnd(p), !historical);
    const values = [
      ['Contributions', p.total],
      [historical ? 'End-of-year streak' : 'Current streak', s.current],
      ['Longest streak', s.longest],
    ] as const;
    return card(
      510,
      140,
      `${p.login} contribution streak`,
      c.options.theme,
      text(18, 25, `${p.login} · Contribution streak · ${periodLabel(p)}`, 14, `fill="${t.muted}"`) +
        values
          .map(([label, n], i) => {
            const x = 85 + 170 * i;
            return (
              (i ? `<path d="M${x - 85} 41v75" stroke="${t.border}"/>` : '') +
              text(
                x,
                77,
                num(n),
                27,
                `text-anchor="middle" font-weight="700" fill="${i === 1 ? t.accent : t.fg}"`,
              ) +
              text(x, 104, label, 12, 'text-anchor="middle"')
            );
          })
          .join(''),
    );
  },
);
export const heatmap = calendarCard(
  'heatmap',
  'Contribution calendar',
  'Daily GitHub contribution levels using the source calendar quartiles.',
  (p, c) => {
    const t = theme(c.options.theme),
      grid = calendarGrid(p.days),
      width = Math.max(690, 36 + grid.weeks * 12);
    const cells = grid.cells
      .map(
        (d) =>
          '<rect x="' +
          (18 + d.week * 12) +
          '" y="' +
          (44 + d.weekday * 12) +
          '" width="10" height="10" rx="2" fill="' +
          t.levels[d.level] +
          '"><title>' +
          escapeXml(`${d.date}: ${d.count}`) +
          '</title></rect>',
      )
      .join('');
    return card(
      width,
      156,
      `${p.login} contribution calendar`,
      c.options.theme,
      text(
        18,
        27,
        `${p.login} · ${num(p.total)} contributions · ${periodLabel(p)}`,
        15,
        'font-weight="600"',
      ) +
        (cells || text(18, 84, 'No contribution days available', 13, `fill="${t.muted}"`)) +
        text(18, 143, 'Less', 10, `fill="${t.muted}"`) +
        t.levels
          .map(
            (color, i) => `<rect x="${47 + i * 12}" y="134" width="10" height="10" rx="2" fill="${color}"/>`,
          )
          .join('') +
        text(111, 143, 'More', 10, `fill="${t.muted}"`),
    );
  },
);
export const activity = calendarCard(
  'activity',
  'Weekly contribution activity',
  'Weekly totals, including zero-contribution weeks.',
  (p, c) => {
    const t = theme(c.options.theme),
      grid = calendarGrid(p.days),
      max = Math.max(1, ...grid.totals),
      width = Math.max(690, 36 + grid.weeks * 12);
    const bars = grid.totals
      .map(
        (n, i) =>
          '<rect x="' +
          (18 + i * 12) +
          '" y="' +
          (120 - (n / max) * 76) +
          '" width="9" height="' +
          (n / max) * 76 +
          '" rx="1" fill="' +
          t.accent +
          '"><title>' +
          num(n) +
          ' contributions</title></rect>',
      )
      .join('');
    return card(
      width,
      152,
      `${p.login} weekly contribution activity`,
      c.options.theme,
      text(18, 26, `${p.login} · Weekly activity`, 15, 'font-weight="600"') +
        '<path d="M18 120H' +
        (width - 18) +
        '" stroke="' +
        t.border +
        '"/>' +
        (bars || text(18, 84, 'No contribution days available', 13, `fill="${t.muted}"`)) +
        text(18, 140, periodLabel(p), 11, `fill="${t.muted}"`),
    );
  },
);
export const languages: Component = {
  id: 'languages',
  title: 'Primary languages',
  description:
    'Repository-count distribution by primary language; excludes forks and unclassified repositories.',
  category: 'data',
  formats: ['svg'],
  requiresProfile: true,
  dataNeeds: ['overview'],
  parameters: { limit: { type: 'integer', label: 'Maximum languages', default: 6, min: 3, max: 10 } },
  revision: 1,
  async render(c) {
    const p = await overviewFor(c),
      t = theme(c.options.theme),
      all = p.languages;
    if (!all) throw new Error('Provider does not support language data');
    const total = all.reduce((n, l) => n + l.repositories, 0),
      limit = Number(c.options.params?.limit ?? 6);
    const rows = all.slice(0, limit).map((x) => ({ ...x })),
      rest = all.slice(limit).reduce((n, l) => n + l.repositories, 0);
    if (rest) rows.push({ name: 'Other', repositories: rest, color: t.muted });
    const color = (x: { color?: string }) =>
      x.color && /^#[0-9a-f]{6}$/i.test(x.color) ? x.color : t.accent;
    let x = 20;
    const segments = total
      ? rows
          .map((l) => {
            const w = (l.repositories / total) * 380,
              start = x;
            x += w;
            return `<rect x="${start}" y="48" width="${w}" height="12" fill="${color(l)}"/>`;
          })
          .join('')
      : '';
    const body =
      text(20, 28, `${p.login} · Primary languages`, 17, 'font-weight="600"') +
      segments +
      (rows.length
        ? rows
            .map(
              (l, i) =>
                '<circle cx="25" cy="' +
                (80 + i * 24) +
                '" r="5" fill="' +
                color(l) +
                '"/>' +
                text(38, 84 + i * 24, l.name.slice(0, 36), 12) +
                text(
                  400,
                  84 + i * 24,
                  `${((100 * l.repositories) / total).toFixed(1)}% · ${num(l.repositories)}`,
                  12,
                  'text-anchor="end"',
                ),
            )
            .join('')
        : text(20, 80, 'No classified non-fork public repositories', 13, `fill="${t.muted}"`)) +
      text(
        20,
        Math.max(108, 96 + rows.length * 24),
        `By repository count · ${num(total)} classified repositories`,
        10,
        `fill="${t.muted}"`,
      );
    return svgResult(
      card(420, Math.max(124, 112 + rows.length * 24), `${p.login} primary languages`, c.options.theme, body),
    );
  },
};
