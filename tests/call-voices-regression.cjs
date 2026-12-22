'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'..'),read=f=>fs.readFileSync(path.join(root,f),'utf8'),app=read('app.js');
test('Call voices: every phrase has its clip with each voice',()=>{
 const voices=eval(app.match(/const CALL_VOICES=(\[.*?\]);/)[1]),phrases=eval(app.match(/const VOICE_PHRASES=(new Set\([\s\S]*?\));\r?\n/)[1]);
 assert.deepEqual(voices,['tomas','malena']);assert.equal(phrases.size,88);
 for(const v of voices)for(const k of phrases){const f=path.join(root,'assets/voces',v,k+'.mp3');assert.ok(fs.existsSync(f)&&fs.statSync(f).size>2000,v+'/'+k);}
});
test('Call voices: Tomás replaced Ramón, also for whoever had Ramón saved',()=>{
 let store={},own,other;const code=app.match(/const CALL_VOICES=[^\n]*\n/)[0]+app.slice(app.indexOf('const storedVoice='),app.indexOf('let callClip='));
 const profiles={mine:()=>own,profileOf:()=>other},state={playerId:'player1',room:{players:{player2:{uid:'x',name:'X'},player3:{uid:'bot:1'}}}},localStorage={getItem:k=>store[k]??null};
 const {listenVoice,callVoiceOf}=new Function('profiles','state','localStorage',code+';return {listenVoice,callVoiceOf};')(profiles,state,localStorage);
 assert.equal(listenVoice(),'auto');assert.equal(callVoiceOf('player1'),'tomas');assert.equal(callVoiceOf('player3'),'tomas');assert.equal(callVoiceOf('player2'),'tomas');
 own={voice:'ramon'};other={voice:'malena'};assert.equal(callVoiceOf('player1'),'tomas');assert.equal(callVoiceOf('player2'),'malena');
 store={'truco-voz-escucha':'ramon'};assert.equal(callVoiceOf('player2'),'tomas');store={'truco-voz-escucha':'malena'};assert.equal(callVoiceOf('player3'),'malena');
 const menu=read('sound-settings.js');assert.match(menu,/\['tomas','Tomás'\]/);assert.doesNotMatch(menu,/\['ramon'/);
 assert.match(read('firebase.database.rules.json'),/newData\.val\(\) == 'tomas'/);JSON.parse(read('firebase.database.rules.json'));
});
