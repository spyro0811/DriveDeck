local M={}
local clock,configTimer,fps,expiresAt=0,1,0,0
local view,untilTime,side,timer,warm= nil,0,nil,0,0
-- Reality View live render: a chase camera above and behind the car.
-- Keep in sync with LIVE_CHASE_CAMERA in src/renderer/reality.mjs (the app projects its overlay with it).
-- The field of view is horizontal, capped vertically, so wide frames stay undistorted.
local CHASE_BACK,CHASE_HEIGHT,CHASE_PITCH,CHASE_HFOV,CHASE_MAX_VFOV=16,7,.26,90,60
-- Experimental live car model (Model S / Model Three): only the player's car, seen from behind.
local CAR_VFOV,CAR_PITCH=20,.17
local chase,car,cine,frameTime=nil,nil,nil,1/60
local function destroy(v) if v then pcall(function()RenderViewManagerInstance:destroyView(v)end) end end
local function lease(c,key,now)
 local s=type(c)=='table' and c[key]
 if type(s)~='table' or type(c.expiresAt)~='number' or c.expiresAt<=now or c.expiresAt>now+4 then return nil end
 return s
end
local function num(v,lo,hi,default) v=tonumber(v);if not v then return default end;return math.max(lo,math.min(hi,v)) end
local function readChase(c,now)
 local s=lease(c,'chase',now);if not s then return nil end
 return {fps=num(s.fps,1,60,12),width=math.floor(num(s.width,160,3840,640)),height=math.floor(num(s.height,90,2160,360)),farClip=num(s.farClip,100,2000,550),shadows=s.shadows==true}
end
local function readCar(c,now)
 local s=lease(c,'car',now);if not s then return nil end
 return {fps=num(s.fps,1,15,8),width=math.floor(num(s.width,128,640,480)),height=math.floor(num(s.height,96,480,360))}
end
-- Crash and jump replays for DriveDeck: the moments extension picks the shot, this renders it.
local CINE_VFOV=50
local function readCine(c,now)
 -- Its own expiry: replays work on any deck, not only those that keep the scene lease alive.
 local s=type(c)=='table' and c.cine
 if type(s)~='table' or type(s.expiresAt)~='number' or s.expiresAt<=now or s.expiresAt>now+6 then return nil end
 return {fps=num(s.fps,5,60,30),width=math.floor(num(s.width,320,3840,960)),height=math.floor(num(s.height,90,2160,400)),farClip=num(s.farClip,100,2000,600),shadows=s.shadows==true}
end
M.signal=function(id,value) local player=be:getPlayerVehicle(0);if player and player:getID()==id and (value=='left' or value=='right') then side=value;untilTime=clock+1.6 end end
local function copyExposure(target)
 local main=RenderViewManagerInstance:getView('main')
 local exposure=scenetree.findObject('PostEffectLocalExposureObject')
 target.useManualEV=exposure and exposure.autoExposure==false or false
 if target.useManualEV then target.manualEV=exposure.manualEV or 0
 elseif main and main.currentExposure and main.currentExposure>0 then target.currentExposure=main.currentExposure end
end
local function flatForward(player)
 local d=player:getDirectionVector();local length=math.sqrt(d.x*d.x+d.y*d.y)
 return length>.01 and vec3(d.x/length,d.y/length,0) or vec3(0,1,0)
end
local function lookMatrix(position,forward,pitch)
 local up=vec3(0,0,1);local rotation=quatFromDir(forward*math.cos(pitch)+up*(-math.sin(pitch)),up)
 local matrix=QuatF(rotation.x,rotation.y,rotation.z,rotation.w):getMatrix();matrix:setPosition(position);return matrix
end
local function chaseMatrix(player)
 local forward=flatForward(player)
 return lookMatrix(player:getPosition()+forward*(-CHASE_BACK)+vec3(0,0,CHASE_HEIGHT),forward,CHASE_PITCH)
