const test=require('node:test'),assert=require('node:assert/strict');const {validateSettings}=require('../src/lib/settings.cjs');
test('Ultra Lyrics and the Ultra Sound lyrics view persist while retired decks migrate',()=>{assert.equal(validateSettings({deck:'classic'}).deck,'ultra');assert.equal(validateSettings({deck:'scenes'}).deck,'lyrics');assert.equal(validateSettings({deck:'lyrics',audioView:'lyrics'}).deck,'lyrics');assert.equal(validateSettings({audioView:'lyrics'}).audioView,'lyrics');assert.equal(validateSettings({miniPlayerView:'lyrics'}).miniPlayerView,'lyrics');});
test('Combined meshes and road-crossing footprints are omitted, separate buildings stay',async()=>{const {cleanBuildings,crossesFootprint}=await import('../src/renderer/map-quality.mjs');const road=[-100,0,100,0,8,1],house=[10,10,30,10,30,30,10,30,20],crossing=[-20,-20,20,-20,20,20,-20,20,12],huge=[0,50,400,50,400,400,0,400,30];assert.equal(crossesFootprint(crossing,road),true);assert.equal(crossesFootprint(house,road),false);assert.deepEqual(cleanBuildings([house,crossing,huge],[road]),[house]);});
test('Each terrain row lands exactly where the road projection puts the same ground',async()=>{
 const {perspectiveProjection}=await import('../src/renderer/map-perspective.mjs');
 for(const [position,heading] of [[[0,0],0],[[250,-900],137]]){const p=perspectiveProjection(position,heading,true,1000,500,1.3),west=position[0]-3840,north=position[1]+3840,size=7.5;
  for(const [x,y] of [[0,0],[400,700],[-300,1500],[120,-200]]){const wx=position[0]+x,wy=position[1]+y,q=p.project(wx,wy);if(!q)continue;
   const [a,b,c,d,e,f]=p.row(q.y,west,north,size),u=(wx-west)/size,v=(north-wy)/size;
   assert.ok(Math.abs(a*u+c*v+e-q.x)<.01&&Math.abs(b*u+d*v+f-q.y)<.01,JSON.stringify({x,y,q}));}
  assert.equal(p.row(0,west,north,size),null,'nothing above the horizon');}
});
test('Urban roof coverage neutralizes underlying dirt/grass and preserves open landscape and large parks',async()=>{
 const {urbanTerrain}=await import('../src/renderer/urban-terrain.mjs');const width=20,height=20,step=60,terrain={width,height,step,origin:[0,0],cells:Array(width*height).fill(2)},buildings=[];
 for(let y=3;y<17;y++)for(let x=3;x<17;x++){if(x>=8&&x<=11&&y>=8&&y<=11)continue;const l=x*step+8,t=y*step+8;buildings.push([l,t,l+32,t,l+32,t+32,l,t+32,15]);}
 terrain.cells[10*width+10]=1;terrain.cells[0]=1;const changed=urbanTerrain(terrain,buildings);
 assert.equal(changed.cells[5*width+5],3,'Dense urban block must be neutral, not the underlying dirt');assert.equal(changed.cells[10*width+10],1,'Large open park center retains sampled grass');assert.equal(changed.cells[19*width+19],2,'Open canyon stays brown');assert.equal(changed.cells[0],1,'Open grass stays green');assert.equal(terrain.cells[5*width+5],2,'Raw samples must not be mutated');assert.equal(urbanTerrain(terrain,buildings),changed,'Stable map data reuses cached result');
});
test('A rural house and a nearby road do not turn countryside into a city',async()=>{const {urbanTerrain}=await import('../src/renderer/urban-terrain.mjs');const terrain={width:16,height:16,step:60,origin:[0,0],cells:Array(256).fill(1)},buildings=[[200,200,212,200,212,212,200,212,5]];assert.equal(urbanTerrain(terrain,buildings),terrain);assert.equal(urbanTerrain(terrain,[]),terrain);});
