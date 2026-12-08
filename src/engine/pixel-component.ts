import type { Component } from '../core/types.ts';
import { sceneParameters } from '../core/options.ts';
import type { PixelSceneFactory } from './scene.ts';
import { pixelSvg } from '../renderers/svg.ts';
import { encodePng } from '../renderers/png.ts';
import { encodeGif } from '../renderers/gif.ts';
export function pixelComponent(id:string,title:string,description:string,create:PixelSceneFactory,initialTime=1.5):Component{
  return {id,title,description,category:'pixel',execution:'pre-rendered',formats:['png','gif','svg'],defaultFormat:'png',previewFormat:'gif',requiresProfile:false,parameters:sceneParameters,dimensions:{width:360,height:280},revision:2,
    async render({options}){
      const scene=create(options.seed),{width,height}=scene;
      if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||width*height>262144)throw new Error('Scene exceeds pixel budget');
      const start=Number(options.params?.start??0),fps=Number(options.params?.fps??8);
      scene.advance(initialTime+start);
      const dark=options.theme==='dark';
      function raster(){
        const p=scene.render();
        if(p.length!==width*height)throw new Error('Invalid scene frame');
        if(dark){
          const mask=scene.backgroundMask?.();
          if(mask&&mask.length!==p.length)throw new Error('Invalid scene background mask');
          for(let i=0;i<p.length;i++)if(p[i]===0xffffffff&&(!mask||mask[i]))p[i]=0xff17110d;
        }
        return p;
      }
      if(options.format==='gif'){
        const delay=Math.round(100/fps);
        function* frames(){for(let i=0;i<options.frames;i++){yield raster();if(i+1<options.frames)scene.advance(delay/100);}}
        return {contentType:'image/gif',body:encodeGif(frames(),width,height,delay)};
      }
      const p=raster();
      if(options.format==='svg')return {contentType:'image/svg+xml',body:pixelSvg(p,width,height,title,dark)};
      return {contentType:'image/png',body:await encodePng(p,width,height)};
    }
  };
}
