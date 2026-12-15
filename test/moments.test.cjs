const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {decodeMomentsPacket}=require('../src/lib/telemetry.cjs');
const {CameraControl}=require('../src/lib/camera-control.cjs');
const {validateSettings}=require('../src/lib/settings.cjs');

const base={vehicleId:'etk800',speed:20,drift:0,yaw:0,pitch:0,roll:0,upright:true,air:false,airTime:0,height:0,impact:0,impactSpeed:0,cinematic:null,years:null,pursuit:null};
// Feed packets every 100 ms (the companion's rate) from t to t+ms.
function run(tracker,ms,make,t){let state;for(let x=0;x<=ms;x+=100)state=tracker.update({...base,...make(x)},t+x);return state;}

test('Drift combos build a multiplier, bank after a straight, and a crash wrecks them',async()=>{
 const {MomentTracker,momentMessage}=await import('../src/renderer/moments.mjs');
 const t=new MomentTracker();
 let s=run(t,4500,()=>({drift:32,speed:22}),0);
 assert.ok(s.drift.points>1000,'points accumulate while sliding: '+s.drift.points);assert.equal(s.drift.mult,3,'two steps of 2 s raise the multiplier');
 assert.equal(momentMessage(s).kind,'drift');
 // A short straightening keeps the combo alive; a long one banks it.
 s=run(t,800,()=>({drift:2}),4600);assert.ok(s.drift.points>0,'combo survives a short straight');
 s=run(t,1200,()=>({drift:2}),5500);assert.equal(s.drift.points,0);assert.ok(s.drift.banked&&!s.drift.banked.failed);assert.equal(momentMessage(s).kind,'banked');
 // Crash in the middle of a combo: wrecked, points lost.
 const w=new MomentTracker();run(w,2000,()=>({drift:40,speed:20}),0);
 s=w.update({...base,drift:40,speed:20,impact:1,impactSpeed:12},2100);
 assert.ok(s.drift.banked?.failed,'impact wrecks the combo');assert.equal(momentMessage(s).kind,'wrecked');
 // Not a drift: too slow, too little angle, or airborne.
 const n=new MomentTracker();s=run(n,2000,x=>({drift:30,speed:5}),0);assert.equal(s.drift.points,0);
 s=run(n,2000,x=>({drift:8,speed:25}),3000);assert.equal(s.drift.points,0);
});

test('Jumps score airtime, height and rotations, and grade the landing',async()=>{
 const {MomentTracker,momentMessage,rotations,landingGrade,stuntScore}=await import('../src/renderer/moments.mjs');
 assert.deepEqual(rotations({yaw:370,pitch:20,roll:-350}),{spin:360,flips:0,rolls:1});
 assert.equal(landingGrade({upright:false}),'bailed');assert.equal(landingGrade({impactSpeed:12}),'bailed');assert.equal(landingGrade({bumped:true,impactSpeed:4}),'rough');assert.equal(landingGrade({}),'clean');
 assert.equal(stuntScore({airTime:2,height:5,spin:0,flips:0,rolls:0,grade:'bailed'}),0);
 const t=new MomentTracker();
 // 1.5 s in the air, spinning a full turn (yaw wraps past 180).
 let s=run(t,1500,x=>({air:true,airTime:x/1000,height:6,yaw:((x/1500*370+180)%360)-180}),0);
 assert.ok(s.stunt.active);assert.equal(momentMessage(s).kind,'air');
 s=run(t,600,()=>({air:false,yaw:10}),1600);
 assert.ok(s.stunt.result,'landing graded after a beat');assert.equal(s.stunt.result.grade,'clean');assert.equal(s.stunt.result.spin,360);assert.ok(s.stunt.result.score>0);
 assert.match(momentMessage(s).title,/CLEAN LANDING/);
 // Short hops are not stunts.
 const h=new MomentTracker();run(h,300,x=>({air:true,airTime:x/1000,height:.5}),0);s=run(h,700,()=>({air:false}),400);assert.equal(s.stunt.result,null);
 // Landing on the roof: bailed.
 const b=new MomentTracker();run(b,1200,x=>({air:true,airTime:x/1000,height:4}),0);s=run(b,700,()=>({air:false,upright:false}),1300);
 assert.equal(s.stunt.result.grade,'bailed');assert.equal(momentMessage(s).kind,'bailed');
});

