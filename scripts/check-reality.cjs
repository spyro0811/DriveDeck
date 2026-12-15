// Visual check for Reality View (live-only) and the experimental live car model on Model S.
// Reality View: waiting states, a live frame with the route turn chevrons and blue travel line,
// performance presets and sliders, and compact bounds. Model S: a keyed-out car frame replaces
// the illustration and the illustration returns when frames stop.
// Uses a drawn stand-in frame; set REALITY_FRAME=path\to\drivedeck-chase.jpg to check the overlay
// against a real BeamNG frame (never committed). Screenshots go to artifacts/reality/.
const {app,BrowserWindow}=require('electron'),path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict');
app.disableHardwareAcceleration();app.setPath('userData',path.resolve('.runtime/reality-check'));
const realFrame=process.env.REALITY_FRAME?fs.readFileSync(process.env.REALITY_FRAME).toString('base64'):null;
app.whenReady().then(async()=>{
 const w=new BrowserWindow({show:false,width:2560,height:720,useContentSize:true,webPreferences:{offscreen:true,backgroundThrottling:false}}),js=s=>w.webContents.executeJavaScript(s),delay=ms=>new Promise(r=>setTimeout(r,ms));
 const errors=globalThis.errors=[];w.webContents.on('console-message',e=>{if(e.level==='error')errors.push(e.message);});
 await w.loadFile(path.resolve('src/renderer/index.html'));await delay(700);
 await js(`(async()=>{document.getElementById('app').style.display='none';const {DeckView}=await import('./decks.mjs');const root=document.createElement('div');root.className='deck-stage';root.style.cssText='position:fixed;inset:0;z-index:200;background:#080c12';document.body.append(root);
  const save=patch=>{Object.assign(qaState.settings,patch);return true;};
  window.qaView=new DeckView(root,{realityOptions:save,drivingOptions:save,trafficView(){},playback(){},zoom(){},compass(){},animationFailed(){}});
  window.qaState={settings:{deck:'reality',units:'mph',autoDeck:false,maxRpm:8000,redline:6500,visualizerMotion:100,realityFps:12,realityQuality:'balanced',renderDistance:120,trafficView:'off',cameraFps:5,liveCarModel:false,miniPlayerView:'visualizer'},
   data:{connected:true,vehicleId:'etk800',vehicleName:'ETK 800',speedMps:13,rpm:2600,fuel:.62,selectedGear:'D',gear:3,lights:{},driveModeLabel:'COMFORT',steering:.12},
   map:{connected:true,mapId:'qa',position:[0,0],heading:0,roads:[[0,-60,0,60,8],[0,60,0,200,8],[-120,60,0,60,8],[0,60,160,60,8]],route:[[0,-10],[0,60],[160,60]]},
   media:{available:true,title:'Your soundtrack',artist:'Windows Media',playing:false},audio:{},animation:{},rpm:2600,speed:29,maxRpm:8000,trip:{meters:0,seconds:0}};
  window.qaTick=()=>{qaState.now=performance.now();qaView.update(qaState);};})()`);
 const settle=async()=>{for(let i=0;i<8;i++){await js('qaTick()');await delay(40);}};
 fs.mkdirSync('artifacts/reality',{recursive:true});const shot=async n=>{await delay(60);fs.writeFileSync(`artifacts/reality/${n}.png`,(await w.webContents.capturePage()).toPNG());};
 await settle();
 assert.equal(await js("qaView.ids['reality-deck'].hidden"),false);assert.equal(await js("qaView.ids['ultra-deck'].hidden"),true);
 assert.equal(await js("qaView.ids['deck-media'].parentElement.id"),'reality-media-slot');
 assert.equal(await js("qaView.ids['reality-status'].textContent"),'STARTING LIVE RENDER');assert.equal(await js("qaView.ids['reality-live'].hidden"),true);
 await js("qaView.reality.since=performance.now()-5000");await settle();
 assert.equal(await js("qaView.ids['reality-note'].hidden"),false,'explains the companion after the grace period');await shot('no-frames');
 // A live frame: a real one when REALITY_FRAME is set, otherwise a road drawn through the same game camera.
 await js(`(async()=>{let image;const real=${JSON.stringify(realFrame)};
  if(real){image=await createImageBitmap(new Blob([Uint8Array.from(atob(real),c=>c.charCodeAt(0))],{type:'image/jpeg'}));}
  else{const {liveOverlayCamera}=await import('./reality.mjs'),{withTrafficCamera,projectTraffic}=await import('./traffic-3d.mjs');const W=960,H=240,c=new OffscreenCanvas(W,H),x=c.getContext('2d');
   const g=x.createLinearGradient(0,0,0,H);g.addColorStop(0,'#86a7c4');g.addColorStop(.3,'#c9d3d6');g.addColorStop(.31,'#7c7a62');g.addColorStop(1,'#5b5a47');x.fillStyle=g;x.fillRect(0,0,W,H);
   withTrafficCamera(liveOverlayCamera(W,H,W,H),()=>{const poly=(pts,fill)=>{const p=pts.map(q=>projectTraffic(q,W,H)).filter(Boolean);x.beginPath();p.forEach((q,i)=>i?x.lineTo(q.x,q.y):x.moveTo(q.x,q.y));x.closePath();x.fillStyle=fill;x.fill();};
    poly([[-4,-12,0],[4,-12,0],[4,400,0],[-4,400,0]],'#4a4d52');poly([[4,56,0],[300,56,0],[300,64,0],[4,64,0]],'#4a4d52');for(let y=-10;y<400;y+=9)poly([[-.08,y,0],[.08,y,0],[.08,y+3,0],[-.08,y+3,0]],'#e8e8e0');
    poly([[-.95,-2.3,0],[.95,-2.3,0],[.95,-2.3,1.4],[-.95,-2.3,1.4]],'#b3262c');poly([[-.95,-2.3,1.4],[.95,-2.3,1.4],[.8,1.5,1.45],[-.8,1.5,1.45]],'#2a1c1e');});
   x.fillStyle='#fff';x.font='13px sans-serif';x.fillText('STAND-IN FRAME',10,20);image=await createImageBitmap(c);}
  window.qaFrame=image;window.driveDeckChase={image,time:performance.now(),fps:12};})()`);
 for(let i=0;i<6;i++){await js('window.driveDeckChase.time=performance.now();qaTick()');await delay(40);}
 assert.equal(await js("qaView.ids['reality-live'].hidden"),false);assert.equal(await js("qaView.ids['reality-overlay'].hidden"),false);assert.equal(await js("qaView.ids['reality-waiting'].hidden"),true);
 assert.match(await js("qaView.ids['reality-status'].textContent"),/^LIVE · 12 FPS$/);
 const turn=await js("(async()=>{const {routeAhead,nextTurn}=await import('./turn-arrows.mjs');return nextTurn(routeAhead(qaState.map));})()");assert.equal(turn.direction,'right');
 await shot(realFrame?'live-real-frame':'live-overlay');
 await js("qaState.map.route=[];qaState.data.steering=-.35;qaState.data.lights={left:true}");for(let i=0;i<8;i++){await js('window.driveDeckChase.time=performance.now();qaTick()');await delay(40);}
 assert.equal(await js("qaView.ids['reality-signal-left'].hidden"),false);await shot('live-no-route-steering-left');
 // Presets and sliders.
 assert.equal(await js("qaView.ids['reality-presets'].querySelector('[aria-pressed=true]').dataset.realityPreset"),'balanced');
 await js("qaView.ids['reality-presets'].querySelector('[data-reality-preset=performance]').click()");assert.deepEqual(await js('[qaState.settings.realityFps,qaState.settings.realityQuality]'),[8,'low']);
 await js("qaView.ids['reality-settings-open'].click()");assert.equal(await js("qaView.ids['reality-settings'].open"),true);
 await js("qaView.ids['reality-preset-grid'].querySelector('[data-reality-preset=max]').click()");assert.deepEqual(await js('[qaState.settings.realityFps,qaState.settings.realityQuality]'),[30,'ultra']);
 await settle();assert.equal(await js("qaView.ids['reality-warning'].hidden"),true,'Max is not flagged');
 await js("qaView.ids['reality-preset-grid'].querySelector('[data-reality-preset=overkill]').click()");assert.deepEqual(await js('[qaState.settings.realityFps,qaState.settings.realityQuality]'),[60,'max']);await settle();
 assert.equal(await js("qaView.ids['reality-warning'].hidden"),false,'beyond Max warns');await shot('overkill-warning');
 await js(`qaView.ids['reality-quality'].value='2';qaView.ids['reality-quality'].dispatchEvent(new Event('change'));qaView.ids['reality-fps'].value=17;qaView.ids['reality-fps'].dispatchEvent(new Event('change'))`);
 assert.deepEqual(await js('[qaState.settings.realityFps,qaState.settings.realityQuality]'),[17,'high']);await settle();
 assert.equal(await js("qaView.ids['reality-custom'].hidden"),false,'a non-preset combination shows as custom');assert.equal(await js("qaView.ids['reality-quality-label'].textContent"),'High');
 await shot('settings');await js("qaView.ids['reality-settings'].close()");
 await js("qaState.settings.realityFps=12;qaState.settings.realityQuality='balanced'");
 w.setContentSize(1000,520);for(let i=0;i<8;i++){await js('window.driveDeckChase.time=performance.now();qaTick()');await delay(40);}await shot('compact');
 const overflow=await js("[...qaView.root.querySelectorAll('#reality-deck .reality-footer, #reality-deck .reality-top, #reality-deck .reality-hud')].some(e=>{const r=e.getBoundingClientRect();return r.bottom>innerHeight+1||r.right>innerWidth+1})");assert.equal(overflow,false,'compact layout fits');
 await js("qaState.data.connected=false;qaTick()");assert.equal(await js("qaView.ids['reality-speed'].textContent"),'—');assert.equal(await js("qaView.ids['reality-status'].textContent"),'WAITING FOR BEAMNG');
 // Model S with the live car model: an opaque magenta frame (as if the game dropped transparency) is keyed out.
 w.setContentSize(2560,720);
 await js(`(async()=>{Object.assign(qaState.data,{connected:true,lights:{},steering:0});qaState.settings.deck='model-s';qaState.settings.liveCarModel=true;const W=480,H=360,c=new OffscreenCanvas(W,H),x=c.getContext('2d');x.fillStyle='#fb06f8';x.fillRect(0,0,W,H);
  x.fillStyle='#b3262c';x.beginPath();x.roundRect(150,150,180,120,18);x.fill();x.fillStyle='#1c2228';x.fillRect(172,165,136,40);x.fillStyle='#ff3b3b';x.fillRect(160,215,40,14);x.fillRect(280,215,40,14);x.fillStyle='#111';x.fillRect(158,262,34,26);x.fillRect(288,262,34,26);
  window.driveDeckCar={image:await createImageBitmap(c),time:performance.now()};})()`);
 for(let i=0;i<6;i++){await js('window.driveDeckCar.time=performance.now();qaTick()');await delay(40);}
 assert.equal(await js("qaView.ids['ms-live-car'].hidden"),false,'live car shown');assert.equal(await js("qaView.ids['ms-rear-fallback'].hasAttribute('hidden')&&qaView.ids['ms-rear-asset'].hasAttribute('hidden')"),true,'illustration hidden');
 assert.deepEqual(await js("[qaView.ids['ms-live-car'].width,qaView.ids['ms-live-car'].height]"),[180,138],'trimmed to the car');
 assert.equal(await js("qaView.ids['ms-live-car'].getContext('2d').getImageData(1,1,1,1).data[3]"),0,'background is transparent');await shot('model-s-live-car');
 await js("window.driveDeckCar.time=performance.now()-5000");await settle();
 assert.equal(await js("qaView.ids['ms-live-car'].hidden"),true,'illustration returns when frames stop');
 assert.equal(await js("qaView.ids['ms-live-car'].hidden||qaView.ids['ms-rear-fallback'].hasAttribute('hidden')&&qaView.ids['ms-rear-asset'].hasAttribute('hidden')"),true);
 // Switch: Real car (on by default). Real traffic is gone.
 assert.deepEqual(await js("[...qaView.ids['ms-live-switches'].querySelectorAll('[data-live-switch]')].map(b=>b.getAttribute('aria-checked'))"),['true']);
 await js("delete qaState.settings.liveCarModel;qaTick()");assert.equal(await js("qaView.ids['ms-live-switches'].querySelector('[data-live-switch=liveCarModel]').getAttribute('aria-checked')"),'true','Real car defaults on');
 // Greeting on first spawn, over the deck.
 await js("(async()=>{const {StartupShow}=await import('./startup.mjs');new StartupShow(document.body).greet({vehicleName:'ETK 800-Series'});})()");await delay(700);await shot('greeting');
 // Fullscreen: controls stay below the 56 px reveal strip.
 const tops=await js(`(()=>{const real=document.getElementById('app');real.id='app-hidden';const wrap=document.createElement('div');wrap.id='app';wrap.dataset.fullscreen='true';qaView.root.replaceWith(wrap);wrap.append(qaView.root);
  qaState.settings.deck='model-s';qaTick();const ms=qaView.ids['ms-live-switches'].getBoundingClientRect().top;qaState.settings.deck='reality';qaState.data.connected=true;qaTick();const reality=qaView.ids['reality-presets'].getBoundingClientRect().top;return {ms,reality};})()`);
 assert.ok(tops.ms>=60&&tops.reality>=60,`top controls below the reveal strip: ${JSON.stringify(tops)}`); assert.deepEqual(errors,[]);console.log(`PASS Reality View (live-only): waiting states, ${realFrame?'real game frame':'stand-in frame'} with chevrons and steering line, presets and sliders, compact bounds; Model S live car cutout and fallback, Real car switch, fullscreen offsets ${JSON.stringify(tops)}.`);app.quit();
}).catch(e=>{console.error(e,globalThis.errors);app.exit(1);});
