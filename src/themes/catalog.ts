/** Single source of truth for supported palettes, including pixel backdrops. */
export interface Palette {
  /** Card background. */
  bg: string;
  /** Primary text and numbers. */
  fg: string;
  /** Secondary text; at least 4.5:1 contrast with bg. */
  muted: string;
  /** Card outline and separators. */
  border: string;
  /** Highlights: current streak, activity bars, typing text. */
  accent: string;
  /** Contribution snake body. */
  snake: string;
  /** Background behind pixel scenes. */
  pixelBackground: string;
  /** Contribution levels, from no contributions to the most. */
  levels: readonly [string, string, string, string, string];
}
function palette(value: Palette): Palette {
  return Object.freeze({ ...value, levels: Object.freeze([...value.levels]) as Palette['levels'] });
}
// Text contrast of every theme is checked in tests (fg and muted at least 4.5:1 against bg).
export const themes = Object.freeze({
  light: palette({
    bg: '#ffffff',
    fg: '#1f2328',
    muted: '#656d76',
    border: '#d0d7de',
    accent: '#1a7f37',
    snake: '#8250df',
    pixelBackground: '#ffffff',
    levels: ['#ebedf0', '#9be9a8', '#40c463', '#30a14e', '#216e39'],
  }),
  dark: palette({
    bg: '#0d1117',
    fg: '#e6edf3',
    muted: '#8b949e',
    border: '#30363d',
    accent: '#3fb950',
    snake: '#d2a8ff',
    pixelBackground: '#0d1117',
    levels: ['#161b22', '#0e4429', '#006d32', '#26a641', '#39d353'],
  }),
  nord: palette({
    bg: '#2e3440',
    fg: '#eceff4',
    muted: '#c0c8d6',
    border: '#4c566a',
    accent: '#a3be8c',
    snake: '#b48ead',
    pixelBackground: '#2e3440',
    levels: ['#3b4252', '#526b64', '#72956d', '#a3be8c', '#d8e6bf'],
  }),
  dimmed: palette({
    bg: '#22272e',
    fg: '#adbac7',
    muted: '#909dab',
    border: '#444c56',
    accent: '#57ab5a',
    snake: '#dcbdfb',
    pixelBackground: '#22272e',
    levels: ['#2d333b', '#0e4429', '#006d32', '#26a641', '#39d353'],
  }),
  dracula: palette({
    bg: '#282a36',
    fg: '#f8f8f2',
    muted: '#a6accd',
    border: '#44475a',
    accent: '#ff79c6',
    snake: '#bd93f9',
    pixelBackground: '#282a36',
    levels: ['#343746', '#3e7b59', '#45ac66', '#4ad370', '#50fa7b'],
  }),
  tokyonight: palette({
    bg: '#1a1b26',
    fg: '#c0caf5',
    muted: '#9aa5ce',
    border: '#292e42',
    accent: '#7aa2f7',
    snake: '#bb9af7',
    pixelBackground: '#1a1b26',
    levels: ['#24283b', '#42537d', '#5871ac', '#698ad1', '#7aa2f7'],
  }),
  gruvbox: palette({
    bg: '#282828',
    fg: '#ebdbb2',
    muted: '#bdae93',
    border: '#3c3836',
    accent: '#fabd2f',
    snake: '#d3869b',
    pixelBackground: '#282828',
    levels: ['#3c3836', '#676630', '#86872c', '#9fa129', '#b8bb26'],
  }),
  catppuccin: palette({
    bg: '#1e1e2e',
    fg: '#cdd6f4',
    muted: '#a6adc8',
    border: '#313244',
    accent: '#cba6f7',
    snake: '#f5c2e7',
    pixelBackground: '#1e1e2e',
    levels: ['#313244', '#5a7065', '#779c7c', '#8fc08e', '#a6e3a1'],
  }),
  solarized: palette({
    bg: '#fdf6e3',
    fg: '#073642',
    muted: '#586e75',
    border: '#eee8d5',
    accent: '#268bd2',
    snake: '#d33682',
    pixelBackground: '#fdf6e3',
    levels: ['#eee8d5', '#c9cc8a', '#afb955', '#9aa92b', '#859900'],
  }),
} satisfies Record<string, Palette>);
export type ThemeName = keyof typeof themes;
export const themeNames = Object.freeze(Object.keys(themes) as ThemeName[]);
