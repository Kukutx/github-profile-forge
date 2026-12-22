import { theme, packedColor } from '../themes/index.ts';
import type { Palette } from '../themes/index.ts';
import type { ThemeName } from '../core/types.ts';
export function escapeXml(value: string): string {
  return Array.from(value, (c) => {
    const n = c.codePointAt(0)!;
    return n === 9 ||
      n === 10 ||
      n === 13 ||
      (n >= 32 && n <= 0xd7ff) ||
      (n >= 0xe000 && n <= 0xfffd) ||
      (n >= 0x10000 && n <= 0x10ffff)
      ? c
      : '\uFFFD';
  })
    .join('')
    .replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!,
    );
}
export function svg(width: number, height: number, title: string, content: string): string {
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" width="' +
    width +
    '" height="' +
    height +
    '" viewBox="0 0 ' +
    width +
    ' ' +
    height +
    '" role="img"><title>' +
    escapeXml(title) +
    '</title>' +
    content +
    '</svg>'
  );
}
/** Card outline options; the defaults draw the standard 8 px rounded, bordered card. */
export interface CardFrame {
  radius?: number;
  border?: boolean;
}
export function card(
  width: number,
  height: number,
  title: string,
  palette: ThemeName | Palette,
  content: string,
  frame: CardFrame = {},
): string {
  const t = typeof palette === 'string' ? theme(palette) : palette;
  const radius = frame.radius ?? 8;
  const stroke = frame.border === false ? '' : `" stroke="${t.border}`;
  return svg(
    width,
    height,
    title,
    `<rect x=".5" y=".5" width="${width - 1}" height="${height - 1}" rx="${radius}" fill="${t.bg}${stroke}"/>` +
      `<g font-family="system-ui, -apple-system, sans-serif" fill="${t.fg}">${content}</g>`,
  );
}
const segmenter = new Intl.Segmenter('en', { granularity: 'grapheme' });
/** Splits text into user-perceived characters, so an accent or an emoji sequence stays whole. */
export function graphemes(value: string): string[] {
  return Array.from(segmenter.segment(value), (s) => s.segment);
}
/** Whether a character is drawn about one em wide: East Asian wide or full-width, or an emoji. */
export function isWide(grapheme: string): boolean {
  const n = grapheme.codePointAt(0) ?? 0;
  return (
    (n >= 0x1100 &&
      (n <= 0x115f ||
        (n >= 0x2e80 && n <= 0xa4cf) ||
        (n >= 0xac00 && n <= 0xd7a3) ||
        (n >= 0xf900 && n <= 0xfaff) ||
        (n >= 0xfe30 && n <= 0xfe4f) ||
        (n >= 0xff00 && n <= 0xff60) ||
        (n >= 0xffe0 && n <= 0xffe6) ||
        (n >= 0x1f1e6 && n <= 0x1f1ff) ||
        n >= 0x1f300)) ||
    /\p{Emoji_Presentation}|\u{FE0F}/u.test(grapheme)
  );
}
const rightToLeft =
  /[\p{Script=Hebrew}\p{Script=Arabic}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}\p{Script=Samaritan}\p{Script=Mandaic}\p{Script=Adlam}\p{Script=Hanifi_Rohingya}]/u;
/** Whether text reads right to left: its first letter belongs to a right-to-left script. */
export function isRightToLeft(value: string): boolean {
  const first = /\p{L}/u.exec(value)?.[0];
  return first !== undefined && rightToLeft.test(first);
}
/** Whether text has a letter of a right-to-left script anywhere. */
export function hasRightToLeft(value: string): boolean {
  return rightToLeft.test(value);
}
/**
 * Scripts whose characters are far from the 0.54 em of a Latin one: the advance in em of a character's
 * first letter, and of each further letter or spacing vowel sign it holds. Fitted to some 120 words of
 * each script in the fonts of Windows and in Noto, which differ by about 15%.
 */
