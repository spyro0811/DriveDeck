const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {CameraControl,CHASE_QUALITY,CAR_MODEL,chaseSize}=require('../src/lib/camera-control.cjs');
const {readCameraFrame}=require('../src/lib/camera-frames.cjs');
const {decodePacket}=require('../src/lib/telemetry.cjs');
const {companionV2}=require('./fixtures.cjs');
const {validateSettings}=require('../src/lib/settings.cjs');
const {lua,lauxlib,lualib,to_luastring}=require('fengari');

test('Default driving-view projection is unchanged and camera overrides are scoped to one draw',async()=>{
 const {projectTraffic,withTrafficCamera}=await import('../src/renderer/traffic-3d.mjs');
 const {liveOverlayCamera}=await import('../src/renderer/reality.mjs');
 const legacy=([x,y,z],w,h)=>{const pitch=.19,forward=y+12,up=z-4,depth=forward*Math.cos(pitch)-up*Math.sin(pitch),f=Math.min(w*1.35,h*1.45);if(depth<1)return null;return {x:w*.5+x*f/depth,y:h*.48-(forward*Math.sin(pitch)+up*Math.cos(pitch))*f/depth,depth};};
 for(const point of [[0,0,0],[3.5,20,1],[-8,60,4],[2,-11,0]])assert.deepEqual(projectTraffic(point,1200,500),legacy(point,1200,500));
 const before=projectTraffic([0,10,0],1200,500),live=liveOverlayCamera(2560,640,960,240);
 assert.throws(()=>withTrafficCamera(live,()=>{assert.notDeepEqual(projectTraffic([0,10,0],1200,500),before);throw Error('draw failed');}));
 assert.deepEqual(projectTraffic([0,10,0],1200,500),before,'a failed draw must not leave the game camera active');
 // In a real 992×234 game frame the car's wheels sit about 81% of the way down; the overlay must agree.
 withTrafficCamera(live,()=>{const wheels=projectTraffic([0,0,0],2560,640);assert.ok(Math.abs(wheels.y/640-.81)<.03,`car at ${(wheels.y/640).toFixed(3)}`);assert.equal(wheels.x,1280);});
});
test('The app overlay and the companion chase camera share one camera definition',async()=>{
 const {LIVE_CHASE_CAMERA,liveOverlayCamera}=await import('../src/renderer/reality.mjs');
 const source=fs.readFileSync(path.join(__dirname,'../beamng/drivedeck/lua/ge/extensions/drivedeck/camera.lua'),'utf8');
 const [,back,height,pitch,hfov,maxVfov]=/CHASE_BACK,CHASE_HEIGHT,CHASE_PITCH,CHASE_HFOV,CHASE_MAX_VFOV=([\d.]+),([\d.]+),([\d.]+),([\d.]+),([\d.]+)/.exec(source).map(Number);
 assert.deepEqual({back,height,pitch,hfov,maxVfov},{...LIVE_CHASE_CAMERA});
 // A 16:9 frame covering a 2560×600 stage is shown 1440 px tall; focal length follows the vertical FOV.
 const vfov=2*Math.atan(1/(16/9));
 const camera=liveOverlayCamera(2560,600,640,360);
 assert.equal(camera.horizon,.5);assert.ok(Math.abs(camera.focal-720/Math.tan(vfov/2))<1e-9);
 // A frame shaped like the stage fills it exactly: 90° across.
 assert.ok(Math.abs(liveOverlayCamera(2560,640,960,240).focal-1280)<1e-6);
});

