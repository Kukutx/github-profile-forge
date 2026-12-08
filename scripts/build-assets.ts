import { mkdir,mkdtemp,writeFile,rm,rename } from 'node:fs/promises';
import { basename,join } from 'node:path';
import { registry } from '../src/index.ts';
import { planAssets } from '../src/core/assets.ts';
// Render into a staging directory first. Never publish a partial set after render failure.
await mkdir('public',{recursive:true});
const staging=await mkdtemp('public/.generated-');
const destination='public/generated';
try{
  for(const variant of planAssets(registry)){
    const result=await registry.render(variant.id,{options:variant.options});
    await writeFile(join(staging,basename(variant.path)),result.body);
    console.log('Wrote '+variant.path);
  }
  const backup=await mkdtemp('public/.backup-');
  let moved=false;
  try{
    try{await rename(destination,join(backup,'previous'));moved=true;}catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}
    try{await rename(staging,destination);}catch(error){if(moved)await rename(join(backup,'previous'),destination);throw error;}
  }finally{await rm(backup,{recursive:true,force:true});}
}finally{await rm(staging,{recursive:true,force:true});}
