-- DriveDeck moments: crash and jump cinematics, plus the live signals the app scores drifts,
-- stunts and police chases from. Original code, MIT license.
--
-- A cinematic shot picks a dramatic camera angle on a crash or a big jump. Where it plays is the
-- app's choice (lease 'target'):
--  * app:  the game is left alone; camera.lua renders the shot off-screen and DriveDeck replays it
--          in slow motion.
--  * game: time slows down and the game camera cuts to the angle, then the game hands back exactly
--          as it was (speed, camera, HUD), using the same game calls as BeamNG's own crash camera.
--          It steps aside whenever anything else is going on (menus, replays, missions, free camera,
--          a reset or a vehicle switch).
--  * both.
--
-- The app turns it on through the 'moments' lease in drivedeck-camera-config.json;
-- with the app closed nothing here takes over the game.
local M={}

local SEND_INTERVAL=.1          -- seconds between state packets to the app
local CRASH_DELTA_V=15          -- m/s change of velocity within IMPACT_WINDOW that counts as a crash
local BUMP_DELTA_V=6            -- smaller hits still end a drift combo or spoil a landing
local CAR_CRASH_DELTA_V=7       -- hitting another car: it gives way, so a smaller change of speed counts
local CRASH_DAMAGE=1500         -- damage taken within IMPACT_WINDOW that makes a hit a crash (BeamNG's own
                                -- crash detection counts 150-5000 depending on how hard the hit was)
local CRASH_DAMAGE_DELTA_V=4
local IMPACT_WINDOW=.1
local JUMP_MIN_AIR=.25          -- seconds airborne before a jump is cinematic
local JUMP_MIN_SPEED=12         -- m/s
local JUMP_MIN_HEIGHT=1.8       -- metres above the ground
local COOLDOWN=4                -- real seconds between two cinematics
local CRASH_SLOW,JUMP_SLOW=.2,.3
local CRASH_SHOT,JUMP_SHOT_MAX=2.2,3.2  -- real seconds
local APP_CRASH_SHOT=2.6        -- real seconds DriveDeck shows a crash live
local VIEW_CHECK=.08            -- seconds between line-of-sight checks during a shot
local BLOCKED_FOR=.12           -- the car hidden this long moves the camera
local MOVE_GAP=.4               -- at least this long between two camera moves
local RAMP_BACK=.35

local configTimer,lease,sendTimer=1,nil,0
local playerId,lastVehicleKey,years,bodyStyle=nil,nil,nil,nil
local lastVel,lastPos,impactClock,impactSeq,impactSpeed=nil,nil,0,0,0
local lastDamage,touchedCar=nil,false
local airborne,airSince,airReported,maxHeight,airRef=false,nil,false,0,nil
local simClock,realClock=0,0
local shot=nil                  -- the running cinematic, or nil
local shotSeq=0
local lastShotEnd=-math.huge
local crashCamDisabled=false

local function num(v)return type(v)=='number' and v==v and v or nil end
local function flat(v)local l=math.sqrt(v.x*v.x+v.y*v.y);if l<1e-4 then return nil end;return vec3(v.x/l,v.y/l,0) end
local function deg(a)return a*180/math.pi end

local function readLease()
  local ok,c=pcall(jsonReadFile,'/drivedeck-camera-config.json');local now=os.time()
  local m=ok and type(c)=='table' and type(c.moments)=='table' and c.moments or nil
  if not m or type(m.expiresAt)~='number' or m.expiresAt<=now or m.expiresAt>now+6 then return nil end
  local target=(m.target=='game' or m.target=='both') and m.target or 'app'
  return {crashes=m.crashes==true,jumps=m.jumps==true,game=target~='app',app=target~='game'}
end

-- BeamNG's own crash camera would fight ours over the same crash; set it aside while ours runs in the game.
local function syncGameCrashCam()
  local want=lease and lease.crashes and lease.game
  if want and not crashCamDisabled and freeroam_crashCamMode and freeroam_crashCamMode.setEnabled then pcall(freeroam_crashCamMode.setEnabled,false);crashCamDisabled=true
  elseif not want and crashCamDisabled then crashCamDisabled=false;if freeroam_crashCamMode and freeroam_crashCamMode.setEnabled then pcall(freeroam_crashCamMode.setEnabled,true) end end
end

local function freeroam()
  local ok,state=pcall(function()return core_gamestate and core_gamestate.state and core_gamestate.state.state end)
  return ok and state=='freeroam'
