// Colors describe sampled terrain surfaces, never inferred administrative zones.
const DARK=['#171a1e','#173522','#51351f','#292d32','#a9b8c6'],LIGHT=['#edf0f2','#b9d4a2','#c79b70','#b6bbc2','#d9e9f5']; // unknown, grass, soil, paved, snow
export function terrainColors(settings){return settings.mapAppearance==='light'?LIGHT:DARK}
// The scan is a coarse grid (30 or 60 m squares). Stretching it as a picture smears every patch, so the texture is
// drawn at several pixels per square instead, with the border between two surfaces traced smoothly and kept sharp.
const EDGE=.09;
function paint(terrain,settings){
 const {width:W,height:H,cells}=terrain,k=Math.max(1,Math.min(8,Math.floor(1024/Math.max(W,H))));
 const canvas=document.createElement('canvas');canvas.width=W*k;canvas.height=H*k;
 const ctx=canvas.getContext('2d'),image=ctx.createImageData(W*k,H*k),out=new Uint32Array(image.data.buffer),rgb=terrainColors(settings).map(hex=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)));
 const pack=c=>(255<<24|Math.round(c[2])<<16|Math.round(c[1])<<8|Math.round(c[0]))>>>0,solid=rgb.map(pack),share=new Float32Array(rgb.length);
 const at=(x,y)=>cells[Math.max(0,Math.min(H-1,y))*W+Math.max(0,Math.min(W-1,x))]||0;
 // How much each square and its neighbours count at every position inside a square (a soft, rounded falloff).
 const falloff=Array.from({length:k},(_,i)=>{const u=(i+.5)/k;return [.5*(1-u)*(1-u),.75-(u-.5)*(u-.5),.5*u*u];}),near=new Uint8Array(9);
 // Canvas row zero is the north side; grid row zero is the south side.
 for(let gy=0;gy<H;gy++)for(let gx=0;gx<W;gx++){
  let flat=true;for(let n=0;n<9;n++){near[n]=at(gx+n%3-1,gy+Math.floor(n/3)-1);if(near[n]!==near[0])flat=false;}
  for(let j=0;j<k;j++){const start=(H*k-1-gy*k-j)*W*k+gx*k;if(flat){out.fill(solid[near[0]],start,start+k);continue;}
   for(let i=0;i<k;i++){
    share.fill(0);for(let n=0;n<9;n++)share[near[n]]+=falloff[i][n%3]*falloff[j][(n/3)|0];
    let first=0,second=-1;for(let n=1;n<share.length;n++)if(share[n]>share[first]){second=first;first=n;}else if(second<0||share[n]>share[second])second=n;
    const mix=Math.min(1,.5+(share[first]-share[second])/(2*EDGE)),p=rgb[first],q=rgb[second];
    out[start+i]=mix>=1?solid[first]:pack([q[0]+(p[0]-q[0])*mix,q[1]+(p[1]-q[1])*mix,q[2]+(p[2]-q[2])*mix]);}}
 }
 ctx.putImageData(image,0,0);return canvas;
}
const textureCache=new WeakMap();
export function terrainTexture(terrain,settings){
 const appearance=settings.mapAppearance==='light'?'light':'dark';let cached=textureCache.get(terrain);
 if(cached?.appearance!==appearance){cached={appearance,canvas:paint(terrain,settings)};textureCache.set(terrain,cached);}
 return cached.canvas;
}
// One pixel row at a time: along a row the ground is at a single distance, so each row is exact, with no seams.
export function drawTerrainPerspective(ctx,terrain,view,settings,w,h){
 const image=terrainTexture(terrain,settings),size=terrain.step*terrain.width/image.width,north=terrain.origin[1]+terrain.height*terrain.step,west=terrain.origin[0],east=west+terrain.width*terrain.step;
 const line=1/(ctx.getTransform().d||1),far=view.top([[west,terrain.origin[1]],[east,terrain.origin[1]],[west,north],[east,north]]);
 ctx.imageSmoothingEnabled=true;
 for(let y=Math.max(0,Math.floor(far/line)*line);y<h;y+=line){
  const m=view.row(y+line/2,west,north,size);if(!m)continue;
  ctx.save();ctx.beginPath();ctx.rect(0,y,w,line);ctx.clip();ctx.transform(...m);ctx.drawImage(image,0,0);ctx.restore();
 }
}
