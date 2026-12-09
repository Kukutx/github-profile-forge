import type { Component, RenderContext, ParameterSpec } from '../core/types.ts';
import { sceneParameters } from '../core/options.ts';
import type { PixelScene, PixelSceneFactory } from './scene.ts';
import { pixelSvg } from '../renderers/svg.ts';
import { encodePng } from '../renderers/png.ts';
import { encodeGif } from '../renderers/gif.ts';
import { theme, packedColor } from '../themes/index.ts';
import { compositeOpaque } from '../renderers/pixels.ts';
export interface PixelComponentDefinition {
  id: string;
  title: string;
  description: string;
  create(context: RenderContext): PixelScene | Promise<PixelScene>;
  dimensions?: { width: number; height: number };
  initialTime?: number;
  requiresProfile?: boolean;
  dataNeeds?: Component['dataNeeds'];
  execution?: Component['execution'];
  parameters?: Readonly<Record<string, ParameterSpec>>;
  revision?: number;
}
/** Convenience adapter for original, profile-independent 360 × 280 scenes. */
export function pixelComponent(
  id: string,
  title: string,
  description: string,
  create: PixelSceneFactory,
  initialTime = 1.5,
): Component {
  return definePixelComponent({
    id,
    title,
    description,
    create: (c) => create(c.options.seed),
    dimensions: { width: 360, height: 280 },
    initialTime,
    revision: 3,
  });
}
/** General adapter for arbitrary dimensions, async/profile-driven scenes and scene-specific parameters. */
export function definePixelComponent(def: PixelComponentDefinition): Component {
  // Copy definition at creation; later mutation of caller-owned configuration must not change behavior.
  def = { ...def, dimensions: def.dimensions ? { ...def.dimensions } : undefined };
  for (const key of Object.keys(def.parameters ?? {}))
    if (Object.hasOwn(sceneParameters, key)) throw new Error(`Reserved pixel parameter: ${key}`);
  if (
    def.initialTime !== undefined &&
    (!Number.isFinite(def.initialTime) || def.initialTime < 0 || def.initialTime > 12)
  )
    throw new Error('Invalid scene initial time');
  const { id, title, description } = def,
    requiresProfile = def.requiresProfile ?? false;
  return {
    id,
    title,
    description,
    category: 'pixel',
    execution: def.execution ?? (requiresProfile ? 'compute' : 'pre-rendered'),
    formats: ['png', 'gif', 'svg'],
    defaultFormat: 'png',
    previewFormat: 'gif',
    requiresProfile,
    dataNeeds: def.dataNeeds,
    parameters: { ...def.parameters, ...sceneParameters },
    dimensions: def.dimensions,
    revision: def.revision ?? 1,
    async render(context) {
      const { options } = context,
        scene = await def.create(context),
        { width, height } = scene;
      if (
        !Number.isInteger(width) ||
        !Number.isInteger(height) ||
        width < 1 ||
        height < 1 ||
        width * height > 262144
      )
        throw new Error('Scene exceeds pixel budget');
      if (def.dimensions && (def.dimensions.width !== width || def.dimensions.height !== height))
        throw new Error('Scene dimensions do not match metadata');
      const start = Number(options.params?.start ?? 0),
        fps = Number(options.params?.fps ?? 8);
      scene.advance((def.initialTime ?? 1.5) + start);
      const background = packedColor(theme(options.theme).pixelBackground);
      function raster() {
        const frame = scene.render();
        if (!(frame instanceof Uint32Array) || frame.length !== width * height)
          throw new Error('Invalid scene frame');
        const p = frame.slice();
        if (background !== 0xffffffff) {
          const mask = scene.backgroundMask?.();
          if (mask && mask.length !== p.length) throw new Error('Invalid scene background mask');
          for (let i = 0; i < p.length; i++) if (p[i] === 0xffffffff && (!mask || mask[i])) p[i] = background;
        }
        for (let i = 0; i < p.length; i++) if (p[i] >>> 24 !== 255) p[i] = compositeOpaque(p[i], background);
        return p;
      }
      if (options.format === 'gif') {
        const delays = Array.from(
          { length: options.frames },
          (_, i) => Math.round(((i + 1) * 100) / fps) - Math.round((i * 100) / fps),
        );
        function* frames() {
          for (let i = 0; i < options.frames; i++) {
            yield raster();
            if (i + 1 < options.frames) scene.advance(1 / fps);
          }
        }
        return { contentType: 'image/gif', body: encodeGif(frames(), width, height, delays) };
      }
      const p = raster();
      if (options.format === 'svg')
        return { contentType: 'image/svg+xml', body: pixelSvg(p, width, height, title, options.theme) };
      return { contentType: 'image/png', body: await encodePng(p, width, height) };
    },
  };
}
