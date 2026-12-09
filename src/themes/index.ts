export { themes, themeNames } from './catalog.ts';
export type { Palette, ThemeName } from './catalog.ts';
import { themes } from './catalog.ts';
import type { Palette, ThemeName } from './catalog.ts';
export function theme(name: ThemeName) {
  if (!Object.hasOwn(themes, name)) throw new Error('Unknown theme');
  return themes[name];
}
/** Palette colors a request may override, by the parameter of the same name. */
export const paletteTokens = ['bg', 'fg', 'muted', 'border', 'accent', 'snake'] as const;
export type PaletteToken = (typeof paletteTokens)[number];
/** Matches the normalized `levels` parameter: five comma-separated hex colors. */
export const levelsPattern = '^([0-9a-fA-F]{6}(,[0-9a-fA-F]{6}){4})?$';
/**
 * The theme palette with request overrides applied. Override values are normalized color parameters
 * (rrggbb or rrggbbaa without '#'); empty or missing values keep the theme color.
 */
export function resolvePalette(name: ThemeName, params?: Readonly<Record<string, unknown>>): Palette {
  const base = theme(name);
  if (!params) return base;
  const out: Palette = { ...base };
  let changed = false;
  for (const token of paletteTokens) {
    const value = params[token];
    if (typeof value === 'string' && value !== '') {
      out[token] = `#${value}`;
      changed = true;
    }
  }
  if (typeof params.bg === 'string' && params.bg !== '') out.pixelBackground = `#${params.bg}`;
  const levels = params.levels;
  if (typeof levels === 'string' && levels !== '') {
    const list = levels.split(',').map((c) => `#${c.toLowerCase()}`);
    if (list.length !== 5) throw new Error('levels needs five colors');
    out.levels = list as unknown as Palette['levels'];
    changed = true;
  }
  return changed ? Object.freeze(out) : base;
}
export function packedColor(hex: string): number {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) throw new Error('Invalid palette color');
  return (
    (0xff000000 |
      Number.parseInt(hex.slice(1, 3), 16) |
      (Number.parseInt(hex.slice(3, 5), 16) << 8) |
      (Number.parseInt(hex.slice(5, 7), 16) << 16)) >>>
    0
  );
}
