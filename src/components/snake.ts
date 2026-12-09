import type { Component } from '../core/types.ts';
import { calendarFor, calendarGrid, periodLabel, yearParameter } from '../core/calendar.ts';
import { card, escapeXml } from '../renderers/svg.ts';
import { theme } from '../themes/index.ts';
export const snake: Component = {
  id: 'snake',
  title: 'Contribution snake',
  description:
    'An animated snake traverses the actual contribution calendar in a continuous column-wise path.',
  category: 'data',
  formats: ['svg'],
  requiresProfile: true,
  dataNeeds: ['calendar'],
  parameters: {
    year: yearParameter,
    duration: { type: 'integer', label: 'Animation duration (seconds)', default: 24, min: 12, max: 60 },
    motion: { type: 'boolean', label: 'Animate', default: true },
  },
  revision: 1,
  async render(c) {
    const p = await calendarFor(c),
      t = theme(c.options.theme),
      grid = calendarGrid(p.days),
      duration = Number(c.options.params?.duration ?? 24),
      motion = c.options.params?.motion !== false,
      width = Math.max(690, 36 + grid.weeks * 12);
    const cells = grid.cells.map((d) => ({
      ...d,
      x: 18 + d.week * 12,
      y: 42 + d.weekday * 12,
      step: d.week * 7 + (d.week % 2 ? 6 - d.weekday : d.weekday),
    }));
    const steps = Math.max(1, grid.weeks * 7),
      path: string[] = [];
    for (let w = 0; w < grid.weeks; w++)
      for (let row = 0; row < 7; row++) path.push(`${23 + w * 12} ${47 + (w % 2 ? 6 - row : row) * 12}`);
    const staticCells = cells
      .map(
        (d) =>
          '<rect x="' +
          d.x +
          '" y="' +
          d.y +
          '" width="10" height="10" rx="2" fill="' +
          t.levels[d.level] +
          '"><title>' +
          escapeXml(`${d.date}: ${d.count}`) +
          '</title></rect>',
      )
      .join('');
    const animatedCells = cells
      .map((d) => {
        const at = Math.max(0.0001, Math.min(0.9999, (d.step + 0.5) / steps));
        return (
          '<rect x="' +
          d.x +
          '" y="' +
          d.y +
          '" width="10" height="10" rx="2" fill="' +
          t.levels[d.level] +
          '">' +
          (d.count > 0
            ? '<animate attributeName="fill" dur="' +
              duration +
              's" repeatCount="indefinite" calcMode="discrete" values="' +
              t.levels[d.level] +
              ';' +
              t.levels[0] +
              ';' +
              t.levels[0] +
              '" keyTimes="0;' +
              at.toFixed(5) +
              ';1"/>'
            : '') +
          '</rect>'
        );
      })
      .join('');
    const animatedSnake =
      path.length > 1
        ? Array.from(
            { length: 5 },
            (_, i) =>
              '<circle r="' +
              (i === 4 ? 5 : 3 + i * 0.4) +
              '" fill="' +
              t.snake +
              '"><animateMotion path="M' +
              path.join(' L') +
              '" dur="' +
              duration +
              's" begin="' +
              ((-i * duration) / steps).toFixed(4) +
              's" repeatCount="indefinite"/></circle>',
          ).join('')
        : '';
    const content =
      '<text x="18" y="27" font-size="15" font-weight="600">' +
      escapeXml(`${p.login} · Contribution snake · ${periodLabel(p)}`) +
      '</text>' +
      (motion && path.length > 1
        ? '<style>.pf-static{display:none}@media (prefers-reduced-motion:reduce){.pf-motion{display:none}.pf-static{display:inline}}</style><g class="pf-static">' +
          staticCells +
          '</g><g class="pf-motion">' +
          animatedCells +
          animatedSnake +
          '</g>'
        : staticCells) +
      '<text x="18" y="143" font-size="11" fill="' +
      t.muted +
      '">' +
      escapeXml(
        p.total.toLocaleString('en-US') +
          ' contributions · ' +
          (motion ? 'calendar traversal' : 'static calendar'),
      ) +
      '</text>';
    return {
      contentType: 'image/svg+xml',
      body: card(width, 156, `${p.login} contribution snake`, c.options.theme, content),
    };
  },
};