test('Reality View always renders live, sized and paced by its performance settings',()=>{
 let now=100000,latest;const controller=new CameraControl({root:'test',now:()=>now,write:(p,text)=>latest=JSON.parse(text),rename:()=>{}});
 const settings={deck:'reality',trafficView:'full',realityFps:12,realityQuality:'balanced',cameraFps:10,renderDistance:100};
 assert.equal(controller.update(settings,{visible:true}).sceneMode,'off','no report yet');
 controller.report({deck:'reality',live:true,visible:true});
 let config=controller.update(settings,{visible:true});
 assert.equal(config.sceneMode,'road','only lanes and the route are scanned, for the overlay');assert.equal(config.deck,'model-s','older companions scan for the Model S identifier');
 assert.equal(config.cameraEnabled,false,'Reality never starts the turn-signal camera');
 assert.deepEqual(config.chase,{fps:12,width:640,height:360,farClip:550,shadows:false},'no reported shape: 16:9');assert.deepEqual(latest.chase,config.chase);
 assert.deepEqual(controller.update({...settings,realityQuality:'high'},{visible:true}).chase,{fps:12,width:960,height:540,farClip:800,shadows:false});
 controller.report({deck:'reality',aspect:4,live:true,visible:true});
 assert.deepEqual(controller.update(settings,{visible:true}).chase,{fps:12,width:960,height:240,farClip:550,shadows:false},'an Edge-shaped deck gets an Edge-shaped frame');
 const max=controller.update({...settings,realityQuality:'max',realityFps:60},{visible:true}).chase;assert.equal(max.fps,60);assert.ok(max.width*max.height<=1920*1080*1.02&&max.width*max.height>1920*1080*.95,'Max is a 1080p pixel budget');
 const ultra=controller.update({...settings,realityQuality:'ultra'},{visible:true}).chase;assert.equal(ultra.shadows,true,'only Ultra renders shadows');assert.ok(ultra.width<=1920);
 for(const aspect of [1,16/9,4,5])for(const quality of Object.keys(CHASE_QUALITY)){const s=chaseSize(quality,aspect);assert.ok(s.width<=CHASE_QUALITY[quality].maxWidth&&s.height>=90&&s.width*s.height<=CHASE_QUALITY[quality].pixels*1.2);}
 assert.equal(controller.update({...settings,realityFps:99},{visible:true}).chase.fps,60);
 assert.equal(controller.update({...settings,demo:true},{visible:true}).chase,undefined);
 assert.equal(controller.update(settings,{visible:false}).chase,undefined,'a hidden window releases the render');
 assert.equal(controller.update({...settings,deck:'martin'},{visible:false,sceneDeck:'reality'}).sceneMode,'off','the phone cannot show Reality View');
 now+=1600;assert.equal(controller.update(settings,{visible:true}).chase,undefined,'a hung renderer cannot hold the live render');
 controller.report({deck:'reality',live:true,visible:true});controller.update(settings,{visible:true});controller.stop();
 assert.equal(latest.chase,undefined);assert.equal(latest.expiresAt,0);
});