test('Police chases track heat and units, and report evaded or busted',async()=>{
 const {MomentTracker,momentMessage}=await import('../src/renderer/moments.mjs');
 const chase={mode:2,score:500,policeCount:2,evade:0,arrest:0,sight:1,units:[{x:5,y:-30},{x:-80,y:10}]};
 const t=new MomentTracker();
 let s=t.update({...base,pursuit:chase},0);assert.ok(s.pursuit.active);assert.equal(s.pursuit.level,2);assert.ok(Math.abs(s.pursuit.near-Math.hypot(5,30))<.01);
 t.update({...base,pursuit:{...chase,evade:.8,sight:0}},100);
 s=t.update({...base},200);assert.equal(s.pursuit.active,false);assert.equal(momentMessage(s).kind,'evaded');
 const b=new MomentTracker();b.update({...base,pursuit:chase},0);
 s=b.update({...base,pursuit:{...chase,mode:-1}},100);assert.equal(momentMessage(s).kind,'busted');
 // Losing the signal clears the chase without inventing an outcome.
 const c=new MomentTracker();c.update({...base,pursuit:chase},0);s=c.update(null,100);assert.equal(s.pursuit.active,false);assert.equal(s.pursuit.outcome,null);
});

test('Era deck matches the car\'s model years, and a chosen era overrides it',async()=>{
 const {eraForYears,resolveEra,yearsLabel,ERAS}=await import('../src/renderer/era.mjs');
 assert.equal(eraForYears({min:1962,max:1968}),'chrome');assert.equal(eraForYears({min:1974,max:1979}),'seventies');
 assert.equal(eraForYears({min:1985,max:1994}),'digital');assert.equal(eraForYears({min:1998,max:2006}),'nineties');assert.equal(eraForYears({min:2016,max:2023}),'modern');
 assert.equal(eraForYears(null),null);
 assert.deepEqual(resolveEra('auto',{min:1985,max:1990}),{era:'digital',auto:true,detected:true});
 assert.deepEqual(resolveEra('auto',null),{era:'modern',auto:true,detected:false});
 assert.deepEqual(resolveEra('chrome',{min:2020,max:2024}),{era:'chrome',auto:false});
 assert.equal(yearsLabel({min:1990,max:1999}),'1990–1999');assert.equal(yearsLabel({min:2001,max:2001}),'2001');
 assert.equal(ERAS.length,5);
 assert.equal(validateSettings({deck:'era'}).deck,'era','the Era deck can be saved and selected');assert.equal(validateSettings({eraMode:'digital'}).eraMode,'digital');assert.equal(validateSettings({eraMode:'nope'}).eraMode,'auto');
 const s=validateSettings({});assert.equal(s.cinematicCrashes,true);assert.equal(s.cinematicJumps,true);assert.equal(s.momentOverlays,true);
 assert.equal(validateSettings({cinematicCrashes:false}).cinematicCrashes,false);
 // The crash cam needs the camera extension loaded on any deck: its lease has its own expiry, and the
 // scene lease (top-level expiresAt) is 0 when no Model S/Three or Reality View is showing.
 {const {lua,lauxlib,lualib,to_luastring}=require('fengari');const map=fs.readFileSync(path.join(__dirname,'../beamng/drivedeck/lua/ge/extensions/drivedeck/map.lua'),'utf8');
  const block=map.slice(map.indexOf('local function cameraWanted('),map.indexOf('-- end cameraWanted'));assert.ok(block.length>50);
  const code=`${block}
  assert(cameraWanted({expiresAt=0,cine={fps=30,expiresAt=105}},100),'crash cam on a deck without a scene lease')
  assert(not cameraWanted({expiresAt=0,cine={fps=30,expiresAt=99}},100),'expired crash cam lease')
  assert(cameraWanted({expiresAt=103,chase={fps=12}},100) and cameraWanted({expiresAt=103,car={fps=4}},100),'Reality View and Real car')
  assert(not cameraWanted({expiresAt=103},100) and not cameraWanted(nil,100),'nothing to render')`;
  const L=lauxlib.luaL_newstate();lualib.luaL_openlibs(L);const r=lauxlib.luaL_dostring(L,to_luastring(code)),message=r===lua.LUA_OK?'':lua.lua_tojsstring(L,-1);lua.lua_close(L);assert.equal(r,lua.LUA_OK,message);}
 const {DECKS}=await import('../src/renderer/decks.mjs');const era=DECKS.find(d=>d.id==='era');assert.ok(era&&!era.desktopOnly,'Era is on the phone too');
});

