import { formats, themeNames } from './types.ts';
import type { Component, Format, RenderOptions, ThemeName, ParameterSpec, ParameterValue } from './types.ts';
export class InputError extends Error {}
export const MAX_QUERY_LENGTH = 4096;
export const MAX_PARAMETERS = 16;
export const sceneParameters = {
  seed: { type: 'integer', label: 'Random seed', default: 1, min: 0, max: 4294967295 },
  frames: { type: 'integer', label: 'GIF frames', default: 32, min: 2, max: 48 },
  fps: { type: 'integer', label: 'Frames per second', default: 8, min: 4, max: 12 },
  start: { type: 'integer', label: 'Start time (seconds)', default: 0, min: 0, max: 48 },
} as const satisfies Record<string, ParameterSpec>;
export function isUsername(value: unknown): value is string {
  return (
    typeof value === 'string' && /^[a-z\d](?:[a-z\d-]{0,37}[a-z\d])?$/i.test(value) && !value.includes('--')
  );
}
function integer(raw: string, name: string, min: number, max: number): number {
  if (!/^-?\d+$/.test(raw)) throw new InputError(`${name} must be an integer`);
  const n = Number(raw);
  if (!Number.isSafeInteger(n) || n < min || n > max)
    throw new InputError(`${name} must be between ${min} and ${max}`);
  return n === 0 ? 0 : n;
}
export function parseValue(name: string, spec: ParameterSpec, raw: string | null): ParameterValue {
  if (raw === null) return spec.default;
  if (spec.type === 'integer') return integer(raw, name, spec.min, spec.max);
  if (spec.type === 'boolean') {
    if (raw === 'true' || raw === '1') return true;
    if (raw === 'false' || raw === '0') return false;
    throw new InputError(`${name} must be true or false`);
  }
  if (spec.type === 'enum') {
    if (!spec.values.includes(raw)) throw new InputError(`Invalid ${name}`);
    return raw;
  }
  if (raw.length > spec.maxLength || (spec.pattern && !new RegExp(spec.pattern, 'u').test(raw)))
    throw new InputError(`Invalid ${name}`);
  return raw;
}
function common(params: URLSearchParams, defaultFormat: Format): RenderOptions {
  const username = params.get('username') || undefined;
  if (username && !isUsername(username)) throw new InputError('Invalid GitHub username');
  const theme = params.get('theme') ?? 'light',
    format = params.get('format') ?? defaultFormat;
  if (!themeNames.includes(theme as ThemeName)) throw new InputError('Invalid theme');
  if (!formats.includes(format as Format)) throw new InputError('Invalid format');
  return { username, theme: theme as ThemeName, format: format as Format, seed: 1, frames: 32 };
}
// Compatibility helper for existing SDK callers. Use componentOptions for new components.
export function optionsFrom(params: URLSearchParams, defaultFormat: Format = 'svg'): RenderOptions {
  if (params.toString().length > MAX_QUERY_LENGTH) throw new InputError('Query too long');
  const base = common(params, defaultFormat),
    extra: Record<string, ParameterValue> = Object.create(null);
  for (const [name, spec] of Object.entries(sceneParameters))
    extra[name] = parseValue(name, spec, params.get(name));
  return {
    ...base,
    seed: extra.seed as number,
    frames: extra.frames as number,
    params: Object.freeze(extra),
  };
}
export function componentOptions(component: Component, params: URLSearchParams): RenderOptions {
  if (params.toString().length > MAX_QUERY_LENGTH) throw new InputError('Query too long');
  const schema = component.parameters ?? {},
    allowed = new Set([
      'theme',
      'format',
      ...(component.requiresProfile ? ['username'] : []),
      ...Object.keys(schema),
    ]),
    seen = new Set<string>();
  for (const [key] of params) {
    if (!allowed.has(key)) throw new InputError(`Unknown parameter: ${key.slice(0, 40)}`);
    if (seen.has(key)) throw new InputError(`Duplicate parameter: ${key}`);
    seen.add(key);
  }
  const base = common(params, component.defaultFormat ?? component.formats[0]);
  if (!component.formats.includes(base.format)) throw new InputError('Unsupported output format');
  if (component.requiresProfile && !base.username) throw new InputError('username is required');
  const extra: Record<string, ParameterValue> = Object.create(null);
  for (const [name, spec] of Object.entries(schema)) extra[name] = parseValue(name, spec, params.get(name));
  const normalized = Object.freeze({
    ...base,
    username: base.username?.toLowerCase(),
    seed: typeof extra.seed === 'number' ? extra.seed : 1,
    frames: typeof extra.frames === 'number' ? extra.frames : 32,
    params: Object.freeze(extra),
  });
  if (canonicalParams(component, normalized).toString().length > MAX_QUERY_LENGTH)
    throw new InputError('Normalized query too long');
  return normalized;
}
function valueFor(name: string, spec: ParameterSpec, options: RenderOptions): ParameterValue {
  const value =
    options.params && Object.hasOwn(options.params, name)
      ? options.params[name]
      : name === 'seed' && spec.type === 'integer' && spec.max === sceneParameters.seed.max
        ? options.seed
        : name === 'frames' && spec.type === 'integer' && spec.max === sceneParameters.frames.max
          ? options.frames
          : spec.default;
  if (typeof value !== typeof spec.default) throw new InputError(`Invalid value type: ${name}`);
  return value;
}
export function canonicalParams(component: Component, options: RenderOptions): URLSearchParams {
  const out = new URLSearchParams({ theme: options.theme, format: options.format });
  if (component.requiresProfile && options.username) out.set('username', options.username.toLowerCase());
  // Omit defaults so an accepted request cannot expand into an oversized canonical query.
  // Cache revision changes when defaults change.
  for (const [name, spec] of Object.entries(component.parameters ?? {}).sort(([a], [b]) =>
    a.localeCompare(b),
  )) {
    const value = valueFor(name, spec, options);
    if (value !== spec.default) out.set(name, String(value));
  }
  return out;
}
export function assetPath(component: Component, options: RenderOptions): string | undefined {
  if (component.execution !== 'pre-rendered' || component.requiresProfile) return undefined;
  for (const [name, spec] of Object.entries(component.parameters ?? {}))
    if (valueFor(name, spec, options) !== spec.default) return undefined;
  return `/generated/${component.id}-${options.theme}.${options.format}`;
}
