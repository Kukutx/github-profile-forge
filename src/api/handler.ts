import { registry,optionsFrom,InputError } from '../index.ts';
import { GitHubError } from '../providers/github.ts';
import type { DataProvider } from '../core/types.ts';
import { gallery } from './gallery.ts';
import { svg,escapeXml } from '../renderers/svg.ts';
export interface Runtime {
  provider?: DataProvider;
  allowPixelRender?: boolean;
  assets?: {fetch(request:Request):Promise<Response>};
}
function json(value:unknown,status=200){return Response.json(value,{status,headers:{'Cache-Control':'no-store'}});}
export async function handle(request:Request,runtime:Runtime={}):Promise<Response>{
  const url=new URL(request.url);
  if(request.method!=='GET')return json({error:'Method not allowed'},405);
  if(url.pathname==='/')return new Response(gallery(),{headers:{'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'"}});
  if(url.pathname==='/health')return json({ok:true});
  if(url.pathname==='/api/components')return json(registry.list().map(({id,title,formats,requiresProfile})=>({id,title,formats,requiresProfile})));
  const match=/^\/api\/([a-z][a-z0-9-]*)$/.exec(url.pathname);
  if(!match)return json({error:'Not found'},404);
  const component=registry.get(match[1]);
  if(!component)return json({error:'Unknown component'},404);
  try{
    const options=optionsFrom(url.searchParams,component.formats[0]);
    if(!component.formats.includes(options.format))throw new InputError('Unsupported output format');
    if(component.requiresProfile&&!options.username)throw new InputError('username is required');
    if(component.requiresProfile&&!runtime.provider)throw new GitHubError('GITHUB_TOKEN is not configured',503);
    if(component.id==='balote'&&!runtime.allowPixelRender){
      if(options.seed!==1||options.frames!==32||!runtime.assets)throw new GitHubError('Custom pixel rendering is disabled; use the local CLI or a configured paid Worker',422);
      const target=new URL('/generated/balote-'+options.theme+'.'+options.format,url.origin);
      const asset=await runtime.assets.fetch(new Request(target));
      if(!asset.ok)throw new GitHubError('Pre-rendered asset is missing; run npm run build:assets',503);
      return new Response(asset.body,{headers:{'Content-Type':options.format==='svg'?'image/svg+xml':'image/'+options.format,'Cache-Control':'public, max-age=3600','X-Content-Type-Options':'nosniff'}});
    }
    const result=await registry.render(component.id,{options,provider:runtime.provider});
    return new Response(result.body,{headers:{'Content-Type':result.contentType,'Cache-Control':'public, max-age=900, s-maxage=3600','X-Content-Type-Options':'nosniff'}});
  }catch(error){
    const status=error instanceof InputError?400:error instanceof GitHubError?error.status:502;
    const message=error instanceof InputError||error instanceof GitHubError?error.message:'Unable to render component';
    return new Response(svg(480,70,'ProfileForge error','<rect width="480" height="70" rx="8" fill="#fff" stroke="#d0d7de"/><text x="16" y="27" font-family="sans-serif" font-size="14" font-weight="bold">ProfileForge</text><text x="16" y="50" font-family="sans-serif" font-size="12">'+escapeXml(message)+'</text>'),{status,headers:{'Content-Type':'image/svg+xml','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
  }
}
