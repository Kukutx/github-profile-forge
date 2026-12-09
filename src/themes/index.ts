export { themes, themeNames } from './catalog.ts';
export type { Palette, ThemeName } from './catalog.ts';
import { themes } from './catalog.ts';
import type { ThemeName } from './catalog.ts';
export function theme(name: ThemeName) {
  if (!Object.hasOwn(themes, name)) throw new Error('Unknown theme');
  return themes[name];
}
export function packedColor(hex: string): number {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) throw new Error('Invalid palette color');
  return (
    (0xff000000 |
      parseInt(hex.slice(1, 3), 16) |
      (parseInt(hex.slice(3, 5), 16) << 8) |
      (parseInt(hex.slice(5, 7), 16) << 16)) >>>
    0
  );
}
