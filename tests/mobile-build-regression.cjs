const {test}=require('node:test');const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'..');
// Every local module the game imports has to be copied into the app, or the iPhone and Android builds fail.
test('The app build copies every local module the game imports',()=>{
 const build=fs.readFileSync(path.join(root,'scripts/build-mobile.cjs'),'utf8');
 const listed=new Set([...build.matchAll(/'([\w-]+\.js)'/g)].map(m=>m[1]));
 const seen=new Set(),queue=['app.js'];
 while(queue.length){
  const file=queue.shift();if(seen.has(file))continue;seen.add(file);
  const source=fs.readFileSync(path.join(root,file),'utf8');
  for(const m of source.matchAll(/(?:import|from)\s*\(?\s*['"]\.\/([\w-]+\.js)(?:\?[^'"]*)?['"]/g))queue.push(m[1]);
 }
 for(const file of seen)assert.ok(listed.has(file),file+' falta en scripts/build-mobile.cjs');
});
// The Lobby Virtual runs from www/bar/ unbundled: every file its modules import by path must be copied there.
test('The app copies every file the Lobby Virtual imports',()=>{
 const build=fs.readFileSync(path.join(root,'scripts/build-mobile.cjs'),'utf8');
 const barFiles=build.match(/for\(const file of \[([^\]]*)\]\)await fs\.copyFile\(path\.join\(root,'bar3d'/)[1].match(/[\w.-]+\.(?:js|css)/g);
 const copiedRoot=new Set([...build.matchAll(/path\.join\(root,'www\/([\w.-]+\.js)'\)/g)].map(m=>m[1]));
 for(const file of barFiles){
  const source=fs.readFileSync(path.join(root,'bar3d',file),'utf8');
  for(const m of source.matchAll(/(?:import|from)\s*\(?\s*['"]((?:\.\.?\/|\/)[\w./-]+\.(?:js|css))(?:\?[^'"]*)?['"]/g)){
   const target=path.posix.normalize(m[1].startsWith('/')?m[1].slice(1):path.posix.join('bar3d',m[1]));
   if(target.startsWith('bar3d/'))assert.ok(barFiles.includes(target.slice(6)),target+' falta en la copia del Lobby Virtual');
   else assert.ok(copiedRoot.has(target),target+' (lo importa bar3d/'+file+') no se copia a www/');
  }
 }
});
