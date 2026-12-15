const fs=require('node:fs'),path=require('node:path');
// Frames the BeamNG companion saves for the turn-signal side camera, the Reality View chase camera,
// and the experimental live car model (PNG, so its background can be transparent).
// The companion writes the image first, then a small JSON file naming it.
const FRAMES={
 side:{meta:'drivedeck-side-camera.json',files:['drivedeck-side-camera.png'],maxBytes:700000,maxAgeMs:900},
 chase:{meta:'drivedeck-chase.json',files:['drivedeck-chase.jpg','drivedeck-chase.png'],maxBytes:4000000,maxAgeMs:1200},
 car:{meta:'drivedeck-car.json',files:['drivedeck-car.jpg','drivedeck-car.png'],maxBytes:2000000,maxAgeMs:2500},
 // Crash and jump replays: each frame names its shot and its time into the shot (seconds).
 cine:{meta:'drivedeck-cine.json',files:['drivedeck-cine.jpg','drivedeck-cine.png'],maxBytes:4000000,maxAgeMs:1500},
};
const PNG='89504e470d0a1a0a',JPEG='ffd8ff';
function imageType(bytes){const hex=bytes.subarray(0,8).toString('hex');return hex===PNG?'image/png':hex.startsWith(JPEG)?'image/jpeg':null;}
async function readCameraFrame(root,kind,lastStamp,{now=Date.now(),fsp=fs.promises}={}){
 const spec=FRAMES[kind];if(!spec)return null;
 let meta;try{meta=JSON.parse(await fsp.readFile(path.join(root,spec.meta),'utf8'));}catch{return null;}
 // Old companions write no file name; they only ever save the side camera PNG.
 const name=meta?.file??spec.files[0];if(!spec.files.includes(name))return null;
 if(kind==='side'&&!['left','right'].includes(meta.side))return null;
 const file=path.join(root,name),stat=await fsp.stat(file);
 if(now-stat.mtimeMs>spec.maxAgeMs||stat.mtimeMs===lastStamp||stat.size>spec.maxBytes)return null;
 const bytes=await fsp.readFile(file),type=imageType(bytes);if(!type)return null;
 // ms: how long the save blocked the game, as measured by the companion (newer companions only).
 if(kind==='cine'&&!(Number.isInteger(meta.shot)&&meta.shot>0&&Number.isFinite(meta.t)&&meta.t>=0&&meta.t<30&&['crash','jump'].includes(meta.kind)))return null;
 return {stamp:stat.mtimeMs,type,bytes,...(Number.isFinite(meta.ms)?{cost:meta.ms}:{}),...(kind==='side'?{side:meta.side}:{}),...(kind==='cine'?{shot:meta.shot,shotKind:meta.kind,t:meta.t}:{})};
}
module.exports={readCameraFrame,imageType,FRAMES};
