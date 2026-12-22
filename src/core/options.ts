import { formats, themeNames } from './types.ts';
import type { Component, Format, RenderOptions, ThemeMode, ParameterSpec, ParameterValue } from './types.ts';
export class InputError extends Error {}
export const MAX_QUERY_LENGTH = 4096;
export const MAX_PARAMETERS = 24;
export const sceneParameters = {
  seed: { type: 'integer', label: 'Random seed', default: 1, min: 0, max: 4294967295 },
  frames: { type: 'integer', label: 'GIF frames', default: 32, min: 2, max: 48, formats: ['gif'] },
  fps: { type: 'integer', label: 'Frames per second', default: 8, min: 4, max: 12, formats: ['gif'] },
  start: { type: 'integer', label: 'Start time (seconds)', default: 0, min: 0, max: 48 },
  loop: { type: 'boolean', label: 'Seamless loop', default: true, formats: ['gif'] },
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
    const value = raw.toLowerCase();
    if (value === 'true' || value === '1') return true;
    if (value === 'false' || value === '0') return false;
    throw new InputError(`${name} must be true or false`);
  }
  if (spec.type === 'enum') {
    // Choices match regardless of case and normalize to their declared spelling.
    const value =
      spec.values.find((v) => v.toLowerCase() === raw.toLowerCase()) ??
      (spec.match === 'language' ? matchLanguage(raw, spec.values) : undefined);
    if (value === undefined) throw new InputError(oneOf(name, spec.values));
    return value;
  }
  if (spec.type === 'color') {
    const color = normalizeColor(raw);
    if (color === undefined)
      throw new InputError(`${name} must be a hex color such as 0969da, or transparent`);
    return color;
  }
  if (spec.type === 'set') return normalizeSet(name, spec.values, raw);
  if (raw.length > spec.maxLength || (spec.pattern && !new RegExp(spec.pattern, 'u').test(raw)))
    throw new InputError(`Invalid ${name}`);
  return raw;
}
/**
 * Accepts 3, 4, 6 or 8 hex digits with an optional '#', or 'transparent'. Returns lowercase rrggbb or
 * rrggbbaa without '#', '' for an empty value (keep the theme color), or undefined when invalid.
 */
export function normalizeColor(raw: string): string | undefined {
  const value = raw.trim().toLowerCase();
  if (value === '') return '';
  if (value === 'transparent') return '00000000';
  const match = /^#?([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(value);
  if (!match) return undefined;
  let hex = match[1];
  if (hex.length <= 4) hex = [...hex].map((c) => c + c).join('');
  return hex.length === 8 && hex.endsWith('ff') ? hex.slice(0, 6) : hex;
}
/** "a, b or c" when the choices are few and short enough for an error card, otherwise undefined. */
function listed(values: readonly string[]): string | undefined {
  const text = values.length > 1 ? `${values.slice(0, -1).join(', ')} or ${values.at(-1)}` : values[0];
  return values.length <= 12 && text.length <= 120 ? text : undefined;
}
/** The message for a value outside a list: it names the choices, so an error card says what to write. */
function oneOf(name: string, values: readonly string[]): string {
  const choices = listed(values);
  return choices === undefined ? `Invalid ${name}` : `${name} must be ${choices}`;
}
/**
 * Spellings that are not the language's tag but are common in profile README tools: github-readme-stats
 * writes cn for Simplified Chinese and kr for Korean (the tag of Kanuri), and jp is a frequent slip.
 */
const languageAliases: Readonly<Record<string, string>> = Object.freeze({ cn: 'zh-CN', kr: 'ko', jp: 'ja' });
/** A tag's language with its likely script and region (zh: zh, Hans, CN), or undefined for a non-tag. */
function maximized(tag: string): { language: string; script?: string; region?: string } | undefined {
  try {
    const { language, script, region } = new Intl.Locale(tag).maximize();
    return { language, script, region };
  } catch {
    return undefined;
  }
}
type Declared = readonly { value: string; language: string; script?: string; region?: string }[];
/** Declared tags, maximized once per published list: the registry freezes its lists. */
const declaredTags = new WeakMap<readonly string[], Declared>();
function declared(values: readonly string[]): Declared {
  const known = declaredTags.get(values);
  if (known) return known;
  const tags = values.flatMap((value) => {
    const locale = maximized(value);
    return locale ? [{ value, ...locale }] : [];
  });
  // A list that may still change is worked out again on each call.
  if (Object.isFrozen(values)) declaredTags.set(values, tags);
  return tags;
}
/**
 * The declared language tag that serves a requested one: the same language and script, preferring the
 * same region. So zh, zh_cn and zh-Hans give zh-CN; zh-HK and zh-Hant give zh-TW; pt and pt-PT give
 * pt-BR; en-US and en-GB give en. Undefined when no declared tag has that language and script.
 */