end
local function calm()
  -- Only take over a plain drive: freeroam, normal speed, no replay, not already in free camera.
  local ok,result=pcall(function()
    if not freeroam() then return false end
    if core_replay and core_replay.getState and core_replay.getState()=='playback' then return false end
    if commands and commands.isFreeCamera and commands.isFreeCamera() then return false end
    if simTimeAuthority and simTimeAuthority.get and math.abs(simTimeAuthority.get()-1)>.01 then return false end
    if simTimeAuthority and simTimeAuthority.getPause and simTimeAuthority.getPause() then return false end
    return true
  end)
  return ok and result
end

local function groundBelow(pos)
  local ok,d=pcall(castRayStatic,pos+vec3(0,0,.5),vec3(0,0,-1),80)
  if ok and type(d)=='number' and d<80 then return pos.z+.5-d end
  return nil
end
-- Both ways, as BeamNG's own crash camera does: a ray that starts inside or against a wall does not
-- hit that wall, so one way alone can call a camera buried in a wall clear.
local function clearLine(a,b)
  local d=b-a;local l=d:length();if l<.1 then return true end
  local ok,hit=pcall(castRayStatic,a,d/l,l);if not (ok and type(hit)=='number' and hit>=l-.2) then return false end
  local okBack,back=pcall(castRayStatic,b,(a-b)/l,l);return okBack and type(back)=='number' and back>=l-.2
end
-- The player's damage and whether it is touching another vehicle, from the game's vehicle map.
local function hits(id)
  local ok,damage,touching=pcall(function()
    local o=map and map.objects and map.objects[id];if not o then return nil,false end
    local t=false;for other,state in pairs(o.objectCollisions or {}) do if other~=id and state then t=true;break end end
    return num(o.damage),t
  end)
  if not ok then return nil,false end
  return damage,touching
end

local function aim(pos,target)
  local ok=pcall(function()
    local rot=quatFromDir((target-pos):normalized(),vec3(0,0,1))
    core_camera.setPosRot(0,pos.x,pos.y,pos.z,rot.x,rot.y,rot.z,rot.w)
  end)
  return ok
end

local function endShot(restoreCamera)
  if not shot then return end
  local s=shot;shot=nil;lastShotEnd=realClock
  if not s.game then return end
  pcall(function()if simTimeAuthority then simTimeAuthority.set(s.previousSpeed or 1) end end)
  if s.previousUi~=nil then pcall(function()ui_visibility.set(s.previousUi)end) end
  -- Hand the camera back only if it is still ours (the player may have switched it themselves).
  if restoreCamera~=false then pcall(function()if commands.isFreeCamera() then commands.setGameCamera() end end) end
end

-- Can the camera see the car? Its middle or its roof is enough.
local function seesCar(pos,center)
  return clearLine(pos,center) or clearLine(pos,center+vec3(0,0,1.1))
end
local function seesAll(pos,points)
  for _,p in ipairs(points) do if not seesCar(pos,p) then return false end end
  return true
end
-- A camera spot with a clear view of the car, low for drama, rising only when it must.
-- crash: beside the car, the preferred side first, then behind and ahead.
-- jump:  ahead along the flight, off to one side, looking back up at the car.
local function findSpot(kind,center,forward,prefer,speed,groundZ,avoid,ahead)
  local side=vec3(-forward.y,forward.x,0)*prefer
  local offsets={}
  if kind=='crash' then
    offsets={side*7,-side*7,side*10,-side*10,-forward*9,forward*9,side*14,-side*14}
  else
    local ahead=math.max(10,math.min(30,(speed or 15)*.55))
    offsets={forward*ahead+side*7,forward*ahead-side*7,forward*(ahead*.5)+side*11,forward*(ahead*.5)-side*11,side*12,-side*12,-forward*12+side*5}
  end
  for _,h in ipairs(kind=='crash' and {1.3,3.5,7} or {1.1,4,8}) do
    for _,o in ipairs(offsets) do
      local p=center+o;local g=groundBelow(p+vec3(0,0,8)) or groundZ or (center.z-.6)
      p=vec3(p.x,p.y,g+h)
      if (not avoid or (p-avoid):length()>2) and seesAll(p,ahead and {center,ahead} or {center}) then return p end
    end
  end
  return center-forward*8+vec3(0,0,9)
end

local function replaying()
  local ok,state=pcall(function()return core_replay and core_replay.getState and core_replay.getState() end)
  return ok and state=='playback'