const scriptAdvance: [script: RegExp, first: number, further: number][] = [
  [/[\p{Script=Devanagari}\p{Script=Gujarati}]/u, 0.61, 0.29],
  [/[\p{Script=Bengali}\p{Script=Gurmukhi}]/u, 0.68, 0.25],
  [/[\p{Script=Khmer}\p{Script=Myanmar}]/u, 0.71, 0.33],
  [/\p{Script=Tamil}/u, 0.95, 0.55],
  [/\p{Script=Malayalam}/u, 1.07, 0.46],
  [/\p{Script=Telugu}/u, 0.88, 0.24],
  [/\p{Script=Kannada}/u, 0.73, 0.62],
  [/\p{Script=Sinhala}/u, 0.81, 0.62],
  [/\p{Script=Oriya}/u, 0.77, 0.2],
  [/\p{Script=Ethiopic}/u, 0.65, 0],
  [/\p{Script=Tibetan}/u, 0.5, 0],
];
/** Estimated advance of one grapheme of those scripts, the same in every font family; undefined in others. */
export function scriptEm(g: string): number | undefined {
  if (g.charCodeAt(0) < 0x900) return undefined;
  if (g === '\u0F0B') return 0.21; // The dot between Tibetan syllables.
  const letters = g.match(/[\p{L}\p{Mc}]/gu)?.length;
  const row = letters && scriptAdvance.find(([script]) => script.test(g));
  return row ? row[1] + (letters - 1) * row[2] : undefined;
}
/** Estimated advance of one grapheme in a sans-serif font, in em. */
export function graphemeEm(g: string): number {
  if (isWide(g)) return 1;
  const em = scriptEm(g);
  if (em !== undefined) return em;
  const c = g[0];
  if (c === ' ') return 0.28;
  if (/[il.,:;'|!]/.test(c)) return 0.3;
  if (/[mwMW@]/.test(c)) return 0.85;
  if (/[A-Z0-9]/.test(c)) return 0.64;
  return 0.54;
}
/**
 * Approximate advance width of text in a sans-serif font, in pixels. SVG in an <img> cannot measure
 * text, so layouts use this estimate: wide (CJK, full-width, emoji) characters count as one em.
 */
export function textWidth(value: string, size: number): number {
  let em = 0;
  for (const g of graphemes(value)) em += graphemeEm(g);
  return em * size;
}
/**
 * Fit text into a width: shrink the font down to minSize, then cut the text with an ellipsis.
 * Returns the text to draw and its font size.
 */
export function fitText(
  value: string,
  size: number,
  maxWidth: number,
  minSize = size,
): { text: string; size: number } {
  const width = textWidth(value, size);
  if (width <= maxWidth) return { text: value, size };
  const scaled = Math.max(minSize, Math.floor((size * maxWidth) / width));
  if (textWidth(value, scaled) <= maxWidth) return { text: value, size: scaled };
  const parts = graphemes(value);
  let em = parts.reduce((n, g) => n + graphemeEm(g), 0);
  const ellipsis = graphemeEm('…');
  while (parts.length > 1 && (em + ellipsis) * scaled > maxWidth) em -= graphemeEm(parts.pop()!);
  return { text: `${parts.join('').trimEnd()}…`, size: scaled };
}
export function pixelSvg(
  pixels: Uint32Array,
  width: number,
  height: number,
  title: string,
  palette: ThemeName | boolean = false,
  /** A '#rrggbb' color, or 'transparent' for no backdrop; defaults to the theme's pixel background. */
  backdropColor?: string,
): string {
  const background =
    backdropColor ??
    theme(typeof palette === 'boolean' ? (palette ? 'dark' : 'light') : palette).pixelBackground;
  const transparent = background === 'transparent';
  const backdrop = transparent ? 0 : packedColor(background);
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    width * height > 262144 ||
    pixels.length !== width * height
  )
    throw new Error('Invalid raster');
  const paths = new Map<number, string[]>();
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; ) {
      const c = pixels[y * width + x];
      let end = x + 1;
      while (end < width && pixels[y * width + end] === c) end++;
      if (c >>> 24 !== 0 && c !== backdrop) {
        const list = paths.get(c) ?? [];
        list.push(`M${x} ${y}h${end - x}v1h-${end - x}z`);
        paths.set(c, list);
      }
      x = end;
    }
  }
  const hex = (c: number) =>
    `#${[c & 255, (c >>> 8) & 255, (c >>> 16) & 255].map((n) => n.toString(16).padStart(2, '0')).join('')}`;
  return svg(
    width,
    height,
    title,
    (transparent ? '' : `<rect width="100%" height="100%" fill="${background}"/>`) +
      '<g shape-rendering="crispEdges">' +
      [...paths]
        .map(
          ([c, p]) =>
            '<path fill="' +
            hex(c) +
            '"' +
            (c >>> 24 < 255 ? ` fill-opacity="${((c >>> 24) / 255).toFixed(6)}"` : '') +
            ' d="' +
            p.join('') +
            '"/>',
        )
        .join('') +
      '</g>',
  );
}
