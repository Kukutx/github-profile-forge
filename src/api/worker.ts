import {
  handle,
  resolveImage,
  renderImage,
  asError,
  conditionalResponse,
  imageError,
  isImageResponse,
} from './handler.ts';
import { githubProvider, cachedProvider } from '../providers/github.ts';
import type { Registry } from '../core/registry.ts';
import type { ImageRequest } from './handler.ts';
import type { DataProvider } from '../core/types.ts';

export interface WorkerEnv {
  GITHUB_TOKEN?: string;
  ALLOW_PIXEL_RENDER?: string;
  PROFILE_ALLOWLIST?: string;
  CACHE_NAMESPACE?: string;
  VERSION_METADATA?: { id: string };
  ASSETS: { fetch(request: Request): Promise<Response> };
  RENDER_LIMITER?: { limit(options: { key: string }): Promise<{ success: boolean }> };
}
export interface WorkerContext {
  waitUntil(p: Promise<unknown>): void;
}
export interface ImageCache {
  match(key: Request): Promise<Response | undefined>;
  put(key: Request, value: Response): Promise<void>;
}
interface WorkerDependencies {
  registry?: Registry;
  getCache?: () => ImageCache | undefined;
  createProvider?: (token: string) => DataProvider;
}
export function createWorker(dependencies: WorkerDependencies = {}) {
  const getCache =
    dependencies.getCache ??
    (() => (globalThis.caches as (CacheStorage & { default?: Cache }) | undefined)?.default);
  const createProvider = dependencies.createProvider ?? githubProvider;
  let provider: DataProvider | undefined, lastToken: string | undefined;
  return {
    async fetch(request: Request, env: WorkerEnv, ctx: WorkerContext): Promise<Response> {
      if (env.GITHUB_TOKEN !== lastToken) {
        const next = env.GITHUB_TOKEN
          ? cachedProvider(createProvider(env.GITHUB_TOKEN), 900000, 128, { coalesce: false, maxPending: 16 })
          : undefined;
        lastToken = env.GITHUB_TOKEN;
        provider = next;
      }
      const namespace = [env.VERSION_METADATA?.id, env.CACHE_NAMESPACE].filter(Boolean).join(':');
      if (namespace.length > 160 || !/^[a-zA-Z0-9._:-]*$/.test(namespace))
        return conditionalResponse(request, imageError('Invalid cache namespace configuration', 503));
      const runtime = {
        registry: dependencies.registry,
        provider,
        assets: env.ASSETS,
        allowPixelRender: env.ALLOW_PIXEL_RENDER === '1',
        profileAllowlist: new Set(
          (env.PROFILE_ALLOWLIST ?? '')
            .split(',')
            .map((s) => s.trim().toLowerCase())
            .filter(Boolean),
        ),
        cacheNamespace: namespace,
      };
      const url = new URL(request.url);
      if (request.method !== 'GET' && request.method !== 'HEAD') return handle(request, runtime);
      let resolved: ImageRequest | undefined;
      try {
        resolved = resolveImage(url, runtime);
      } catch (error) {
        return conditionalResponse(request, asError(error));
      }
      if (!resolved) return handle(request, runtime);
      let cache: ImageCache | undefined;
      if (resolved.component.edgeCache !== false && resolved.component.cacheMaxAgeSeconds !== 0) {
        try {
          cache = getCache();
        } catch {
          /* optional cache binding */
        }
      }
      const key = new Request(resolved.key);
      try {
        const cached = cache ? await cache.match(key) : undefined;
        if (
          cached &&
          isImageResponse(cached, resolved.options.format) &&
          !/(?:no-store|private)/i.test(cached.headers.get('cache-control') ?? '')
        )
          return conditionalResponse(request, cached);
      } catch {
        /* Cache lookup failure is a miss. */
      }
      // Default pre-rendered assets are cheap even when custom rendering is enabled.
      const dynamic = resolved.component.execution !== 'pre-rendered' || !resolved.asset || !runtime.assets;
      if (dynamic) {
        if (!env.RENDER_LIMITER)
          return conditionalResponse(request, imageError('Render rate limiter is unavailable', 503, 60));
        try {
          const allowed = await env.RENDER_LIMITER.limit({ key: 'profile-forge-dynamic-render' });
          if (!allowed.success)
            return conditionalResponse(request, imageError('Render rate limit exceeded', 429, 60));
        } catch {
          return conditionalResponse(request, imageError('Render rate limiter is unavailable', 503, 60));
        }
      }
      const response = await renderImage(resolved, runtime);
      if (
        cache &&
        isImageResponse(response, resolved.options.format) &&
        !/(?:no-store|private)/i.test(response.headers.get('cache-control') ?? '')
      ) {
        try {
          ctx.waitUntil(cache.put(key, response.clone()).catch(() => {}));
        } catch {
          /* cache write is best effort */
        }
      }
      return conditionalResponse(request, response);
    },
  };
}
export default createWorker();