test('The live car model is requested only for a visible Model S or Model Three with the option on',()=>{
 let now=100000;const controller=new CameraControl({root:'test',now:()=>now,write:()=>{},rename:()=>{}});
 const settings={deck:'model-s',trafficView:'off',cameraFps:5};
 controller.report({deck:'model-s',live:true,visible:true});
 assert.deepEqual(controller.update(settings,{visible:true}).car,CAR_MODEL,'on by default, in any driving view');
 assert.equal(controller.update({...settings,liveCarModel:false},{visible:true}).car,undefined);
 assert.equal(controller.update(settings,{visible:false}).car,undefined);
 controller.report({deck:'model-three',live:true,visible:true});assert.deepEqual(controller.update({...settings,deck:'model-three'},{visible:true}).car,CAR_MODEL);
 controller.report({deck:'reality',live:true,visible:true});assert.equal(controller.update({...settings,deck:'reality'},{visible:true}).car,undefined);
});
test('Martin and Plaid ask for the live car only while their car view is open, without any road scans',()=>{
 let now=100000;const controller=new CameraControl({root:'test',now:()=>now,write:()=>{},rename:()=>{}});
 for(const deck of ['martin','plaid-track']){
  const settings={deck,trafficView:'full',cameraFps:5};
  controller.report({deck,live:true,visible:true});assert.equal(controller.update(settings,{visible:true}).car,undefined,'another view of the deck');
  controller.report({deck,car:true,live:true,visible:true});const config=controller.update(settings,{visible:true});
  assert.ok(config.car.fps>0&&config.car.width<=640&&config.car.height<=480,'within the companion limits');assert.ok(config.expiresAt>now/1000,'the lease is live');
  assert.equal(config.sceneMode,'off');assert.equal(config.cameraEnabled,false);assert.equal(config.deck,null);
  assert.equal(controller.update({...settings,liveCarModel:false},{visible:true}).car,undefined);
  assert.equal(controller.update({...settings,demo:true},{visible:true}).car,undefined);
  assert.equal(controller.update(settings,{visible:false}).car,undefined);
 }
 controller.report({deck:'ultra',car:true,live:true,visible:true});assert.equal(controller.update({deck:'ultra'},{visible:true}).car,undefined);
});
test('Camera frames: chase JPEG or PNG by name, legacy side frames, and nothing stale or forged',async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'dd-frames-'));
 try{
  const jpeg=Buffer.from([0xff,0xd8,0xff,0xe0,1,2,3,4]),png=Buffer.from('89504e470d0a1a0a00','hex');
  fs.writeFileSync(path.join(root,'drivedeck-chase.jpg'),jpeg);fs.writeFileSync(path.join(root,'drivedeck-chase.json'),JSON.stringify({file:'drivedeck-chase.jpg'}));
  const frame=await readCameraFrame(root,'chase');assert.equal(frame.type,'image/jpeg');assert.deepEqual(frame.bytes,jpeg);
  assert.equal(await readCameraFrame(root,'chase',frame.stamp),null,'the same frame is not sent twice');
  fs.writeFileSync(path.join(root,'drivedeck-chase.json'),JSON.stringify({file:'../secret.png'}));assert.equal(await readCameraFrame(root,'chase'),null,'only known file names are read');
  fs.writeFileSync(path.join(root,'drivedeck-chase.png'),Buffer.from('not an image'));fs.writeFileSync(path.join(root,'drivedeck-chase.json'),JSON.stringify({file:'drivedeck-chase.png'}));assert.equal(await readCameraFrame(root,'chase'),null);
  fs.writeFileSync(path.join(root,'drivedeck-side-camera.png'),png);fs.writeFileSync(path.join(root,'drivedeck-side-camera.json'),JSON.stringify({side:'left'}));
  const side=await readCameraFrame(root,'side');assert.equal(side.side,'left');assert.equal(side.type,'image/png');
  assert.equal(await readCameraFrame(root,'side',undefined,{now:Date.now()+5000}),null,'stale frames are ignored');
  fs.writeFileSync(path.join(root,'drivedeck-car.png'),png);fs.writeFileSync(path.join(root,'drivedeck-car.json'),JSON.stringify({file:'drivedeck-car.png',ms:3.4}));const car=await readCameraFrame(root,'car');assert.equal(car.type,'image/png');assert.equal(car.cost,3.4,'the measured save cost reaches the app');
  fs.writeFileSync(path.join(root,'drivedeck-car.json'),JSON.stringify({file:'drivedeck-chase.jpg'}));assert.equal(await readCameraFrame(root,'car'),null,'the car model only reads its own PNG');
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});

test('Steering input decodes from the companion lights bits and is absent from older companions',()=>{
 const packet=companionV2();assert.equal(decodePacket(packet).steering,undefined);
 packet.writeUInt32LE(4|0x1000000|(((-63)&255)<<16),172);
 const data=decodePacket(packet);assert.ok(Math.abs(data.steering-(-63/127))<1e-9);assert.equal(data.lights.handbrake,true);
 packet.writeUInt32LE(0x1000000|(127<<16),172);assert.equal(decodePacket(packet).steering,1);
});

