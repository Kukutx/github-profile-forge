import { mkdir,writeFile,rm } from 'node:fs/promises';
import { registry,componentOptions,assetPath } from '../src/index.ts';
import { themeNames } from '../src/core/types.ts';
await rm('public/generated',{recursive:true,force:true});
await mkdir('public/generated',{recursive:true});
for(const component of registry.list()){
  if(component.execution!=='pre-rendered')continue;
  for(const theme of themeNames)for(const format of component.formats){
    const options=componentOptions(component,new URLSearchParams({theme,format}));
    const path='public'+assetPath(component,options);
    const result=await registry.render(component.id,{options});
    await writeFile(path,result.body);console.log('Wrote '+path);
  }
}
