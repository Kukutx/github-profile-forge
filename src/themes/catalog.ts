/** Single source of truth for supported palettes, including pixel backdrops. */
export interface Palette {
  bg: string;
  fg: string;
  muted: string;
  border: string;
  accent: string;
  snake: string;
  pixelBackground: string;
  levels: readonly [string, string, string, string, string];
}
export const themes = Object.freeze({
  light: Object.freeze({
    bg: '#ffffff',
    fg: '#1f2328',
    muted: '#656d76',
    border: '#d0d7de',
    accent: '#1a7f37',
    snake: '#8250df',
    pixelBackground: '#ffffff',
    levels: Object.freeze(['#ebedf0', '#9be9a8', '#40c463', '#30a14e', '#216e39'] as const),
  }),
  dark: Object.freeze({
    bg: '#0d1117',
    fg: '#e6edf3',
    muted: '#8b949e',
    border: '#30363d',
    accent: '#3fb950',
    snake: '#d2a8ff',
    pixelBackground: '#0d1117',
    levels: Object.freeze(['#161b22', '#0e4429', '#006d32', '#26a641', '#39d353'] as const),
  }),
  nord: Object.freeze({
    bg: '#2e3440',
    fg: '#eceff4',
    muted: '#c0c8d6',
    border: '#4c566a',
    accent: '#a3be8c',
    snake: '#b48ead',
    pixelBackground: '#2e3440',
    levels: Object.freeze(['#3b4252', '#526b64', '#72956d', '#a3be8c', '#d8e6bf'] as const),
  }),
} satisfies Record<string, Palette>);
export type ThemeName = keyof typeof themes;
export const themeNames = Object.freeze(Object.keys(themes) as ThemeName[]);