test('Reality and live car settings validate, presets match, and Reality is desktop-only and featured',async()=>{
 const s=validateSettings({deck:'reality',realityFps:90,realityQuality:'ultra',liveCarModel:true});
 assert.equal(s.deck,'reality');assert.equal(s.realityFps,60);assert.equal(validateSettings({realityQuality:'max'}).realityQuality,'max');assert.equal(s.realityQuality,'ultra');assert.equal(s.liveCarModel,true);assert.equal('realityRender' in s,false);assert.equal(validateSettings({liveCarModel:false}).liveCarModel,false);assert.equal('liveTraffic' in validateSettings({liveTraffic:true}),false,'Real traffic is gone');
 assert.equal(validateSettings({realityQuality:'extreme'}).realityQuality,'balanced');
 assert.deepEqual([validateSettings({}).realityFps,validateSettings({}).realityQuality,validateSettings({}).liveCarModel],[12,'balanced',true]);
 const {REALITY_PRESETS,REALITY_QUALITIES,realityPreset}=await import('../src/renderer/reality.mjs');
 for(const [id,,fps,quality] of REALITY_PRESETS){assert.equal(realityPreset(fps,quality),id);assert.ok(REALITY_QUALITIES.some(q=>q[0]===quality)&&fps>=5&&fps<=60);}
 const {realityHeavy}=await import('../src/renderer/reality.mjs');assert.equal(realityHeavy(30,'ultra'),false,'Max is the last preset without a warning');assert.equal(realityHeavy(31,'ultra'),true);assert.equal(realityHeavy(12,'max'),true);assert.equal(realityPreset(60,'max'),'overkill');
 assert.equal(realityPreset(12,'balanced'),'balanced','the default is a preset');assert.equal(realityPreset(13,'balanced'),'custom');
 assert.deepEqual(REALITY_QUALITIES.map(q=>q[0]),Object.keys(CHASE_QUALITY),'every quality step has a frame size');
 const {featuredDeckIds}=await import('../src/renderer/deck-library.mjs');assert.equal(featuredDeckIds[0],'era');assert.ok(featuredDeckIds.includes('reality'));
});

test('Live car model: an opaque background is keyed out and the car is trimmed; a transparent one is kept',async()=>{
 const {keyOutBackground}=await import('../src/renderer/live-car.mjs');
 const W=12,H=8,image=(bg,car)=>{const p=new Uint8ClampedArray(W*H*4);for(let y=0;y<H;y++)for(let x=0;x<W;x++){const c=x>=3&&x<8&&y>=2&&y<6?car:bg;p.set(c,(y*W+x)*4);}return p;};
 let pixels=image([250,6,248,255],[180,20,30,255]);let box=keyOutBackground(pixels,W,H);
 assert.deepEqual(box,{x:3,y:2,width:5,height:4});assert.equal(pixels[3],0,'background cleared');assert.equal(pixels[(3*W+4)*4+3],255,'car kept');
 pixels=image([0,0,0,0],[40,40,40,255]);box=keyOutBackground(pixels,W,H);assert.deepEqual(box,{x:3,y:2,width:5,height:4},'a dark car on a transparent background is kept whole');
 assert.equal(keyOutBackground(image([90,90,90,255],[90,90,90,255]),W,H),null,'no car, no cutout');
 // A wheel torn off in a crash, apart from the car: the cutout frames the car, not both.
 const BW=60,BH=30,scene=new Uint8ClampedArray(BW*BH*4);const put=(x0,y0,x1,y1)=>{for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++)scene.set([40,40,40,255],(y*BW+x)*4);};
 put(10,10,30,22);put(52,2,55,5);assert.deepEqual(keyOutBackground(scene,BW,BH),{x:10,y:10,width:20,height:12},'the car, not the wheel');
});
test('Turn chevrons find the next real turn on the route, in the right direction',async()=>{
 const {routeAhead,nextTurn}=await import('../src/renderer/turn-arrows.mjs');
 // Heading 0 drives toward +y. Route: 60 m ahead, then right (+x) for 60 m.
 const map={position:[100,200],heading:0,route:[[100,190],[100,260],[160,260]]};
 const path=routeAhead(map);assert.ok(path.length>40);assert.ok(Math.hypot(...path[0])<1,'the path starts at the car');
 const turn=nextTurn(path);assert.equal(turn.direction,'right');assert.ok(Math.abs(turn.distance-60)<=6,`turn at ${turn.distance} m`);assert.ok(turn.exit[0]>.9);
 assert.equal(nextTurn(routeAhead({...map,route:[[100,190],[100,400]]})),null,'a straight route has no turn');
 assert.equal(nextTurn(routeAhead({...map,route:[[100,190],[100,260],[40,260]]})).direction,'left');
 assert.equal(nextTurn(routeAhead({...map,route:[[100,190],[100,260],[102,330]]})),null,'a gentle bend is not a turn');
 assert.deepEqual(routeAhead({...map,route:[[500,500],[600,600]]}),[],'a route far from the car is ignored');
 assert.deepEqual(routeAhead({...map,route:[]}),[]);
});

