import { mkdir,writeFile } from 'node:fs/promises';
import { registry,optionsFrom } from '../src/index.ts';
await mkdir('public/generated',{recursive:true});
for(const theme of ['light','dark'])for(const format of ['gif','png','svg']){
  const result=await registry.render('balote',{options:optionsFrom(new URLSearchParams({theme,format}))});
  const path='public/generated/balote-'+theme+'.'+format;await writeFile(path,result.body);console.log('Wrote '+path);
}