end
-- Car size from its spawn bounding box (full extents), with ordinary-car fallbacks.
local function carSize(player)
 local ok,e=pcall(function()return player:getSpawnLocalAABB():getExtents()end)
 if not ok or not e then return 4.6,2,1.5 end
 return math.max(e.x,e.y,1),math.max(math.min(e.x,e.y),.5),math.max(e.z,.5)
end
-- Distance at which the whole car fits the frame, from its rear (the nearest part to the camera).
local function carDistance(player,aspect)
 local length,width,height=carSize(player);local t=math.tan(math.rad(CAR_VFOV/2))
 local halfH=(height*math.cos(CAR_PITCH)+length*math.sin(CAR_PITCH))/2*1.12;local halfW=width/2*1.12
 return math.max(halfH/t,halfW/(t*aspect))+length/2
end
-- The Real car camera follows the car's heading, eased, and holds it while the car is airborne nose-up
-- or down, upside down or tumbling, so it does not spin or snap round mid-air or mid-crash.
local atan2=math.atan2 or math.atan
local carHeading,carHeadingFor=nil,nil
local function steadyForward(player,dt)
 local d=player:getDirectionVector();local h=math.sqrt(d.x*d.x+d.y*d.y);local id=player:getID()
 local okUp,u=pcall(function()return player:getDirectionVectorUp()end)
 local upright=not okUp or type(u)~='table' and type(u)~='userdata' or (u.z or 1)>.55
 if carHeadingFor~=id or not carHeading then carHeadingFor=id;carHeading=h>.01 and atan2(d.y,d.x) or math.pi/2 end
 if h>.35 and upright then
  local diff=(atan2(d.y,d.x)-carHeading+math.pi)%(2*math.pi)-math.pi
  carHeading=carHeading+diff*(1-math.exp(-(dt or 0)*8))
 end
 return vec3(math.cos(carHeading),math.sin(carHeading),0)
end
-- The car's middle. Parts torn off in a crash stretch its world box, so then use the car's own position.
local function carCenter(player)
 local length,_,height=carSize(player)
 local ok,center,ext=pcall(function()local b=player:getWorldBox();local okE,e=pcall(function()return b:getExtents()end);return b:getCenter(),okE and e or nil end)
 if ok and center and (not ext or math.max(ext.x,ext.y,ext.z)<=length*1.6+1) then return center end
 return player:getPosition()+vec3(0,0,height*.45)
end
local carDt=0
local function carMatrix(player,distance)
 local forward=steadyForward(player,carDt);local center=carCenter(player)
 return lookMatrix(center+forward*(-distance*math.cos(CAR_PITCH))+vec3(0,0,distance*math.sin(CAR_PITCH)),forward,CAR_PITCH)
end

