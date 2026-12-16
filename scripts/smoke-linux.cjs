const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),dgram=require('node:dgram');
const {companionV2}=require('../test/fixtures.cjs');
exports.run=async({app,window,telemetry})=>{window.show();const socket=dgram.createSocket('udp4');let timer;const js=s=>window.webContents.executeJavaScript(s),delay=ms=>new Promise(r=>setTimeout(r,ms));// Build machines draw without a graphics card, at a few frames a second, so the gauges can take a while to settle.
 const until=async code=>{const end=Date.now()+30000;while(Date.now()<end){if(await js(code))return;await delay(50);}throw Error('Timed out: '+code);};try{
 await until("document.getElementById('app').dataset.ready==='true'");
 assert.equal((await js('window.driveDeck.bootstrap()')).platform,'linux');
 assert.equal(await js("document.querySelectorAll('[data-deck-choice]').length"),20);
 const selection=await js("window.driveDeck.updateSettings({deck:'arch',autoDeck:false,demo:false,animatedArtwork:false})");assert.equal(selection.ok,true);assert.equal(selection.settings.deck,'arch');
 await until("document.getElementById('deck-stage').dataset.deck==='arch'");
 timer=setInterval(()=>socket.send(companionV2({vehicleId:'vivace',name:'Cherrier Vivace',speed:30,rpm:4200}),telemetry.port,'127.0.0.1'),40);
 await until("document.getElementById('arch-speed-value').textContent==='67'&&document.getElementById('arch-rpm-value').textContent==='4200'");
 assert.equal(await js("document.getElementById('arch-deck').hidden"),false);
 assert.equal(await js("document.getElementById('ultra-deck').hidden"),true);
 assert.match(await js("document.getElementById('arch-rpm-needle').getAttribute('transform')"),/rotate\(/);
 fs.mkdirSync('artifacts/linux',{recursive:true});fs.writeFileSync(path.resolve('artifacts/linux/arch-packaged.png'),(await window.webContents.capturePage()).toPNG());
 console.log('PASS packaged Linux boot, Linux deck library, Arch selection and real UDP gauge updates.');app.quit();
 }catch(error){console.error(error);
  // Shown on the GitHub run page, so a failure can be read without opening the full log.
  const state=await js("(async()=>{const g=i=>document.getElementById(i);let frames=0,on=true;const tick=()=>{frames++;if(on)requestAnimationFrame(tick)};requestAnimationFrame(tick);await new Promise(r=>setTimeout(r,2000));on=false;return JSON.stringify({ready:g('app').dataset.ready,deck:g('deck-stage').dataset.deck,speed:g('arch-speed-value')?.textContent,rpm:g('arch-rpm-value')?.textContent,fps:frames/2})})()").catch(e=>String(e));
  if(process.env.GITHUB_ACTIONS)console.log('::error::'+(String(error.message)+' | '+state).replace(/%/g,'%25').replace(/\r?\n/g,'%0A'));
  app.exit(1);}finally{clearInterval(timer);socket.close();}};