test('Moments packets are validated and bounded',()=>{
 const pack=v=>Buffer.from('DDE1'+JSON.stringify(v));
 const m=decodeMomentsPacket(pack({...base,drift:-35.5,years:{min:1994,max:1987},bodyStyle:'Sedan',pursuit:{mode:3,score:9,policeCount:3,evade:2,arrest:.4,sight:1,units:[{x:1,y:2},{x:'bad'},...Array(20).fill({x:3,y:4})]}}));
 assert.equal(m.drift,-35.5);assert.deepEqual(m.years,{min:1987,max:1994});assert.equal(m.pursuit.mode,3);assert.equal(m.pursuit.evade,0,'out-of-range values fall back');assert.equal(m.pursuit.units.length,7);
 assert.equal(decodeMomentsPacket(pack({...base,pursuit:{mode:0}})).pursuit,null,'no chase');
 assert.equal(decodeMomentsPacket(pack({...base,vehicleId:'../x'})),null);
 assert.equal(decodeMomentsPacket(Buffer.from('DDE1{bad')),null);
 assert.equal(decodeMomentsPacket(Buffer.from('DDE1'+' '.repeat(5000))),null);
 assert.equal(decodeMomentsPacket(pack({...base,cinematic:'evil'})).cinematic,null);
});

test('The moments lease follows the settings and lapses when the app closes',()=>{
 const writes=[];let now=1000000;
 const c=new CameraControl({root:'/x',now:()=>now,write:(f,t)=>writes.push(JSON.parse(t)),rename:()=>{}});
 let cfg=c.update({deck:'martin'},{visible:false});
 assert.deepEqual({...cfg.moments,expiresAt:0},{crashes:true,jumps:true,target:'app',expiresAt:0});
 assert.equal(cfg.cine,undefined,'no replay render while DriveDeck is not on screen');
 cfg=c.update({deck:'martin'},{visible:true,windowAspect:2560/720});assert.equal(cfg.cine.fps,30);assert.ok(Math.abs(cfg.cine.width/cfg.cine.height-2560/720)<.05,'shaped to the window');
 const low=c.update({deck:'martin',cinematicQuality:'low',cinematicFps:15},{visible:true,windowAspect:2560/720}).cine,max=c.update({deck:'martin',cinematicQuality:'max',cinematicFps:60},{visible:true,windowAspect:2560/720}).cine;
 assert.equal(low.fps,15);assert.equal(max.fps,60);assert.ok(max.width>low.width*2,'quality sets the resolution');assert.equal(max.shadows,true);assert.equal(low.shadows,false);
 const off=c.update({deck:'martin',crashCam:false},{visible:true});assert.equal(off.cine,undefined,'CRASH CAM off');assert.equal(off.moments.crashes,false);assert.equal(off.moments.jumps,false);
 assert.equal(c.update({deck:'martin',cinematicTarget:'game'},{visible:true}).cine,undefined,'in-game only: nothing rendered for DriveDeck');
 assert.equal(c.update({deck:'martin',cinematicTarget:'both'},{visible:true}).moments.target,'both');
 assert.equal(c.update({deck:'martin',cinematicCrashes:false,cinematicJumps:false},{visible:true}).cine,undefined,'crash cam off');assert.ok(cfg.moments.expiresAt>now/1000,'in-game effect works with the app in the background');
 cfg=c.update({deck:'martin',cinematicCrashes:false},{visible:true});assert.equal(cfg.moments.crashes,false);assert.equal(cfg.moments.jumps,true);
 assert.equal(c.update({deck:'martin',demo:true},{visible:true}).moments,undefined,'never in demo mode');
 c.stop();assert.equal(writes.at(-1).moments,undefined,'closing withdraws the lease');
});

