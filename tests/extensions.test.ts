import test from 'node:test';
import assert from 'node:assert/strict';
import { Registry,registry,componentOptions,canonicalParams,assetPath } from '../src/index.ts';
import { handle,resolveImage } from '../src/api/handler.ts';
import worker from '../src/api/worker.ts';
import type { Component,DataProvider,CalendarData } from '../src/core/types.ts';
import { calendarGrid } from '../src/core/calendar.ts';
const req=(path:string,init?:RequestInit)=>new Request('https://profile-forge.test'+path,init);
const cal:CalendarData={login:'Test',total:3,days:[{date:'2026-01-01',count:1,level:4},{date:'2026-01-20',count:2,level:1}]};
const provider:DataProvider={profile:async()=>({...cal,followers:1,repositories:1,stars:0}),calendar:async(_u,year)=>({...cal,year}),overview:async()=>({login:'Test',followers:1,repositories:2,stars:3,languages:[{name:'TypeScript',repositories:1,color:'#3178c6'}]})};
test('registry-driven API accepts a new component without routing edits',async()=>{
  const component:Component={id:'example',title:'<Example>',category:'decoration',formats:['svg'],requiresProfile:false,parameters:{value:{type:'integer',label:'Value',default:7,min:1,max:10}},render:({options})=>({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg"><text>'+options.params?.value+'</text></svg>'})};
  const r=new Registry().register(component);
  const manifest=await (await handle(req('/api/components'),{registry:r})).json() as {id:string}[];
  assert.deepEqual(manifest.map(x=>x.id),['example']);
  assert.match(await (await handle(req('/'),{registry:r})).text(),/&lt;Example&gt;/);
  const a=await handle(req('/api/example?value=8'),{registry:r});
  assert.equal(a.status,200);assert.match(await a.text(),/>8<\/text>/);
  assert.equal((await handle(req('/api/example?value=11'),{registry:r})).status,400);
  assert.equal((await handle(req('/api/example?value=8&value=9'),{registry:r})).status,400);
  assert.equal((await handle(req('/api/example?unused=1'),{registry:r})).status,400);
});
test('cache key normalizes defaults, order, case and integer syntax',()=>{
  const a=resolveImage(new URL(req('/api/heatmap?username=Test').url),{provider})!;
  const b=resolveImage(new URL(req('/api/heatmap?year=rolling&format=svg&theme=light&username=test').url),{provider})!;
  assert.equal(a.key.toString(),b.key.toString());
  const c=registry.get('laundry')!,opts=componentOptions(c,new URLSearchParams('seed=0001'));
  assert.equal(canonicalParams(c,opts).get('seed'),'1');assert.equal(assetPath(c,opts),'/generated/laundry-light.png');
  assert.equal(assetPath(c,componentOptions(c,new URLSearchParams('seed=2'))),undefined);
});
test('conditional requests, HEAD, invalid methods, and profile access policy',async()=>{
  const image=await handle(req('/api/typing?motion=false'));
  const etag=image.headers.get('etag');assert.ok(etag);
  const notModified=await handle(req('/api/typing?motion=false',{headers:{'if-none-match':etag!}}));
  assert.equal(notModified.status,304);assert.equal(await notModified.text(),'');
  const head=await handle(req('/api/typing',{method:'HEAD'}));assert.equal(head.status,200);assert.equal(await head.text(),'');
  assert.equal((await handle(req('/api/typing',{method:'POST'}))).headers.get('allow'),'GET, HEAD');
  assert.equal((await handle(req('/api/heatmap?username=test'),{provider,profileAllowlist:new Set(['other'])})).status,403);
});
test('calendar uses original contribution levels, preserves empty weeks and historical period',async()=>{
  const grid=calendarGrid(cal.days);assert.deepEqual(grid.totals,[1,0,0,2]);assert.equal(grid.cells[0].level,4);
  const response=await handle(req('/api/streak?username=test&year=2025'),{provider});
  assert.equal(response.status,200);assert.match(await response.text(),/End-of-year streak/);
});
test('new components support static animation alternatives and escaped content',async()=>{
  const snake=await handle(req('/api/snake?username=test&motion=false'),{provider});
  assert.equal(snake.status,200);assert.doesNotMatch(await snake.text(),/<animate/);
  const animated=await handle(req('/api/snake?username=test'),{provider});
  assert.match(await animated.text(),/<animateMotion/);
  const typing=await handle(req('/api/typing?text=%3Cscript%3E%00&motion=false'));
  const text=await typing.text();assert.doesNotMatch(text,/<script>/);assert.match(text,/&lt;script&gt;�/);
  const langs=await handle(req('/api/languages?username=test'),{provider});
  assert.equal(langs.status,200);assert.match(await langs.text(),/TypeScript/);
});
test('Worker serves new pre-rendered components and rate limits uncached dynamic requests',async()=>{
  const env={GITHUB_TOKEN:'test-token',ASSETS:{fetch:async(request:Request)=>{assert.equal(new URL(request.url).pathname,'/generated/laundry-dark.gif');return new Response('asset',{headers:{etag:'"asset"'}});}},RENDER_LIMITER:{limit:async()=>({success:false})}};
  const ctx={waitUntil(){}};
  const res=await worker.fetch(req('/api/laundry?theme=dark&format=gif'),env,ctx);
  assert.equal(res.status,200);assert.equal(res.headers.get('content-type'),'image/gif');
  assert.equal((await worker.fetch(req('/api/stats?username=test'),env,ctx)).status,429);
  assert.equal((await worker.fetch(req('/api/laundry?seed=2'),env,ctx)).status,422);
});
