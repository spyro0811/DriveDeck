const {test}=require('node:test'),assert=require('node:assert/strict');
test('Miniplayer phrases fit measured width without dropping text, including long words and multiple lines',async()=>{
 const {splitLyricPhrases,miniLyricFrame}=await import('../src/renderer/mini-lyrics.mjs');
 const measure=text=>Array.from(text).length*10;
 const text='The city lights are waking and the road goes on';
 const phrases=splitLyricPhrases(text,90,measure);
 assert.ok(phrases.length>2);assert.equal(phrases.join(' '),text);assert.ok(phrases.every(p=>measure(p)<=90));
 assert.deepEqual(splitLyricPhrases('hello\nworld',100,measure),['hello','world']);
 assert.equal(splitLyricPhrases('extraordinarilylongword',40,measure).join(''),'extraordinarilylongword');
 assert.deepEqual(splitLyricPhrases(text,0,measure),[]);
 const first=miniLyricFrame(phrases,0),last=miniLyricFrame(phrases,1);
 assert.equal(first.text,phrases[0]);assert.equal(first.progress,0);assert.equal(last.text,phrases.at(-1));assert.equal(last.progress,1);
 assert.ok(miniLyricFrame(['abc','def'],.25).progress===.5);
 assert.equal(miniLyricFrame(['abc','def'],.75).text,'def');
 assert.equal(miniLyricFrame([],0).text,'');
});
