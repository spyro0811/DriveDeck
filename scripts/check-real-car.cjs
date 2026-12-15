// Real car in Martin's tire pressure view and We've Gone Plaid, the 3D map button on Glass and Pure, and snow
// on the map. Isolated renderer with synthetic frames and roads; no game needed.
const {app,BrowserWindow}=require('electron'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
app.disableHardwareAcceleration();app.setPath('userData',path.resolve('.runtime/real-car'));
app.whenReady().then(async()=>{
 const out=path.resolve('artifacts/real-car');fs.mkdirSync(out,{recursive:true});
 const win=new BrowserWindow({show:false,width:2560,height:720,useContentSize:true,webPreferences:{offscreen:true,backgroundThrottling:false}});
 const js=s=>win.webContents.executeJavaScript(s),delay=ms=>new Promise(r=>setTimeout(r,ms)),errors=[];
 win.webContents.on('console-message',e=>{if(e.level==='error')errors.push(e.message);});
 const shot=async name=>{await win.webContents.capturePage();await delay(200);fs.writeFileSync(path.join(out,name+'.png'),(await win.webContents.capturePage()).toPNG());};
 await win.loadFile(path.resolve('src/renderer/index.html'));await delay(700);
 await js(`document.getElementById('app').dataset.fullscreen='true';window.requestAnimationFrame=()=>0;true`);await delay(100);
 await js(`(async()=>{const {DeckView}=await import('./decks.mjs');const stage=document.getElementById('deck-stage');
  window.qa={settings:{deck:'martin',martinCenter:'tires',plaidView:'plaid',units:'mph',maxRpm:8000,redline:6500,mapZoom:1,mapAppearance:'dark',mapTerrain:true,mapHeadingUp:true,atlasView:'2d',miniPlayerView:'visualizer'},
   data:{connected:true,vehicleId:'vivace',vehicleName:'Cherrier Ardente',speedMps:20,gear:3,selectedGear:'D',rpm:3000,fuel:.6,engineTemp:90,lights:{},tirePressures:{FL:196,FR:197,RL:195,RR:196}}};
  const act=patch=>{Object.assign(qa.settings,patch);qa.last=patch;};
  qa.view=new DeckView(stage,{drivingOptions:act,atlasView:()=>act({atlasView:qa.settings.atlasView==='3d'?'2d':'3d'}),zoom(){},compass(){},playback(){},audioView(){},songVisualizer(){},civettaPage(){},plaidView(){},animationFailed(){}});
  const roads=[];for(let i=-1500;i<=1500;i+=300)for(let j=-1500;j<1500;j+=100){roads.push([j,i+60*Math.sin(j/200),j+100,i+60*Math.sin((j+100)/200),8,1]);if(i%600===0)roads.push([i,j,i,j+100,i===0?14:5,i===0?1:.2]);}
  // West half snow, with forest, soil and paved ground to compare.
  const n=64,cells=Array.from({length:n*n},(_,k)=>{const x=k%n,y=Math.floor(k/n);return x<32?4:y<24?1:y<40?3:2;});
  qa.map={connected:true,mapId:'snowy',levelName:'snowy mountain',position:[0,0],heading:0,route:[],buildings:[],roads,terrain:{origin:[-1920,-1920],width:n,height:n,step:60,cells}};
  let now=1e6;qa.tick=()=>{now+=200;document.getElementById('app').dataset.deck=qa.settings.deck;qa.view.update({settings:qa.settings,data:qa.data,map:qa.map,media:{available:false},audio:{},animation:null,rpm:3000,speed:45,maxRpm:8000,trip:{meters:900,seconds:479},now});};
  const car=new Image();car.src='./assets/vehicles/Ardente.png';await car.decode();
  qa.frame=async()=>{const c=new OffscreenCanvas(640,480),x=c.getContext('2d');x.fillStyle='#fb06f8';x.fillRect(0,0,640,480);const s=Math.min(560/car.width,430/car.height);x.filter='hue-rotate(200deg)';x.drawImage(car,(640-car.width*s)/2,(480-car.height*s)/2,car.width*s,car.height*s);window.driveDeckCar={image:await createImageBitmap(c),time:performance.now()};};
  qa.tick();})()`);
 const set=patch=>js(`Object.assign(qa.settings,${JSON.stringify(patch)});qa.tick()`);
 const shown=id=>js(`(()=>{const e=document.getElementById('${id}'),r=e.getBoundingClientRect();return getComputedStyle(e).display!=='none'&&r.width>0&&r.height>0})()`);
 const hits=id=>js(`(()=>{const e=document.getElementById('${id}'),r=(e.querySelector('button')||e).getBoundingClientRect();return e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))&&r.right<=innerWidth&&r.left>=0})()`);

 for(const [deck,canvas,picture,toggle] of [['martin','martin-live-car','martin-vehicle-asset','martin-real-car'],['plaid-track','pt-live-car','pt-car','pt-real-car']]){
  win.setContentSize(2560,720);await delay(150);
  await js('delete window.driveDeckCar;delete qa.settings.liveCarModel');await set({deck});await delay(300);
  assert.equal(await shown(picture),true,deck+': the picture shows until frames arrive');assert.equal(await shown(canvas),false);
  await js('qa.frame().then(()=>qa.tick())');assert.equal(await shown(canvas),true,deck+': the live car replaces it');assert.equal(await shown(picture),false);
  const place=await js(`(()=>{const r=document.getElementById('${canvas}').getBoundingClientRect();return {w:r.width,h:r.height}})()`);assert.ok(place.w>100&&place.h>80,JSON.stringify(place));
  for(const [w,h] of [[2560,720],[1560,650],[1000,520]]){win.setContentSize(w,h);await delay(200);await js('qa.frame().then(()=>qa.tick())');assert.equal(await hits(toggle),true,`${deck} switch reachable at ${w}x${h}`);await shot(`${deck}-${w}`);}
  await js(`document.querySelector('#${toggle} button').click();qa.tick()`);
  assert.deepEqual(await js('qa.last'),{liveCarModel:false});assert.equal(await shown(canvas),false,deck+': switched off');assert.equal(await shown(picture),true);
  assert.equal(await js(`document.querySelector('#${toggle} button').getAttribute('aria-checked')`),'false');
  await js(`document.querySelector('#${toggle} button').click();qa.frame().then(()=>qa.tick())`);assert.equal(await shown(canvas),true);
  await js('window.driveDeckCar.time=performance.now()-5000;qa.tick()');assert.equal(await shown(picture),true,deck+': the picture returns when frames stop');assert.equal(await shown(canvas),false);
 }
 await set({deck:'martin',martinCenter:'map'});assert.equal(await shown('martin-real-car'),false,'only offered beside the car');
 await set({deck:'plaid-track',plaidView:'sensors'});assert.equal(await shown('pt-real-car'),false);assert.equal(await shown('pt-live-car'),false);

 for(const deck of ['ultra','pure']){
  for(const [w,h] of [[2560,720],[1560,650],[1000,520]]){win.setContentSize(w,h);await delay(200);await set({deck,atlasView:'2d'});assert.equal(await hits('map-dimension'),true,`${deck} 3D button reachable at ${w}x${h}`);
   assert.equal(await js(`(()=>{const a=document.getElementById('map-dimension').getBoundingClientRect();return ['map-zoom-in','map-zoom-out','map-compass'].concat('.map-location').some(q=>{const b=(document.getElementById(q)||document.querySelector(q)).getBoundingClientRect();return a.left<b.right&&a.right>b.left&&a.top<b.bottom&&a.bottom>b.top})})()`),false,`${deck} 3D button overlaps another control at ${w}x${h}`);
   await js("window.flat=document.getElementById('deck-map').toDataURL()");await shot(`${deck}-2d-${w}`);
   await js("document.getElementById('map-dimension').click();qa.tick()");assert.equal(await js('qa.settings.atlasView'),'3d');assert.equal(await js("document.getElementById('map-dimension').textContent"),'2D');
   assert.equal(await js("window.flat!==document.getElementById('deck-map').toDataURL()"),true,deck+': the map changes');await shot(`${deck}-3d-${w}`);}
 }
 for(const deck of ['gt-atlas','levels'])
  {await set({deck});assert.equal(await shown('map-dimension'),false,deck);}
 win.setContentSize(2560,720);await delay(150);
 for(const mapAppearance of ['dark','light'])for(const atlasView of ['2d','3d']){await set({deck:'atlas',mapAppearance,atlasView});await shot(`snow-${mapAppearance}-${atlasView}`);}
 assert.deepEqual(errors,[]);console.log('PASS Real car in Martin and Plaid, 3D map button on Glass and Pure, snow captured.');app.exit(0);
}).catch(e=>{console.error(e);app.exit(1);});
