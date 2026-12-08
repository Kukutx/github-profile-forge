import { InputError,componentOptions,canonicalParams } from './options.ts';
import { formats } from './types.ts';
import type { Component, RenderContext, RenderResult } from './types.ts';
const reserved=new Set(['username','theme','format','__proto__','constructor','prototype','out','help']);
export class Registry {
  private readonly items = new Map<string, Component>();
  register(component: Component): this {
    if (!/^[a-z][a-z0-9-]{0,63}$/.test(component.id)||this.items.has(component.id)) throw new Error('Invalid or duplicate component: '+component.id);
    if(!component.formats.length||new Set(component.formats).size!==component.formats.length||component.formats.some(f=>!formats.includes(f)))throw new Error('Invalid formats: '+component.id);
    if((component.defaultFormat&&!component.formats.includes(component.defaultFormat))||(component.previewFormat&&!component.formats.includes(component.previewFormat)))throw new Error('Invalid format defaults');
    if(component.execution==='pre-rendered'&&component.requiresProfile)throw new Error('Profile-dependent components cannot be pre-rendered without a profile');
    for(const [key,spec] of Object.entries(component.parameters??{})){
      if(!/^[a-z][a-z0-9_-]{0,31}$/.test(key)||reserved.has(key))throw new Error('Invalid parameter: '+key);
      if(spec.type==='integer'&&(!Number.isSafeInteger(spec.default)||!Number.isSafeInteger(spec.min)||!Number.isSafeInteger(spec.max)||spec.default<spec.min||spec.default>spec.max))throw new Error('Invalid integer schema: '+key);
      if(spec.type==='enum'&&(!spec.values.includes(spec.default)||new Set(spec.values).size!==spec.values.length))throw new Error('Invalid enum schema: '+key);
      if(spec.type==='boolean'&&typeof spec.default!=='boolean')throw new Error('Invalid boolean schema: '+key);
      if(spec.type==='string'&&(spec.default.length>spec.maxLength||(spec.pattern&&!new RegExp(spec.pattern,'u').test(spec.default))))throw new Error('Invalid string schema: '+key);
    }
    if(component.category&&!/^[a-z][a-z0-9-]{0,31}$/.test(component.category))throw new Error('Invalid component category');
    if(component.cacheMaxAgeSeconds!==undefined&&(!Number.isSafeInteger(component.cacheMaxAgeSeconds)||component.cacheMaxAgeSeconds<0||component.cacheMaxAgeSeconds>86400))throw new Error('Invalid cache lifetime');
    if(component.dataNeeds?.length&&!component.requiresProfile)throw new Error('Data dependencies require a profile');
    const parameters=Object.freeze(Object.fromEntries(Object.entries(component.parameters??{}).map(([k,s])=>[k,Object.freeze(s.type==='enum'?{...s,values:Object.freeze([...s.values])}:{...s})])));
    this.items.set(component.id,Object.freeze({...component,formats:Object.freeze([...component.formats]),parameters,dataNeeds:component.dataNeeds?Object.freeze([...component.dataNeeds]):undefined,dimensions:component.dimensions?Object.freeze({...component.dimensions}):undefined}));
    return this;
  }
  get(id: string): Component | undefined { return this.items.get(id); }
  list(): readonly Component[] { return [...this.items.values()]; }
  options(id:string,params:URLSearchParams){const c=this.get(id);if(!c)throw new InputError('Unknown component');return componentOptions(c,params);}
  async render(id: string, context: RenderContext): Promise<RenderResult> {
    const component=this.get(id);
    if(!component)throw new InputError('Unknown component');
    if(!component.formats.includes(context.options.format))throw new InputError('Unsupported output format');
    if(component.requiresProfile&&!context.options.username)throw new InputError('username is required');
    if(component.requiresProfile&&!context.provider)throw new Error('GitHub data provider is not configured');
    const options=componentOptions(component,canonicalParams(component,context.options));
    const result=await component.render({...context,options});
    const expected=context.options.format==='svg'?'image/svg+xml':'image/'+context.options.format;
    if(result.contentType!==expected||(context.options.format==='svg'?typeof result.body!=='string':!(result.body instanceof Uint8Array)))throw new Error('Component returned an invalid output');
    if((typeof result.body==='string'?new TextEncoder().encode(result.body).length:result.body.byteLength)>16*1024*1024)throw new Error('Component output exceeds 16 MiB');
    return result;
  }
}
