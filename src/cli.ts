import { mkdir,writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { parseArgs } from 'node:util';
import { registry,componentOptions,githubProvider } from './index.ts';
const [id,...argv]=process.argv.slice(2);
if(!id||id==='--help'||id==='--list'){
  console.log('Usage: npm run generate -- <component> --format png|gif|svg --out file [component parameters]');
  console.log(registry.list().map(c=>c.id+' ['+c.formats.join(', ')+'] — '+c.title).join('\n'));
}else{
  const component=registry.get(id);
  if(!component)throw new Error('Unknown component: '+id);
  const keys=['theme','format',...(component.requiresProfile?['username']:[]),...Object.keys(component.parameters??{})];
  const {values}=parseArgs({args:argv,options:{...Object.fromEntries(keys.map(key=>[key,{type:'string' as const}])),out:{type:'string'},help:{type:'boolean'}}});
  if(values.help){
    console.log(JSON.stringify({id,formats:component.formats,requiresProfile:component.requiresProfile,parameters:component.parameters??{}},null,2));
  }else{
    const params=new URLSearchParams();
    const dynamicValues=values as Record<string,string|boolean|undefined>;
    for(const key of keys)if(typeof dynamicValues[key]==='string')params.set(key,dynamicValues[key] as string);
    const options=componentOptions(component,params),out=String(values.out??'output/'+id+'.'+options.format);
    const provider=component.requiresProfile?githubProvider(process.env.GITHUB_TOKEN??''):undefined;
    const result=await registry.render(id,{options,provider});
    await mkdir(dirname(out),{recursive:true});await writeFile(out,result.body);
    console.log('Wrote '+out+' ('+result.contentType+')');
  }
}