test('The travel line bends with the steering wheel, even when stopped, and learns the steering direction',async()=>{
 const {travelPath}=await import('../src/renderer/travel-path.mjs');
 const map={position:[0,0],heading:0,mapId:'x'};
 const sideAt=(steering,speedMps=0)=>{const cache={};let points;for(let t=0;t<=1000;t+=33)points=travelPath(cache,{connected:true,vehicleId:'a',speedMps,steering},map,t);return points.at(-1)[0];};
 assert.ok(Math.abs(sideAt(0))<1e-6);assert.ok(sideAt(.8)>1,'right wheel bends right while parked');assert.ok(sideAt(-.8)<-1);
 assert.ok(Math.abs(sideAt(undefined))<1e-6,'no steering data keeps the old behaviour');
 // A car whose steering sign is reversed: positive input, but heading turns left. The line must follow the car.
 const cache={};let heading=0,x=0,y=0,points;
 for(let t=0;t<=8000;t+=33){heading-=.5;y+=.33*Math.cos(heading*Math.PI/180);x+=.33*Math.sin(heading*Math.PI/180);points=travelPath(cache,{connected:true,vehicleId:'a',speedMps:10,steering:.5},{position:[x,y],heading,mapId:'x'},t);}
 assert.ok(cache.gain<0,'learned the reversed sign');assert.ok(points.at(-1)[0]<0,'line bends left with the car');
});

