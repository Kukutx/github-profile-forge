import type { Component } from '../core/types.ts';
import { InputError } from '../core/options.ts';
import {
  escapeXml,
  graphemeEm,
  graphemes,
  hasRightToLeft,
  isRightToLeft,
  isWide,
  scriptEm,
} from '../renderers/svg.ts';
import { cardKit, cardParameters } from './kit.ts';

const MAX_LINES = 8;
/** SVG draws a run of spaces, tabs or line breaks as one space, so the layout counts one. */
const collapse = (line: string) => line.replace(/[ \t\r\n]+/g, ' ').trim();
/**
 * Estimated advance of a character in em. Monospace: one cell, about 1.5 for wide characters, except in
 * scripts that have no monospace fonts. Arabic and Hebrew letters are narrow, and a reader's monospace
 * font may or may not hold them, so their estimate there lies between the two widths.
 */
function advance(g: string, font: string): number {
  const mono = font === 'monospace';
  if (/\p{Script=Arabic}/u.test(g)) return mono ? 0.47 : 0.4;
  if (/\p{Script=Hebrew}/u.test(g)) return mono ? 0.5 : 0.45;
  if (!mono) return graphemeEm(g);
  return isWide(g) ? 1 : (scriptEm(g) ?? 0.65);
}
/**
 * Scripts that keep their shape when the space between letters changes. In others the letters touch or
 * stack, so a line is fitted to its width by scaling the glyphs.
 */
const spaced =
  /^[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Common}\p{Script=Inherited}]*$/u;
/**
 * Text that Chrome, Firefox and WebKit were seen to draw alike one element per character and in one
 * piece: these scripts, with the characters all scripts share (spaces, digits, punctuation, symbols,
 * emoji) and combining marks. Devanagari, Bengali and Malayalam conjuncts are one character for the
 * segmenter of Unicode 15.1 and later. In other scripts letters join or combine across characters
 * (Arabic, Kannada, Gurmukhi, Tamil, Sinhala, Burmese and more), so their lines are uncovered by a sweep.
 */
const stepped =
  /^[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Tibetan}\p{Script=Devanagari}\p{Script=Bengali}\p{Script=Malayalam}\p{Script=Hebrew}\p{Script=Thaana}\p{Script=Common}\p{Script=Inherited}]*$/u;