-- A capture renders on one frame (view.active) and is saved on the next, then the view sleeps,
-- so it costs nothing between frames. Capture slows down when the game itself drops below 45 FPS.
local function newCapture(name,files,meta,extra) return {name=name,files=files,meta=meta,extra=extra,timer=0,warm=0,rendering=false,first=1} end
local chaseCap=newCapture('DriveDeckChaseCamera',{'drivedeck-chase.jpg','drivedeck-chase.png'},'drivedeck-chase.json')
-- The game does not keep a transparent background (the app keys out the magenta), so JPEG comes first:
-- it encodes far faster than PNG, and saving blocks the game while it runs.
local carCap=newCapture('DriveDeckCarModel',{'drivedeck-car.jpg','drivedeck-car.png'},'drivedeck-car.json')
local function release(cap) destroy(cap.view);cap.view=nil;cap.key=nil;cap.rendering=false end
local function stepCapture(cap,spec,key,player,dt,build,matrix)
 if cap.failed or not spec or not player then release(cap);return end
 local ok,err=pcall(function()
  if not cap.view or cap.key~=key then
   release(cap);local v=RenderViewManagerInstance:getOrCreateView(cap.name);cap.view=v
   v.luaOwned=true;v.renderCubemap=false;v.resolution=Point2I(spec.width,spec.height);v.viewPort=RectI(0,0,spec.width,spec.height);v.namedTexTargetColor=cap.name
   v.renderEditorIcons=false;v.usePostEffects=true;build(v);v.active=false
   cap.key=key;cap.warm=3;cap.rendering=false
  end
  local v=cap.view;copyExposure(v);v.cameraMatrix=matrix(player)
  local rate=spec.fps;if frameTime>1/30 then rate=math.max(2,rate*.5) elseif frameTime>1/45 then rate=rate*.75 end
  local due=1/rate;cap.timer=cap.timer+(dt or 0)
  if cap.rendering then
   -- The view rendered last frame; save it once a capture is due.
   if cap.warm>0 then cap.warm=cap.warm-1;return end
   if cap.timer<due then return end
   -- Try each format in order (JPEG is smaller); remember the first one that works.
   -- ms: how long the save blocked the game (GPU read-back and encoding), so the app can show the real cost.
   local okTimer,t=pcall(hptimer)
   for i=cap.first,#cap.files do
    if v:saveToDisk('/'..cap.files[i]) then
     local ms=okTimer and t and t:stop() or nil;cap.cost=ms and (cap.cost and cap.cost*.8+ms*.2 or ms) or cap.cost
     local meta={file=cap.files[i],width=spec.width,height=spec.height,ms=cap.cost and math.floor(cap.cost*10+.5)/10 or nil}
     if cap.extra then for k,value in pairs(cap.extra()) do meta[k]=value end end
     cap.first=i;writeFile('/'..cap.meta,jsonEncode(meta));break
    end
   end
   cap.timer=0
   -- Sleep until the next capture, unless it is due within about a frame (high rates such as 60 FPS stay awake).
   if due>frameTime*1.5 then v.active=false;cap.rendering=false end
   return
  end
  -- Wake the view one frame early: it renders this frame and is saved on the next.
  if cap.timer>=due-frameTime then v.active=true;cap.rendering=true end
 end)
 if not ok then log('W','DriveDeckCamera',tostring(err));cap.failed=true;release(cap) end
end
local function stepChase(player,dt)
 local key=chase and (chase.width..'x'..chase.height..':'..chase.farClip..':'..tostring(chase.shadows))
 stepCapture(chaseCap,chase,key,player,dt,function(v)
  local vfov=math.min(CHASE_MAX_VFOV,math.deg(2*math.atan(math.tan(math.rad(CHASE_HFOV/2))/(chase.width/chase.height))))
  v.frustum=Frustum.construct(false,math.rad(vfov),chase.width/chase.height,.1,chase.farClip);v.fov=vfov;v.renderShadows=chase.shadows
 end,chaseMatrix)
end
local cineShot=nil
local cineCap=newCapture('DriveDeckCinematic',{'drivedeck-cine.jpg','drivedeck-cine.png'},'drivedeck-cine.json',
 function()return {shot=cineShot and cineShot.id,kind=cineShot and cineShot.kind,t=cineShot and math.floor(cineShot.t*1000+.5)/1000} end)
local function stepCine(player,dt)
 local m=extensions and extensions.drivedeck_moments
 local ok,view=pcall(function()return m and m.cinematicView and m.cinematicView() end)
 cineShot=ok and view or nil
 local spec=cine and cineShot and cine or nil
 -- One view per shot (the key), so every shot starts on fresh frames; it is released when the shot ends.
 local key=spec and (spec.width..'x'..spec.height..':'..spec.farClip..':'..tostring(spec.shadows)..':'..cineShot.id)
 stepCapture(cineCap,spec,key,player,dt,function(v)
  local aspect=spec.width/spec.height
  v.frustum=Frustum.construct(false,math.rad(CINE_VFOV),aspect,.1,spec.farClip);v.fov=CINE_VFOV;v.renderShadows=spec.shadows
 end,function()
  local up=vec3(0,0,1);local rotation=quatFromDir((cineShot.target-cineShot.pos):normalized(),up)
  local matrix=QuatF(rotation.x,rotation.y,rotation.z,rotation.w):getMatrix();matrix:setPosition(cineShot.pos);return matrix
 end)
