// GIF89a with a global 256-color palette derived from all bounded frames.
// Uses legal clear codes at bounded intervals; no native dependencies.
class Bytes {
  private data=new Uint8Array(1024);
  private length=0;
  byte(...n:number[]){if(this.length+n.length>this.data.length){const grown=new Uint8Array(Math.max(this.data.length*2,this.length+n.length));grown.set(this.data);this.data=grown;}for(const b of n)this.data[this.length++]=b&255;}
  word(n:number){this.byte(n,n>>>8);}
  text(s:string){for(const c of s)this.byte(c.charCodeAt(0));}
  finish(){return this.data.slice(0,this.length);}
}
type RGB=[number,number,number];
function rgb(c:number):RGB{return [c&255,(c>>>8)&255,(c>>>16)&255];}
function paletteFor(frames:readonly Uint32Array[]):RGB[]{
  const counts=new Map<number,number>();
  for(const frame of frames)for(const c of frame)counts.set(c,(counts.get(c)??0)+1);
  const dominant=[...counts].reduce((a,b)=>a[1]>=b[1]?a:b);
  const items=[...counts].filter(([c])=>c!==dominant[0]).map(([c,n])=>({rgb:rgb(c),n}));
  const boxes=items.length?[items]:[];
  while(boxes.length<255){
    let best=-1,axis=0,score=-1;
    for(let j=0;j<boxes.length;j++){
      const box=boxes[j];if(box.length<2)continue;
      for(let k=0;k<3;k++){
        let lo=255,hi=0;for(const p of box){lo=Math.min(lo,p.rgb[k]);hi=Math.max(hi,p.rgb[k]);}
        if(hi-lo>score){score=hi-lo;best=j;axis=k;}
      }
    }
    if(best<0)break;
    const box=boxes[best].sort((a,b)=>a.rgb[axis]-b.rgb[axis]);
    const total=box.reduce((n,p)=>n+p.n,0);let sum=0,i=0;
    while(i<box.length-1&&sum<total/2){sum+=box[i++].n;}
    i=Math.max(1,Math.min(box.length-1,i));
    boxes.splice(best,1,box.slice(0,i),box.slice(i));
  }
  const p:RGB[]=boxes.map(box=>{
    const total=box.reduce((n,e)=>n+e.n,0);
    return [0,1,2].map(k=>Math.round(box.reduce((n,e)=>n+e.rgb[k]*e.n,0)/total)) as RGB;
  });
  // Keep the most important flat background exact.
  p.unshift(rgb(dominant[0]));
  while(p.length<256)p.push([0,0,0]);return p;
}
export function encodeGif(frames:Iterable<Uint32Array>,width:number,height:number,delay=12):Uint8Array{
  if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||width>65535||height>65535||width*height>262144||!Number.isInteger(delay)||delay<1||delay>65535)throw new Error('Invalid GIF dimensions or delay');
  const rasters:Uint32Array[]=[];
  for(const frame of frames){
    if(frame.length!==width*height)throw new Error('Invalid raster');
    if(rasters.length>=120||(rasters.length+1)*width*height>12000000)throw new Error('GIF frame budget exceeded');
    rasters.push(frame.slice());
  }
  if(!rasters.length)throw new Error('No frames');
  const palette=paletteFor(rasters),out=new Bytes(),memo=new Map<number,number>();
  out.text('GIF89a');out.word(width);out.word(height);out.byte(0xf7,0,0);
  for(const p of palette)out.byte(...p);
  out.byte(0x21,0xff,11);out.text('NETSCAPE2.0');out.byte(3,1,0,0,0);
  function index(c:number):number{
    const hit=memo.get(c);if(hit!==undefined)return hit;
    const [r,g,b]=rgb(c);let best=0,dist=Infinity;
    for(let i=0;i<256;i++){const p=palette[i],d=(r-p[0])**2+(g-p[1])**2+(b-p[2])**2;if(d<dist){best=i;dist=d;if(!d)break;}}
    memo.set(c,best);return best;
  }
  function frame(pixels:Uint32Array){
    if(pixels.length!==width*height)throw new Error('Invalid raster');
    out.byte(0x21,0xf9,4,0);out.word(delay);out.byte(0,0);
    out.byte(0x2c);out.word(0);out.word(0);out.word(width);out.word(height);out.byte(0,8);
    const codes=new Bytes();let bits=0,acc=0;
    const emit=(code:number)=>{acc|=code<<bits;bits+=9;while(bits>=8){codes.byte(acc);acc>>>=8;bits-=8;}};
    // Clear every 200 dictionary entries, keeping all codes 9-bit.
    let dict=new Map<number,number>(),next=258,prefix=-1;emit(256);
    for(const c of pixels){
      const k=index(c);if(prefix<0){prefix=k;continue;}
      const key=prefix*256+k,hit=dict.get(key);
      if(hit!==undefined){prefix=hit;continue;}
      emit(prefix);dict.set(key,next++);prefix=k;
      if(next>=458){emit(256);dict=new Map();next=258;}
    }
    if(prefix>=0)emit(prefix);emit(257);if(bits)codes.byte(acc);
    const data=codes.finish();
    for(let i=0;i<data.length;i+=255){const block=data.subarray(i,i+255);out.byte(block.length,...block);}out.byte(0);
  }
  for(const raster of rasters)frame(raster);
  out.byte(0x3b);return out.finish();
}
