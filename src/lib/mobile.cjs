const {MobileMap}=require('./mobile-map.cjs');
const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const MIME={'.html':'text/html','.mjs':'text/javascript','.js':'text/javascript','.css':'text/css','.png':'image/png','.jpg':'image/jpeg','.svg':'image/svg+xml','.json':'application/json','.otf':'font/otf'};
class MobileServer {
  constructor({root,snapshot,map,preview,drivingView,crashCam,lyrics}){Object.assign(this,{root,snapshot,map,preview,drivingView,crashCam,lyrics});this.server=null;this.token=null;this.pairCode=null;this.pairAttempts=[];this.mapSync=new MobileMap();}
  sceneDeck(){return this.token&&Date.now()-(this.viewAt||0)<1500?this.viewDeck:null;}
  status(){const port=this.server?.address()?.port;const addresses=[...new Set(Object.entries(os.networkInterfaces()).sort(([a],[b])=>Number(/virtual|vmware|vbox|vethernet|wsl|vpn|tailscale/i.test(a))-Number(/virtual|vmware|vbox|vethernet|wsl|vpn|tailscale/i.test(b))).flatMap(([,entries])=>(entries||[]).filter(a=>a&&a.family==='IPv4'&&!a.internal).map(a=>a.address)))];return {running:!!port&&!!this.token,links:port&&this.token?addresses.map(ip=>`http://${ip}:${port}/#${this.token}`):[],port:port||null,pairingCode:port?this.pairCode:null};}
  newSession(){this.viewDeck=null;this.viewAt=0;this.token=crypto.randomBytes(24).toString('hex');this.pairCode=crypto.randomBytes(4).toString('hex').toUpperCase();this.pairAttempts=[];}
  pause(){this.token=null;this.pairCode=null;this.pairAttempts=[];return this.status();}
  async start({host='0.0.0.0',port=0,paused=false}={}){if(this.server){if(!paused&&!this.token)this.newSession();return this.status();}if(!paused)this.newSession();const server=http.createServer((req,res)=>{this.request(req,res).catch(()=>{if(!res.headersSent)res.writeHead(500);res.end();});});this.server=server;server.requestTimeout=5000;server.headersTimeout=5000;try{await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,host,resolve);});return this.status();}catch(e){this.server=null;this.token=null;server.close();throw e;}}
  async stop(){const server=this.server;this.server=null;this.token=null;this.pairCode=null;if(server){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}return this.status();}
  async pair(req,res){
    if(!this.token){res.writeHead(503);res.end();return;}
    if(req.headers['content-type']!=='application/json'||(req.headers.origin&&req.headers.origin!==`http://${req.headers.host}`)){res.writeHead(403);return res.end();}
    const now=Date.now();this.pairAttempts=this.pairAttempts.filter(t=>now-t<60000);if(this.pairAttempts.length>=5){res.setHeader('Retry-After','60');res.writeHead(429);return res.end();}this.pairAttempts.push(now);
    let body='';for await(const chunk of req){body+=chunk;if(body.length>128){res.writeHead(413);return res.end();}}
    let code;try{code=JSON.parse(body).code;}catch{res.writeHead(400);return res.end();}if(!this.token||typeof code!=='string'||code.replace(/[- ]/g,'').toUpperCase()!==this.pairCode){res.writeHead(401);return res.end();}res.setHeader('Content-Type','application/json');res.end(JSON.stringify({token:this.token}));
  }
  async request(req,res){res.setHeader('Cache-Control','no-store');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; media-src 'self' blob: data:; frame-ancestors 'none'");const url=new URL(req.url,'http://localhost');if(url.pathname==='/api/pair'&&req.method==='POST')return this.pair(req,res);if(url.pathname==='/api/driving-view'&&req.method==='POST')return this.changeDrivingView(req,res);if(url.pathname==='/api/crash-cam'&&req.method==='POST')return this.changeCrashCam(req,res);if(req.method!=='GET'){res.writeHead(405);return res.end();}if(url.pathname.startsWith('/api/')){if(!this.token){res.writeHead(503);res.end();return;}if(req.headers.authorization!==`Bearer ${this.token}`){res.writeHead(401);return res.end();}const sessionToken=this.token;let value;if(url.pathname==='/api/state'){
      const deck=url.searchParams.get('deck');
      this.viewDeck=['model-s','model-three'].includes(deck)||(deck==='modular'&&url.searchParams.get('surroundings')==='1')?deck:null;this.viewAt=Date.now();
      value={...this.snapshot(deck),mapPose:this.mapSync.update(this.map())};
      if (value.media?.available) {
        const { position, playing, updatedAt } = value.media;
        const elapsed = playing && Number.isFinite(updatedAt) ? Math.max(0, (Date.now() - updatedAt) / 1000) : 0;
        value.media = { ...value.media, position: (Number.isFinite(position) ? position : 0) + elapsed };
      }
      if(url.searchParams.has('artwork')&&value.media){const artwork=typeof value.media.artwork==='string'?value.media.artwork:null;if(artwork!==this.artworkSource){this.artworkSource=artwork;this.artworkRevision=crypto.createHash('sha256').update(artwork||'').digest('hex');}const media={...value.media,artworkRevision:this.artworkRevision};if(url.searchParams.get('artwork')===this.artworkRevision)delete media.artwork;else media.artwork=artwork;value.media=media;}
    }else if(url.pathname==='/api/map'){this.mapSync.update(this.map());res.setHeader('Content-Type','application/json');return res.end(url.searchParams.get('revision')===String(this.mapSync.revision)?JSON.stringify({unchanged:true,revision:this.mapSync.revision}):this.mapSync.json);}else if(url.pathname==='/api/lyrics'&&this.lyrics)value=await this.lyrics();else if(url.pathname==='/api/vehicle')value=await this.preview();else{res.writeHead(404);return res.end();}if(this.token!==sessionToken){res.writeHead(503);return res.end();}res.setHeader('Content-Type','application/json');return res.end(JSON.stringify(value));}
    const pathname=decodeURIComponent(url.pathname);let file;if(pathname==='/'||pathname==='/index.html')file=path.join(this.root,'mobile/index.html');else if(pathname.startsWith('/mobile/')||pathname.startsWith('/renderer/')){file=path.resolve(this.root,'.'+pathname);if(!file.startsWith(path.resolve(this.root,pathname.startsWith('/mobile/')?'mobile':'renderer')+path.sep))file=null;}if(!file||!MIME[path.extname(file)]||!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404);return res.end();}res.setHeader('Content-Type',MIME[path.extname(file)]);res.end(await fs.promises.readFile(file));
  }
  async changeDrivingView(req,res){
    if(!this.token){res.writeHead(503);return res.end();}
    if(req.headers.authorization!==`Bearer ${this.token}`){res.writeHead(401);return res.end();}
    if(req.headers['content-type']!=='application/json'||(req.headers.origin&&req.headers.origin!==`http://${req.headers.host}`)){res.writeHead(403);return res.end();}
    const session=this.token;let body='';for await(const chunk of req){body+=chunk;if(body.length>128){res.writeHead(413);return res.end();}}
    let mode,options={};try{const payload=JSON.parse(body);mode=payload.mode;for(const [key,min,max]of [['cameraFps',0,30],['renderDistance',30,120]])if(payload[key]!==undefined){if(!Number.isFinite(payload[key])||payload[key]<min||payload[key]>max)throw Error();options[key]=Math.round(payload[key]);}}catch{res.writeHead(400);return res.end();}
    if(!['absolute','full','road','off'].includes(mode)||session!==this.token){res.writeHead(400);return res.end();}
    const result=await this.drivingView?.(mode,options);if(!result?.ok){res.writeHead(503);return res.end();}
    res.setHeader('Content-Type','application/json');res.end(JSON.stringify({ok:true,mode}));
  }
  // Crash cam settings from the phone: only these keys, each checked.
  async changeCrashCam(req,res){
    if(!this.token){res.writeHead(503);return res.end();}
    if(req.headers.authorization!==`Bearer ${this.token}`){res.writeHead(401);return res.end();}
    if(req.headers['content-type']!=='application/json'||(req.headers.origin&&req.headers.origin!==`http://${req.headers.host}`)){res.writeHead(403);return res.end();}
    const session=this.token;let body='';for await(const chunk of req){body+=chunk;if(body.length>256){res.writeHead(413);return res.end();}}
    const patch=crashCamPatch(body);if(!patch||session!==this.token){res.writeHead(400);return res.end();}
    const result=await this.crashCam?.(patch);if(!result?.ok){res.writeHead(503);return res.end();}
    res.setHeader('Content-Type','application/json');res.end(JSON.stringify({ok:true}));
  }
}
const CRASH_CAM_KEYS={crashCam:v=>typeof v==='boolean',cinematicCrashes:v=>typeof v==='boolean',cinematicJumps:v=>typeof v==='boolean',
  cinematicTarget:v=>['app','game','both'].includes(v),cinematicQuality:v=>['low','balanced','high','ultra','max'].includes(v),cinematicFps:v=>Number.isInteger(v)&&v>=10&&v<=60};
function crashCamPatch(body){
  let payload;try{payload=JSON.parse(body);}catch{return null;}
  if(!payload||typeof payload!=='object'||Array.isArray(payload))return null;
  const keys=Object.keys(payload);if(!keys.length||keys.some(k=>!Object.hasOwn(CRASH_CAM_KEYS,k)||!CRASH_CAM_KEYS[k](payload[k])))return null;
  return Object.fromEntries(keys.map(k=>[k,payload[k]]));
}
module.exports={MobileServer};