function runLua(code){const L=lauxlib.luaL_newstate();lualib.luaL_openlibs(L);const result=lauxlib.luaL_dostring(L,to_luastring(code)),message=result===lua.LUA_OK?'':lua.lua_tojsstring(L,-1);lua.lua_close(L);assert.equal(result,lua.LUA_OK,message);}
test('Companion chase camera renders only on capture frames, without shadows, and releases on expiry',()=>{
 const source=fs.readFileSync(path.join(__dirname,'../beamng/drivedeck/lua/ge/extensions/drivedeck/camera.lua'),'utf8');
 runLua(`local wall=100;os.time=function()return wall end;local config;jsonReadFile=function()return config end
 local mt={};local function v(x,y,z)return setmetatable({x=x or 0,y=y or 0,z=z or 0},mt)end;mt.__add=function(a,b)return v(a.x+b.x,a.y+b.y,a.z+b.z)end;mt.__unm=function(a)return v(-a.x,-a.y,-a.z)end;mt.__mul=function(a,b)return v(a.x*b,a.y*b,a.z*b)end;mt.__index={cross=function()return v(1,0,0)end,normalize=function()end};vec3=v
 local player={getID=function()return 1 end,getDirectionVector=function()return v(0,1,0)end,getPosition=function()return v(5,5,0)end};be={getPlayerVehicle=function()return player end}
 local views,created,destroyed,saves,written={},0,0,{},{};local jpg=true
 RenderViewManagerInstance={getOrCreateView=function(_,name)created=created+1;local rv={name=name,renders=0};rv.saveToDisk=function(self,file)if file:find('jpg')and not jpg then return false end;saves[#saves+1]=file;return true end;views[name]=rv;return rv end,destroyView=function(_,rv)destroyed=destroyed+1;views[rv.name]=nil end,getView=function()return{currentExposure=1}end}
 Point2I=function(x,y)return{x=x,y=y}end;RectI=function()return{}end;Frustum={construct=function()return{}end};scenetree={findObject=function()end};quatFromDir=function()return{x=0,y=0,z=0,w=1}end;QuatF=function()return{getMatrix=function()return{setPosition=function()end}end}end
 writeFile=function(file,text)written[file]=text end;jsonEncode=function(t)return t.file end;log=function()end
 local m=(function()${source}end)()
 m.onUpdate(.05);assert(created==0,'no config, no render view')
 config={cameraEnabled=false,deck='model-s',fps=0,sceneMode='road',expiresAt=103,chase={fps=10,width=480,height=270,farClip=350}}
 m.onUpdate(.25);local rv=views.DriveDeckChaseCamera;assert(rv,'chase view created');assert(rv.renderShadows==false and rv.resolution.x==480 and rv.resolution.y==270)
 assert(views.DriveDeckSideCamera==nil,'the side camera stays off')
 local activeFrames,steps=0,0
 for i=1,40 do m.onUpdate(.05);if rv.active then activeFrames=activeFrames+1 end;steps=steps+1 end
 assert(#saves>=3,'captures were saved: '..#saves);assert(saves[1]=='/drivedeck-chase.jpg' and written['/drivedeck-chase.json']=='drivedeck-chase.jpg')
 assert(activeFrames<steps*.6,'the view sleeps between captures: '..activeFrames..' of '..steps)
 jpg=false;config.chase.width=640;m.onUpdate(.25);local rv2=views.DriveDeckChaseCamera;assert(rv2 and rv2~=rv and destroyed==1,'a new size rebuilds the view')
 for i=1,20 do m.onUpdate(.05) end;assert(saves[#saves]=='/drivedeck-chase.png' and written['/drivedeck-chase.json']=='drivedeck-chase.png','falls back to PNG when JPEG is unsupported')
 wall=104;m.onUpdate(.25);assert(views.DriveDeckChaseCamera==nil and destroyed==2,'an expired lease destroys the view')
 config=nil;wall=100;m.onUpdate(.25);assert(views.DriveDeckChaseCamera==nil)`);
});

