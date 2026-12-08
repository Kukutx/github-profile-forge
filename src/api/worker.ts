import { handle,resolveImage,renderImage,asError,conditionalResponse,imageError } from './handler.ts';
import { githubProvider,cachedProvider } from '../providers/github.ts';
import type { DataProvider } from '../core/types.ts';
interface Env {
  GITHUB_TOKEN?:string;ALLOW_PIXEL_RENDER?:string;PROFILE_ALLOWLIST?:string;
  ASSETS:{fetch(request:Request):Promise<Response>};
  RENDER_LIMITER?:{limit(options:{key:string}):Promise<{success:boolean}>};
}
interface Context {waitUntil(p:Promise<unknown>):void}
let provider:DataProvider|undefined,lastToken:string|undefined;
export default {async fetch(request:Request,env:Env,ctx:Context):Promise<Response>{
  if(env.GITHUB_TOKEN!==lastToken){lastToken=env.GITHUB_TOKEN;provider=lastToken?cachedProvider(githubProvider(lastToken)):undefined;}
  const runtime={provider,assets:env.ASSETS,allowPixelRender:env.ALLOW_PIXEL_RENDER==='1',profileAllowlist:new Set((env.PROFILE_ALLOWLIST??'').split(',').map(s=>s.trim().toLowerCase()).filter(Boolean))};
  const url=new URL(request.url);
  if(request.method!=='GET'&&request.method!=='HEAD')return handle(request,runtime);
  let resolved;
  try{resolved=resolveImage(url,runtime);}catch(error){return conditionalResponse(request,asError(error));}
  if(!resolved)return handle(request,runtime);
  const cache=resolved.component.edgeCache===false||resolved.component.cacheMaxAgeSeconds===0?undefined:(globalThis.caches as (CacheStorage&{default?:Cache})|undefined)?.default,key=new Request(resolved.key);
  let cached:Response|undefined;
  try{cached=cache?await cache.match(key):undefined;}catch{/* Cache failure must not break rendering. */}
  if(cached)return conditionalResponse(request,cached);
  const expensive=resolved.component.execution!=='pre-rendered'||runtime.allowPixelRender;
  if(expensive){
    if(!env.RENDER_LIMITER)return conditionalResponse(request,imageError('Render rate limiter is unavailable',503,60));
    try{
      const allowed=await env.RENDER_LIMITER.limit({key:'profile-forge-dynamic-render'});
      if(!allowed.success)return conditionalResponse(request,imageError('Render rate limit exceeded',429,60));
    }catch{return conditionalResponse(request,imageError('Render rate limiter is unavailable',503,60));}
  }
  const response=await renderImage(resolved,runtime);
  if(cache&&response.ok)ctx.waitUntil(cache.put(key,response.clone()).catch(()=>{}));
  return conditionalResponse(request,response);
}};
