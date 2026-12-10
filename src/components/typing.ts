import type { Component } from '../core/types.ts';
import { InputError } from '../core/options.ts';
import { escapeXml, graphemeEm, graphemes, hasRightToLeft, isRightToLeft, isWide } from '../renderers/svg.ts';
import { cardKit, cardParameters } from './kit.ts';

const MAX_LINES = 8;
/** SVG draws a run of spaces, tabs or line breaks as one space, so the layout counts one. */
const collapse = (line: string) => line.replace(/[ \t\r\n]+/g, ' ').trim();
/** Estimated advance of a character in em. Monospace: one cell, about 1.5 for wide characters. */
const advance = (g: string, font: string) => (font === 'monospace' ? (isWide(g) ? 1 : 0.65) : graphemeEm(g));
/**
 * Text that Chrome, Firefox and WebKit were seen to draw alike one element per character and in one
 * piece: these scripts, with the characters all scripts share (spaces, digits, punctuation, symbols,
 * emoji) and combining marks. Devanagari, Bengali and Malayalam conjuncts are one character for the
 * segmenter of Unicode 15.1 and later. In other scripts letters join or combine across characters
 * (Arabic, Kannada, Gurmukhi, Tamil, Sinhala, Burmese and more), so their lines are uncovered by a sweep.
 */
const stepped =
  /^[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Tibetan}\p{Script=Devanagari}\p{Script=Bengali}\p{Script=Malayalam}\p{Script=Hebrew}\p{Script=Thaana}\p{Script=Common}\p{Script=Inherited}]*$/u;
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
      // only, except in a line with any right-to-left text, whose spacing Firefox adjusts from the wrong
      // end and crushes.
      const adjust = font === 'monospace' || hasRightToLeft(value) ? 'spacingAndGlyphs' : 'spacing';
      const open = `<text x="${x}" y="${y}" font-size="${size}" font-family="${font}" fill="${k.palette.accent}" textLength="${width}" lengthAdjust="${adjust}">`;
      // Where each character ends by the estimate, in pixels from the start of the line (drawn width wide).
      let sum = 0;
      const stops = em.map((n) => {
        sum += n;
        return Math.round((sum / total) * width);
      });
      return {
        size,
        width,
        x,
        parts,
        open,
        plain: `${open}${escapeXml(value)}</text>`,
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
        // After the last typed character, where the width estimate puts its end: right of it, or left of
        // it in right-to-left text. It glides with a sweep and steps with the characters.
        const top = y - Math.round(line.size * 0.8),
          from = line.rtl ? right : line.x,
          after = (w: number) => (line.rtl ? right - w - 4 : line.x + w + 2);
        const move = line.sweep
          ? `${timeline([
              [0, from],
              [begin, from],
              [typed, after(line.width)],
              [1, after(line.width)],
            ])} ${dur}`
          : `${timeline([
              [0, from],
              [begin, from],
              ...line.stops.map((w, k): [number, number] => [at(k), after(w)]),
              [1, after(line.width)],
            ])} calcMode="discrete" ${dur}`;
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