end
local function startShot(kind,veh,info)
  if shot or realClock-lastShotEnd<COOLDOWN or not lease then return end
  -- In the game only on a calm free-roam drive; DriveDeck can show it anywhere but a replay.
  local game=lease.game and calm();local app=lease.app and not replaying()
  if not game and not app then return end
  local ok,err=pcall(function()
    local center=veh:getPosition()+vec3(0,0,.6)
    local vel=info.velocity or veh:getVelocity();local forward=flat(vel) or flat(veh:getDirectionVector()) or vec3(0,1,0)
    local side=vec3(-forward.y,forward.x,0)
    shotSeq=shotSeq+1
    local s={kind=kind,started=realClock,vehicle=veh:getID(),game=game,app=app,id=shotSeq}
    local prefer=math.random()<.5 and -1 or 1
    local speed=math.sqrt(vel.x*vel.x+vel.y*vel.y)
    s.prefer=prefer;s.check=0;s.blocked=0;s.movedAt=-math.huge;s.moves=0
    if kind=='crash' then
      s.pos=findSpot('crash',center,forward,prefer);s.orbit=prefer*math.rad(22);s.pivot=center;s.orbitFrom=0
      s.duration=game and CRASH_SHOT or APP_CRASH_SHOT;s.slow=CRASH_SLOW
    else
      s.pos=findSpot('jump',center,forward,prefer,speed,center.z-maxHeight,nil,center+vec3(vel.x,vel.y,0)*.6);s.duration=JUMP_SHOT_MAX;s.slow=JUMP_SLOW
    end
    s.camPos,s.camTarget=s.pos,center
    shot=s
    if not game then return end
    s.previousSpeed=simTimeAuthority.get()
    s.previousUi=ui_visibility and ui_visibility.get and ui_visibility.get() or nil
    commands.setFreeCamera()
    if not commands.isFreeCamera() then error('free camera unavailable') end
    if s.previousUi~=nil then ui_visibility.set(false) end
    simTimeAuthority.setInstant(s.slow)
    aim(s.pos,center)
  end)
  if not ok then log('W','DriveDeckMoments',tostring(err));endShot(true) end
end

local function stepShot(dtReal,veh)
  if not shot then return end
  -- Anything else taking over (camera key, menu, pause, reset, another vehicle) ends the shot at once.
  if not veh or veh:getID()~=shot.vehicle or (shot.game and not commands.isFreeCamera()) then endShot(false);return end
  local t=realClock-shot.started
  local target=veh:getPosition()+vec3(0,0,.6)
  -- Something got between the camera and the car (a building, a wall, a rock it tumbled behind):
  -- cut to a fresh angle that sees it, from where the car is now.
  shot.check=shot.check+dtReal
  if shot.check>=VIEW_CHECK and shot.camPos then
    local hidden=not seesCar(shot.camPos,target)
    shot.blocked=hidden and shot.blocked+shot.check or 0;shot.check=0
    if shot.blocked>=BLOCKED_FOR and t-shot.movedAt>=MOVE_GAP then
      local vel=veh:getVelocity();local forward=flat(vel) or flat(veh:getDirectionVector()) or vec3(0,1,0)
      local speed=math.sqrt(vel.x*vel.x+vel.y*vel.y)
      local spot=findSpot(shot.kind,target,forward,shot.prefer,speed,nil,shot.camPos,shot.kind=='jump' and airborne and target+vec3(vel.x,vel.y,0)*.4 or nil)
      shot.pos=spot;shot.pivot=target;shot.orbitFrom=t;shot.movedAt=t;shot.blocked=0;shot.moves=shot.moves+1
    end
  end
  if shot.kind=='crash' then
    -- A slow orbit around the impact while the wreck plays out.
    local k=math.min(1,(t-(shot.orbitFrom or 0))/shot.duration);local a=shot.orbit*k
    local rel=shot.pos-shot.pivot;local c,s=math.cos(a),math.sin(a)
    local pos=shot.pivot+vec3(rel.x*c-rel.y*s,rel.x*s+rel.y*c,rel.z)
    shot.camPos,shot.camTarget=pos,target
    if shot.game and not aim(pos,target) then endShot(true);return end
  else
    shot.camPos,shot.camTarget=shot.pos,target
    if shot.game and not aim(shot.pos,target) then endShot(true);return end
    -- Landing: hold the slow motion a beat for the touchdown, then hand back.
    if not airborne and not shot.landedAt then shot.landedAt=t end
    if shot.landedAt and t-shot.landedAt>.45 then shot.duration=math.min(shot.duration,t) end
  end
  if t>=shot.duration then
    -- Ease time back up before releasing the camera, so the cut back is not jarring.
    if not shot.game then endShot(true);return end
    if not shot.rampAt then shot.rampAt=t;pcall(function()simTimeAuthority.set(shot.previousSpeed or 1)end) end
    if t-shot.rampAt>=RAMP_BACK then endShot(true) end
  end
