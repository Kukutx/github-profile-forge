import type { Registry } from './registry.ts';
import { VERSION, MANIFEST_VERSION } from './version.ts';
import { themes, themeNames } from '../themes/index.ts';
import { formats } from './types.ts';
import { MAX_QUERY_LENGTH, MAX_PARAMETERS } from './options.ts';
export function componentManifest(registry: Registry) {
  return registry.list().map(({ render, ...metadata }) => ({
    ...metadata,
    execution: metadata.execution ?? 'dynamic',
    parameters: metadata.parameters ?? {},
    defaultFormat: metadata.defaultFormat ?? metadata.formats[0],
  }));
}
export function manifest(registry: Registry) {
  return {
    schemaVersion: MANIFEST_VERSION,
    version: VERSION,
    formats,
    themes: themeNames.map((id) => ({ id, ...themes[id] })),
    limits: { queryLength: MAX_QUERY_LENGTH, componentParameters: MAX_PARAMETERS },
    components: componentManifest(registry),
  };
}
