import type { ThemeName } from '../core/types.ts';
export const themes = {
  light: { bg: '#ffffff', fg: '#1f2328', muted: '#656d76', border: '#d0d7de', accent: '#1a7f37', levels: ['#ebedf0','#9be9a8','#40c463','#30a14e','#216e39'] },
  dark: { bg: '#0d1117', fg: '#e6edf3', muted: '#8b949e', border: '#30363d', accent: '#3fb950', levels: ['#161b22','#0e4429','#006d32','#26a641','#39d353'] }
} as const;
export function theme(name: ThemeName) { return themes[name]; }
