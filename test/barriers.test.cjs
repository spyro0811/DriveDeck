const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {BarrierFeed}=require('../src/lib/barrier-feed.cjs'),{decodeSensors}=require('../src/lib/vehicle-sensors.cjs'),{Telemetry}=require('../src/lib/telemetry.cjs'),{companionV2}=require('./fixtures.cjs');
const origin={x:100,y:200,heading:30},tri=[[5,0],[5,10],[5.5,10]],packet=v=>Buffer.from('DDB1'+JSON.stringify({vehicleId:'vivace',origin,...v}));
test('Dense barrier batches publish atomically, tolerate reordered/duplicate packets and reject stale batches',()=>{
 const t=new Telemetry();const live=now=>{t.accept(companionV2({vehicleId:'vivace'}),now);t.accept(Buffer.from('DDS1'+JSON.stringify({vehicleId:'vivace',vehicles:[],signals:[]})),now);};live(10000);
 t.accept(packet({batch:10,part:0,total:1,barrierFaces:[tri]}),10000);const original=t.snapshot(10001).surroundings.barrierFaces;
 const parts=Array.from({length:5},(_,part)=>packet({batch:11,part,total:5,barrierFaces:Array.from({length:256},()=>tri)}));
 for(const part of [3,0,3,2]){assert.ok(t.accept(parts[part],10100));assert.equal(t.snapshot(10101).surroundings.barrierFaces,original,'A partial update replaced the complete wall');}
 t.accept(parts[1],10200);assert.equal(t.snapshot(10201).surroundings.barrierFaces,original);t.accept(parts[4],10200);const complete=t.snapshot(10201).surroundings;assert.equal(complete.barrierFaces.length,1280);assert.deepEqual(complete.barrierOrigin,origin);
 t.accept(packet({batch:9,part:0,total:1,barrierFaces:[]}),10300);assert.equal(t.snapshot(10301).surroundings.barrierFaces.length,1280);
 assert.equal(decodeSensors(packet({batch:12,part:32,total:33,barrierFaces:[]})),null);assert.equal(decodeSensors(packet({batch:12,part:0,total:1,barrierFaces:Array(257).fill(tri)})),null);
 assert.equal(decodeSensors(packet({batch:12,part:0,total:1,origin:null,barrierFaces:[]})),null);
 const feed=new BarrierFeed();feed.accept({vehicleId:'vivace',batch:20,part:0,total:2,origin,barrierFaces:[tri]},1000);assert.equal(feed.accept({vehicleId:'vivace',batch:20,part:1,total:2,origin,barrierFaces:[tri]},4000),null,'Expired incomplete batch was reconstructed from stale parts');
});
test('Concrete triangles crossing the viewpoint remain visible and T junctions do not create internal walls',async()=>{
 const {concreteBarrierMesh,barrierBoundary}=await import('../src/renderer/road-signs.mjs'),{projectTraffic}=await import('../src/renderer/traffic-3d.mjs');
 const crossing=[[[5,-25],[5,80],[5.5,80]],[[5,-25],[5.5,80],[5.5,-25]]],faces=concreteBarrierMesh(crossing);assert.ok(faces.length>=4);assert.ok(faces.every(f=>f.points.every(p=>p[1]>=-10&&projectTraffic(p,900,500))));
 const junction=[[[5,0],[5,10],[6,10]],[[5,0],[5.5,5],[6,0]],[[5.5,5],[6,10],[6,0]]],edges=barrierBoundary(junction);assert.equal(edges.length,4);assert.ok(edges.every(([a,b])=>a[0]===b[0]||a[1]===b[1]),'Interior diagonal became an extruded wall');
});
test('Barrier capture pose prevents drift and short packet gaps do not erase a complete wall',async()=>{
 const {StaticScene,worldPoint}=await import('../src/renderer/static-scene.mjs'),scene=new StaticScene(),map={position:[104,208],heading:40,mapId:'utah'},data={connected:true,vehicleId:'vivace',surroundings:{origin:{x:104,y:208,heading:40},barrierOrigin:origin,barrierFaces:[tri],vehicles:[],signals:[]}};
 const a=scene.update(data,map,1000),expected=worldPoint(tri[0],origin),actual=worldPoint(a.barrierFaces[0][0],{x:104,y:208,heading:40});assert.ok(Math.hypot(actual[0]-expected[0],actual[1]-expected[1])<1e-8);
 const b=scene.update({...data,surroundings:null},{...map,position:[110,215]},2300);assert.equal(b.barrierFaces.length,1);assert.equal(b.vehicles.length,0);assert.equal(scene.update({...data,surroundings:{...data.surroundings,barrierBatch:2,barrierFaces:[]}},map,2500).barrierFaces.length,0,'A complete empty scan must clear a barrier that is no longer present');assert.equal(scene.update({...data,surroundings:null},map,7000).barrierFaces.length,0);
});
test('Read-only mesh scanner retains every triangle beyond the former 900-face limit and clips long triangles to transport bounds',()=>{
 const {lua,lauxlib,lualib,to_luastring}=require('fengari'),source=fs.readFileSync(path.join(__dirname,'../beamng/drivedeck/lua/ge/extensions/drivedeck/barrier_mesh.lua'),'utf8');
 const points=[],ids=[];for(let i=0;i<=1000;i++)points.push(5,i/10,0,5.4,i/10,0);for(let i=0;i<1000;i++){const n=i*2;ids.push(n,n+1,n+3,n,n+3,n+2);}
 const start=points.length/3;points.push(-3,-3,0,3,-3,0,3,3,0,-3,3,0,8,-1000,0,8.4,-1000,0,8.4,1000,0,8,1000,0);ids.push(start,start+1,start+2,start,start+2,start+3,start+4,start+5,start+6,start+4,start+6,start+7);
 const dae='<geometry id="barrier"><mesh><source id="barrier-positions"><float_array>'+points.join(' ')+'</float_array></source><triangles count="2004" material="concrete_barrier"><input semantic="VERTEX" offset="0"/><p>'+ids.join(' ')+'</p></triangles></mesh></geometry>';
 const code=`getMissionFilename=function()return 'test'end;readFile=function()return[==[${dae}]==]end;local o={shapeName='/levels/east_coast/art/concrete_barrier.dae',getScale=function()return 1 end,getTransform=function()return{getColumn=function(self,i)return({[0]={x=1,y=0,z=0},[1]={x=0,y=1,z=0},[2]={x=0,y=0,z=1},[3]={x=0,y=0,z=0}})[i]end}end};scenetree={findClassObjects=function()return{'barrier'}end,findObject=function()return o end};local m=(function()${source}end)();local faces,ready;for i=1,180 do faces,ready=m.sample({x=0,y=0,z=0},0,1);if ready then break end end;assert(ready);assert(#faces>2000,'Dense barrier lost triangles: '..#faces);local area=0;for _,t in ipairs(faces)do area=area+math.abs((t[2][1]-t[1][1])*(t[3][2]-t[1][2])-(t[2][2]-t[1][2])*(t[3][1]-t[1][1]))/2 end;assert(math.abs(area-94.8)<.05,'Clipping lost a crossing barrier or retained a broad base plane: '..area);for _,t in ipairs(faces)do for _,p in ipairs(t)do assert(math.abs(p[1])<=60 and p[2]>=-12 and p[2]<=125)end end`;
 const L=lauxlib.luaL_newstate();lualib.luaL_openlibs(L);const r=lauxlib.luaL_dostring(L,to_luastring(code)),message=r===lua.LUA_OK?'':lua.lua_tojsstring(L,-1);lua.lua_close(L);assert.equal(r,lua.LUA_OK,message);
});
test('Companion sends bounded chunks across frames with one capture pose per complete barrier update',()=>{
 const {lua,lauxlib,lualib,to_luastring}=require('fengari'),source=fs.readFileSync(path.join(__dirname,'../beamng/drivedeck/lua/ge/extensions/drivedeck/map.lua'),'utf8'),block=source.slice(source.indexOf('local barrierBatch,'),source.indexOf('local function buildRoads('));
 const code=`local sceneMode,sceneRange,PORT='full',120,4444;math.atan2=math.atan;getMissionFilename=function()return'utah'end;getAllVehiclesByType=function()return{}end;local triangles={};for i=1,2000 do triangles[i]={{5,0},{5,10},{5.5,10}}end;package.loaded['ge/extensions/drivedeck/barrier_mesh']={sample=function(p,x,y,range,build)if build==false then return{},false end;return triangles,true end};local last;local sent={};jsonEncode=function(v)last=v;return'json'end;local udp={sendto=function(self,text)if text:sub(1,4)=='DDB1'then sent[#sent+1]=last end end};local player={getJBeamFilename=function()return'vivace'end};${block}
 for i=1,4 do local before=#sent;sendSurroundings(player,{x=i,y=20,z=0},{x=0,y=1});assert(#sent-before<=2,'Barrier update flooded one game frame')end;assert(#sent==8);for i,p in ipairs(sent)do assert(p.total==8 and p.part==i-1 and p.origin.x==1 and p.origin.y==20);assert(#p.barrierFaces<=256);assert(p.batch==sent[1].batch)end`;
 const L=lauxlib.luaL_newstate();lualib.luaL_openlibs(L);const result=lauxlib.luaL_dostring(L,to_luastring(code)),message=result===lua.LUA_OK?'':lua.lua_tojsstring(L,-1);lua.lua_close(L);assert.equal(result,lua.LUA_OK,message);
});
test('Barrier scan ignores far-away barriers instead of processing every barrier on the map',()=>{
 // Profiled in-game: transforming every barrier ever seen froze BeamNG for ~200 ms several times a second in big areas.
 const {lua,lauxlib,lualib,to_luastring}=require('fengari'),source=fs.readFileSync(path.join(__dirname,'../beamng/drivedeck/lua/ge/extensions/drivedeck/barrier_mesh.lua'),'utf8');
 const dae='<geometry id="barrier"><mesh><source id="barrier-positions"><float_array>-1 -1 0 1 -1 0 1 1 0 -1 1 0</float_array></source><triangles count="2" material="concrete_barrier"><input semantic="VERTEX" offset="0"/><p>0 1 2 0 2 3</p></triangles></mesh></geometry>';
 const code=`getMissionFilename=function()return 'test'end;readFile=function()return[==[${dae}]==]end;local transformed={}
  local function barrier(name,x,y)return {shapeName='/levels/x/art/concrete_barrier.dae',getScale=function()return 1 end,
   getWorldBox=function()return{minExtents={x=x-1,y=y-1,z=-1},maxExtents={x=x+1,y=y+1,z=1}}end,
   getTransform=function()transformed[name]=true;return{getColumn=function(self,i)return({[0]={x=1,y=0,z=0},[1]={x=0,y=1,z=0},[2]={x=0,y=0,z=1},[3]={x=x,y=y,z=0}})[i]end}end}end
  local objects={near=barrier('near',0,20),edge=barrier('edge',0,300),far=barrier('far',3000,0)}
  scenetree={findClassObjects=function()return{'near','edge','far'}end,findObject=function(n)return objects[n]end}
  local m=(function()${source}end)();local faces,ready;for i=1,30 do faces,ready=m.sample({x=0,y=0,z=0},0,1,120);if ready and i>3 then break end end
  assert(ready and #faces>0,'the nearby barrier is still drawn');assert(transformed.near,'nearby barrier processed')
  assert(not transformed.edge,'a barrier past the view window is skipped before any triangle is transformed')
  assert(not transformed.far,'a barrier 3 km away is not processed')`;
 const L=lauxlib.luaL_newstate();lualib.luaL_openlibs(L);const r=lauxlib.luaL_dostring(L,to_luastring(code)),message=r===lua.LUA_OK?'':lua.lua_tojsstring(L,-1);lua.lua_close(L);assert.equal(r,lua.LUA_OK,message);
});