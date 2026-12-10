/**
 * Shared building blocks for SVG cards: the common style, title and language parameters, and a render
 * kit that turns them into a palette, text and a card frame. A new card spreads `cardParameters(...)`
 * into its parameters and calls `cardKit(context)`; the gallery, CLI, manifest and docs pick it up.
 */
import type { ParameterSpec, RenderContext } from '../core/types.ts';
import { resolvePalette, levelsPattern } from '../themes/index.ts';
import type { Palette, PaletteToken } from '../themes/index.ts';
import { card, escapeXml, fitText } from '../renderers/svg.ts';
import { catalog, locales, messages } from '../i18n/index.ts';
import type { Locale, Messages } from '../i18n/index.ts';

const tokenLabels: Record<PaletteToken, string> = {
  bg: 'Background color',
  fg: 'Text color',
  muted: 'Secondary text color',
  border: 'Border color',
  accent: 'Accent color',
  snake: 'Snake color',
};
export const localeParameter = {
  type: 'enum',
  label: 'Language',
  default: 'en',
  values: locales,
  // zh, zh_CN, zh-Hant, pt, en-US and the like select the nearest card language.
  match: 'language',
  group: 'content',
} as const satisfies ParameterSpec;
export const localeNames: Readonly<Record<string, string>> = Object.freeze(
  Object.fromEntries(Object.entries(catalog).map(([tag, entry]) => [tag, entry.name])),
);

export interface CardParameterOptions {
  /** Palette colors the card uses, offered as color parameters. */
  colors: readonly PaletteToken[];
  /** Offer `levels`, five contribution colors. */
  levels?: boolean;
  /** Offer `title` and `hide_title`. */
  title?: boolean;
  /** Offer `locale`. */
  locale?: boolean;
}
/** Parameter declarations for a card's common options. */
export function cardParameters(options: CardParameterOptions): Record<string, ParameterSpec> {
  const out: Record<string, ParameterSpec> = {};
  if (options.title !== false) {
    out.title = { type: 'string', label: 'Custom title', default: '', maxLength: 80, group: 'content' };
    out.hide_title = { type: 'boolean', label: 'Hide title', default: false, group: 'content' };
  }
  if (options.locale !== false) out.locale = localeParameter;
  for (const token of options.colors)
    out[token] = { type: 'color', label: tokenLabels[token], default: '', group: 'style' };
  if (options.levels)
    out.levels = {
      type: 'string',
      label: 'Contribution colors (five hex colors, comma-separated)',
      default: '',
      maxLength: 34,
      pattern: levelsPattern,
      group: 'style',
    };
  out.hide_border = { type: 'boolean', label: 'Hide border', default: false, group: 'style' };
  out.radius = { type: 'integer', label: 'Corner radius', default: 8, min: 0, max: 24, group: 'style' };
  return out;
}

export interface CardKit {
  palette: Palette;
  locale: Locale;
  m: Messages;
  /** A number in the card's language. */
  number(value: number): string;
  /** A UTC calendar date (YYYY-MM-DD) as a short month and day, optionally with the year. */
  date(value: string, withYear?: boolean): string;
  /** Short month name of a UTC calendar date. */
  month(value: string): string;
  /** Short weekday name, 0 = Sunday. */
  weekday(day: number): string;
  /**
   * The visible heading: the custom title, or the default; undefined when hidden. Callers lay out the
   * card with `top`, the height the heading takes (0 when hidden).
   */
  heading(fallback: string): string | undefined;
  top(height: number): number;
  /** An SVG text element, escaped; extra holds further attributes. */
  text(x: number, y: number, value: string, size?: number, extra?: string): string;
  /** A text element that shrinks, then cuts with an ellipsis, to fit maxWidth. */
  fitted(x: number, y: number, value: string, size: number, maxWidth: number, extra?: string): string;
  /** The complete card. */
  card(width: number, height: number, aria: string, content: string): string;
}

export function cardKit(context: RenderContext): CardKit {
  const params = context.options.params ?? {};
  const palette = resolvePalette(context.options.theme, params);
  const locale = (
    typeof params.locale === 'string' && Object.hasOwn(catalog, params.locale) ? params.locale : 'en'
  ) as Locale;
  const numberFormat = new Intl.NumberFormat(locale);
  const dayFormat = new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', timeZone: 'UTC' });
  const yearFormat = new Intl.DateTimeFormat(locale, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
  const monthFormat = new Intl.DateTimeFormat(locale, { month: 'short', timeZone: 'UTC' });
  const weekdayFormat = new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' });
  const hidden = params.hide_title === true;
  const custom = typeof params.title === 'string' ? params.title.trim() : '';
  const text = (x: number, y: number, value: string, size = 14, extra = '') =>
    `<text x="${x}" y="${y}" font-size="${size}" ${extra}>${escapeXml(value)}</text>`;
  return {
    palette,
    locale,
    m: messages(locale),
    number: (value) => numberFormat.format(value),
    date: (value, withYear = false) =>
      (withYear ? yearFormat : dayFormat).format(new Date(`${value}T00:00:00Z`)),
    month: (value) => monthFormat.format(new Date(`${value}T00:00:00Z`)),
    // 2023-01-01 was a Sunday.
    weekday: (day) => weekdayFormat.format(new Date(Date.UTC(2023, 0, 1 + day))),
    heading: (fallback) => (hidden ? undefined : custom || fallback),
    top: (height) => (hidden ? 0 : height),
    text,
    fitted(x, y, value, size, maxWidth, extra = '') {
      const fit = fitText(value, size, maxWidth, Math.max(8, Math.round(size * 0.7)));
      return text(x, y, fit.text, fit.size, extra);
    },
    card: (width, height, aria, content) =>
      card(width, height, aria, palette, content, {
        radius: typeof params.radius === 'number' ? params.radius : 8,
        border: params.hide_border !== true,
      }),
  };
}
