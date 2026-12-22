import type { Component, RenderContext, ParameterSpec } from '../core/types.ts';
import { InputError, sceneParameters } from '../core/options.ts';
import type { PixelScene, PixelSceneFactory } from './scene.ts';
import { pixelSvg } from '../renderers/svg.ts';
import { encodePng } from '../renderers/png.ts';
import { encodeGif } from '../renderers/gif.ts';
import { resolvePalette, packedColor } from '../themes/index.ts';
import { compositeOpaque } from '../renderers/pixels.ts';
import { loopFrames, wayBack } from '../renderers/loop.ts';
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
    revision: 4,
  });
}
/** Style options every pixel scene accepts. */
export const pixelStyleParameters = {
  bg: { type: 'color', label: 'Background color (or transparent)', default: '', group: 'style' },
} as const satisfies Record<string, ParameterSpec>;
/** General adapter for arbitrary dimensions, async/profile-driven scenes and scene-specific parameters. */
export function definePixelComponent(def: PixelComponentDefinition): Component {
  // Copy definition at creation; later mutation of caller-owned configuration must not change behavior.
  def = { ...def, dimensions: def.dimensions ? { ...def.dimensions } : undefined };
  for (const key of Object.keys(def.parameters ?? {}))
    if (Object.hasOwn(sceneParameters, key) || Object.hasOwn(pixelStyleParameters, key))
      throw new Error(`Reserved pixel parameter: ${key}`);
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
    parameters: { ...def.parameters, ...sceneParameters, ...pixelStyleParameters },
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
        fps = Number(options.params?.fps ?? 8),
        begin = (def.initialTime ?? 1.5) + start;
      // A looping GIF ends by dissolving into the moments just before its first frame, so the scene is
      // sampled from there. Its first frame, like a PNG or SVG, shows the scene at `begin`.
      const back =
        options.format === 'gif' && options.params?.loop !== false
          ? loopFrames(options.frames, fps, begin)
          : 0;
      scene.advance(Math.max(0, begin - back / fps));
      let color = resolvePalette(options.theme, options.params).pixelBackground;
      let transparent = false;
      if (color.length === 9) {
        if (!color.endsWith('00'))
          throw new InputError('Pixel scenes need an opaque bg color, or transparent');
        transparent = true;
        color = color.slice(0, 7);
      }
      const background = transparent ? 0 : packedColor(color);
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
        if (!transparent) {
          for (let i = 0; i < p.length; i++)
            if (p[i] >>> 24 !== 255) p[i] = compositeOpaque(p[i], background);
        } else if (options.format === 'gif') {
          // GIF transparency is all or nothing: keep mostly opaque pixels, drop the rest.
          for (let i = 0; i < p.length; i++) {
            const alpha = p[i] >>> 24;
            if (alpha !== 255 && alpha !== 0) p[i] = alpha >= 128 ? (p[i] | 0xff000000) >>> 0 : 0;
          }
        }
        return p;
      }
      if (options.format === 'gif') {
        const delays = Array.from(
          { length: options.frames },
          (_, i) => Math.round(((i + 1) * 100) / fps) - Math.round((i * 100) / fps),
        );
        function* frames() {
          const before: Uint32Array[] = [],
            tail: Uint32Array[] = [];
          for (let i = 0; i < back; i++) {
            before.push(raster());
            scene.advance(1 / fps);
          }
          const first = raster();
          for (let i = 0; i < options.frames; i++) {
            if (i) scene.advance(1 / fps);
            const frame = i ? raster() : first;
            if (i < options.frames - back) yield frame;
            else tail.push(frame);
          }
          yield* wayBack(tail, before, first, width);
        }
        return {
          contentType: 'image/gif',
          body: encodeGif(frames(), width, height, delays, { transparent }),
        };
      }
      const p = raster();
      if (options.format === 'svg')
        return {
          contentType: 'image/svg+xml',
          body: pixelSvg(p, width, height, title, options.theme, transparent ? 'transparent' : color),
        };
      return { contentType: 'image/png', body: await encodePng(p, width, height) };
    },
  };
}