test('Companion live car model renders only the player car, on a clear background, and rebuilds for a new car',()=>{
 const source=fs.readFileSync(path.join(__dirname,'../beamng/drivedeck/lua/ge/extensions/drivedeck/camera.lua'),'utf8');
 runLua(`local wall=100;os.time=function()return wall end;local config;jsonReadFile=function()return config end
 local mt={};local function v(x,y,z)return setmetatable({x=x or 0,y=y or 0,z=z or 0},mt)end;mt.__add=function(a,b)return v(a.x+b.x,a.y+b.y,a.z+b.z)end;mt.__unm=function(a)return v(-a.x,-a.y,-a.z)end;mt.__mul=function(a,b)return v(a.x*b,a.y*b,a.z*b)end;mt.__index={cross=function()return v(1,0,0)end,normalize=function()end};vec3=v
 local dir,up,center,extent=v(0,1,0),v(0,0,1),v(5,5,.8),v(2,4.8,1.6)
 local function car(id)return {getID=function()return id end,getDirectionVector=function()return dir end,getDirectionVectorUp=function()return up end,getPosition=function()return v(5,5,0)end,getWorldBox=function()return{getCenter=function()return center end,getExtents=function()return extent end}end,getSpawnLocalAABB=function()return{getExtents=function()return v(1.9,4.7,1.5)end}end}end
 local player=car(1);be={getPlayerVehicle=function()return player end}
 local views,saves,written,positions={},{},{},{}
 RenderViewManagerInstance={getOrCreateView=function(_,name)local rv={name=name,focus={}};rv.saveToDisk=function(self,file)saves[#saves+1]=file;return true end;rv.enterFocusObjectsMode=function(self)self.focusMode=true end;rv.addFocusObject=function(self,o)self.focus[#self.focus+1]=o end;views[name]=rv;return rv end,destroyView=function(_,rv)views[rv.name]=nil end,getView=function()return{currentExposure=1}end}
 Point2I=function(x,y)return{x=x,y=y}end;RectI=function()return{}end;Frustum={construct=function()return{}end};ColorI=function(r,g,b,a)return{r=r,g=g,b=b,a=a}end;scenetree={findObject=function()end};quatFromDir=function()return{x=0,y=0,z=0,w=1}end;QuatF=function()return{getMatrix=function()return{setPosition=function(_,p)positions[#positions+1]=p end}end}end
 writeFile=function(file,text)written[file]=text end;jsonEncode=function(t)return t.file end;log=function(_,_,m)error(m)end
 local m=(function()${source}end)()
 config={cameraEnabled=false,deck='model-s',fps=0,sceneMode='off',expiresAt=103,car={fps=8,width=480,height=360}}
 m.onUpdate(.25);local rv=views.DriveDeckCarModel;assert(rv,'car view created');assert(views.DriveDeckChaseCamera==nil,'no chase view')
 assert(rv.focusMode and #rv.focus==1 and rv.focus[1]==player,'only the player car is drawn');assert(rv.clearColor.a==0 and rv.renderShadows==false)
 for i=1,30 do m.onUpdate(.05) end
 assert(#saves>=2 and saves[1]=='/drivedeck-car.jpg' and written['/drivedeck-car.json']=='drivedeck-car.jpg','car frames saved as JPEG (the game keeps no transparency)')
 local p=positions[#positions];assert(p.y<5-8 and p.z>.8,'camera sits behind and above the car: '..p.y..','..p.z)
 -- Big air and bad crashes: upside down and spinning, the camera holds its heading instead of swinging round.
 dir=v(1,0,0);up=v(0,0,-1);for i=1,20 do m.onUpdate(.05) end;p=positions[#positions];assert(math.abs(p.x-5)<.01 and p.y<5-8,'heading held while upside down: '..p.x..','..p.y)
 dir=v(0,0,1);up=v(0,-1,0);for i=1,20 do m.onUpdate(.05) end;p=positions[#positions];assert(math.abs(p.x-5)<.01 and p.y<5-8,'and nose-up in the air: '..p.x..','..p.y)
 -- Back on its wheels facing a new way: the camera swings round behind it, smoothly.
 dir=v(1,0,0);up=v(0,0,1);m.onUpdate(.05);p=positions[#positions];assert(p.x>5-8.5 and p.y<5-1,'eases round, no snap: '..p.x..','..p.y)
 for i=1,40 do m.onUpdate(.05) end;p=positions[#positions];assert(p.x<5-8 and math.abs(p.y-5)<.2,'then sits behind: '..p.x..','..p.y)
 -- Parts torn off stretch the world box: the camera stays on the car, not the middle of the debris.
 center=v(30,5,3);extent=v(50,6,4);m.onUpdate(.05);p=positions[#positions];assert(p.x<5-8 and math.abs(p.y-5)<.2,'debris ignored: '..p.x..','..p.y)
 player=car(2);m.onUpdate(.05);assert(views.DriveDeckCarModel~=rv and views.DriveDeckCarModel.focus[1]==player,'switching cars rebuilds the view')
 wall=104;m.onUpdate(.25);assert(views.DriveDeckCarModel==nil,'an expired lease destroys the view')`);
});