end

local function vehicleInfo(veh)
  local key=veh:getID()..':'..tostring(veh.partConfig or '')
  if key==lastVehicleKey then return end
  lastVehicleKey=key;years=nil;bodyStyle=nil
  pcall(function()
    local details=core_vehicles.getVehicleDetails(veh:getID())
    local function pick(field)local c=details.configs;local m=details.model;return (type(c)=='table' and c[field]) or (type(m)=='table' and m[field]) end
    local y=pick('Years');if type(y)=='table' and num(y.min) and num(y.max) then years={min=y.min,max=y.max} elseif num(tonumber(y)) then years={min=tonumber(y),max=tonumber(y)} end
    local b=pick('Body Style');if type(b)=='table' then b=next(b) end;if type(b)=='string' then bodyStyle=b end
  end)
end

-- Police chase state for the player, read from the game's own pursuit system.
local function pursuitState(veh,pos,forward)
  local ok,result=pcall(function()
    if not gameplay_traffic or not gameplay_traffic.getTrafficData then return nil end
    local data=gameplay_traffic.getTrafficData()[veh:getID()];local p=data and data.pursuit
    if not p or (p.mode or 0)==0 then return nil end
    local units={}
    local police=gameplay_police and gameplay_police.getPoliceVehicles and gameplay_police.getPoliceVehicles() or {}
    for id in pairs(police) do
      local o=getObjectByID(id)
      if o and o:getActive() then
        local d=o:getPosition()-pos
        local x,y=d.x*forward.y-d.y*forward.x,d.x*forward.x+d.y*forward.y
        if x*x+y*y<400*400 then units[#units+1]={x=math.floor(x*10+.5)/10,y=math.floor(y*10+.5)/10} end
      end
    end
    table.sort(units,function(a,b)return a.x*a.x+a.y*a.y<b.x*b.x+b.y*b.y end);while #units>8 do table.remove(units) end
    local t=p.timers or {}
    return {mode=p.mode,score=num(p.score) or 0,policeCount=num(p.policeCount) or #units,evade=num(t.evadeValue) or 0,arrest=num(t.arrestValue) or 0,sight=num(p.sightValue) or 0,units=units}
  end)
  return ok and result or nil
end

-- The shot camera for DriveDeck's replay (camera.lua renders it), or nil.
M.cinematicView=function()
  if not shot or not shot.app or not shot.camPos then return nil end
  return {pos=shot.camPos,target=shot.camTarget,id=shot.id,kind=shot.kind,t=realClock-shot.started,moves=shot.moves}
end

-- Called by the vehicle companion when the player's wheels leave or touch the ground.
M.air=function(id,value)
  if not playerId or id~=playerId then return end
  if value and not airborne then airborne=true;airSince=simClock;maxHeight=0;airReported=false;airRef=nil
  elseif not value and airborne then airborne=false end
end

M.onUpdate=function(dtReal,dtSim)
  dtReal=dtReal or 0;dtSim=dtSim or 0;realClock=realClock+dtReal;simClock=simClock+dtSim
  configTimer=configTimer+dtReal
  if configTimer>=.5 then configTimer=0;lease=readLease();syncGameCrashCam() end
  local veh=be:getPlayerVehicle(0)
  if not veh then if shot then endShot(true) end;playerId=nil;return end
  if veh:getID()~=playerId then playerId=veh:getID();lastVel=nil;lastPos=nil;lastDamage=nil;airborne=false;if shot then endShot(true) end end
  stepShot(dtReal,veh)
  if not lease then if shot then endShot(true) end;return end
  vehicleInfo(veh)

  local pos,vel=veh:getPosition(),veh:getVelocity()
  -- Impacts: a sudden change of velocity (sim time, so slow motion does not hide or fake one).
  impactClock=impactClock+dtSim
  local damage,touching=hits(playerId);touchedCar=touchedCar or touching
  if impactClock>=IMPACT_WINDOW then
    -- A teleport (big map, recovery) moves the car further than it could drive: not an impact.
    local teleported=lastPos and (pos-lastPos):length()>math.max(vel:length(),lastVel and lastVel:length() or 0)*impactClock*1.5+3
    if lastVel and dtSim>0 and not teleported then
      local dv=(vel-lastVel):length()
      local gained=damage and lastDamage and damage-lastDamage or 0
      if dv>=BUMP_DELTA_V and dv<300 then impactSeq=impactSeq+1;impactSpeed=dv end
      -- A crash: a hard stop, a hit on another car (it gives way, so less speed is lost), or a lot of damage at once.
      local crash=dv<300 and (dv>=CRASH_DELTA_V or (touchedCar and dv>=CAR_CRASH_DELTA_V) or (gained>=CRASH_DAMAGE and dv>=CRASH_DAMAGE_DELTA_V))
      if crash and lease.crashes then startShot('crash',veh,{velocity=lastVel}) end
    end
    lastVel=vec3(vel);lastPos=vec3(pos);lastDamage=damage;touchedCar=false;impactClock=0
  end
  if airborne then
    local g=groundBelow(pos);if g then maxHeight=math.max(maxHeight,pos.z-g) end
    local speed=math.sqrt(vel.x*vel.x+vel.y*vel.y)
    if not airReported and simClock-airSince>=JUMP_MIN_AIR and speed>=JUMP_MIN_SPEED and maxHeight>=JUMP_MIN_HEIGHT then
      airReported=true;if lease.jumps then startShot('jump',veh,{velocity=vel}) end
    end
  end

  sendTimer=sendTimer+dtReal
  if sendTimer<SEND_INTERVAL then return end
  sendTimer=0
  local forward=flat(veh:getDirectionVector()) or vec3(0,1,0)
  local up=veh:getDirectionVectorUp()
  local speed=math.sqrt(vel.x*vel.x+vel.y*vel.y)
  local moving=flat(vel)
  -- Drift angle: between where the car points and where it is going (signed, degrees).
  local drift=0
  if moving and speed>4 then drift=deg(math.atan2(forward.x*moving.y-forward.y*moving.x,forward.x*moving.x+forward.y*moving.y)) end
  local dir=veh:getDirectionVector()
  -- Pitch and roll over the full circle, measured against the heading at takeoff (or now, on the ground),
  -- so the app can count flips and barrel rolls by unwrapping them.
  if not airborne or not airRef then airRef=forward end
  local right=vec3(airRef.y,-airRef.x,0)
  local round=function(a)return math.floor(deg(a)*10+.5)/10 end
  local packet={
    vehicleId=veh:getJBeamFilename(),speed=math.floor(speed*100+.5)/100,drift=math.floor(drift*10+.5)/10,
    yaw=round(math.atan2(dir.x,dir.y)),pitch=round(math.atan2(dir.z,dir.x*airRef.x+dir.y*airRef.y)),
    roll=round(math.atan2(up.x*right.x+up.y*right.y,up.z)),upright=up.z>.35,
    air=airborne,airTime=airborne and math.floor((simClock-airSince)*100+.5)/100 or 0,height=math.floor(maxHeight*10+.5)/10,
    impact=impactSeq,impactSpeed=math.floor(impactSpeed*10+.5)/10,
    -- cinematic: the game itself is in a slow-motion shot; replay: DriveDeck is recording shot number n.
    cinematic=shot and shot.game and shot.kind or nil,replay=shot and shot.app and shot.id or nil,
    years=years,bodyStyle=bodyStyle,pursuit=pursuitState(veh,pos,forward)}
  if extensions.drivedeck_map and extensions.drivedeck_map.sendPacket then extensions.drivedeck_map.sendPacket('DDE1',packet) end
end

local function stop()if shot then endShot(true) end end
M.onVehicleResetted=function(id)if id==playerId then stop();lastVel=nil;lastPos=nil;airborne=false end end
M.onVehicleSwitched=function()stop();lastVel=nil;lastPos=nil;airborne=false end
M.onBeforeBigMapActivated=stop
M.onBeforeMenuOpened=stop
M.onTogglePause=stop
M.onReplayStateChanged=stop
M.onClientEndMission=function()stop();lastVehicleKey=nil end
M.onSerialize=function()stop();return {} end
M.onExtensionUnloaded=function()stop();lease=nil;syncGameCrashCam() end
return M
