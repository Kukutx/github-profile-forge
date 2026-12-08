import type { Component, ProfileData, RenderContext } from '../core/types.ts';
import { card,escapeXml } from '../renderers/svg.ts';
import { theme } from '../themes/index.ts';
import { streaks,contributionLevel } from '../core/statistics.ts';
const num=(n:number)=>n.toLocaleString('en-US');
const text=(x:number,y:number,value:string,size=14,extra='')=>'<text x="'+x+'" y="'+y+'" font-size="'+size+'" '+extra+'>'+escapeXml(value)+'</text>';
function make(id:string,title:string,draw:(p:ProfileData,c:RenderContext)=>string):Component{
  return {id,title,formats:['svg'],requiresProfile:true,async render(c){const p=await c.provider!.profile(c.options.username!);return {contentType:'image/svg+xml',body:draw(p,c)};}};
}
export const stats=make('stats','GitHub statistics',(p,c)=>{
  const t=theme(c.options.theme),metrics=[['Contributions (past year)',p.total],['Public repositories',p.repositories],['Stars on public repositories',p.stars],['Followers',p.followers]] as const;
  return card(420,212,p.login+' GitHub statistics',c.options.theme,text(20,32,p.login+' · GitHub statistics',17,'font-weight="600"')+metrics.map(([label,n],i)=>text(20,66+36*i,label,13,'fill="'+t.muted+'"')+text(400,66+36*i,num(n),19,'text-anchor="end" font-weight="600"')).join(''));
});
export const streak=make('streak','Contribution streak',(p,c)=>{
  const t=theme(c.options.theme),s=streaks(p.days),values=[['Contributions',p.total],['Current streak',s.current],['Longest streak',s.longest]] as const;
  return card(510,140,p.login+' contribution streak',c.options.theme,text(18,25,'Contribution streak · past year',14,'fill="'+t.muted+'"')+values.map(([label,n],i)=>{
    const x=85+170*i;return (i?'<path d="M'+(x-85)+' 41v75" stroke="'+t.border+'"/>':'')+text(x,77,num(n),27,'text-anchor="middle" font-weight="700" fill="'+(i===1?t.accent:t.fg)+'"')+text(x,104,label,12,'text-anchor="middle"');
  }).join(''));
});
export const heatmap=make('heatmap','Contribution calendar',(p,c)=>{
  const t=theme(c.options.theme),max=Math.max(1,...p.days.map(d=>d.count));
  const first=p.days.length?Date.parse(p.days[0].date+'T00:00:00Z'):0;
  const start=first-new Date(first).getUTCDay()*86400000;
  const cells=p.days.map(d=>{
    const i=Math.round((Date.parse(d.date+'T00:00:00Z')-start)/86400000);
    return '<rect x="'+(18+Math.floor(i/7)*12)+'" y="'+(44+i%7*12)+'" width="10" height="10" rx="2" fill="'+t.levels[contributionLevel(d.count,max)]+'"><title>'+escapeXml(d.date+': '+d.count)+'</title></rect>';
  }).join('');
  return card(690,156,p.login+' contribution calendar',c.options.theme,text(18,27,p.login+' · '+num(p.total)+' contributions in the past year',15,'font-weight="600"')+cells+text(18,143,'Less',10,'fill="'+t.muted+'"')+t.levels.map((color,i)=>'<rect x="'+(47+i*12)+'" y="134" width="10" height="10" rx="2" fill="'+color+'"/>').join('')+text(111,143,'More',10,'fill="'+t.muted+'"'));
});
export const activity=make('activity','Weekly contribution activity',(p,c)=>{
  const t=theme(c.options.theme),weeks:number[]=[];
  if(p.days.length){
    const first=Date.parse(p.days[0].date+'T00:00:00Z'),start=first-new Date(first).getUTCDay()*86400000;
    for(const d of p.days){const i=Math.floor((Date.parse(d.date+'T00:00:00Z')-start)/604800000);weeks[i]=(weeks[i]??0)+d.count;}
  }
  const max=Math.max(1,...weeks.filter(Number.isFinite));
  const bars=Array.from(weeks,(n,i)=>'<rect x="'+(18+i*12)+'" y="'+(120-(n||0)/max*76)+'" width="9" height="'+((n||0)/max*76)+'" rx="1" fill="'+t.accent+'"><title>'+num(n||0)+' contributions</title></rect>').join('');
  return card(690,152,p.login+' weekly contribution activity',c.options.theme,text(18,26,p.login+' · Weekly activity',15,'font-weight="600"')+'<path d="M18 120H672" stroke="'+t.border+'"/>'+bars+text(18,140,'Past year',11,'fill="'+t.muted+'"'));
});
