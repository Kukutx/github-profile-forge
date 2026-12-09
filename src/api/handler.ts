import { registry as defaultRegistry } from '../index.ts';
import {
  InputError,
  componentOptions,
  assetPath,
  canonicalParams,
  MAX_QUERY_LENGTH,
} from '../core/options.ts';
import type { Registry } from '../core/registry.ts';
import { GitHubError } from '../providers/github.ts';
import { DataError } from '../core/data.ts';
import type { Component, RenderOptions, DataSource } from '../core/types.ts';
import { gallery } from './gallery.ts';
import { svg, escapeXml } from '../renderers/svg.ts';
export interface Runtime {
  registry?: Registry;
  provider?: DataSource;
  allowPixelRender?: boolean;
  profileAllowlist?: ReadonlySet<string>;
  cacheNamespace?: string;
  assets?: { fetch(request: Request): Promise<Response> };
}
export interface ImageRequest {
  component: Component;
  options: RenderOptions;
  asset?: string;
  key: URL;
}
import { VERSION } from '../core/version.ts';
import { componentManifest, manifest } from '../core/manifest.ts';
const cacheRevision = VERSION;
export function json(value: unknown, status = 200) {
  return Response.json(value, {
    status,
    headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
  });
}
export function imageError(message: string, status: number, retryAfter?: number) {
  const headers: Record<string, string> = {
    'Content-Type': 'image/svg+xml',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  };
  if (retryAfter) headers['Retry-After'] = String(retryAfter);
  return new Response(
    svg(
      480,
      70,
      'ProfileForge error',
      '<rect width="480" height="70" rx="8" fill="#fff" stroke="#d0d7de"/><text x="16" y="27" font-family="sans-serif" font-size="14" font-weight="bold">ProfileForge</text><text x="16" y="50" font-family="sans-serif" font-size="12">' +
        escapeXml(message.slice(0, 70)) +
        '</text>',
    ),
    { status, headers },
  );
}
export function resolveImage(url: URL, runtime: Runtime): ImageRequest | undefined {
  const match = /^\/api\/([a-z][a-z0-9-]{0,63})$/.exec(url.pathname);
  if (!match) return undefined;
  const component = (runtime.registry ?? defaultRegistry).get(match[1]);
  if (!component) return undefined;
  if (url.search.length > MAX_QUERY_LENGTH + 1) throw new InputError('Query too long');
  const options = componentOptions(component, url.searchParams);
  if (component.requiresProfile) {
    if (runtime.profileAllowlist?.size && !runtime.profileAllowlist.has(options.username!))
      throw new GitHubError('Profile is not enabled on this deployment', 403);
    if (!runtime.provider) throw new GitHubError('GITHUB_TOKEN is not configured', 503);
  }
  const asset = assetPath(component, options);
  if (component.execution === 'compute' && !runtime.allowPixelRender)
    throw new GitHubError('Compute-heavy component is disabled on this deployment', 422);
  if (component.execution === 'pre-rendered' && !runtime.allowPixelRender && !asset)
    throw new GitHubError('Custom pixel rendering is disabled on this deployment', 422);
  if (component.execution === 'pre-rendered' && !runtime.allowPixelRender && !runtime.assets)
    throw new GitHubError('Pre-rendered asset binding is unavailable', 503);
  const key = new URL(url.origin + url.pathname);
  key.search = canonicalParams(component, options).toString();
  key.searchParams.set('__pf_rev', `${cacheRevision}-${component.revision ?? 1}`);
  if (runtime.cacheNamespace) key.searchParams.set('__pf_namespace', runtime.cacheNamespace);
  return { component, options, asset, key };
}
export function asError(error: unknown): Response {
  const status =
    error instanceof InputError
      ? 400
      : error instanceof GitHubError || error instanceof DataError
        ? error.status
        : 502;
  const message =
    error instanceof InputError || error instanceof GitHubError || error instanceof DataError
      ? error.message
      : 'Unable to render component';
  return imageError(message, status, error instanceof GitHubError ? error.retryAfter : undefined);
}
export function imageContentType(format: string): string {
  return format === 'svg' ? 'image/svg+xml' : `image/${format}`;
}
export function isImageResponse(response: Response, format: string): boolean {
  return (
    response.status === 200 &&
    response.headers.get('content-type')?.split(';')[0].trim().toLowerCase() === imageContentType(format) &&
    response.body !== null
  );
}
function imageHeaders(contentType: string, ttl: number): Headers {
  return new Headers({
    'Content-Type': contentType,
    'Cache-Control': ttl === 0 ? 'no-store' : `public, max-age=${ttl}, s-maxage=${ttl}`,
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
  });
}
export async function renderImage(resolved: ImageRequest, runtime: Runtime): Promise<Response> {
  const { component, options, asset, key } = resolved,
    contentType = options.format === 'svg' ? 'image/svg+xml' : `image/${options.format}`;
  try {
    if (component.execution === 'pre-rendered' && asset && runtime.assets) {
      const response = await runtime.assets!.fetch(new Request(new URL(asset!, key.origin)));
      if (!response.ok) throw new GitHubError('Pre-rendered asset missing; run npm run build:assets', 503);
      if (!isImageResponse(response, options.format))
        throw new GitHubError('Pre-rendered asset has an unexpected content type', 502);
      const headers = imageHeaders(contentType, component.cacheMaxAgeSeconds ?? 3600),
        etag = response.headers.get('etag');
      if (etag) headers.set('etag', etag);
      return new Response(response.body, { headers });
    }
    const result = await (runtime.registry ?? defaultRegistry).render(component.id, {
      options,
      provider: runtime.provider,
    });
    const headers = imageHeaders(
      result.contentType,
      component.cacheMaxAgeSeconds ?? (component.requiresProfile ? 900 : 3600),
    );
    const bytes = typeof result.body === 'string' ? new TextEncoder().encode(result.body) : result.body;
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    headers.set('etag', `"${[...digest].map((n) => n.toString(16).padStart(2, '0')).join('')}"`);
    return new Response(result.body, { headers });
  } catch (error) {
    return asError(error);
  }
}
/** Entity tags can contain commas inside the quoted opaque tag. */
export function matchesEntityTag(condition: string, etag: string | null): boolean {
  const input = condition.trim();
  if (input === '*') return true;
  if (!etag) return false;
  const tags = input.match(/(?:W\/)?"[\x21\x23-\x7e\x80-\xff]*"/g);
  if (!tags || input.replace(/(?:W\/)?"[\x21\x23-\x7e\x80-\xff]*"/g, '').replace(/[\s,]/g, '') !== '')
    return false;
  return tags.some((tag) => tag.replace(/^W\//, '') === etag.replace(/^W\//, ''));
}
export function conditionalResponse(request: Request, response: Response): Response {
  const method = request.method,
    condition = request.headers.get('if-none-match');
  const notModified =
    (method === 'GET' || method === 'HEAD') &&
    response.status === 200 &&
    condition !== null &&
    matchesEntityTag(condition, response.headers.get('etag'));
  if (notModified || method === 'HEAD') {
    // Release the unused body; a Worker may be concurrently consuming a cloned cache branch.
    void response.body?.cancel().catch(() => {});
    const headers = new Headers(response.headers);
    if (notModified) headers.delete('content-length');
    return new Response(null, { status: notModified ? 304 : response.status, headers });
  }
  return response;
}
export async function handle(request: Request, runtime: Runtime = {}): Promise<Response> {
  const url = new URL(request.url),
    registry = runtime.registry ?? defaultRegistry;
  if (request.method !== 'GET' && request.method !== 'HEAD')
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { 'Content-Type': 'application/json', Allow: 'GET, HEAD', 'Cache-Control': 'no-store' },
    });
  let response: Response;
  try {
    if (url.pathname === '/')
      response = new Response(
        gallery(registry, {
          customPixels: runtime.allowPixelRender === true,
          profileAvailable: !!runtime.provider,
        }),
        {
          headers: {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-store',
            'Content-Security-Policy':
              "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'",
          },
        },
      );
    else if (url.pathname === '/health')
      response = json({
        ok: true,
        version: cacheRevision,
        profileAvailable: !!runtime.provider,
        customPixels: runtime.allowPixelRender === true,
      });
    else if (url.pathname === '/api/components') response = json(componentManifest(registry));
    else if (url.pathname === '/api/manifest') response = json(manifest(registry));
    else {
      const resolved = resolveImage(url, runtime);
      response = resolved ? await renderImage(resolved, runtime) : json({ error: 'Not found' }, 404);
    }
  } catch (error) {
    response = asError(error);
  }
  return conditionalResponse(request, response);
}
