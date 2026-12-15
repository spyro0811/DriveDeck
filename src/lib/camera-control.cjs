const fs=require('node:fs'),path=require('node:path');
const CAMERA_DECKS=new Set(['model-s','model-three']);
// Decks that only show the live car, in one of their views (the app reports when that view is open).
const CAR_DECKS=new Set(['martin','plaid-track']);
// Reality View live render: a pixel budget per quality, shaped to the deck's aspect so no rendered pixels are cropped away.
// Smaller frames cost the game less to render and encode. Ultra and Max (a 1080p pixel budget) render shadows.
const CHASE_QUALITY={low:{pixels:120000,farClip:350,maxWidth:1280},balanced:{pixels:230000,farClip:550,maxWidth:1280},high:{pixels:520000,farClip:800,maxWidth:1280},ultra:{pixels:900000,farClip:1200,maxWidth:1920,shadows:true},max:{pixels:2073600,farClip:1500,maxWidth:3840,shadows:true}};
function chaseSize(quality,aspect){const a=Math.max(1,Math.min(5,Number.isFinite(aspect)?aspect:16/9)),{pixels,farClip,maxWidth,shadows=false}=CHASE_QUALITY[quality]||CHASE_QUALITY.balanced;const width=Math.min(maxWidth,Math.round(Math.sqrt(pixels*a)/16)*16);return {width,height:Math.max(90,Math.round(width/a/2)*2),farClip,shadows};}
// Experimental live car model for Model S and Model Three: the player's car alone, on a clear background.
// Its pose relative to the camera never changes, so a small, slow frame is enough.
const CAR_MODEL={fps:4,width:400,height:300};
const LARGE_CAR_MODEL={fps:4,width:640,height:480}; // We've Gone Plaid draws the car bigger
// Crash cam on DriveDeck: the shot is shown live, at the chosen frame rate and quality (the same pixel
// budgets as Reality View), shaped to the app window.
const CINEMATIC_TARGETS=['app','game','both'];
function cineSpec(quality,fps,aspect){const s=chaseSize(CHASE_QUALITY[quality]?quality:'high',aspect);return {fps:Math.max(10,Math.min(60,Number.isFinite(fps)?Math.round(fps):30)),...s};}
const MODE_RANK=['off','road','full','absolute'];
const widest=(...modes)=>modes.reduce((a,b)=>MODE_RANK.indexOf(b)>MODE_RANK.indexOf(a)?b:a,'off');
class CameraControl{
 constructor({root,now=Date.now,write=fs.writeFileSync,rename=fs.renameSync}={}){Object.assign(this,{root,now,write,rename});this.reportedAt=-Infinity;this.nextWrite=0;this.closed=false;}
 report(value){
  const valid=value?.live===true&&value.visible===true
    &&(CAMERA_DECKS.has(value.deck)||value.deck==='reality'||(value.deck==='modular'&&value.surroundings===true)||(CAR_DECKS.has(value.deck)&&value.car===true));
  this.interest=valid?value.deck:null;this.aspect=valid&&Number.isFinite(value.aspect)?value.aspect:null;
  this.reportedAt=valid?this.now():-Infinity;
 }
 update(settings,{visible=false,sceneDeck=null,windowAspect=null}={}){
  const now=this.now();
  const desktop=!this.closed&&visible&&!settings.demo&&now-this.reportedAt<1500?this.interest:null;
  const active=CAMERA_DECKS.has(settings.deck)&&CAMERA_DECKS.has(desktop);
  const modular=!this.closed&&((desktop==='modular'&&settings.deck==='modular')||sceneDeck==='modular');
  const reality=!this.closed&&desktop==='reality'&&settings.deck==='reality';
  const tesla=!this.closed&&(active||CAMERA_DECKS.has(sceneDeck));
  const scenery=tesla||modular||reality;
  const drivingMode=settings.trafficView||'full';
  // Each visible view asks for the scene detail it draws; the companion scans the widest request.
  // Reality View shows the game itself, so it only needs lanes and the route for its overlay.
  const mode=!scenery?'off':widest(tesla?drivingMode:'off',modular?(drivingMode==='absolute'?'absolute':'full'):'off',reality?'road':'off');
  const enabled=active&&['full','absolute'].includes(drivingMode);
  const fps=enabled?Math.max(0,Math.min(30,settings.cameraFps??5)):0;
  const chase=reality?{fps:Math.max(5,Math.min(60,settings.realityFps??12)),...chaseSize(settings.realityQuality,this.aspect)}:null;
  const carDeck=CAR_DECKS.has(desktop)&&settings.deck===desktop;
  const car=(active||carDeck)&&settings.liveCarModel!==false?{...(desktop==='plaid-track'?LARGE_CAR_MODEL:CAR_MODEL)}:null;
  // Existing companions accept the Model S/Three deck identifiers for scene scans.
  // The independent cameraEnabled flag keeps Modular and Reality scans from starting the side camera.
  const companionDeck=active?desktop:(modular||reality)?'model-s':scenery?sceneDeck:null;
  // Moments: crash/jump cinematics in the game and the drift, stunt and pursuit signals. They work with
  // the app in the background too (it is an in-game effect); the lease lapses on its own if the app quits.
  // Where shots play: 'app' (default: the game is left alone and DriveDeck replays the shot in slow motion),
  // 'game' (the game slows down and its camera cuts to the shot) or 'both'.
  const target=CINEMATIC_TARGETS.includes(settings.cinematicTarget)?settings.cinematicTarget:'app';
  // The CRASH CAM switch at the bottom of the deck turns both kinds off without forgetting either choice.
  const camOn=settings.crashCam!==false,crashes=camOn&&settings.cinematicCrashes!==false,jumps=camOn&&settings.cinematicJumps!==false,shots=crashes||jumps;
  const moments=!this.closed&&!settings.demo?{crashes,jumps,target,expiresAt:Math.floor(now/1000)+4}:null;
  // The replay render only while DriveDeck is on screen to show it.
  const cine=moments&&shots&&target!=='game'&&visible?{...cineSpec(settings.cinematicQuality,settings.cinematicFps,windowAspect),expiresAt:Math.floor(now/1000)+4}:null;
  const config={cameraEnabled:enabled&&fps>0,deck:companionDeck,fps,sceneMode:mode,renderDistance:settings.renderDistance??120,...(chase?{chase}:{}),...(car?{car}:{}),...(moments?{moments}:{}),...(cine?{cine}:{}),expiresAt:scenery||car?Math.floor(now/1000)+3:0};
  const key=JSON.stringify({...config,...(moments?{moments:{...moments,expiresAt:0}}:{}),...(cine?{cine:{...cine,expiresAt:0}}:{}),expiresAt:0});
  if(key!==this.key||now>=this.nextWrite){this.publish(config);this.key=key;this.nextWrite=now+500;}return config;
 }
 publish(config){try{const file=path.join(this.root,'drivedeck-camera-config.json');this.write(file+'.tmp',JSON.stringify(config));this.rename(file+'.tmp',file);}catch{/* Missing user folders stay disabled; an old lease expires on its own. */}}
 stop(){this.closed=true;this.interest=null;this.publish({cameraEnabled:false,deck:null,fps:0,sceneMode:'off',expiresAt:0});}
}
module.exports={CameraControl,CHASE_QUALITY,CAR_MODEL,LARGE_CAR_MODEL,CINEMATIC_TARGETS,chaseSize,cineSpec};