test('Companion cinematic slows the game, takes the camera, and always hands both back',()=>{
 const {lua,lauxlib,lualib,to_luastring}=require('fengari');
 const source=fs.readFileSync(path.join(__dirname,'../beamng/drivedeck/lua/ge/extensions/drivedeck/moments.lua'),'utf8');
 const code=`math.atan2=math.atan;unpack=table.unpack
 local V={};V.__index=V
 function vec3(x,y,z)if type(x)=='table' then return setmetatable({x=x.x,y=x.y,z=x.z},V) end;return setmetatable({x=x or 0,y=y or 0,z=z or 0},V)end
 V.__add=function(a,b)return vec3(a.x+b.x,a.y+b.y,a.z+b.z)end;V.__sub=function(a,b)return vec3(a.x-b.x,a.y-b.y,a.z-b.z)end
 V.__mul=function(a,b)if type(a)=='number' then a,b=b,a end;return vec3(a.x*b,a.y*b,a.z*b)end;V.__div=function(a,b)return vec3(a.x/b,a.y/b,a.z/b)end;V.__unm=function(a)return vec3(-a.x,-a.y,-a.z)end
 function V:length()return math.sqrt(self.x^2+self.y^2+self.z^2)end;function V:normalized()local l=self:length();return l>0 and self/l or vec3()end
 function quatFromDir()return {x=0,y=0,z=0,w=1}end
 function castRayStatic(p,d,l)return l end
 log=function()end
 local lease={moments={crashes=true,jumps=true,target='game',expiresAt=os.time()+5}};function jsonReadFile()return lease end
 local speed,free,ui,poses,sent=1,false,true,0,nil
 simTimeAuthority={get=function()return speed end,set=function(v)speed=v end,setInstant=function(v)speed=v end}
 commands={isFreeCamera=function()return free end,setFreeCamera=function()free=true end,setGameCamera=function()free=false end}
 core_camera={setPosRot=function()poses=poses+1 end}
 ui_visibility={get=function()return ui end,set=function(v)ui=v end}
 core_gamestate={state={state='freeroam'}}
 core_vehicles={getVehicleDetails=function()return {configs={Years={min=1987,max=1994},['Body Style']='Coupe'}}end}
 local crashCamOn=true;freeroam_crashCamMode={setEnabled=function(v)crashCamOn=v end}
 extensions={drivedeck_map={sendPacket=function(p,v)sent=v end}}
 local pos,vel=vec3(0,0,0),vec3(0,25,0)
 local veh={partConfig='a.pc',getID=function()return 7 end,getJBeamFilename=function()return 'etk800' end,getPosition=function()return pos end,getVelocity=function()return vel end,getDirectionVector=function()return vec3(0,1,0)end,getDirectionVectorUp=function()return vec3(0,0,1)end}
 be={getPlayerVehicle=function()return veh end}
 local m=(function()${source}end)()
 local function frames(n,dtReal,dtSim)for i=1,n do m.onUpdate(dtReal or 1/60,dtSim or (1/60)*speed)end end
 frames(60)
 assert(not crashCamOn,'BeamNG crash cam set aside while ours is on')
 assert(sent and sent.vehicleId=='etk800' and sent.years.min==1987 and sent.bodyStyle=='Coupe','state packet with model years')
 -- A teleport is not a crash.
 pos=vec3(0,500,0);vel=vec3(0,0,0);frames(12);assert(not free and speed==1,'teleport ignored');pos=vec3(0,0,0);vel=vec3(0,25,0);frames(12)
 -- A hard hit: 25 m/s to 0 within one impact window.
 vel=vec3(0,0,0);frames(12)
 assert(free,'free camera for the shot');assert(math.abs(speed-.2)<1e-6,'slow motion: '..speed);assert(ui==false,'HUD hidden');assert(poses>0)
 assert(sent.cinematic=='crash')
 frames(200)
 assert(not free,'camera handed back');assert(speed==1,'normal speed restored');assert(ui==true,'HUD restored')
 -- Cooldown, then a second crash cut short by a reset: everything restored at once.
 frames(300);vel=vec3(0,30,0);frames(12);vel=vec3(0,0,0);frames(12);assert(free and speed<1)
 m.onVehicleResetted(7);assert(not free and speed==1 and ui==true,'reset restores immediately')
 -- Not in free roam (missions, scenarios): never takes over.
 core_gamestate.state.state='scenario';frames(300);vel=vec3(0,30,0);frames(12);vel=vec3(0,0,0);frames(12);assert(not free and speed==1,'no cinematic outside free roam')
 core_gamestate.state.state='freeroam'
 -- Jump: airborne, fast and high enough (crash shots off, so speeding the stub car up is not a crash).
 lease.moments.crashes=false;frames(300);vel=vec3(0,20,0);frames(30);castRayStatic=function(p,d,l)return 4 end
 m.air(7,true);frames(30);assert(free and math.abs(speed-.3)<1e-6,'jump cinematic');assert(sent.air==true and sent.height>2)
 m.air(7,false);frames(120);assert(not free and speed==1,'hands back after landing')
 -- The app closes: lease lapses, BeamNG's crash cam comes back, nothing else changes.
 lease={};frames(40);assert(crashCamOn,'BeamNG crash cam restored')
 -- DriveDeck only (the default): the game is never touched; the shot camera is handed to camera.lua.
 lease={moments={crashes=true,jumps=true,expiresAt=os.time()+5}};castRayStatic=function(p,d,l)return l end;m.air(7,false);frames(400)
 assert(crashCamOn,'BeamNG crash cam stays on when ours only plays on DriveDeck')
 assert(m.cinematicView()==nil)
 vel=vec3(0,30,0);frames(12);vel=vec3(0,0,0);frames(12)
 assert(not free and speed==1 and ui==true,'DriveDeck mode leaves the game camera, speed and HUD alone')
 local view=m.cinematicView();assert(view and view.kind=='crash' and view.id>0 and view.pos and view.target,'shot camera for the replay')
 assert(sent.replay==view.id and sent.cinematic==nil,'packet: recording a replay, game not slowed')
 -- Works outside free roam too (it never takes over the game), but not in a replay.
 frames(200);assert(m.cinematicView()==nil,'shot ends after its recording time')
 core_gamestate.state.state='scenario';frames(300);vel=vec3(0,30,0);frames(12);vel=vec3(0,0,0);frames(12)
 assert(m.cinematicView() and not free,'DriveDeck replay in a scenario, game untouched')
 -- Both: game shot and replay together.
 core_gamestate.state.state='freeroam';lease.moments.target='both';frames(400);vel=vec3(0,30,0);frames(12);vel=vec3(0,0,0);frames(12)
 assert(free and speed<1 and m.cinematicView(),'both: game shot and DriveDeck replay')
 m.onVehicleResetted(7);assert(not free and speed==1 and m.cinematicView()==nil)
 -- A wall gets between the camera and the car mid-crash: the camera moves to a spot that sees it.
 lease.moments.target='app';frames(400);vel=vec3(0,30,0);frames(12);vel=vec3(0,0,0);frames(6)
 local before=m.cinematicView();assert(before and before.moves==0)
 -- The wall covers the whole side the camera started on (the camera orbits, so a single point would not do).
 local side=before.pos.x>0 and 1 or -1;local rays=castRayStatic
 castRayStatic=function(p,d,l)if d.z>-.9 and p.x*side>2 then return 1 end;return l end
 frames(30);local after=m.cinematicView();assert(after.moves>=1,'camera moved when the car was hidden');assert(after.pos.x*side<=2,'to a spot the wall does not hide: '..after.pos.x)
 local moved=after.moves;frames(30);assert(m.cinematicView().moves==moved,'it stays once it can see the car')
 castRayStatic=rays
 -- A wall right against one side of the car: rays from cameras on that side start inside the wall and miss
 -- it, but the ray back from the car hits it, so the camera never starts buried in the wall.
 m.onVehicleResetted(7);frames(450)
 castRayStatic=function(p,d,l)if math.abs(p.x)<1 and math.abs(p.y)<1 and d.x>.1 then return .5 end;return l end
 vel=vec3(0,30,0);frames(12);vel=vec3(0,0,0);frames(6)
 local walled=m.cinematicView();assert(walled and walled.pos.x<.5,'camera on the open side: '..(walled and walled.pos.x or 'none'))
 castRayStatic=rays
 -- Crashing into another car: it gives way, so less speed is lost than hitting a wall.
 map={objects={[7]={damage=0,objectCollisions={}}}}
 vel=vec3(0,20,0);m.onVehicleResetted(7);frames(450)
 vel=vec3(0,12,0);frames(12);assert(m.cinematicView()==nil,'8 m/s lost touching nothing: not a crash')
 vel=vec3(0,20,0);frames(450);map.objects[7].objectCollisions={[9]=1};vel=vec3(0,12,0);frames(12);map.objects[7].objectCollisions={}
 local carHit=m.cinematicView();assert(carHit and carHit.kind=='crash','8 m/s lost against another car: a crash')
 -- A lot of damage at once counts too.
 vel=vec3(0,20,0);m.onVehicleResetted(7);frames(450);map.objects[7].damage=3000;vel=vec3(0,15,0);frames(12)
 assert(m.cinematicView() and m.cinematicView().kind=='crash','heavy damage with a smaller change of speed: a crash')
 vel=vec3(0,20,0);m.onVehicleResetted(7);frames(450);map.objects[7].damage=3200;vel=vec3(0,18,0);frames(12)
 assert(m.cinematicView()==nil,'a scrape (little damage, little speed lost) is not')
 map=nil`;
 const L=lauxlib.luaL_newstate();lualib.luaL_openlibs(L);const r=lauxlib.luaL_dostring(L,to_luastring(code)),message=r===lua.LUA_OK?'':lua.lua_tojsstring(L,-1);lua.lua_close(L);assert.equal(r,lua.LUA_OK,message);
});

