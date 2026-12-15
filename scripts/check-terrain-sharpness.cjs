// Far-away ground patches on the 3D map: sharp edges, no seams, and quick enough to draw every frame.
// Set TERRAIN_BEFORE to an older terrain.mjs (placed in src/renderer) to draw a comparison.
const {app,BrowserWindow}=require('electron'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
app.setPath('userData',path.resolve('.runtime/terrain-sharpness'));
app.whenReady().then(async()=>{
 const win=new BrowserWindow({show:false,width:1600,height:760,useContentSize:true,webPreferences:{offscreen:true,backgroundThrottling:false}}),js=s=>win.webContents.executeJavaScript(s),delay=ms=>new Promise(r=>setTimeout(r,ms));
 await win.loadFile(path.resolve('src/renderer/index.html'));await delay(500);fs.mkdirSync('artifacts/terrain',{recursive:true});
 await js(`(async()=>{window.requestAnimationFrame=()=>0;const {MapCanvas}=await import('./map.mjs');
  document.body.innerHTML='<canvas id="t" style="position:fixed;inset:0;width:100vw;height:100vh"></canvas>';window.mapView=new MapCanvas(document.getElementById('t'));
  // Snowfield with forest, rock and soil patches, as on Snowy Mountain.
  const height=(x,y)=>Math.sin(x/170)*Math.cos(y/210)+.6*Math.sin((x+y)/95)+.5*Math.cos((x-2*y)/240);
  const ground=(x,y)=>{if(Math.hypot(x,y)<700)return 4;const a=height(x,y);return a>1.1?1:a<-1.25?3:a>.85&&a<.95?2:a<-.9?2:4;};
  const terrain=(n,step)=>({origin:[-n*step/2,-n*step/2],width:n,height:n,step,cells:Array.from({length:n*n},(_,k)=>ground((k%n-n/2+.5)*step,(Math.floor(k/n)-n/2+.5)*step))});
  window.grids={coarse:terrain(128,60),fine:terrain(256,30)};
  const roads=[];for(let i=-3000;i<3000;i+=60)roads.push([i,400+300*Math.sin(i/500),i+60,400+300*Math.sin((i+60)/500),8,1]);
  window.go=(grid,atlasView,mapAppearance='dark')=>mapView.draw({connected:true,position:[0,0],heading:20,roads,buildings:[],route:[],terrain:grids[grid]},{atlasView,mapAppearance,mapZoom:1,mapHeadingUp:true,mapTerrain:true},(window.clock=(window.clock||0)+1000));})()`);
 for(const grid of ['coarse','fine'])for(const view of ['3d','2d'])for(const look of ['dark','light']){if(look==='light'&&grid==='coarse')continue;await js(`go('${grid}','${view}','${look}')`);await delay(80);fs.writeFileSync(`artifacts/terrain/${grid}-${view}-${look}${process.env.TERRAIN_TAG||''}.png`,(await win.webContents.capturePage()).toPNG());}
 const cost=await js(`(()=>{const t=document.getElementById('t'),time=n=>{const s=performance.now();for(let i=0;i<n;i++)go('fine','3d');t.getContext('2d').getImageData(0,0,1,1);return (performance.now()-s)/n;};const fresh=()=>{grids.fine={...grids.fine};const s=performance.now();go('fine','3d');return performance.now()-s;};time(5);return {frame:time(30),newScan:fresh()}})()`);
 console.log('3D map frame '+cost.frame.toFixed(1)+' ms, first frame after a new scan '+cost.newScan.toFixed(0)+' ms');
 if(!process.env.TERRAIN_TAG){assert.ok(cost.frame<40&&cost.newScan<400,JSON.stringify(cost));console.log('PASS terrain drawn');}
 app.exit(0);
}).catch(e=>{console.error(e);app.exit(1);});
