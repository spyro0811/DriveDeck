// Isolated desktop integration checks; no commands are sent to the user's game or music.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),dgram=require('node:dgram');const {companionV2,mapPacket}=require('../test/fixtures.cjs');
exports.run=async({app,window,telemetry,settingsFile})=>{const dir=path.resolve(process.env.DRIVEDECK_ARTIFACTS_DIR||'artifacts/smoke015');fs.mkdirSync(dir,{recursive:true});const js=s=>window.webContents.executeJavaScript(s),delay=ms=>new Promise(r=>setTimeout(r,ms)),errors=[],checks=[],sender=dgram.createSocket('udp4');let timer,port;window.webContents.on('console-message',e=>{if(e.level==='error')errors.push(e.message)});
const until=async code=>{for(let i=0;i<120;i++){if(await js(code))return;await delay(70)}throw Error('Timed out: '+code)};const check=async(name,fn)=>{await fn();checks.push(name);console.log('PASS '+name)};const shot=async(name,w=2560,h=720)=>{window.setContentSize(w,h);await window.webContents.capturePage();await delay(200);fs.writeFileSync(path.join(dir,name+'.png'),(await window.webContents.capturePage()).toPNG());};
try{
await check('Desktop boot, lyrics IPC and retired settings migration',async()=>{await until("document.getElementById('app').dataset.ready==='true'");const reserve=dgram.createSocket('udp4');await new Promise(r=>reserve.bind(0,'127.0.0.1',r));port=reserve.address().port;await new Promise(r=>reserve.close(r));const initial=await js(`window.driveDeck.updateSettings({port:${port},deck:'classic',miniPlayerView:'lyrics',autoDeck:false,demo:false,animatedArtwork:false})`);assert.equal(initial.ok,true);await until("document.getElementById('app').dataset.deck==='ultra'");const state=await js('window.driveDeck.bootstrap()');assert.equal(state.settings.miniPlayerView,'lyrics');assert.equal(state.lyrics,undefined);assert.equal(await js("typeof window.driveDeck.lyrics"),'function');assert.equal(await js("document.querySelector('select#deck-select')"),null);});
await check('Connect warns while BeamNG has mods turned off after an update, and clears once they are on',async()=>{
 const user=path.join(dir,'beamng-user'),write=off=>fs.writeFileSync(path.join(user,'settings/settings.json'),JSON.stringify({disableModsAfterUpdate:off})),before=process.env.DRIVEDECK_BEAMNG_USER;
 fs.mkdirSync(path.join(user,'settings'),{recursive:true});process.env.DRIVEDECK_BEAMNG_USER=user;
 try{write(true);await js("document.getElementById('connection-button').click()");await until("!document.getElementById('mods-off-warning').hidden");
  await js("document.querySelectorAll('dialog[open]').forEach(d=>d.close())");window.setContentSize(1280,720);await delay(200);
  assert.equal(await js("(()=>{const r=document.getElementById('mods-off-warning').getBoundingClientRect(),p=document.querySelector('.panel-scroll').getBoundingClientRect();return r.height>40&&r.top>=p.top-1&&r.bottom<=p.bottom+1})()"),true,'visible without scrolling');await shot('mods-off-warning',1280,720);
  write(false);await until("document.getElementById('mods-off-warning').hidden");assert.equal(await js("getComputedStyle(document.getElementById('mods-off-warning')).display"),'none');
 }finally{if(before===undefined)delete process.env.DRIVEDECK_BEAMNG_USER;else process.env.DRIVEDECK_BEAMNG_USER=before;await js("document.getElementById('panel-close').click()");}
});
await check('Window resolution applies, validates dimensions and saves for restart',async()=>{const result=await js('window.driveDeck.setResolution(1280,720)');assert.equal(result.ok,true);await delay(150);assert.deepEqual(window.getContentSize(),[1280,720]);assert.equal(JSON.parse(fs.readFileSync(settingsFile)).windowWidth,1280);assert.equal((await js('window.driveDeck.setResolution(12,12)')).ok,false);await js('window.driveDeck.setResolution(1560,650)');});
await check('Deck library displays all 19 actual dashboard images and no retired decks',async()=>{await js("document.getElementById('deck-library-button').click()");await until("document.getElementById('deck-library').open&&[...document.querySelectorAll('#deck-grid img')].every(i=>i.complete&&i.naturalWidth>0)");assert.equal(await js("document.querySelectorAll('[data-deck-choice]').length"),19);assert.equal(await js("document.querySelector('[data-deck-choice=classic],[data-deck-choice=scenes]')"),null);await shot('deck-library');await shot('deck-library-compact',1000,600);await js("document.getElementById('deck-library-close').click()");});
await check('New deck cards return to library order once viewed', async () => {
  const cards = () => js("[...document.querySelectorAll('#deck-grid .deck-choice')].map(card => [card.dataset.deckChoice, !!card.querySelector('.deck-new-tag')])");
  const order = await cards();
  assert.deepEqual(order.slice(0, 5), [['era', true], ['reality', true], ['gt-atlas', true], ['modular', true], ['lyrics', true]]);
  assert.equal(order[5][1], false, 'only featured decks are marked new');
  for (const deck of ['gt-atlas', 'modular', 'lyrics']) {
    await js(`document.getElementById('deck-library-button').click(); document.querySelector('[data-deck-choice=${deck}]').click()`);
    await until(`!document.getElementById('deck-library').open && !document.querySelector('[data-deck-choice=${deck}] .deck-new-tag')`);
  }
  // Viewed decks lose the tag and drop back to library order; the unviewed new ones stay in front.
  const after = await cards(), at = id => after.findIndex(([d]) => d === id);
  assert.deepEqual(after.slice(0, 2), [['era', true], ['reality', true]]);
  for (const deck of ['gt-atlas', 'modular', 'lyrics']) assert.ok(at(deck) > 1 && after[at(deck)][1] === false, deck + ' back in library order');
  assert.ok(at('modular') < at('lyrics'), 'library order kept');
  await until("(async () => (await window.driveDeck.bootstrap()).settings.viewedFeaturedDecks.length === 3)()");
  assert.deepEqual(JSON.parse(fs.readFileSync(settingsFile)).viewedFeaturedDecks, ['gt-atlas', 'modular', 'lyrics']);
});
await check('Library selection saves the chosen deck and closes its dialog',async()=>{await js("document.getElementById('deck-library-button').click();document.querySelector('[data-deck-choice=atlas]').click()");await until("document.getElementById('app').dataset.deck==='atlas'&&!document.getElementById('deck-library').open");assert.equal(JSON.parse(fs.readFileSync(settingsFile)).deck,'atlas');});
await check('G-T-Atlas zooms beyond the old limit without changing other decks',async()=>{
 const before=(await js('window.driveDeck.bootstrap()')).settings.mapZoom;
 await js("window.driveDeck.updateSettings({deck:'gt-atlas',gtAtlasZoom:1})");
 await until("document.getElementById('app').dataset.deck==='gt-atlas'");
 for(let i=0;i<12;i++){await js("document.getElementById('map-zoom-in').click()");await delay(100);}
 await until("window.driveDeck.bootstrap().then(s=>s.settings.gtAtlasZoom===8)");
 assert.equal((await js('window.driveDeck.bootstrap()')).settings.mapZoom,before);
 await js("window.driveDeck.updateSettings({deck:'atlas'})");
 await until("document.getElementById('app').dataset.deck==='atlas'");
});
let selector='D',model='scintilla',modelName='Civetta Scintilla';timer=setInterval(()=>{const b=companionV2({vehicleId:model,name:modelName,speed:30,rpm:4200});b.fill(0,188,196);b.write(selector,188);sender.send(b,port,'127.0.0.1')},33);
await check('Live telemetry still drives speed and RPM',async()=>{await until("document.getElementById('ultra-speed').textContent==='67'&&document.getElementById('ultra-rpm').textContent==='4.2'");});
const roads=[];for(let y=-900;y<=900;y+=200){roads.push([-1000,y,1000,y,8,1]);roads.push([y,-1000,y,1000,8,1]);}sender.send(mapPacket({kind:'roads',mapId:'qa',batch:1,part:0,total:1,roads}),port,'127.0.0.1');sender.send(mapPacket({kind:'pose',mapId:'qa',position:[0,0],heading:5}),port,'127.0.0.1');sender.send(mapPacket({kind:'buildings',mapId:'qa',batch:1,part:0,total:1,buildings:[[20,20,70,20,70,70,20,70,23],[-30,-30,30,-30,30,30,-30,30,100],[-400,50,400,50,400,450,-400,450,50]]}),port,'127.0.0.1');
await check('Both map views accept reported heights and retain working zoom',async()=>{for(const view of ['2d','3d']){await js(`window.driveDeck.updateSettings({deck:'atlas',atlasView:'${view}'})`);await shot('atlas-'+view)}const before=(await js('window.driveDeck.bootstrap()')).settings.mapZoom;await js("document.getElementById('map-zoom-in').click()");await until(`window.driveDeck.bootstrap().then(s=>s.settings.mapZoom>${before})`);});
await check('Every supported deck fits EDGE and Ultra Lyrics shows the demo lyrics',async()=>{const ids=await js("[...document.querySelectorAll('[data-deck-choice]')].map(b=>b.dataset.deckChoice)");for(const deck of ids){await js(`window.driveDeck.updateSettings({deck:${JSON.stringify(deck)},demo:true})`);await shot(deck);const text=await js("document.getElementById('deck-stage').innerText");assert.doesNotMatch(text,/model preview|paint.*differ|forward view|vehicle illustration/i);if(deck==='lyrics')assert.match(text,/The city lights are waking/);assert.equal(await js("document.getElementById('deck-stage').scrollWidth>document.getElementById('deck-stage').clientWidth+1"),false);}});
await check('Model S Park/Drive views keep their model preview and transparent studio background',async()=>{await js("window.driveDeck.updateSettings({deck:'model-s',demo:false})");await until("!document.getElementById('ms-driving-car').hidden");selector='P';await until("document.getElementById('ms-stage').dataset.park==='true'&&!document.getElementById('ms-image').hidden&&document.getElementById('ms-image').naturalWidth>0");await shot('model-s-park');selector='N';await until("document.getElementById('ms-stage').dataset.park==='false'");});
await check('Shared-platform Ardente uses its own supplied PNG, name and Park preview',async()=>{
 model='vivace';modelName='Cherrier Ardente';selector='D';await js("window.driveDeck.updateSettings({deck:'model-s',demo:false,autoDeck:false})");
 await until("document.getElementById('ms-name').textContent==='Cherrier Ardente'&&document.getElementById('ms-rear-image').getAttribute('href').endsWith('/assets/vehicles/Ardente.png')&&!document.getElementById('ms-rear-asset').hasAttribute('hidden')");
 await shot('model-s-ardente');selector='P';await until("!document.getElementById('ms-image').hidden&&document.getElementById('ms-image').naturalWidth>0");
 await js("window.driveDeck.updateSettings({deck:'model-three'})");selector='D';await until("document.getElementById('mt-rear-image').getAttribute('href').endsWith('/assets/vehicles/Ardente.png')&&!document.getElementById('mt-driving-car').hidden");await shot('model-three-ardente');
 modelName='Cherrier Vivace';await until("document.getElementById('mt-name').textContent==='Cherrier Vivace'&&document.getElementById('mt-rear-image').getAttribute('href').endsWith('/assets/vehicles/Vivace.png')");await js("window.driveDeck.updateSettings({deck:'model-s'})");
});
await check('Disconnected instruments blank instead of keeping stale values',async()=>{clearInterval(timer);timer=null;await until("document.getElementById('ms-speed').textContent==='—'");});
assert.deepEqual(errors,[]);const result={ok:true,checks,rendererErrors:errors,telemetryPackets:telemetry.received};fs.writeFileSync(path.join(dir,'smoke-report.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result));app.quit();
}catch(error){console.error(error);await shot('failure',1200,650);fs.writeFileSync(path.join(dir,'smoke-report.json'),JSON.stringify({ok:false,checks,error:error.stack,rendererErrors:errors},null,2));app.exit(1)}finally{if(timer)clearInterval(timer);sender.close();}};
