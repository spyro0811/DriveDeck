const test=require('node:test'),assert=require('node:assert/strict'),{companionInstallSafety,modsTurnedOff,windowsGameRunning}=require('../src/lib/companion-state.cjs');
test('Companion updates refuse active Windows game processes but ignore DriveDeck and other apps',async()=>{assert.equal(windowsGameRunning('"DriveDeck.exe","12"\n"BeamNG.drive.x64.exe","88"'),true);assert.equal(windowsGameRunning('"BeamNG.drive.x64.vk.exe","88"'),true);assert.equal(windowsGameRunning('"DriveDeck.exe","12"'),false);assert.equal((await companionInstallSafety({platform:'win32',run:async()=>({stdout:'"BeamNG.drive.x64.exe","88"'})})).ok,false);assert.equal((await companionInstallSafety({platform:'win32',run:async()=>({stdout:'"DriveDeck.exe","12"'})})).ok,true);assert.equal((await companionInstallSafety({platform:'win32',run:async()=>{throw Error('Unavailable');}})).ok,false);});
test('Linux and Proton game processes also block a companion replacement',async()=>{for(const name of ['BeamNG.drive.x64\n','BeamNG.drive.x6\n'])assert.equal((await companionInstallSafety({platform:'linux',readDir:async()=>['42'],readFile:async()=>name})).ok,false);assert.equal((await companionInstallSafety({platform:'linux',readDir:async()=>['42'],readFile:async()=> 'drivedeck\n'})).ok,true);});
test('Mods turned off by a BeamNG update are spotted, and nothing else raises the warning',async()=>{
 const check=text=>modsTurnedOff('user',{readFile:async file=>{assert.match(file,/user[\\/]settings[\\/]settings\.json$/);if(text===null)throw Error('missing');return text;}});
 assert.equal(await check('{"disableModsAfterUpdate":true}'),true);
 assert.equal(await check('\uFEFF{"disableModsAfterUpdate":true}'),true,'byte order mark');
 assert.equal(await check('{"a":1,\n"disableModsAfterUpdate": true,\n}'),true,'trailing comma, as BeamNG accepts');
 for(const fine of ['{"disableModsAfterUpdate":false}','{"a":1}','null','','not json',null])assert.equal(await check(fine),false,String(fine));
});