test('Greeting fits the time of day, shows on first spawn only, and the gauge sweep runs on spawn and engine start',async()=>{
 const {greetingFor,sweepLevel,StartupShow}=await import('../src/renderer/startup.mjs');
 const at=h=>{const d=new Date(2026,11,13,h,0);return greetingFor(d);};
 assert.deepEqual([at(7),at(13),at(19),at(23),at(3)],['Good morning','Good afternoon','Good evening','Good night','Good night']);
 assert.equal(sweepLevel(0),0);assert.ok(sweepLevel(800)===1);assert.equal(sweepLevel(5000),0);
 const show=new StartupShow();let greetings=0;show.greet=()=>greetings++;
 const tick=(now,data)=>show.update({data:{connected:true,vehicleId:'etk800',rpm:900,...data},now,rpm:900,speed:0,maxRpm:7000,maxSpeed:160});
 tick(1000,{});const s=tick(1000+800,{});assert.equal(greetings,1,'first spawn greets');assert.ok(s.rpm===7000&&s.speed===160,'needles at the stop mid-sweep');
 assert.equal(tick(1000+5000,{}),null,'the sweep ends');
 tick(7000,{});tick(7100,{vehicleId:null});tick(7200,{});assert.equal(greetings,1,'reset with R or a telemetry blip does not greet again');
 tick(8000,{rpm:0});tick(10000,{rpm:0});tick(10100,{rpm:800});const start=tick(10100+800,{rpm:800});assert.ok(start.rpm===7000,'engine start sweeps');assert.equal(greetings,1,'but does not greet');
 tick(20000,{vehicleId:'pickup'});assert.equal(greetings,2,'a new car greets');
 tick(40000,{vehicleId:'pickup'});assert.equal(greetings,3,'coming back after a real break greets');
 assert.equal(new StartupShow().update({data:{connected:true,vehicleId:'x'},now:500,rpm:0,speed:0,maxRpm:7000,maxSpeed:160,enabled:false}),null,'the demo never sweeps');
});

test('Companion capture stays awake for high rates (60 FPS) and sleeps for low ones',()=>{
 const source=fs.readFileSync(path.join(__dirname,'../beamng/drivedeck/lua/ge/extensions/drivedeck/camera.lua'),'utf8');
 runLua(`local wall=100;os.time=function()return wall end;local config;jsonReadFile=function()return config end
 local mt={};local function v(x,y,z)return setmetatable({x=x or 0,y=y or 0,z=z or 0},mt)end;mt.__add=function(a,b)return v(a.x+b.x,a.y+b.y,a.z+b.z)end;mt.__unm=function(a)return v(-a.x,-a.y,-a.z)end;mt.__mul=function(a,b)return v(a.x*b,a.y*b,a.z*b)end;mt.__index={cross=function()return v(1,0,0)end,normalize=function()end};vec3=v
 local player={getID=function()return 1 end,getDirectionVector=function()return v(0,1,0)end,getPosition=function()return v(5,5,0)end};be={getPlayerVehicle=function()return player end}
 local views,saves={},0
 RenderViewManagerInstance={getOrCreateView=function(_,name)local rv={name=name};rv.saveToDisk=function()saves=saves+1;return true end;views[name]=rv;return rv end,destroyView=function(_,rv)views[rv.name]=nil end,getView=function()return{currentExposure=1}end}
 Point2I=function(x,y)return{x=x,y=y}end;RectI=function()return{}end;Frustum={construct=function()return{}end};scenetree={findObject=function()end};quatFromDir=function()return{x=0,y=0,z=0,w=1}end;QuatF=function()return{getMatrix=function()return{setPosition=function()end}end}end
 writeFile=function()end;jsonEncode=function(t)return t.file end;log=function(_,_,m)error(m)end
 local m=(function()${source}end)()
 local dt=1/120
 config={cameraEnabled=false,deck='model-s',fps=0,sceneMode='road',expiresAt=103,chase={fps=60,width=1920,height=480,farClip=1500,shadows=true}}
 m.onUpdate(.25);for i=1,600 do m.onUpdate(dt) end
 local rv=views.DriveDeckChaseCamera;assert(rv.renderShadows==true and rv.resolution.x==1920)
 saves=0;local active=0;for i=1,240 do m.onUpdate(dt);if rv.active then active=active+1 end end
 assert(saves>=100 and saves<=125,'about 60 captures a second at 120 game FPS: '..saves)
 config.chase.fps=10;m.onUpdate(.25);rv=views.DriveDeckChaseCamera;for i=1,120 do m.onUpdate(dt) end
 saves=0;active=0;for i=1,240 do m.onUpdate(dt);if rv.active then active=active+1 end end
 assert(saves>=17 and saves<=22,'about 10 captures a second: '..saves);assert(active<60,'sleeps between captures: '..active)`);
});