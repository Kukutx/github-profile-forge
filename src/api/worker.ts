import {
  handle,
  resolveImage,
  renderImage,
  asError,
  deliver,
  imageError,
  isImageResponse,
  json,
} from './handler.ts';
import { githubProvider, cachedProvider } from '../providers/github.ts';
import { requestedYear } from '../core/calendar.ts';
import type { Registry } from '../core/registry.ts';
import type { ImageRequest } from './handler.ts';
import type { DataProvider } from '../core/types.ts';

export interface WorkerEnv {
  GITHUB_TOKEN?: string;
  ALLOW_PIXEL_RENDER?: string;
  PROFILE_ALLOWLIST?: string;
  CACHE_NAMESPACE?: string;
  /** Username the gallery fills in; defaults to the first PROFILE_ALLOWLIST entry. */
  DEFAULT_USERNAME?: string;
  VERSION_METADATA?: { id: string };
  ASSETS: { fetch(request: Request): Promise<Response> };
  /** Budget per client for costly work (see costly()). Required: without it costly work is refused. */
  RENDER_LIMITER?: RateLimiter;
  /** Optional ceiling on costly work from all clients together, so many addresses cannot use up the token. */
  GLOBAL_LIMITER?: RateLimiter;
}
export interface RateLimiter {
  limit(options: { key: string }): Promise<{ success: boolean }>;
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
/**
 * Rate-limit key for one client, so a single client cannot spend every other client's budget.
 * IPv6 clients are grouped by /64, the block one subscriber usually holds. Requests through GitHub's
 * image proxy share its few addresses, which then act as the proxy's own share.
 */
export function limiterKey(request: Request): string {
  const ip = (request.headers.get('cf-connecting-ip') ?? '').trim().toLowerCase();
  if (!ip || ip.length > 64 || !/^[0-9a-f.:]+$/.test(ip)) return 'render:unknown';
  const v4 = /^(?:::|(?:0{1,4}:){5})ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(ip)?.[1] ?? ip; // IPv4-mapped IPv6
  if (!v4.includes(':')) return `render:${v4}`;
  const [head, tail] = ip.split('::');
  const left = head ? head.split(':') : [],
    right = tail ? tail.split(':') : [];
  const groups =
    tail === undefined
      ? left
      : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right];
  return `render:${groups
    .slice(0, 4)
    .map((g) => g.replace(/^0+(?=.)/, ''))
    .join(':')}::/64`;
}
/**
 * Whether a request spends the render budget: heavy renders, and cards whose data is not yet in memory
 * and so needs GitHub. Default pre-rendered scenes, light components and cards redrawn from loaded data
 * (another theme, language or color) are free, so browsing the gallery does not use up the budget.
 */
export function costly(resolved: ImageRequest, hasAssets: boolean, provider?: DataProvider): boolean {
  const { component, options, asset } = resolved;
  if (component.execution === 'compute') return true;
  if (component.execution === 'pre-rendered') return !asset || !hasAssets;
  if (!component.requiresProfile) return false;
  if (!component.dataNeeds?.length || !provider?.ready) return true;
  let year: number | undefined;
  try {
    year = requestedYear({ options });
  } catch {
    return true; // When in doubt, charge.
  }
  return !provider.ready(component.dataNeeds, options.username!, year);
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
      const url = new URL(request.url);
      const theme = url.searchParams.get('theme') ?? undefined;
      const namespace = [env.VERSION_METADATA?.id, env.CACHE_NAMESPACE].filter(Boolean).join(':');
      if (namespace.length > 160 || !/^[a-zA-Z0-9._:-]*$/.test(namespace)) {
        // Monitoring and the gallery get JSON; only image routes get an error image.
        const image =
          /^\/api\/[a-z]/.test(url.pathname) && !['/api/components', '/api/manifest'].includes(url.pathname);
        return deliver(
          request,
          image
            ? imageError('Invalid cache namespace configuration', 503, undefined, theme)
            : json({ ok: false, error: 'Invalid cache namespace configuration' }, 503),
        );
      }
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
        defaultUsername: '',
        versionId: env.VERSION_METADATA?.id,
      };
      runtime.defaultUsername = env.DEFAULT_USERNAME?.trim() || [...runtime.profileAllowlist][0] || '';
      if (request.method !== 'GET' && request.method !== 'HEAD') return handle(request, runtime);
      let resolved: ImageRequest | undefined;
      try {
        resolved = resolveImage(url, runtime);
      } catch (error) {
        return deliver(request, asError(error, theme));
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
          return deliver(request, cached);
      } catch {
        /* Cache lookup failure is a miss. */
      }
      if (costly(resolved, runtime.assets !== undefined, provider)) {
        if (!env.RENDER_LIMITER)
          return deliver(request, imageError('Render rate limiter is unavailable', 503, 60, theme));
        try {
          const allowed = await env.RENDER_LIMITER.limit({ key: limiterKey(request) });
          if (!allowed.success)
            return deliver(
              request,
              imageError('Render rate limit exceeded; try again in a minute', 429, 60, theme),
            );
          // Checked second, so a client over its own budget does not spend everyone's.
          if (env.GLOBAL_LIMITER && !(await env.GLOBAL_LIMITER.limit({ key: 'render:all' })).success)
            return deliver(request, imageError('The service is busy; try again in a minute', 429, 60, theme));
        } catch {
          return deliver(request, imageError('Render rate limiter is unavailable', 503, 60, theme));
        }
      }
      // Workers may cancel a request's unfinished work when its client disconnects (an image proxy that
      // stops waiting for a slow GitHub load). waitUntil lets the render finish for up to 30 s more, so its
      // data and image are cached for later requests and its load slot is freed when it ends. The cache
      // copy is taken in a callback registered before the await, so before deliver() drops the body.
      const rendering = renderImage(resolved, runtime);
      const stored = rendering.then((response) => {
        if (
          cache &&
          isImageResponse(response, resolved.options.format) &&
          !/(?:no-store|private)/i.test(response.headers.get('cache-control') ?? '')
        )
          return cache.put(key, response.clone());
      });
      try {
        ctx.waitUntil(stored.catch(() => {}));
      } catch {
        /* finishing after a disconnect and the cache write are best effort */
      }
      const response = await rendering;
      return deliver(request, response);
    },
  };
}
export default createWorker();
