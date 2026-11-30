const {test}=require('node:test');
const assert=require('node:assert/strict');
const {MapFeed}=require('../src/lib/map-feed.cjs');
test('G-T-Atlas colors navigation blue and mission routes pink, clearing inactive routes',async()=>{
 const {gtAtlasNavigation,GT_BLUE,GT_PINK}=await import('../src/renderer/gt-atlas.mjs');
 const map={connected:true,route:[[0,0],[10,20]]};
 assert.equal(gtAtlasNavigation(map).color,GT_BLUE);
 assert.equal(gtAtlasNavigation({...map,missionActive:true}).color,GT_PINK);
 assert.equal(gtAtlasNavigation({...map,missionActive:true,route:[]}).active,false);
 assert.equal(gtAtlasNavigation({...map,connected:false,missionActive:true}).mission,false);
 const feed=new MapFeed();const packet=v=>Buffer.from('DDM1'+JSON.stringify({mapId:'utah',kind:'route',points:map.route,...v}));
 feed.accept(packet({missionActive:true}));assert.equal(feed.state.missionActive,true);
 feed.accept(packet({}));assert.equal(feed.state.missionActive,false);
 feed.accept(packet({missionActive:'true'}));assert.equal(feed.state.missionActive,false);
});

test('G-T-Atlas NEW promotion returns to its canonical slot after use and remembers its theme',async()=>{
 const {deckLibraryOrder,sanitizeViewedDecks}=await import('../src/renderer/deck-library.mjs');
 const {validateSettings}=require('../src/lib/settings.cjs');
 const ids=['martin','modular','lyrics','ultra','gt-atlas','atlas'];const decks=ids.map(id=>({id}));
 const first=deckLibraryOrder(decks,new Set());assert.equal(first[0].id,'gt-atlas');assert.equal(first[0].isNew,true);
 const viewed=new Set(sanitizeViewedDecks(['modular','lyrics','gt-atlas','fake']));
 const used=deckLibraryOrder(decks,viewed);assert.deepEqual(used.map(d=>d.id),ids);assert.equal(used.find(d=>d.id==='gt-atlas').isNew,undefined);
 assert.equal(validateSettings({gtAtlasAppearance:'dark'}).gtAtlasAppearance,'dark');
 assert.equal(validateSettings({gtAtlasAppearance:'garbage'}).gtAtlasAppearance,'light');
});

test('G-T-Atlas stores extended zoom independently from the other decks',()=>{
 const {validateSettings}=require('../src/lib/settings.cjs');
 const settings=validateSettings({deck:'gt-atlas',gtAtlasZoom:6,mapZoom:2});
 assert.equal(settings.gtAtlasZoom,6);assert.equal(settings.mapZoom,2);
 assert.equal(validateSettings({...settings,gtAtlasZoom:100}).gtAtlasZoom,8);
 assert.equal(validateSettings({...settings,gtAtlasZoom:NaN}).gtAtlasZoom,1);
});
