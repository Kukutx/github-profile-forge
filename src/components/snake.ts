import type { Component } from '../core/types.ts';
import { calendarFor, calendarGrid, periodLabel, yearParameter } from '../core/calendar.ts';
import { escapeXml } from '../renderers/svg.ts';
import { cardKit, cardParameters } from './kit.ts';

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
    duration: {
      type: 'integer',
      label: 'Animation duration (seconds)',
      default: 24,
      min: 12,
      max: 60,
      group: 'content',
    },
    motion: { type: 'boolean', label: 'Animate', default: true, group: 'content' },
    ...cardParameters({ colors: ['bg', 'fg', 'muted', 'border', 'snake'], levels: true }),
  },
  revision: 2,
  async render(c) {
    const p = await calendarFor(c);
    const k = cardKit(c);
    const levels = k.palette.levels;
    const grid = calendarGrid(p.days),
      duration = Number(c.options.params?.duration ?? 24),
      motion = c.options.params?.motion !== false,
      width = Math.max(690, 36 + grid.weeks * 12);
    const heading = k.heading(`${p.login} · ${k.m.snakeTitle} · ${periodLabel(p, k.m.pastYear)}`);
    const shift = heading === undefined ? -18 : 0;
    const cells = grid.cells.map((d) => ({
      ...d,
      x: 18 + d.week * 12,
      y: 42 + shift + d.weekday * 12,
      // Serpentine order: down even columns, up odd ones.
      step: d.week * 7 + (d.week % 2 ? 6 - d.weekday : d.weekday),
    }));
    const steps = Math.max(1, grid.weeks * 7),
      path: string[] = [];
    for (let w = 0; w < grid.weeks; w++)
      for (let row = 0; row < 7; row++)
        path.push(`${23 + w * 12} ${47 + shift + (w % 2 ? 6 - row : row) * 12}`);
    const cell = (d: (typeof cells)[number], inner: string) =>
      `<rect x="${d.x}" y="${d.y}" width="10" height="10" rx="2" fill="${levels[d.level]}">${inner}</rect>`;
    const staticCells = cells
      .map((d) => cell(d, `<title>${escapeXml(`${d.date}: ${d.count}`)}</title>`))
      .join('');
    // Each contribution cell empties when the snake passes it.
    const animatedCells = cells
      .map((d) => {
        const at = Math.max(0.0001, Math.min(0.9999, (d.step + 0.5) / steps));
        return cell(
          d,
          d.count > 0
            ? `<animate attributeName="fill" dur="${duration}s" repeatCount="indefinite" calcMode="discrete" values="${levels[d.level]};${levels[0]};${levels[0]}" keyTimes="0;${at.toFixed(5)};1"/>`
            : '',
        );
      })
      .join('');
    const animatedSnake =
      path.length > 1
        ? Array.from(
            { length: 5 },
            (_, i) =>
              `<circle r="${i === 4 ? 5 : 3 + i * 0.4}" fill="${k.palette.snake}"><animateMotion path="M${path.join(' L')}" dur="${duration}s" begin="${((-i * duration) / steps).toFixed(4)}s" repeatCount="indefinite"/></circle>`,
          ).join('')
        : '';
    const content =
      (heading === undefined ? '' : k.fitted(18, 27, heading, 15, width - 36, 'font-weight="600"')) +
      (!cells.length
        ? k.text(18, 82 + shift, k.m.noDays, 13, `fill="${k.palette.muted}"`)
        : motion && path.length > 1
          ? '<style>.pf-static{display:none}@media (prefers-reduced-motion:reduce){.pf-motion{display:none}.pf-static{display:inline}}</style>' +
            `<g class="pf-static">${staticCells}</g><g class="pf-motion">${animatedCells}${animatedSnake}</g>`
          : staticCells) +
      k.text(
        18,
        143 + shift,
        `${k.m.contributions(p.total, k.number(p.total))} · ${motion ? k.m.snakeAnimated : k.m.snakeStatic}`,
        11,
        `fill="${k.palette.muted}"`,
      );
    return {
      contentType: 'image/svg+xml',
      body: k.card(width, 156 + shift, `${p.login} ${k.m.snakeAria}`, content),
    };
  },
};
