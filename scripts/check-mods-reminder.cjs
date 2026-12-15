// First launch, then second launch, of the real app with its own throwaway data folder: the BeamNG 0.41 mods
// reminder shows once, before any other popup. Run with node; it starts Electron itself.
const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict');
if(!process.versions.electron){
 const {spawnSync}=require('node:child_process'),root=path.resolve('.runtime/mods-reminder');fs.rmSync(root,{recursive:true,force:true});fs.mkdirSync(root,{recursive:true});
 const beamng=path.join(root,'beamng');fs.mkdirSync(beamng);fs.writeFileSync(path.join(root,'settings.json'),JSON.stringify({port:48731,demo:true,animatedArtwork:false}));
 for(const launch of ['first','second']){const r=spawnSync(require('electron'),[__filename],{stdio:'inherit',timeout:60000,env:{...process.env,DRIVEDECK_DATA_DIR:root,DRIVEDECK_BEAMNG_USER:beamng,REMINDER_LAUNCH:launch}});if(r.status!==0){console.error(launch+' launch failed');process.exit(1);}}
 console.log('PASS mods reminder: first launch only, before other popups.');
}else{
 const {app}=require('electron'),first=process.env.REMINDER_LAUNCH==='first';
 app.on('browser-window-created',(_e,win)=>win.webContents.once('did-finish-load',async()=>{try{
  const js=s=>win.webContents.executeJavaScript(s),delay=ms=>new Promise(r=>setTimeout(r,ms)),open=()=>js("[...document.querySelectorAll('dialog[open]')].map(d=>d.id)");
  for(let i=0;i<80&&await js("document.getElementById('app').dataset.ready")!=='true';i++)await delay(100);
  if(first){
   assert.deepEqual(await open(),['mods-reminder'],'the reminder comes alone');
   fs.mkdirSync('artifacts/mods-reminder',{recursive:true});
   for(const [w,h] of [[2560,720],[1000,520]]){win.setContentSize(w,h);await delay(300);const box=await js("(()=>{const d=document.getElementById('mods-reminder'),r=d.getBoundingClientRect(),b=document.getElementById('mods-reminder-close').getBoundingClientRect();return {top:r.top,bottom:r.bottom,button:b.bottom,h:innerHeight}})()");assert.ok(box.top>=0&&box.bottom<=box.h&&box.button<=box.bottom,JSON.stringify(box));await win.webContents.capturePage();await delay(150);fs.writeFileSync(`artifacts/mods-reminder/${w}.png`,(await win.webContents.capturePage()).toPNG());}
   await js("document.getElementById('mods-reminder-close').click()");await delay(400);
   const after=await open();assert.ok(!after.includes('mods-reminder')&&after.includes('installed-notes'),'then what is new: '+after);
   assert.equal(fs.existsSync(path.join(process.env.DRIVEDECK_DATA_DIR,'mods-reminder-seen.json')),true);
  }else assert.ok(!(await open()).includes('mods-reminder'),'not again');
  app.exit(0);
 }catch(e){console.error(e);app.exit(1);}}));
 require('../src/main.cjs');
}
