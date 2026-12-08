import type { Component } from '../core/types.ts';
import { card,escapeXml } from '../renderers/svg.ts';
import { theme } from '../themes/index.ts';
export const typing:Component={
  id:'typing',title:'Typing banner',description:'Configurable animated text with a static reduced-motion alternative.',category:'decoration',formats:['svg'],requiresProfile:false,parameters:{
    text:{type:'string',label:'Text',default:'Hello, world!',maxLength:80},duration:{type:'integer',label:'Duration (seconds)',default:4,min:2,max:12},motion:{type:'boolean',label:'Animate',default:true}
  },revision:1,
  render(c){
    const value=String(c.options.params?.text??'Hello, world!'),duration=Number(c.options.params?.duration??4),motion=c.options.params?.motion!==false,t=theme(c.options.theme);
    const display=escapeXml(value),length=Math.max(1,[...value].length),size=Math.max(10,Math.min(23,Math.floor(440/(length*.68)))),textWidth=Math.min(440,Math.ceil(length*size*.68));
    const body='<text x="20" y="50" font-size="'+size+'" font-family="monospace" fill="'+t.accent+'"'+(length*size*.68>440?' textLength="440" lengthAdjust="spacingAndGlyphs"':'')+'>'+display+'</text>';
    const content=motion?'<style>.pf-typing-static{display:none}@media(prefers-reduced-motion:reduce){.pf-typing-motion{display:none}.pf-typing-static{display:inline}}</style><defs><clipPath id="typing"><rect x="20" y="12" width="440" height="52"><animate attributeName="width" values="0;'+textWidth+';'+textWidth+'" keyTimes="0;.75;1" dur="'+duration+'s" repeatCount="indefinite"/></rect></clipPath></defs><g class="pf-typing-motion" clip-path="url(#typing)">'+body+'</g><g class="pf-typing-static">'+body+'</g>':body;
    return {contentType:'image/svg+xml',body:card(480,78,value,c.options.theme,content)};
  }
};