test('Crash cam shows each frame live, drops stale ones, and fades out when the shot ends',async()=>{
 const {CrashCamView,CRASH_CAM_QUALITIES}=await import('../src/renderer/replay.mjs');
 assert.deepEqual(CRASH_CAM_QUALITIES.map(q=>q[0]),['low','balanced','high','ultra','max']);
 const closed=[];const img=n=>({width:16,height:9,close(){closed.push(n)}});
 const drawn=[];const v=new CrashCamView(null);v.build=function(){this.el={hidden:true,classList:{add(){},remove(){}},style:{}};this.canvas={clientWidth:160,clientHeight:90,width:0,height:0};this.ctx={drawImage:i=>drawn.push(i)};this.title={};};
 v.add({image:img(0),shot:1,kind:'crash',t:0},0);v.update(10);assert.equal(v.el.hidden,false);assert.equal(v.title.textContent,'CRASH');assert.equal(drawn.at(-1).width,16);
 v.add({image:img(1),shot:1,kind:'crash',t:.033},33);assert.deepEqual(closed,[0],'the previous frame is released as soon as a newer one arrives');
 v.update(40);assert.equal(drawn.length,2,'the newest frame is drawn at once');v.update(45);assert.equal(drawn.length,2,'and only once');
 v.add({image:img('old'),shot:1,kind:'crash',t:.01},50);assert.ok(closed.includes('old'),'an older frame is dropped');
 v.update(600);assert.equal(v.el.style.opacity,'','still showing while frames are recent');
 v.update(900);assert.ok(Number(v.el.style.opacity)<1,'fading once frames stop');v.update(1200);assert.equal(v.playing,false);assert.ok(closed.includes(1));
 v.add({image:img('a'),shot:2,kind:'jump',t:0},2000);v.update(2001);assert.equal(v.title.textContent,'BIG AIR');
 v.add({image:img('b'),shot:3,kind:'crash',t:0},2010);assert.ok(closed.includes('a'),'a new shot replaces the old one');
 v.update(2020,{enabled:false});assert.equal(v.playing,false);assert.ok(closed.includes('b'),'turning the crash cam off stops it at once');
 const s=validateSettings({});assert.equal(s.crashCam,true);assert.equal(s.cinematicTarget,'app');assert.equal(s.cinematicQuality,'high');assert.equal(s.cinematicFps,30);
 assert.equal(validateSettings({cinematicFps:500}).cinematicFps,60);assert.equal(validateSettings({cinematicFps:2}).cinematicFps,10);assert.equal(validateSettings({cinematicQuality:'max'}).cinematicQuality,'max');
 assert.equal(validateSettings({cinematicQuality:'x'}).cinematicQuality,'high');assert.equal(validateSettings({crashCam:false}).crashCam,false);assert.equal(validateSettings({cinematicTarget:'x'}).cinematicTarget,'app');
});
test('Replay frames carry their shot and are refused without one',async()=>{
 const {readCameraFrame}=require('../src/lib/camera-frames.cjs');
 const jpg=Buffer.from('ffd8ffe000104a464946','hex'),now=1e6;
 const files={'drivedeck-cine.jpg':jpg};
 const fsp=meta=>({readFile:async(f,enc)=>{const n=path.basename(f);if(n==='drivedeck-cine.json')return JSON.stringify(meta);return files[n];},stat:async()=>({mtimeMs:now-100,size:jpg.length})});
 const ok=await readCameraFrame('/r','cine',0,{now,fsp:fsp({file:'drivedeck-cine.jpg',shot:4,kind:'crash',t:.4})});
 assert.equal(ok.shot,4);assert.equal(ok.shotKind,'crash');assert.equal(ok.t,.4);assert.equal(ok.type,'image/jpeg');
 assert.equal(await readCameraFrame('/r','cine',0,{now,fsp:fsp({file:'drivedeck-cine.jpg',kind:'crash',t:.4})}),null);
 assert.equal(await readCameraFrame('/r','cine',0,{now,fsp:fsp({file:'drivedeck-cine.jpg',shot:4,kind:'boom',t:.4})}),null);
});

