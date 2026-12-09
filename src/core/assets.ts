import type { Registry } from './registry.ts';
import type { RenderOptions } from './types.ts';
import { themeNames } from './types.ts';
import { componentOptions, assetPath } from './options.ts';
export interface AssetVariant {
  id: string;
  path: string;
  options: RenderOptions;
}
export function planAssets(registry: Registry): AssetVariant[] {
  const variants: AssetVariant[] = [];
  for (const component of registry.list()) {
    if (component.execution !== 'pre-rendered') continue;
    for (const theme of themeNames)
      for (const format of component.formats) {
        const options = componentOptions(component, new URLSearchParams({ theme, format }));
        const path = assetPath(component, options);
        if (!path) throw new Error(`Invalid default asset declaration: ${component.id}`);
        variants.push({ id: component.id, path, options });
      }
  }
  return variants;
}
