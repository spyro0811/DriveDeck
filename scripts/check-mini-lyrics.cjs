const {app,BrowserWindow}=require('electron'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');app.disableHardwareAcceleration();app.setPath('userData',path.resolve('.runtime/mini-lyrics-qa'));
app.whenReady().then(async()=>{
 const win=new BrowserWindow({show:false,width:1000,height:400,useContentSize:true,webPreferences:{backgroundThrottling:false}});
 fs.mkdirSync('artifacts/mini-lyrics',{recursive:true});const file=path.resolve('artifacts/mini-lyrics/capture.html');
 const base=pathToFileURL(path.resolve('src/renderer')+path.sep).href;
 fs.writeFileSync(file,`<!doctype html><base href="${base}"><link rel="stylesheet" href="styles.css"><link rel="stylesheet" href="decks.css"><body style="display:grid;place-items:center;min-height:100vh;background:#101722"><div style="display:flex;align-items:center;gap:18px;background:#202c3d;border-radius:18px;padding:22px;--album-1:#ed8fba"><span style="font-size:26px">♫</span><div><strong style="display:block">City lights</strong><small>DriveDeck · test track</small></div><div class="mini-lyric" id="mini" style="width:180px;font-size:16px"><span class="lyric-lines"></span><span class="lyrics-empty" hidden></span></div><span>Ⅱ　▷</span></div></body>`);
 await win.loadFile(file);const js=s=>win.webContents.executeJavaScript(s);
 await js(`(async()=>{const {LyricsView}=await import('./lyrics.mjs');window.media={available:true,title:'City lights',artist:'DriveDeck',duration:20,playing:false,position:0};window.longLine='The city lights are waking and the road keeps rolling on';window.view=new LyricsView(document.getElementById('mini'),()=>({key:JSON.stringify(['City lights','DriveDeck','']),status:'ready',synced:'[00:00]'+longLine+'\\n[00:08]A new road\\n[00:12]\\n[00:14]Home again'}),null,{singleLine:true});view.update(media,true,false)})()`);
 await new Promise(r=>setTimeout(r,100));await js('view.update(media,true,false)');
 for(const width of [180,85,310]){
  await js(`view.root.style.width='${width}px'`);
  for(const position of [0,1,3.5,5,7.9]){
   const result=await js(`(()=>{media.position=${position};view.update(media,true,false);const label=view.list.firstElementChild;return {text:label.textContent,width:label.getBoundingClientRect().width,max:view.root.clientWidth,phrases:view.phrases,fill:label.style.getPropertyValue('--mini-lyric-progress'),gradient:getComputedStyle(label).backgroundImage}})()`);
   assert.ok(result.width<=result.max,JSON.stringify(result));assert.equal(result.phrases.join(' '),'The city lights are waking and the road keeps rolling on');
   assert.match(result.gradient,/237, 143, 186/);assert.ok(parseFloat(result.fill)>=0&&parseFloat(result.fill)<=100);
  }
 }
 await js(`view.root.style.width='180px';media.position=2;view.update(media,true,false)`);
 const paused=await js(`view.list.innerHTML`);await new Promise(r=>setTimeout(r,180));await js('view.update(media,true,false)');assert.equal(await js('view.list.innerHTML'),paused);
 fs.writeFileSync('artifacts/mini-lyrics/highlight.png',(await win.webContents.capturePage()).toPNG());
 await js('media.position=9;view.update(media,true,false)');assert.equal(await js('view.list.textContent'),'A new road');
 await js('media.position=13;view.update(media,true,false)');assert.equal(await js('view.list.textContent'),'');
 await js('media.position=.2;view.update(media,true,false)');assert.equal(await js('view.list.textContent'),await js('view.phrases[0]'));
 await js(`view.root.style.width='85px';media.position=4;view.update(media,true,false)`);fs.writeFileSync('artifacts/mini-lyrics/narrow.png',(await win.webContents.capturePage()).toPNG());
 console.log('PASS miniplayer lyrics: fitted phrases, album-colored highlight, pause, seek, resize and blank lines');win.destroy();app.quit();
}).catch(e=>{console.error(e);app.exit(1)});
