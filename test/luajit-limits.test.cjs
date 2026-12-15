const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {lauxlib,lua,to_luastring}=require('fengari');
// BeamNG runs LuaJIT, which refuses to compile a function with more than 60 upvalues or 200 locals. The Lua
// these tests run on allows 255 upvalues, so a companion file could pass every other test and still fail to
// load in the game, taking every companion feature with it.
const MAX_UPVALUES=60,MAX_LOCALS=200;
const root=path.join(__dirname,'../beamng/drivedeck');
const files=fs.readdirSync(root,{recursive:true}).map(String).filter(f=>f.endsWith('.lua'));
function protos(p,list=[]){list.push(p);for(const child of p.p)protos(child,list);return list;}
test('Every companion Lua file stays within the LuaJIT limits BeamNG enforces',()=>{
 assert.ok(files.length>=5,'found the companion files');
 for(const file of files){
  const L=lauxlib.luaL_newstate(),r=lauxlib.luaL_loadstring(L,to_luastring(fs.readFileSync(path.join(root,file),'utf8')));
  assert.equal(r,lua.LUA_OK,`${file}: ${r===lua.LUA_OK?'':lua.lua_tojsstring(L,-1)}`);
  for(const p of protos(lua.lua_topointer(L,-1).p)){
   const where=`${file}:${p.linedefined}`;
   assert.ok(p.upvalues.length<=MAX_UPVALUES,`${where} has ${p.upvalues.length} upvalues (LuaJIT allows ${MAX_UPVALUES})`);
   const events=p.locvars.flatMap(v=>[[v.startpc,1],[v.endpc,-1]]).sort((a,b)=>a[0]-b[0]||a[1]-b[1]);let live=0,most=0;
   for(const [,step] of events)most=Math.max(most,live+=step);
   assert.ok(most<=MAX_LOCALS,`${where} has ${most} locals at once (LuaJIT allows ${MAX_LOCALS})`);
  }
  lua.lua_close(L);
 }
});
