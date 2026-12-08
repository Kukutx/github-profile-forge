import type { Component } from '../core/types.ts';
import { createBalote } from '../engine/pixel-plays-balote.mjs';
import { pixelSvg } from '../renderers/svg.ts';
import { encodePng } from '../renderers/png.ts';
import { encodeGif } from '../renderers/gif.ts';
export const balote: Component = {
  id:'balote',title:'Balote — Pixel Plays',formats:['png','gif','svg'],requiresProfile:false,
  async render({options}){
    const scene=createBalote(options.seed),{width,height}=scene;
    scene.advance(1.5);
    const dark=options.theme==='dark';
    function raster(){const p=scene.render();if(dark)for(let i=0;i<p.length;i++)if(p[i]===0xffffffff)p[i]=0xff17110d;return p;}
    if(options.format==='gif'){
      function* frames(){for(let i=0;i<options.frames;i++){yield raster();scene.advance(.125);}}
      return {contentType:'image/gif',body:encodeGif(frames(),width,height,13)};
    }
    const p=raster();
    if(options.format==='svg')return {contentType:'image/svg+xml',body:pixelSvg(p,width,height,'Balote pixel diorama',dark)};
    return {contentType:'image/png',body:await encodePng(p,width,height)};
  }
};
