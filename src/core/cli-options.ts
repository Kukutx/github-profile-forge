import { parseArgs } from 'node:util';
import { extname } from 'node:path';
import type { Registry } from './registry.ts';
import { componentOptions, InputError } from './options.ts';
import { formats } from './types.ts';
import type { Component, Format, RenderOptions } from './types.ts';
export type Invocation =
  | { kind: 'list' }
  | { kind: 'help'; component: Component }
  | { kind: 'render'; component: Component; options: RenderOptions; out: string };
/**
 * Joins `--name value` into `--name=value`, so values may start with '-', and lets a boolean parameter
 * be given alone (`--motion`) or negated (`--no-motion`).
 */
function normalizeArguments(
  argv: readonly string[],
  names: ReadonlySet<string>,
  booleans: ReadonlySet<string>,
) {
  const out: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const name = arg.startsWith('--') && !arg.includes('=') ? arg.slice(2) : undefined;
    if (name?.startsWith('no-') && booleans.has(name.slice(3))) {
      out.push(`--${name.slice(3)}=false`);
      continue;
    }
    if (name === undefined || !names.has(name)) {
      out.push(arg);
      continue;
    }
    const next = argv[i + 1];
    if (next !== undefined && !next.startsWith('--')) {
      out.push(`--${name}=${next}`);
      i++;
    } else if (booleans.has(name)) out.push(`--${name}=true`);
    else throw new InputError(`--${name} needs a value`);
  }
  return out;
}
export function parseInvocation(registry: Registry, args: readonly string[]): Invocation {
  const [id, ...argv] = args;
  if (!id || id === '--help' || id === '--list') {
    if (argv.length) throw new InputError('Unexpected CLI arguments');
    return { kind: 'list' };
  }
  const component = registry.get(id);
  if (!component) throw new InputError(`Unknown component: ${id}; run without arguments to list them`);
  const schema = component.parameters ?? {};
  const keys = [
    'theme',
    'format',
    ...(component.requiresProfile ? ['username'] : []),
    ...Object.keys(schema),
  ];
  const booleans = new Set(Object.keys(schema).filter((key) => schema[key].type === 'boolean'));
  let parsed: ReturnType<typeof parseArgs>;
  try {
    parsed = parseArgs({
      args: normalizeArguments(argv, new Set([...keys, 'out']), booleans),
      allowPositionals: false,
      strict: true,
      tokens: true,
      options: {
        ...Object.fromEntries(keys.map((key) => [key, { type: 'string' as const }])),
        out: { type: 'string' },
        help: { type: 'boolean' },
      },
    });
  } catch (error) {
    // parseArgs errors name the problem in one line; keep them as user errors.
    throw new InputError((error as Error).message);
  }
  const { values, tokens = [] } = parsed;
  const seen = new Set<string>();
  for (const token of tokens)
    if (token.kind === 'option') {
      if (seen.has(token.name)) throw new InputError(`Duplicate CLI argument: ${token.name}`);
      seen.add(token.name);
    }
  if (values.help) return { kind: 'help', component };
  const params = new URLSearchParams(),
    dynamicValues = values as Record<string, string | boolean | undefined>;
  for (const key of keys)
    if (typeof dynamicValues[key] === 'string') params.set(key, dynamicValues[key] as string);
  const options = componentOptions(component, params);
  let out = String(values.out ?? `output/${id}.${options.format}`);
  if (!out) throw new InputError('Output path is empty');
  // A folder gets the default file name; a file name must match the format.
  if (/[\\/]$/.test(out)) out += `${id}.${options.format}`;
  const extension = extname(out).slice(1).toLowerCase();
  if (formats.includes(extension as Format) && extension !== options.format)
    throw new InputError(
      component.formats.includes(extension as Format)
        ? `--out ends in .${extension} but the format is ${options.format}; pass --format ${extension}`
        : `--out ends in .${extension}, but ${id} makes only ${component.formats.join(', ')}; end it in .${options.format}`,
    );
  return { kind: 'render', component, options, out };
}