end
local carDist=8
local function stepCar(player,dt)
 carDt=dt or 0
 local key=car and player and (car.width..'x'..car.height..':'..tostring(player:getID()))
 stepCapture(carCap,car,key,player,dt,function(v)
  local aspect=car.width/car.height;carDist=carDistance(player,aspect)
  v.frustum=Frustum.construct(false,math.rad(CAR_VFOV),aspect,.1,carDist+20);v.fov=CAR_VFOV;v.renderShadows=false
  -- Only this car is drawn. The clear colour is transparent magenta: if a frame comes back opaque, the app keys it out.
  v.clearColor=ColorI(255,0,255,0);v:enterFocusObjectsMode();v:addFocusObject(player)
 end,function(p)return carMatrix(p,carDist)end)
end
M.onUpdate=function(dt)
 clock=clock+(dt or 0);configTimer=configTimer+(dt or 0)
 frameTime=frameTime+((dt or 0)-frameTime)*.05
 if configTimer>=.2 then
  configTimer=0;fps=0;expiresAt=0
  local ok,c=pcall(jsonReadFile,'/drivedeck-camera-config.json');local now=os.time()
  if ok and type(c)=='table' and c.cameraEnabled==true and (c.deck=='model-s' or c.deck=='model-three') and (c.sceneMode=='full' or c.sceneMode=='absolute') and type(c.expiresAt)=='number' and c.expiresAt>now and c.expiresAt<=now+4 and type(c.fps)=='number' then fps=math.max(0,math.min(30,c.fps));expiresAt=c.expiresAt end
  chase=ok and readChase(c,now) or nil
  car=ok and readCar(c,now) or nil
  cine=ok and readCine(c,now) or nil
 end
 if os.time()>=expiresAt then fps=0 end
 local player=be:getPlayerVehicle(0)
 stepChase(player,dt);stepCar(player,dt);stepCine(player,dt)
 if fps==0 or not player or not side or clock>untilTime then if view then destroy(view);view=nil end;return end
 local ok,err=pcall(function()
 if not view then view=RenderViewManagerInstance:getOrCreateView('DriveDeckSideCamera');view.luaOwned=true;view.renderCubemap=false;view.resolution=Point2I(320,180);view.viewPort=RectI(0,0,320,180);view.namedTexTargetColor='DriveDeckSideCamera';view.frustum=Frustum.construct(false,math.rad(85),320/180,.1,120);view.fov=85;view.renderEditorIcons=false;view.usePostEffects=true;warm=0 end
 -- Copy exposure after view creation; tone mapping must remain enabled.
 copyExposure(view)
 local forward=player:getDirectionVector();local up=vec3(0,0,1);local right=forward:cross(up);right:normalize();local sign=side=='left' and -1 or 1
 local position=player:getPosition()+right*(sign*1.15)+up*1.2+forward*.7
 local rotation=quatFromDir(-forward+right*(sign*.4),up);local matrix=QuatF(rotation.x,rotation.y,rotation.z,rotation.w):getMatrix();matrix:setPosition(position);view.cameraMatrix=matrix
 timer=timer+(dt or 0);warm=warm+1
 if timer>=1/fps and warm>2 then timer=0;if view:saveToDisk('/drivedeck-side-camera.png') then writeFile('/drivedeck-side-camera.json',jsonEncode({side=side})) end end
 end)
 if not ok then log('W','DriveDeckCamera',tostring(err));side=nil;if view then destroy(view);view=nil end end
end
M.onExtensionUnloaded=function()destroy(view);release(chaseCap);release(carCap);release(cineCap)end
return M
