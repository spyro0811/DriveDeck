const {app,BrowserWindow}=require('electron'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
app.disableHardwareAcceleration();app.setPath('userData',path.resolve('.runtime/gt-atlas-qa'));
app.whenReady().then(async()=>{
 const win=new BrowserWindow({show:false,width:2560,height:720,useContentSize:true,webPreferences:{backgroundThrottling:false}}),base=pathToFileURL(path.resolve('src/renderer')+path.sep).href;
 fs.mkdirSync('artifacts/gt-atlas',{recursive:true});
 const file=path.resolve('artifacts/gt-atlas/capture.html');
 fs.writeFileSync(file,`<!doctype html><base href="${base}"><link rel="stylesheet" href="styles.css"><link rel="stylesheet" href="decks.css"><body><div class="deck-stage" id="capture-root" style="position:fixed;inset:0;background:#080c12"></div>`);
 await win.loadFile(file);const js=s=>win.webContents.executeJavaScript(s);
 await js(`(async()=>{const {DeckView}=await import('./decks.mjs'),{demoTelemetry,demoMedia}=await import('./demo.mjs'),{demoMap}=await import('./map.mjs');window.view=new DeckView(document.getElementById('capture-root'),{gtAtlasTheme:()=>{state.settings.gtAtlasAppearance=state.settings.gtAtlasAppearance==='dark'?'light':'dark';state.now+=1000;view.update(state)}});window.state={settings:{deck:'gt-atlas',demo:true,units:'mph',miniPlayerView:'visualizer',mapZoom:1,mapAppearance:'dark',atlasView:'2d',mapHeadingUp:false,mapTerrain:false,demoDriveMode:'comfort',audioView:'artwork'},data:{...demoTelemetry(9),selectedGear:'D'},map:demoMap(9),media:demoMedia,audio:{},animation:{},rpm:3600,speed:62,maxRpm:8000,trip:{meters:12100,seconds:850},now:10000};view.update(state)})()`);
 const pause=()=>new Promise(r=>setTimeout(r,180));await pause();
 const flat=await js(`(async()=>{const {MapCanvas}=await import('./map.mjs');const canvas=document.createElement('canvas');canvas.style.cssText='position:fixed;left:0;top:0;width:400px;height:240px';document.body.append(canvas);const renderer=new MapCanvas(canvas);const testMap={connected:true,position:[0,0],roads:[[100000,100000,100010,100010,8,1]],buildings:[],route:[],terrain:{origin:[-500,-500],width:4,height:4,step:250,cells:[0,1,2,3,1,2,3,0,2,3,0,1,3,0,1,2]}};const out=[];for(const theme of ['light','dark']){renderer.draw(testMap,{mapStyle:'gt-atlas',mapAppearance:theme,mapTerrain:true,mapZoom:1,atlasView:'3d',mapHeadingUp:true},theme==='light'?1000:2000);const ratio=canvas.width/400;out.push([theme,...[[10,10],[380,120],[10,230]].map(([x,y])=>Array.from(renderer.ctx.getImageData(x*ratio,y*ratio,1,1).data).slice(0,3))]);}canvas.remove();return out})()`);
 for(const [theme,...pixels] of flat)for(const pixel of pixels)assert.deepEqual(pixel,theme==='light'?[228,229,232]:[25,28,39]);

 assert.equal(await js(`view.root.dataset.atlasView`),'3d');
 assert.equal(await js(`getComputedStyle(document.querySelector('.ultra-ring-fill')).stroke`),'rgb(255, 135, 195)');
 for(const mission of [false,true]){
  await js(`state.map.missionActive=${mission};state.now+=1000;view.update(state)`);await pause();
  assert.equal(await js(`view.root.dataset.navigation`),mission?'mission':'route');
  const colors=await js(`(()=>{const c=document.getElementById('deck-map'),p=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let blue=0,pink=0;for(let i=0;i<p.length;i+=4){if(p[i]<110&&p[i+1]>145&&p[i+2]>230)blue++;if(p[i]>235&&p[i+1]>95&&p[i+1]<165&&p[i+2]>165&&p[i+2]<225)pink++;}return {blue,pink}})()`);
  assert.ok(colors[mission?'pink':'blue']>500,JSON.stringify(colors));
  const image=await win.webContents.capturePage();fs.writeFileSync(`artifacts/gt-atlas/${mission?'mission':'navigation'}.png`,image.toPNG());
  if(!mission)fs.writeFileSync('src/renderer/assets/decks/gt-atlas.png',image.resize({width:840}).toPNG());
 }
 await js(`document.getElementById('gt-atlas-theme').click()`);await pause();
 assert.equal(await js(`view.root.dataset.mapAppearance`),'dark');
 assert.equal(await js(`document.getElementById('gt-atlas-theme').textContent`),'Light mode');
 assert.equal(await js(`view.root.dataset.navigation`),'mission');
 fs.writeFileSync('artifacts/gt-atlas/dark.png',(await win.webContents.capturePage()).toPNG());
 await js(`document.getElementById('gt-atlas-theme').click()`);await pause();
 assert.equal(await js(`view.root.dataset.mapAppearance`),'light');
 const markerPixel = `(()=>{const c=document.getElementById('deck-map'),r=c.getBoundingClientRect(),d=c.width/r.width;return Array.from(c.getContext('2d').getImageData(Math.floor(c.width/2+14*d),Math.floor(c.height*.68+7*d),1,1).data)})()`;
 const mono=await js(markerPixel);assert.ok(Math.max(...mono.slice(0,3))<45,JSON.stringify(mono));
 await js(`state.settings.gtAtlasZoom=8;state.now+=1000;view.update(state)`);await pause();
 fs.writeFileSync('artifacts/gt-atlas/zoomed.png',(await win.webContents.capturePage()).toPNG());
 await js(`state.settings.deck='atlas';state.settings.atlasView='3d';state.now+=1000;view.update(state)`);await pause();
 const blueMarker=await js(markerPixel);assert.ok(blueMarker[2]>200&&blueMarker[0]<50,JSON.stringify(blueMarker));
 await js(`state.settings.deck='gt-atlas';state.now+=1000;view.update(state)`);await pause();
 win.setSize(844,390);await js(`state.now+=1000;view.update(state)`);await pause();
 assert.equal(await js(`document.documentElement.scrollWidth>innerWidth`),false);
 fs.writeFileSync('artifacts/gt-atlas/phone.png',(await win.webContents.capturePage()).toPNG());
 console.log('PASS G-T-Atlas: 3D map, pink gauges, rendered blue/pink routes, phone layout');app.quit();
}).catch(e=>{console.error(e);app.exit(1)});
