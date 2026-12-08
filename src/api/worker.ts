import { handle } from './handler.ts';
import { githubProvider,cachedProvider } from '../providers/github.ts';
import type { DataProvider } from '../core/types.ts';
interface Env {GITHUB_TOKEN?:string;ALLOW_PIXEL_RENDER?:string;ASSETS:{fetch(request:Request):Promise<Response>}}
interface Context {waitUntil(p:Promise<unknown>):void}
let provider:DataProvider|undefined,lastToken:string|undefined;
export default {async fetch(request:Request,env:Env,ctx:Context):Promise<Response>{
  if(env.GITHUB_TOKEN!==lastToken){lastToken=env.GITHUB_TOKEN;provider=lastToken?cachedProvider(githubProvider(lastToken)):undefined;}
  const url=new URL(request.url);
  if(request.method==='GET'&&/^\/api\/(balote|stats|streak|heatmap|activity)$/.test(url.pathname)){
    // Canonicalize only recognized parameters, to avoid arbitrary query-string cache keys.
    // Unknown options are ignored by the renderer.
    const normalized=new URL(url.origin+url.pathname);
    for(const key of ['username','theme','format','seed','frames'])if(url.searchParams.has(key))normalized.searchParams.set(key,url.searchParams.get(key)!);
    const cache=(caches as CacheStorage&{default?:Cache}).default;
    const key=new Request(normalized);
    const cached=cache?await cache.match(key):undefined;
    if(cached)return cached;
    const response=await handle(request,{provider,assets:env.ASSETS,allowPixelRender:env.ALLOW_PIXEL_RENDER==='1'});
    if(cache&&response.ok)ctx.waitUntil(cache.put(key,response.clone()).catch(()=>{}));
    return response;
  }
  return handle(request,{provider,assets:env.ASSETS,allowPixelRender:env.ALLOW_PIXEL_RENDER==='1'});
}};
