import type { Format, RenderOptions, ThemeName } from './types.ts';
export class InputError extends Error {}
export function optionsFrom(params: URLSearchParams, defaultFormat: Format = 'svg'): RenderOptions {
  const username = params.get('username') || undefined;
  if (username && !/^[a-z\d](?:[a-z\d-]{0,37}[a-z\d])?$/i.test(username)) throw new InputError('Invalid GitHub username');
  const theme = params.get('theme') || 'light';
  if (!['light', 'dark'].includes(theme)) throw new InputError('Invalid theme');
  const format = params.get('format') || defaultFormat;
  if (!['svg','png','gif'].includes(format)) throw new InputError('Invalid format');
  const seed = Number(params.get('seed') ?? '1');
  const frames = Number(params.get('frames') ?? '32');
  if (!Number.isInteger(seed) || seed < 0 || seed > 4294967295) throw new InputError('seed must be an unsigned 32-bit integer');
  if (!Number.isInteger(frames) || frames < 2 || frames > 48) throw new InputError('frames must be between 2 and 48');
  return { username, theme: theme as ThemeName, format: format as Format, seed, frames };
}