/** Calls `each` with the start and the end of every run of positions that pass the test. */
function runs(length: number, test: (i: number) => boolean, each: (from: number, end: number) => void) {
  for (let i = 0; i < length; i++) {
    const from = i;
    while (i < length && test(i)) i++;
    if (i > from) each(from, i);
  }
}
/** The bidirectional class of a character, by its first code point. */
function bidiClass(g: string): string {
  if (hasRightToLeft(g)) return /\p{Script=Thaana}/u.test(g) ? 'AL' : 'R';
  if (/^[0-9\u00B2\u00B3\u00B9\u2070\u2074-\u2079\u2080-\u2089]/.test(g)) return 'EN';
  if (/^[\u0660-\u0669]/.test(g)) return 'AN';
  // Letters, the digits of other scripts, flags, and letters in circles and squares.
  if (/^[\p{L}\p{Nd}\u249C-\u24E9\u{1F110}-\u{1F251}]/u.test(g)) return 'L';
  if (/^[+\-\u2212]/.test(g)) return 'ES';
  if (/^[%#\u00B0\u00B1\u2030\p{Sc}]/u.test(g)) return 'ET';
  return /^[.,:/\u00A0]/.test(g) ? 'CS' : 'ON';
}
/**
 * Which way each character of a line is drawn: 0 left to right, 1 right to left, 2 a number inside
 * right-to-left text. The Unicode bidirectional algorithm (UAX 9) for a left-to-right paragraph, as SVG
 * text is, without explicit marks; the names in the comments are its rules.
 */
export function directions(parts: string[]): number[] {
  const n = parts.length,
    kind = parts.map(bidiClass);
  // Numbers after an Arabic-type letter keep fewer signs with them (W2).
  let strong = 'L';
  kind.forEach((k, i) => {
    if (k === 'EN' && strong === 'AL') kind[i] = 'AN';
    if (k === 'L' || k === 'R' || k === 'AL') strong = k;
  });
  // One separator between two numbers (W4), and signs next to a number (W5), belong to the number.
  kind.forEach((k, i) => {
    const before = kind[i - 1];
    if (before !== kind[i + 1]) return;
    if (before === 'EN' ? k === 'ES' || k === 'CS' : before === 'AN' && k === 'CS') kind[i] = before;
  });
  runs(
    n,
    (i) => kind[i] === 'ET',
    (from, end) => {
      if (kind[from - 1] === 'EN' || kind[end] === 'EN') kind.fill('EN', from, end);
    },
  );
  // A number after left-to-right text is part of it (W7).
  strong = 'L';
  const level = kind.map((k) => {
    if (k === 'L' || k === 'R' || k === 'AL') strong = k;
    if (k === 'EN') return strong === 'L' ? 0 : 2;
    return k === 'L' ? 0 : k === 'AN' ? 2 : k === 'R' || k === 'AL' ? 1 : -1;
  });
  // A pair of brackets goes with the line when it holds text of that direction; when it holds only
  // right-to-left text, it goes with the text before it (N0).
  const open: number[] = [],
    pairs: [number, number][] = [];
  parts.forEach((g, i) => {
    if (/^[([{]$/.test(g)) open.push(i);
    if (!/^[)\]}]$/.test(g)) return;
    const at = open.map((k) => '([{'.indexOf(parts[k])).lastIndexOf(')]}'.indexOf(g));
    if (at < 0) return;
    pairs.push([open[at], i]);
    open.length = at;
  });
  for (const [from, end] of pairs.sort((a, b) => a[0] - b[0])) {
    const inside = level.slice(from + 1, end);
    if (Math.max(...inside, -1) < 0) continue;
    const before =
      level
        .slice(0, from)
        .filter((l) => l >= 0)
        .pop() ?? 0;
    level[from] = level[end] = inside.includes(0) || before === 0 ? 0 : 1;
  }
  // Everything else follows the text on both sides when that agrees, and the line when it does not (N1, N2).
  runs(
    n,
    (i) => level[i] < 0,
    (from, end) => level.fill(level[from - 1] > 0 && level[end] > 0 ? 1 : 0, from, end),
  );
  return level;
}
/** The characters of a line from left to right as drawn, by their index. */
export function visualOrder(level: number[]): number[] {
  const order = level.map((_, i) => i);
  for (const lowest of [2, 1])
    runs(
      order.length,
      (i) => level[order[i]] >= lowest,
      (from, end) => order.splice(from, end - from, ...order.slice(from, end).reverse()),
    );
  return order;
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
  revision: 6,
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
      ? raw.split(';').map(collapse).filter(Boolean)
      : [collapse(String(params.text ?? 'Hello, world!'))];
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
    const layout = lines.map((value) => {
      const parts = graphemes(value),
        em = parts.map((g) => advance(g, font)),
        total = em.reduce((a, b) => a + b, 0),
        u = Math.max(0.65, total),
        rtl = isRightToLeft(value);
      const size = fixedSize || Math.max(10, Math.min(maxSize, Math.floor(area / u)));
      const width = Math.min(area, Math.ceil(u * size));
      const x = center ? Math.round((W - width) / 2) : 20;
      // Monospace estimates are close, so glyphs may scale to the exact width; other fonts adjust spacing
      // only, in the scripts that bear it. Right-to-left text does not: Firefox adjusts its spacing from
      // the wrong end and crushes it.
      const adjust = font === 'monospace' || !spaced.test(value) ? 'spacingAndGlyphs' : 'spacing';
      const open = `<text x="${x}" y="${y}" font-size="${size}" font-family="${font}" fill="${k.palette.accent}" textLength="${width}" lengthAdjust="${adjust}">`;
      // Where the cursor stands after each character, by the estimate: 2 px right of it, or left of it when
      // it is drawn right to left. Before the first, it stands at the side the character starts from.
      const level = directions(parts),
        stops: number[] = [];
      let start = x,
        sum = 0;
      for (const i of visualOrder(level)) {
        const left = x + Math.round((sum / total) * width);
        sum += em[i];
        const end = x + Math.round((sum / total) * width);
        stops[i] = level[i] === 1 ? left - 4 : end + 2;
        if (i === 0) start = level[i] === 1 ? end : left;
      }
      return {
        size,
        width,
        x,
        parts,
        open,
        plain: `${open}${escapeXml(value)}</text>`,
        start,
        stops,
        rtl,
        sweep: !stepped.test(value),
      };
    });
    const n = lines.length,
      slot = duration + pause,
      cycle = slot * n,
      // Typed once, every animation keeps its last value: the last line stays, whole.
      dur = `dur="${cycle}s" ${repeat ? 'repeatCount="indefinite"' : 'fill="freeze"'}`;
    let animated = '';
    let defs = '';
    layout.forEach((line, i) => {
      // Each line owns one slot: typed over 3/4 of the duration, then shown whole until the slot ends.
      const begin = i / n,
        typed = (i * slot + duration * 0.75) / cycle,
        full = (i * slot + duration) / cycle,
        end = (i + 1) / n;
      const at = (k: number) => begin + ((k + 1) / line.parts.length) * (typed - begin);
      const right = line.x + line.width;
      let shown: string;
      if (line.sweep) {
        // A clip sweeps across the line; right-to-left text is uncovered from its right edge, so the clip
        // also moves left as it grows. Without animation support the clip shows the whole line.
        const reveal: [number, number][] = [
          [0, 0],
          [begin, 0],
          [typed, line.width + 4],
          [full, clipWidth],
          [end, clipWidth],
          [1, clipWidth],
        ];
        const moveX = line.rtl
          ? `<animate attributeName="x" ${timeline(reveal.map(([t, w]) => [t, right - w]))} ${dur}/>`
          : '';
        const id = n === 1 ? 'typing' : `typing-${i}`;
        defs += `<clipPath id="${id}"><rect x="${line.rtl ? right - clipWidth : line.x}" y="12" width="${clipWidth}" height="${H - 26}"><animate attributeName="width" ${timeline(reveal)} ${dur}/>${moveX}</rect></clipPath>`;
        shown = `<g clip-path="url(#${id})">${line.plain}</g>`;
      } else {
        // One whole character more at each step, wherever the reader's font draws it. Hidden characters
        // keep their place, so the line is laid out as when it is whole.
        shown = `${line.open}${line.parts
          .map(
            (g, k) =>
              `<tspan>${escapeXml(g)}<animate attributeName="visibility" values="hidden;visible" keyTimes="0;${time(at(k))}" calcMode="discrete" ${dur}/></tspan>`,
          )
          .join('')}</text>`;
      }
      if (cursor) {
        // It glides with a sweep to the end of the line, and steps with the characters otherwise.
        const top = y - Math.round(line.size * 0.8),
          from = line.sweep ? (line.rtl ? right : line.x) : line.start,
          last = line.sweep ? (line.rtl ? line.x - 4 : right + 2) : line.stops[line.stops.length - 1];
        const move = `${timeline([
          [0, from],
          [begin, from],
          ...(line.sweep ? [] : line.stops.map((stop, k): [number, number] => [at(k), stop])),
          [typed, last],
          [1, last],
        ])} ${line.sweep ? '' : 'calcMode="discrete" '}${dur}`;
        shown += `<rect x="${from}" y="${top}" width="2" height="${Math.round(line.size * 0.95)}" fill="${k.palette.accent}"><animate attributeName="x" ${move}/><animate attributeName="opacity" values="1;0" dur="1s" calcMode="discrete" repeatCount="indefinite"/></rect>`;
      }
      if (n > 1) {
        // A line shows only in its own slot. Its group turns transparent rather than hidden: a character's
        // own visibility="visible" would show through a hidden group. Without animation the first shows.
        const opacity = timeline([
          [0, i === 0 ? 1 : 0],
          [begin, 1],
          ...(repeat || i < n - 1 ? [[end, 0] as [number, number]] : []),
        ]);
        shown = `<g${i === 0 ? '' : ' opacity="0"'}><animate attributeName="opacity" ${opacity} calcMode="discrete" ${dur}/>${shown}</g>`;
      }
      animated += shown;
    });
    // The still image is the line the animation rests on: the first, or the last when typed once.
    const still = layout[repeat ? 0 : n - 1].plain;
    const content = motion
      ? '<style>.pf-typing-static{display:none}@media(prefers-reduced-motion:reduce){.pf-typing-motion{display:none}.pf-typing-static{display:inline}}</style>' +
        `${defs ? `<defs>${defs}</defs>` : ''}<g class="pf-typing-motion">${animated}</g><g class="pf-typing-static">${still}</g>`
      : still;
    return { contentType: 'image/svg+xml', body: k.card(W, H, lines.join(' · '), content) };
  },
};
