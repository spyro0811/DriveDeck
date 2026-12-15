// Visual check for the Era deck and the moments overlay. Renders every era from the car's model years
// (and a chosen era), live readings, the eras' own drift / stunt / police displays, and the overlay
// (drift banner, police radar, slow-motion letterbox) on another deck. Screenshots: artifacts/era/.
const {app,BrowserWindow}=require('electron'),path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict');
app.disableHardwareAcceleration();app.setPath('userData',path.resolve('.runtime/era-check'));
app.whenReady().then(async()=>{
 const w=new BrowserWindow({show:false,width:2560,height:720,useContentSize:true,webPreferences:{offscreen:true,backgroundThrottling:false}}),js=s=>w.webContents.executeJavaScript(s),delay=ms=>new Promise(r=>setTimeout(r,ms));
 const errors=[];w.webContents.on('console-message',e=>{if(e.level==='error')errors.push(e.message);});
 await w.loadFile(path.resolve('src/renderer/index.html'));await delay(700);
 await js(`(async()=>{document.getElementById('app').style.display='none';document.querySelectorAll('#era-deck').forEach(e=>e.remove());const {DeckView}=await import('./decks.mjs');const {MomentTracker,MomentsOverlay}=await import('./moments.mjs');
  const root=document.createElement('div');root.className='deck-stage';root.style.cssText='position:fixed;inset:0;z-index:200;background:#080c12';document.body.append(root);
  const save=patch=>{Object.assign(qaState.settings,patch);return true;};
  window.qaView=new DeckView(root,{eraMode:v=>save({eraMode:v}),realityOptions:save,drivingOptions:save,trafficView(){},playback(){},zoom(){},compass(){},animationFailed(){}});
  window.qaTracker=new MomentTracker();window.qaOverlay=new MomentsOverlay(document.body);
  const base={vehicleId:'etk800',speed:22,drift:0,yaw:0,pitch:0,roll:0,upright:true,air:false,airTime:0,height:0,impact:0,impactSpeed:0,cinematic:null,years:{min:1987,max:1994},pursuit:null};
  window.qaMoment=patch=>{qaState.data.moments={...base,...patch};};
  window.qaState={settings:{deck:'era',eraMode:'auto',units:'mph',autoDeck:false,maxRpm:8000,redline:6500,visualizerMotion:100,miniPlayerView:'visualizer',momentOverlays:true},
   data:{connected:true,vehicleId:'etk800',vehicleName:'ETK 800',speedMps:30,rpm:4300,fuel:.62,engineTemp:88,selectedGear:'D',gear:4,lights:{highBeam:true},driveModeLabel:'COMFORT',moments:{...base}},
   map:{},media:{available:true,title:'Your soundtrack',artist:'Windows Media',playing:false},audio:{},animation:{},rpm:4300,speed:67,maxRpm:8000,trip:{meters:0,seconds:0}};
  window.qaTick=()=>{const now=performance.now();qaState.now=now;qaState.moments=qaTracker.update(qaState.data.moments,now);qaOverlay.update(qaState.moments,{hidden:qaState.settings.deck==='era'});qaView.update(qaState);};})()`);
 const settle=async(n=6)=>{for(let i=0;i<n;i++){await js('qaTick()');await delay(110);}};
 fs.mkdirSync('artifacts/era',{recursive:true});const shot=async n=>{await delay(60);fs.writeFileSync(`artifacts/era/${n}.png`,(await w.webContents.capturePage()).toPNG());};
 const visibleFace=()=>js("[...qaView.ids['era-deck'].querySelectorAll('.era-face')].filter(f=>!f.hidden).map(f=>f.dataset.face)");
 // Inside the deck and the window, with nothing overlapping the footer.
 const bounds=async label=>{const r=await js(`(()=>{const d=qaView.ids['era-deck'].getBoundingClientRect(),f=qaView.ids['era-deck'].querySelector('.era-face:not([hidden]) svg').getBoundingClientRect(),foot=qaView.ids['era-deck'].querySelector('.era-footer').getBoundingClientRect();return {d:[d.left,d.top,d.right,d.bottom],f:[f.left,f.top,f.right,f.bottom],foot:[foot.top,foot.bottom],w:innerWidth,h:innerHeight};})()`);
  assert.ok(r.d[0]>=0&&r.d[1]>=0&&r.d[2]<=r.w+.5&&r.d[3]<=r.h+.5,label+': deck inside the window '+JSON.stringify(r));assert.ok(r.f[3]<=r.foot[0]+1,label+': cluster above the footer '+JSON.stringify(r));assert.ok(r.f[2]-r.f[0]>200,label+': cluster has room');};
 await settle();
 assert.equal(await js("qaView.ids['era-deck'].hidden"),false);assert.equal(await js("qaView.ids['ultra-deck'].hidden"),true);assert.equal(await js("qaView.ids['deck-media'].parentElement.id"),'era-media-slot');
 const cases=[['chrome',{min:1965,max:1969},'Gavril Bluebuck'],['seventies',{min:1975,max:1979},'Burnside Special'],['digital',{min:1987,max:1994},'ETK 800'],['nineties',{min:1999,max:2006},'Ibishu Pessima'],['modern',{min:2018,max:2024},'ETK 800 Series']];
 for(const [era,years,name] of cases){
  await js(`qaState.data.vehicleName=${JSON.stringify(name)};qaMoment({years:${JSON.stringify(years)}})`);await settle(3);
  assert.deepEqual(await visibleFace(),[era],'auto era for '+JSON.stringify(years));assert.equal(await js("qaView.ids['era-deck'].dataset.era"),era);
  assert.match(await js("qaView.ids['era-detected'].textContent"),/MATCHED TO YOUR CAR/);assert.match(await js("qaView.ids['era-car'].textContent"),new RegExp(String(years.min)));
  await bounds(era);await shot(era);
 }
 // Digital: seven-segment speed shows the live value (67 mph).
 await js("qaMoment({years:{min:1987,max:1994}})");await settle(3);
 const lit=await js("['d0','d1','d2'].map(d=>[...qaView.ids['era-digital-'+d].children].filter(p=>p.classList.contains('on')).map(p=>p.dataset.seg).sort().join(''))");
 assert.deepEqual(lit,['','acdefg','abc'],'segments spell " 67"');
 // Drift combo in the era's own style.
 for(let i=0;i<25;i++){await js("qaMoment({years:{min:1987,max:1994},drift:34,speed:24});qaTick()");await delay(100);}
 assert.equal(await js("qaView.ids['era-deck'].dataset.moment"),'drift');assert.match(await js("qaView.ids['era-digital-moment'].textContent"),/DRIFT ×\d/);
 assert.equal(await js("document.querySelector('.moments')?.hidden??true"),true,'the overlay stays off the Era deck');await shot('digital-drift');
 // Police chase on a seventies car: lamp on, deck flags the chase.
 await js("qaState.settings.eraMode='seventies';qaMoment({years:{min:1987,max:1994},pursuit:{mode:2,score:300,policeCount:2,evade:.2,arrest:0,sight:1,units:[{x:8,y:-25},{x:-40,y:30}]}})");await settle(3);
 assert.deepEqual(await visibleFace(),['seventies'],'a chosen era overrides the car');assert.equal(await js("qaView.ids['era-mode'].value"),'seventies');
 assert.equal(await js("qaView.ids['era-seventies-police'].classList.contains('on')"),true);assert.equal(await js("qaView.ids['era-deck'].dataset.police"),'near');await shot('seventies-police');
 // Picking an era from the footer saves it.
 await js("qaView.ids['era-mode'].value='chrome';qaView.ids['era-mode'].dispatchEvent(new Event('change'))");assert.equal(await js('qaState.settings.eraMode'),'chrome');
 // Jump in the air, then slow-motion letterbox on the chrome era.
 await js("qaState.data.moments.pursuit=null");await settle(2);
 for(let i=0;i<12;i++){await js(`qaMoment({years:{min:1987,max:1994},air:true,airTime:${(i*.1).toFixed(1)},height:5.2,yaw:${i*20},cinematic:'jump'});qaTick()`);await delay(100);}
 assert.match(await js("qaView.ids['era-chrome-moment'].textContent"),/^AIR /);assert.equal(await js("qaView.ids['era-deck'].dataset.cinematic"),'jump');await shot('chrome-jump-cinematic');
 // Units: km/h scales switch.
 await js("qaState.settings.units='kmh';qaState.settings.eraMode='nineties';qaMoment({years:{min:1999,max:2006}})");await settle(3);
 assert.equal(await js("qaView.ids['era-nineties-kmh'].style.display"),'');assert.equal(await js("qaView.ids['era-nineties-mph'].style.display"),'none');
 // Overlay on another deck: drift banner, police radar, letterbox.
 await js("qaState.settings.deck='m235';qaState.settings.units='mph';qaState.data.moments.cinematic=null");await settle(2);
 for(let i=0;i<30;i++){await js("qaMoment({drift:-28,speed:25,pursuit:{mode:3,score:900,policeCount:3,evade:.4,arrest:.1,sight:1,units:[{x:12,y:-20},{x:-60,y:40},{x:150,y:260}]}});qaTick()");await delay(100);}
 assert.equal(await js("document.querySelector('.moments').hidden"),false);assert.equal(await js("document.querySelector('.moments-banner').dataset.kind"),'drift');
 assert.equal(await js("document.querySelector('.moments-radar').hidden"),false);assert.equal(await js("document.querySelectorAll('.moments-radar .units circle').length"),3);
 assert.equal(await js("document.querySelector('.moments').dataset.police"),'near');await shot('overlay-m235');
 const radar=await js("(()=>{const r=document.querySelector('.moments-radar').getBoundingClientRect();return [r.right,r.top,innerWidth]})()");assert.ok(radar[0]<=radar[2]&&radar[1]>=56,'radar inside the window and below the deck-selector strip');
 await js("qaMoment({cinematic:'crash'})");await settle(2);assert.equal(await js("document.querySelector('.moments').dataset.cinematic"),'crash');await shot('overlay-letterbox');
 // Crash cam on DriveDeck: frames show live over the deck, then it fades back when they stop.
 await js("qaState.data.moments.cinematic=null");await settle(1);
 await js(`(async()=>{const {CrashCamView}=await import('./replay.mjs');window.qaCam=new CrashCamView(document.body);const c=new OffscreenCanvas(960,270),x=c.getContext('2d');
  const g=x.createLinearGradient(0,0,0,270);g.addColorStop(0,'#7f9fbf');g.addColorStop(.6,'#c9d2d6');g.addColorStop(.61,'#4d4a40');g.addColorStop(1,'#35332c');x.fillStyle=g;x.fillRect(0,0,960,270);
  x.save();x.translate(480,175);x.rotate(.3);x.fillStyle='#b3262c';x.fillRect(-90,-28,180,46);x.fillStyle='#1d1c22';x.fillRect(-50,-48,100,24);x.restore();
  qaCam.add({image:await createImageBitmap(c),shot:1,kind:'crash',t:0},performance.now());qaCam.update(performance.now());})()`);
 await delay(300);await js('qaCam.update(performance.now())');
 assert.equal(await js("document.querySelector('.replay').hidden"),false);assert.match(await js("document.querySelector('.replay-label').textContent"),/CRASH.*LIVE/);await shot('crash-cam-live');
 for(let i=0;i<20&&await js('qaCam.playing');i++){await js('qaCam.update(performance.now())');await delay(100);}
 assert.equal(await js('qaCam.playing'),false,'the view ends when frames stop');
 // CRASH CAM pill and settings in the mini player at the bottom of the deck.
 assert.equal(await js("qaView.ids['deck-media'].contains(qaView.ids['crash-cam-toggle'])"),true,'pill in the mini player');
 const pill=await js("(()=>{const r=qaView.ids['crash-cam-toggle'].getBoundingClientRect(),g=qaView.ids['crash-cam-open'].getBoundingClientRect();return [r.width,r.height,r.right,g.right,innerWidth]})()");
 assert.ok(pill[0]>40&&pill[1]>15&&pill[3]<=pill[4],'pill and settings button visible '+JSON.stringify(pill));
 await js("qaView.ids['crash-cam-settings'].showModal()");await delay(100);
 assert.equal(await js("qaView.ids['crash-cam-fps'].max"),'60');assert.equal(await js("qaView.ids['crash-cam-quality'].max"),'4');await shot('crash-cam-settings');
 await js("qaView.ids['crash-cam-settings'].close()");
 await js("qaView.ids['crash-cam-control'].dataset.collapsed='true'");await delay(100);
 assert.equal(await js("qaView.ids['crash-cam-toggle'].getBoundingClientRect().width"),0,'arrow tucks the pill away');assert.ok(await js("qaView.ids['crash-cam-collapse'].getBoundingClientRect().width")>10,'the arrow stays');
 await shot('crash-cam-collapsed');await js("qaView.ids['crash-cam-control'].dataset.collapsed='false'");await delay(100);
 assert.ok(await js("qaView.ids['crash-cam-toggle'].getBoundingClientRect().width")>40,'and brings it back'); // Compact window.
 await js("qaState.settings.deck='era';qaState.settings.eraMode='auto';qaMoment({years:{min:1975,max:1979}})");w.setContentSize(1000,520);await settle(4);await bounds('compact');await shot('compact');
 assert.deepEqual(errors,[],'no console errors');
 console.log('PASS Era deck: five eras matched from model years and chosen by hand, live readings, period-style drift / police / jump displays, km/h scales, compact bounds; moments overlay with drift banner, police radar and slow-motion letterbox.');
 app.exit(0);
}).catch(error=>{console.error(error);app.exit(1);});