export function matchLanguage(raw: string, values: readonly string[]): string | undefined {
  const tag = raw.trim().replaceAll('_', '-');
  if (!tag || tag.length > 64) return undefined;
  const alias = tag.toLowerCase();
  const wanted = maximized(Object.hasOwn(languageAliases, alias) ? languageAliases[alias] : tag);
  if (!wanted) return undefined;
  const same = declared(values).filter(
    (locale) => locale.language === wanted.language && locale.script === wanted.script,
  );
  return (same.find((locale) => locale.region === wanted.region) ?? same[0])?.value;
}
function normalizeSet(name: string, values: readonly string[], raw: string): string {
  const chosen = new Set<string>();
  for (const part of raw.split(',')) {
    const value = part.trim().toLowerCase();
    if (value === '') continue;
    if (!values.includes(value)) {
      const choices = listed(values);
      throw new InputError(
        `Invalid ${name} value: ${value.slice(0, 40)}${choices === undefined ? '' : `; use ${choices}`}`,
      );
    }
    chosen.add(value);
  }
  return values.filter((value) => chosen.has(value)).join(',');
}
/** Theme names a request may use: every catalog theme, and 'auto' for SVG output. */
export const themeModes: readonly ThemeMode[] = Object.freeze([...themeNames, 'auto'] as ThemeMode[]);
function common(
  params: URLSearchParams,
  defaultFormat: Format,
  readUsername = true,
  allowedFormats: readonly Format[] = formats,
): RenderOptions {
  const username = (readUsername && params.get('username')) || undefined;
  if (username && !isUsername(username)) throw new InputError('Invalid GitHub username');
  const theme = (params.get('theme') ?? 'light').toLowerCase(),
    format = (params.get('format') ?? defaultFormat).toLowerCase();
  if (!themeModes.includes(theme as ThemeMode)) throw new InputError(oneOf('theme', themeModes));
  if (!allowedFormats.includes(format as Format)) throw new InputError(oneOf('format', allowedFormats));
  if (theme === 'auto' && format !== 'svg')
    throw new InputError(
      'theme=auto needs SVG; for PNG or GIF use theme=light and theme=dark in a <picture>',
    );
  return { username, theme: theme as ThemeMode, format: format as Format, seed: 1, frames: 32 };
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
    seen = new Set<string>(),
    requested = (params.get('format') ?? component.defaultFormat ?? component.formats[0]).toLowerCase(),
    applies = (key: string) => !schema[key]?.formats || schema[key].formats.includes(requested as Format);
  // Unknown names are ignored, as image services commonly do: README authors add cache busters such
  // as v=2 and paste parameters from other tools. They never reach the cache key. So are parameters
  // for another format, such as GIF frames on a PNG.
  for (const [key] of params) {
    if (!allowed.has(key) || !applies(key)) continue;
    if (seen.has(key)) throw new InputError(`Duplicate parameter: ${key}`);
    seen.add(key);
  }
  const base = common(
    params,
    component.defaultFormat ?? component.formats[0],
    component.requiresProfile,
    component.formats,
  );
  if (component.requiresProfile && !base.username) throw new InputError('username is required');
  const extra: Record<string, ParameterValue> = Object.create(null);
  for (const [name, spec] of Object.entries(schema))
    extra[name] =
      spec.formats && !spec.formats.includes(base.format)
        ? spec.default
        : parseValue(name, spec, params.get(name));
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
  if (component.execution !== 'pre-rendered' || component.requiresProfile || options.theme === 'auto')
    return undefined;
  for (const [name, spec] of Object.entries(component.parameters ?? {}))
    if (valueFor(name, spec, options) !== spec.default) return undefined;
  return `/generated/${component.id}-${options.theme}.${options.format}`;
}
