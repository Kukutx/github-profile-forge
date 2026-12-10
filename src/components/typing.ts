import type { Component } from '../core/types.ts';
import { InputError } from '../core/options.ts';
import { escapeXml, graphemes, isRightToLeft, isWide, textWidth } from '../renderers/svg.ts';
import { cardKit, cardParameters } from './kit.ts';

const MAX_LINES = 8;
/** Advance of each character in em. Monospace: one cell per character, about 1.5 for wide ones. */
function advances(value: string, font: string): number[] {
  return graphemes(value).map((g) => (font === 'monospace' ? (isWide(g) ? 1 : 0.65) : textWidth(g, 1)));
}
/** SMIL key times: at most five decimals, no leading zero. */
const time = (t: number) => String(+t.toFixed(5)).replace(/^0\./, '.');
/** values and keyTimes; equal neighbouring times keep the later value, since key times must not decrease. */
function timeline(pairs: [number, number | string][]) {
  const out: [number, string][] = [];
  for (const [t, v] of pairs) {
    if (out.length && out[out.length - 1][0] === t) out[out.length - 1] = [t, String(v)];
    else out.push([t, String(v)]);
  }
  return `values="${out.map(([, v]) => v).join(';')}" keyTimes="${out.map(([t]) => time(t)).join(';')}"`;
}

