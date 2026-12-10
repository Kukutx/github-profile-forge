import { InputError, componentOptions, canonicalParams, MAX_PARAMETERS, parseValue } from './options.ts';
import { formats } from './types.ts';
import { renderProvider } from './data.ts';
import type {
  Component,
  RenderOptions,
  ResolvedOptions,
  RenderResult,
  ParameterSpec,
  DataSource,
} from './types.ts';
const reserved = new Set([
  'username',
  'theme',
  'format',
  '__proto__',
  'constructor',
  'prototype',
  'out',
  'help',
  'toString',
  'valueOf',
  'hasOwnProperty',
]);
const policies = new Set(['dynamic', 'pre-rendered', 'compute']);
const capabilities = new Set(['calendar', 'overview']);
const reservedIds = new Set(['components', 'manifest']);
const groups = new Set(['content', 'style']);
/** Whether a value is a language tag in its canonical spelling, such as zh-CN or pt-BR. */
function canonicalTag(value: string): boolean {
  try {
    return Intl.getCanonicalLocales(value)[0] === value;
  } catch {
    return false;
  }
}
function validateSpec(key: string, spec: ParameterSpec) {
  if (
    !spec ||
    typeof spec !== 'object' ||
    !['integer', 'enum', 'boolean', 'string', 'color', 'set'].includes(spec.type) ||
    typeof spec.label !== 'string' ||
    !spec.label.trim() ||
    spec.label.length > 120 ||
    (spec.group !== undefined && !groups.has(spec.group)) ||
    (spec.formats !== undefined &&
      (!Array.isArray(spec.formats) ||
        !spec.formats.length ||
        spec.formats.some((f) => !formats.includes(f)) ||
        new Set(spec.formats).size !== spec.formats.length))
  )
    throw new Error(`Invalid parameter schema: ${key}`);
  if (
    spec.type === 'integer' &&
    (!Number.isSafeInteger(spec.default) ||
      !Number.isSafeInteger(spec.min) ||
      !Number.isSafeInteger(spec.max) ||
      spec.default < spec.min ||
      spec.default > spec.max)
  )
    throw new Error(`Invalid integer schema: ${key}`);
  if (
    spec.type === 'enum' &&
    (!Array.isArray(spec.values) ||
      !spec.values.length ||
      spec.values.length > 64 ||
      spec.values.some((v) => typeof v !== 'string' || v.length > 120) ||
      !spec.values.includes(spec.default) ||
      // Requests match choices in any case, so two values may not differ only in case.
      new Set(spec.values.map((v) => v.toLowerCase())).size !== spec.values.length ||
      (spec.match !== undefined && (spec.match !== 'language' || !spec.values.every(canonicalTag))))
  )
    throw new Error(`Invalid enum schema: ${key}`);
  if (spec.type === 'boolean' && typeof spec.default !== 'boolean')
    throw new Error(`Invalid boolean schema: ${key}`);
  if (
    spec.type === 'string' &&
    (typeof spec.default !== 'string' ||
      !Number.isSafeInteger(spec.maxLength) ||
      spec.maxLength < 0 ||
      spec.maxLength > 512 ||
      spec.default.length > spec.maxLength ||
      (spec.pattern !== undefined &&
        (typeof spec.pattern !== 'string' ||
          spec.pattern.length > 256 ||
          !new RegExp(spec.pattern, 'u').test(spec.default))))
  )
    throw new Error(`Invalid string schema: ${key}`);
  if (spec.type === 'color' && typeof spec.default !== 'string')
    throw new Error(`Invalid color schema: ${key}`);
  if (
    spec.type === 'set' &&
    (!Array.isArray(spec.values) ||
      !spec.values.length ||
      spec.values.length > 32 ||
      spec.values.some((v) => typeof v !== 'string' || !/^[a-z][a-z0-9_-]{0,31}$/.test(v)) ||
      new Set(spec.values).size !== spec.values.length ||
      typeof spec.default !== 'string')
  )
    throw new Error(`Invalid set schema: ${key}`);
  // Defaults must already be in normalized form, so an omitted and an explicit default share a cache key.
  if (parseValue(key, spec, String(spec.default)) !== spec.default)
    throw new Error(`Parameter default is not in normalized form: ${key}`);
}
function publicSpec(spec: ParameterSpec): ParameterSpec {
  const { label } = spec;
  return Object.freeze({
    ...describe(),
    ...(spec.group ? { group: spec.group } : {}),
    ...(spec.formats ? { formats: Object.freeze([...spec.formats]) } : {}),
  });
  function describe(): ParameterSpec {
    return specFields(spec, label);
  }
}
function specFields(spec: ParameterSpec, label: string): ParameterSpec {
  switch (spec.type) {
    case 'integer':
      return Object.freeze({ type: spec.type, label, default: spec.default, min: spec.min, max: spec.max });
    case 'enum':
      return Object.freeze({
        type: spec.type,
        label,
        default: spec.default,
        values: Object.freeze([...spec.values]),
        ...(spec.match ? { match: spec.match } : {}),
      });
    case 'boolean':
      return Object.freeze({ type: spec.type, label, default: spec.default });
    case 'string':
      return Object.freeze({
        type: spec.type,
        label,
        default: spec.default,
        maxLength: spec.maxLength,
        pattern: spec.pattern,
      });
    case 'color':
      return Object.freeze({ type: spec.type, label, default: spec.default });
    case 'set':
      return Object.freeze({
        type: spec.type,
        label,
        default: spec.default,
        values: Object.freeze([...spec.values]),
      });
  }
}
/** Combine light and dark renders of the same SVG into one image that follows prefers-color-scheme. */
export function mergeColorSchemes(light: string, dark: string): string {
  const parse = (svg: string) => {
    const open = /^\s*(<svg(?:\s[^>]*)?>)/.exec(svg);
    const close = svg.lastIndexOf('</svg>');
    if (!open || close < 0) throw new Error('Component returned invalid SVG structure');
    let inner = svg.slice(open[0].length, close);
    let title = '';
    inner = inner.replace(/^<title>[\s\S]*?<\/title>/, (match) => {
      title = match;
      return '';
    });
    return { open: open[1], title, inner };
  };
  const a = parse(light);
  const b = parse(dark);
  if (a.open !== b.open) throw new Error('theme=auto needs light and dark renders of the same size');
  // Both copies share one document: rename the dark copy's ids so its references stay its own. Only
  // tags are rewritten, never text: ids, url(#id), href="#id" and SMIL begin/end="id.event". CSS id
  // selectors inside a component's own <style> are not renamed; components style through attributes.
  const ids = new Set(Array.from(b.inner.matchAll(/\sid="([^"]+)"/g), (m) => m[1]));
  const renamed = (id: string) => (ids.has(id) ? `pf-dark-${id}` : id);
  if (ids.size)
    b.inner = b.inner.replace(/<[^>]*>/g, (tag) =>
      tag
        .replace(/(\sid="|url\(#|href="#)([^")]+)/g, (_match, lead: string, id: string) => lead + renamed(id))
        .replace(/(\s(?:begin|end)=")([^"]*)/g, (_match, lead: string, value: string) =>
          lead.concat(
            value.replace(/(^|;)(\s*)([^;\s.]+)\./g, (_m, sep, space, id) => `${sep}${space}${renamed(id)}.`),
          ),
        ),
    );
  return (
    `${a.open}${a.title}<style>.pf-scheme-dark{display:none}` +
    '@media (prefers-color-scheme:dark){.pf-scheme-light{display:none}.pf-scheme-dark{display:inline}}</style>' +
    `<g class="pf-scheme-light">${a.inner}</g><g class="pf-scheme-dark">${b.inner}</g></svg>`
  );
}
function validateImage(result: RenderResult, format: string) {
  const expected = format === 'svg' ? 'image/svg+xml' : `image/${format}`;
  if (
    !result ||
    result.contentType !== expected ||
    (format === 'svg' ? typeof result.body !== 'string' : !(result.body instanceof Uint8Array))
  )
    throw new Error('Component returned an invalid output');
  const size =
    typeof result.body === 'string' ? new TextEncoder().encode(result.body).length : result.body.byteLength;
  if (size === 0 || size > 16 * 1024 * 1024) throw new Error('Component output outside size budget');
  if (typeof result.body === 'string') {
    // A structural contract, not an SVG sanitizer. Component code is trusted.
    if (!/^\s*<svg(?:\s|>)/.test(result.body) || !/<\/svg>\s*$/.test(result.body))
      throw new Error('Component returned invalid SVG structure');
  } else {
    const b = result.body;
    if (format === 'png' && (b.length < 33 || ![137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => b[i] === v)))
      throw new Error('Component returned invalid PNG signature');
    if (
      format === 'gif' &&
      (b.length < 14 ||
        !/^GIF8[79]a$/.test(String.fromCharCode(...b.subarray(0, 6))) ||
        b[b.length - 1] !== 0x3b)
    )
      throw new Error('Component returned invalid GIF signature');
  }
}
export class Registry {
  private readonly items = new Map<string, Component>();
  register(component: Component): this {
    if (
      !component ||
      typeof component.id !== 'string' ||
      !/^[a-z][a-z0-9-]{0,63}$/.test(component.id) ||
      reservedIds.has(component.id) ||
      this.items.has(component.id)
    )
      throw new Error('Invalid, reserved or duplicate component ID');
    if (
      typeof component.title !== 'string' ||
      !component.title.trim() ||
      component.title.length > 120 ||
      typeof component.render !== 'function' ||
      typeof component.requiresProfile !== 'boolean'
    )
      throw new Error('Invalid component declaration');
    if (
      component.description !== undefined &&
      (typeof component.description !== 'string' || component.description.length > 1000)
    )
      throw new Error('Invalid component description');
    if (
      !Array.isArray(component.formats) ||
      !component.formats.length ||
      new Set(component.formats).size !== component.formats.length ||
      component.formats.some((f) => !formats.includes(f))
    )
      throw new Error(`Invalid formats: ${component.id}`);
    if (
      (component.defaultFormat !== undefined && !component.formats.includes(component.defaultFormat)) ||
      (component.previewFormat !== undefined && !component.formats.includes(component.previewFormat))
    )
      throw new Error('Invalid format defaults');
    if (component.execution !== undefined && !policies.has(component.execution))
      throw new Error('Invalid execution policy');
    if (component.execution === 'pre-rendered' && component.requiresProfile)
      throw new Error('Profile-dependent components cannot be pre-rendered without a profile');
    if (
      component.parameters !== undefined &&
      (!component.parameters ||
        typeof component.parameters !== 'object' ||
        Array.isArray(component.parameters))
    )
      throw new Error('Invalid parameter map');
    const entries = Object.entries(component.parameters ?? {});
    if (entries.length > MAX_PARAMETERS) throw new Error('Too many component parameters');
    for (const [key, spec] of entries) {
      if (!/^[a-z][a-z0-9_-]{0,31}$/.test(key) || reserved.has(key) || Object.hasOwn(Object.prototype, key))
        throw new Error(`Invalid parameter: ${key}`);
      validateSpec(key, spec);
    }
    if (
      component.category !== undefined &&
      (typeof component.category !== 'string' || !/^[a-z][a-z0-9-]{0,31}$/.test(component.category))
    )
      throw new Error('Invalid component category');
    if (
      component.cacheMaxAgeSeconds !== undefined &&
      (!Number.isSafeInteger(component.cacheMaxAgeSeconds) ||
        component.cacheMaxAgeSeconds < 0 ||
        component.cacheMaxAgeSeconds > 86400)
    )
      throw new Error('Invalid cache lifetime');
    if (component.edgeCache !== undefined && typeof component.edgeCache !== 'boolean')
      throw new Error('Invalid cache policy');
    if (
      component.revision !== undefined &&
      (!Number.isSafeInteger(component.revision) || component.revision < 1)
    )
      throw new Error('Invalid component revision');
    if (
      component.dimensions &&
      (!Number.isSafeInteger(component.dimensions.width) ||
        !Number.isSafeInteger(component.dimensions.height) ||
        component.dimensions.width < 1 ||
        component.dimensions.height < 1 ||
        component.dimensions.width > 8192 ||
        component.dimensions.height > 8192)
    )
      throw new Error('Invalid component dimensions');
    if (
      component.dataNeeds !== undefined &&
      (!Array.isArray(component.dataNeeds) ||
        new Set(component.dataNeeds).size !== component.dataNeeds.length ||
        component.dataNeeds.some((x) => !capabilities.has(x)) ||
        (component.dataNeeds.length && !component.requiresProfile))
    )
      throw new Error('Invalid data dependencies');
    const parameters = Object.freeze(
      Object.assign(Object.create(null), Object.fromEntries(entries.map(([k, s]) => [k, publicSpec(s)]))),
    );
    // Explicit allowlisted fields keep internal properties and accidental secrets out of the public manifest.
    const {
      id,
      title,
      description,
      category,
      defaultFormat,
      previewFormat,
      requiresProfile,
      execution,
      revision,
      cacheMaxAgeSeconds,
      edgeCache,
      render,
    } = component;
    this.items.set(
      id,
      Object.freeze({
        id,
        title,
        description,
        category,
        defaultFormat,
        previewFormat,
        requiresProfile,
        execution,
        revision,
        cacheMaxAgeSeconds,
        edgeCache,
        render,
        formats: Object.freeze([...component.formats]),
        parameters,
        dataNeeds: component.dataNeeds ? Object.freeze([...component.dataNeeds]) : undefined,
        dimensions: component.dimensions
          ? Object.freeze({ width: component.dimensions.width, height: component.dimensions.height })
          : undefined,
      }),
    );
    return this;
  }
  get(id: string): Component | undefined {
    return this.items.get(id);
  }
  list(): readonly Component[] {
    return [...this.items.values()];
  }
  options(id: string, params: URLSearchParams) {
    const c = this.get(id);
    if (!c) throw new InputError('Unknown component');
    return componentOptions(c, params);
  }
  async render(
    id: string,
    context: { options: RenderOptions; provider?: DataSource },
  ): Promise<RenderResult> {
    const component = this.get(id);
    if (!component) throw new InputError('Unknown component');
    if (!component.formats.includes(context.options.format))
      throw new InputError('Unsupported output format');
    if (component.requiresProfile && !context.options.username) throw new InputError('username is required');
    if (component.requiresProfile && !context.provider)
      throw new Error('GitHub data provider is not configured');
    const options = componentOptions(component, canonicalParams(component, context.options));
    const provider = component.requiresProfile
      ? renderProvider(context.provider!, options.username!)
      : undefined;
    if (options.theme === 'auto') {
      // One render-scoped provider serves both variants, so data is loaded once.
      const [light, dark] = await Promise.all(
        (['light', 'dark'] as const).map(async (theme) => {
          const variant = await component.render({ options: Object.freeze({ ...options, theme }), provider });
          validateImage(variant, 'svg');
          return variant.body as string;
        }),
      );
      const result = { contentType: 'image/svg+xml', body: mergeColorSchemes(light, dark) };
      validateImage(result, 'svg');
      return result;
    }
    const result = await component.render({ options: options as ResolvedOptions, provider });
    validateImage(result, options.format);
    return result;
  }
}
