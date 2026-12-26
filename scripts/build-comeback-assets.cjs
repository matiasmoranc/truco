'use strict';
// Copies into functions/comeback-assets what the video "La remontada del día" needs (functions/comeback-video.cjs): each
// card cut from the sheets of the game and the recordings of the two voices. Run it again when a voice or a card changes:
// node scripts/build-comeback-assets.cjs
const fs=require('node:fs'),path=require('node:path'),sharp=require('sharp');
const root=path.join(__dirname,'..'),out=path.join(root,'functions/comeback-assets'),SUITS={'♦':['oro',0],'♥':['copa',3],'♠':['espada',6],'♣':['basto',9]};
async function cut(sheet,columns,column,file){
 const source=path.join(root,'assets/cards',sheet+'.jpg'),{width,height}=await sharp(source).metadata(),w=width/columns;
 await sharp(source).extract({left:Math.round(w*column)+3,top:3,width:Math.floor(w)-6,height:height-6}).resize(236,364,{fit:'fill'}).jpeg({quality:86}).toFile(path.join(out,'cards',file+'.jpg'));
}
(async()=>{
 fs.mkdirSync(path.join(out,'cards'),{recursive:true});
 for(const [name,first] of Object.values(SUITS))for(let rank=1;rank<=12;rank++)await cut(first+Math.floor((rank-1)/4)+1,4,(rank-1)%4,rank+'-'+name);
 await cut(13,3,2,'back');
 for(const voice of ['tomas','ramon']){const to=path.join(out,voice);fs.mkdirSync(to,{recursive:true});for(const f of fs.readdirSync(path.join(root,'assets/voces',voice)))if(f.endsWith('.mp3')&&!/iguales/.test(f))fs.copyFileSync(path.join(root,'assets/voces',voice,f),path.join(to,f));}
 console.log(fs.readdirSync(path.join(out,'cards')).length,'cartas y voces en',out);
})();