test('Companion renders the DriveDeck crash cam only while a shot runs, tags each frame, and stops without the app',()=>{
 const {lua,lauxlib,lualib,to_luastring}=require('fengari');
 const source=fs.readFileSync(path.join(__dirname,'../beamng/drivedeck/lua/ge/extensions/drivedeck/camera.lua'),'utf8');
 const code=`local wall=100;os.time=function()return wall end;local config;jsonReadFile=function()return config end
 local mt={};local function v(x,y,z)return setmetatable({x=x or 0,y=y or 0,z=z or 0},mt)end;mt.__add=function(a,b)return v(a.x+b.x,a.y+b.y,a.z+b.z)end;mt.__sub=function(a,b)return v(a.x-b.x,a.y-b.y,a.z-b.z)end;mt.__unm=function(a)return v(-a.x,-a.y,-a.z)end;mt.__mul=function(a,b)return v(a.x*b,a.y*b,a.z*b)end;mt.__index={cross=function()return v(1,0,0)end,normalize=function()end,normalized=function(s)return s end};vec3=v
 local player={getID=function()return 1 end,getDirectionVector=function()return v(0,1,0)end,getPosition=function()return v(5,5,0)end};be={getPlayerVehicle=function()return player end}
 local views,created,saves,meta={},0,{},nil
 RenderViewManagerInstance={getOrCreateView=function(_,name)created=created+1;local rv={name=name};rv.saveToDisk=function(self,file)saves[#saves+1]=file;return true end;views[name]=rv;return rv end,destroyView=function(_,rv)views[rv.name]=nil end,getView=function()return{currentExposure=1}end}
 Point2I=function(x,y)return{x=x,y=y}end;RectI=function()return{}end;Frustum={construct=function()return{}end};scenetree={findObject=function()end};quatFromDir=function()return{x=0,y=0,z=0,w=1}end;QuatF=function()return{getMatrix=function()return{setPosition=function()end}end}end
 writeFile=function(file,t)if file=='/drivedeck-cine.json' then meta=t end end;jsonEncode=function(t)return t end;log=function()end
 local shot=nil;extensions={drivedeck_moments={cinematicView=function()return shot end}}
 local m=(function()${source}end)()
 config={cine={fps=30,width=960,height=270,farClip=600,shadows=true,expiresAt=103}}
 for i=1,10 do m.onUpdate(1/60) end;assert(views.DriveDeckCinematic==nil,'no shot, no render')
 shot={id=3,kind='crash',pos=v(0,0,2),target=v(5,5,1),t=.2}
 for i=1,30 do m.onUpdate(1/60) end
 local rv=views.DriveDeckCinematic;assert(rv and rv.resolution.x==960 and rv.renderShadows==true,'shot view')
 assert(#saves>=5,'frames saved: '..#saves);assert(saves[1]=='/drivedeck-cine.jpg');assert(meta.shot==3 and meta.kind=='crash' and meta.t==.2,'frames carry the shot')
 shot={id=4,kind='jump',pos=v(0,0,2),target=v(5,5,1),t=0};m.onUpdate(1/60);assert(views.DriveDeckCinematic and views.DriveDeckCinematic~=rv,'a new shot gets a fresh view')
 shot=nil;m.onUpdate(.25);assert(views.DriveDeckCinematic==nil,'released when the shot ends')
 shot={id=5,kind='crash',pos=v(0,0,2),target=v(5,5,1),t=0};config={};m.onUpdate(.25);assert(views.DriveDeckCinematic==nil,'never without the app asking')
 config={cine={fps=30,width=960,height=270,expiresAt=200}};m.onUpdate(.25);assert(views.DriveDeckCinematic==nil,'a far-future lease is refused')`;
 const L=lauxlib.luaL_newstate();lualib.luaL_openlibs(L);const r=lauxlib.luaL_dostring(L,to_luastring(code)),message=r===lua.LUA_OK?'':lua.lua_tojsstring(L,-1);lua.lua_close(L);assert.equal(r,lua.LUA_OK,message);
});