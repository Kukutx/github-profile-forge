import { createServer } from 'node:http';
import { handle } from './api/handler.ts';
import { githubProvider,cachedProvider } from './providers/github.ts';
const provider=process.env.GITHUB_TOKEN?cachedProvider(githubProvider(process.env.GITHUB_TOKEN)):undefined;
const port=Number(process.env.PORT??8787);
createServer(async(req,res)=>{
  try{
    const response=await handle(new Request('http://127.0.0.1:'+port+(req.url??'/'),{method:req.method??'GET'}),{provider,allowPixelRender:true});
    res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));
  }catch{res.writeHead(500);res.end('Internal server error');}
}).listen(port,'127.0.0.1',()=>console.log('ProfileForge: http://127.0.0.1:'+port));