export const typing: Component = {
  id: 'typing',
  title: 'Typing banner',
  description: 'Animated text, one or several lines in turn, with a static reduced-motion alternative.',
  category: 'decoration',
  formats: ['svg'],
  requiresProfile: false,
  edgeCache: false,
  parameters: {
    text: { type: 'string', label: 'Text', default: 'Hello, world!', maxLength: 80, group: 'content' },
    lines: {
      type: 'string',
      label: 'Several lines, separated by ; (replaces text)',
      default: '',
      maxLength: 400,
      group: 'content',
    },
    duration: { type: 'integer', label: 'Seconds per line', default: 4, min: 2, max: 12, group: 'content' },
    pause: {
      type: 'integer',
      label: 'Extra seconds each full line stays',
      default: 0,
      min: 0,
      max: 10,
      group: 'content',
    },
    motion: { type: 'boolean', label: 'Animate', default: true, group: 'content' },
    repeat: {
      type: 'boolean',
      label: 'Repeat (otherwise type once and keep the last line)',
      default: true,
      group: 'content',
    },
    cursor: { type: 'boolean', label: 'Blinking cursor', default: false, group: 'content' },
    font: {
      type: 'enum',
      label: 'Font',
      default: 'monospace',
      values: ['monospace', 'sans-serif', 'serif'],
      group: 'style',
    },
    size: {
      type: 'integer',
      label: 'Font size (0 fits the text)',
      default: 0,
      min: 0,
      max: 64,
      group: 'style',
    },
    center: { type: 'boolean', label: 'Center the text', default: false, group: 'style' },
    width: { type: 'integer', label: 'Width', default: 480, min: 120, max: 1200, group: 'style' },
    height: { type: 'integer', label: 'Height', default: 78, min: 40, max: 300, group: 'style' },
    ...cardParameters({ colors: ['bg', 'border', 'accent'], title: false, locale: false }),
  },
  revision: 5,
  render(c) {
    const params = c.options.params ?? {};
    const k = cardKit(c);
    const W = Number(params.width ?? 480),
      H = Number(params.height ?? 78),
      duration = Number(params.duration ?? 4),
      pause = Number(params.pause ?? 0),
      motion = params.motion !== false,
      repeat = params.repeat !== false,
      font = String(params.font ?? 'monospace'),
      fixedSize = Number(params.size ?? 0),
      center = params.center === true,
      cursor = params.cursor === true;
    const raw = String(params.lines ?? '');
    const lines = raw
      ? raw
          .split(';')
          .map((line) => line.trim())
          .filter(Boolean)
      : [String(params.text ?? 'Hello, world!').trim()];
    if (!lines.length || !lines[0])
      throw new InputError(raw ? 'lines needs at least one non-empty line' : 'text is empty');
    if (lines.length > MAX_LINES) throw new InputError(`lines allows at most ${MAX_LINES} lines`);
    if (lines.some((line) => line.length > 80))
      throw new InputError('Each line allows at most 80 characters');
    // Text area: 20 px padding, the clip 4 px wider than the text for the cursor edge.
    const area = W - 44,
      clipWidth = W - 40,
      maxSize = Math.round((H - 26) * 0.45),
      y = Math.round(H / 2 + 11);
    // Monospace estimates are close, so glyphs may scale to the exact width; other fonts adjust spacing only.
    const adjust = font === 'monospace' ? 'spacingAndGlyphs' : 'spacing';
    const layout = lines.map((value) => {
      const em = advances(value, font),
        total = em.reduce((a, b) => a + b, 0),
        u = Math.max(0.65, total);
      const size = fixedSize || Math.max(10, Math.min(maxSize, Math.floor(area / u)));
      const width = Math.min(area, Math.ceil(u * size));
      const x = center ? Math.round((W - width) / 2) : 20;
      const text = `<text x="${x}" y="${y}" font-size="${size}" font-family="${font}" fill="${k.palette.accent}" textLength="${width}" lengthAdjust="${adjust}">${escapeXml(value)}</text>`;
      // Where each character ends, in pixels from the start of the line: the text is drawn width wide.
      let sum = 0;
      const stops = em.map((n) => {
        sum += n;
        return Math.round((sum / total) * width);
      });
      return { size, width, x, text, stops, rtl: isRightToLeft(value) };
    });
    const n = lines.length,
      slot = duration + pause,
      cycle = slot * n,
      // Typed once, every animation keeps its last value: the last line stays, whole.
      dur = `dur="${cycle}s" ${repeat ? 'repeatCount="indefinite"' : 'fill="freeze"'}`;
    let animated = '';
    let defs = '';
    layout.forEach((line, i) => {
      // Each line owns one slot: typed over 3/4 of the duration, one whole character at a time, then
      // shown whole until the slot ends.
      const begin = i / n,
        typed = (i * slot + duration * 0.75) / cycle,
        end = (i + 1) / n,
        last = line.stops.length - 1;
      const at = (k: number) => begin + ((k + 1) / line.stops.length) * (typed - begin);
      // The clip ends where the last typed character ends; the final step opens the whole text area.
      const reveal: [number, number][] = [
        [0, 0],
        [begin, 0],
        ...line.stops.map((w, k): [number, number] => [at(k), k === last ? clipWidth : w]),
        [1, clipWidth],
      ];
      const steps = `calcMode="discrete" ${dur}`;
      // Right-to-left text is revealed from its right edge, so the clip also moves left as it grows.
      const right = line.x + line.width;
      const moveX = line.rtl
        ? `<animate attributeName="x" ${timeline(reveal.map(([t, w]) => [t, right - w]))} ${steps}/>`
        : '';
      // Without animation support the clip shows the whole line.
      const id = n === 1 ? 'typing' : `typing-${i}`;
      defs += `<clipPath id="${id}"><rect x="${line.rtl ? right - clipWidth : line.x}" y="12" width="${clipWidth}" height="${H - 26}"><animate attributeName="width" ${timeline(reveal)} ${steps}/>${moveX}</rect></clipPath>`;
      let shown = `<g clip-path="url(#${id})">${line.text}</g>`;
      if (cursor) {
        // Just after the last typed character: right of it, or left of it in right-to-left text.
        const top = y - Math.round(line.size * 0.8),
          from = line.rtl ? right : line.x,
          after = (w: number) => (line.rtl ? right - w - 4 : line.x + w + 2);
        const move = timeline([
          [0, from],
          [begin, from],
          ...line.stops.map((w, k): [number, number] => [at(k), after(w)]),
          [1, after(line.width)],
        ]);
        shown += `<rect x="${from}" y="${top}" width="2" height="${Math.round(line.size * 0.95)}" fill="${k.palette.accent}"><animate attributeName="x" ${move} ${steps}/><animate attributeName="opacity" values="1;0" dur="1s" calcMode="discrete" repeatCount="indefinite"/></rect>`;
      }
      if (n > 1) {
        const visibility = timeline([
          [0, i === 0 ? 'visible' : 'hidden'],
          [begin, 'visible'],
          ...(repeat || i < n - 1 ? [[end, 'hidden'] as [number, string]] : []),
        ]);
        shown = `<g visibility="${i === 0 ? 'visible' : 'hidden'}"><animate attributeName="visibility" ${visibility} calcMode="discrete" ${dur}/>${shown}</g>`;
      }
      animated += shown;
    });
    const still = layout[0].text;
    const content = motion
      ? '<style>.pf-typing-static{display:none}@media(prefers-reduced-motion:reduce){.pf-typing-motion{display:none}.pf-typing-static{display:inline}}</style>' +
        `<defs>${defs}</defs><g class="pf-typing-motion">${animated}</g><g class="pf-typing-static">${still}</g>`
      : still;
    return { contentType: 'image/svg+xml', body: k.card(W, H, lines.join(' · '), content) };
  },
};
