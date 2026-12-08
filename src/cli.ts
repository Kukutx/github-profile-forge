import { mkdir,writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { parseArgs } from 'node:util';
import { registry,optionsFrom,githubProvider } from './index.ts';
const {positionals,values}=parseArgs({allowPositionals:true,options:{username:{type:'string'},theme:{type:'string'},format:{type:'string'},seed:{type:'string'},frames:{type:'string'},out:{type:'string'},help:{type:'boolean'}}});
if(values.help||positionals.length===0){
  console.log('Usage: npm run generate -- <component> --format png|gif|svg --out file [--username login] [--theme light|dark] [--seed 1] [--frames 32]\nComponents: '+registry.list().map(c=>c.id).join(', '));
}else{
  const id=positionals[0],component=registry.get(id);
  if(!component)throw new Error('Unknown component: '+id);
  const params=new URLSearchParams();
  for(const key of ['username','theme','format','seed','frames'] as const)if(values[key]!==undefined)params.set(key,values[key]!);
  const options=optionsFrom(params,component.formats[0]);
  const out=values.out??'output/'+id+'.'+options.format;
  const provider=component.requiresProfile?githubProvider(process.env.GITHUB_TOKEN??''):undefined;
  const result=await registry.render(id,{options,provider});
  await mkdir(dirname(out),{recursive:true});await writeFile(out,result.body);
  console.log('Wrote '+out+' ('+result.contentType+')');
}
