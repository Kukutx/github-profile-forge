import { parseArgs } from 'node:util';
import type { Registry } from './registry.ts';
import { componentOptions, InputError } from './options.ts';
import type { Component, RenderOptions } from './types.ts';
export type Invocation =
  | { kind: 'list' }
  | { kind: 'help'; component: Component }
  | { kind: 'render'; component: Component; options: RenderOptions; out: string };
export function parseInvocation(registry: Registry, args: readonly string[]): Invocation {
  const [id, ...argv] = args;
  if (!id || id === '--help' || id === '--list') {
    if (argv.length) throw new InputError('Unexpected CLI arguments');
    return { kind: 'list' };
  }
  const component = registry.get(id);
  if (!component) throw new InputError(`Unknown component: ${id}`);
  const keys = [
    'theme',
    'format',
    ...(component.requiresProfile ? ['username'] : []),
    ...Object.keys(component.parameters ?? {}),
  ];
  const { values, tokens } = parseArgs({
    args: argv,
    allowPositionals: false,
    strict: true,
    tokens: true,
    options: {
      ...Object.fromEntries(keys.map((key) => [key, { type: 'string' as const }])),
      out: { type: 'string' },
      help: { type: 'boolean' },
    },
  });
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
  const options = componentOptions(component, params),
    out = String(values.out ?? `output/${id}.${options.format}`);
  if (!out) throw new InputError('Output path is empty');
  return { kind: 'render', component, options, out };
}
