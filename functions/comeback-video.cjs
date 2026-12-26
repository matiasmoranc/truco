'use strict';
// Makes the MP4 of "La remontada del día" (functions/comeback-scene.cjs): several processes draw a part each and ffmpeg
// (already installed in the image the functions run on) joins them with the music, the cards and the voices of the game.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{spawn,fork}=require('node:child_process');
const {buildScene,FPS}=require('./comeback-scene.cjs');
const ASSETS=path.join(__dirname,'comeback-assets'),SUITS={'♦':'oro','♥':'copa','♠':'espada','♣':'basto'},VOICES={w:'ramon',r:'tomas'},SR=44100;
const ffmpegPath=()=>process.env.FFMPEG_PATH||'ffmpeg';
const pictures=new Map();
function art(card){
 if(!pictures.has(card)){const [,rank,suit]=String(card).match(/^(\d+)(.+)$/)||[],file=card==='back'?'back':rank+'-'+SUITS[suit];pictures.set(card,'data:image/jpeg;base64,'+fs.readFileSync(path.join(ASSETS,'cards',file+'.jpg')).toString('base64'));}
 return pictures.get(card);
}
const sceneOf=data=>buildScene({...data,art});
// Runs ffmpeg; gives back what it writes to stdout.
function ffmpeg(args,feed){
 return new Promise((ok,no)=>{
  const p=spawn(ffmpegPath(),['-hide_banner','-loglevel','error','-y',...args],{stdio:[feed?'pipe':'ignore','pipe','pipe']}),out=[];let err='';
  p.stdout.on('data',b=>out.push(b));p.stderr.on('data',b=>{err=(err+b).slice(-600);});p.on('error',no);
  p.on('close',code=>code?no(new Error('ffmpeg '+code+': '+err)):ok(Buffer.concat(out)));
  if(feed){p.stdin.on('error',()=>{});Promise.resolve(feed(p.stdin)).then(()=>p.stdin.end(),e=>{p.kill();no(e);});}
 });
}
// One part of the picture: the frames from..to, as H.264. Equal frames are drawn once.
async function renderPart(data,part,parts,file){
 const {Resvg}=require('@resvg/resvg-js'),scene=sceneOf(data),total=Math.round(scene.duration*FPS),from=Math.round(total*part/parts),to=Math.round(total*(part+1)/parts);
 const font={loadSystemFonts:false,fontFiles:['400','700'].map(w=>path.join(__dirname,'fonts','DMSans-'+w+'.ttf')),defaultFontFamily:'DM Sans'};
 await ffmpeg(['-f','rawvideo','-pix_fmt','rgba','-s','1080x1920','-r',String(FPS),'-i','-','-an','-threads','1','-c:v','libx264','-preset','veryfast','-crf','20','-bf','0','-g','60','-flags','+cgop','-pix_fmt','yuv420p',file],async pipe=>{
  let was='',pixels;
  for(let f=from;f<to;f++){
   const svg=scene.draw(f/FPS);if(svg!==was){was=svg;pixels=Buffer.from(new Resvg(svg,{font,background:'#0a2419'}).render().pixels);}
   if(!pipe.write(pixels))await new Promise(ok=>pipe.once('drain',ok));
  }
 });
}
// The sound, as a WAV: a simple tune that starts with the comeback, a heartbeat in the last hand, the cards and the voices.
async function soundOf(scene){
 const {duration,steps,voices,snaps,low,go,last,win}=scene,N=Math.ceil(SR*duration),music=new Float32Array(N),fx=new Float32Array(N),voice=new Float32Array(N),{sin,exp,min}=Math,P2=Math.PI*2;
 let seed=99;const rnd=()=>((seed=(seed*16807)%2147483647)/2147483647)*2-1,hz=m=>440*2**((m-69)/12);
 const put=(bus,t,len,fn,gain=1)=>{const a=Math.round(t*SR),n=Math.round(len*SR);for(let i=0;i<n;i++)if(a+i>=0&&a+i<N)bus[a+i]+=fn(i/SR)*gain;};
 const kick=(t,g=.8)=>put(music,t,.3,u=>sin(P2*(48*u+2.8*(1-exp(-u*34))))*exp(-u/.11),g),hat=(t,g)=>put(music,t,.05,u=>rnd()*exp(-u/.012),g);
 const bass=(t,m,l)=>put(music,t,l,u=>(sin(P2*hz(m)*u)+.3*sin(P2*2*hz(m)*u))*min(1,u/.006)*exp(-u/.35)*min(1,(l-u)/.02),.4);
 const pluck=(t,m,g)=>put(music,t,.5,u=>(sin(P2*hz(m)*u)+.4*sin(P2*2*hz(m)*u)*exp(-u/.08)+.2*sin(P2*3*hz(m)*u)*exp(-u/.05))*min(1,u/.003)*exp(-u/.16),g);
 const bell=(t,m,g=.3,l=1.2)=>put(fx,t,l,u=>(sin(P2*hz(m)*u)+.35*sin(P2*3.99*hz(m)*u)*exp(-u/.05))*exp(-u/.33)*min(1,(l-u)/.05),g);
 const HALF=.25,CHORDS=[[57,60,64],[53,57,60],[60,64,67],[55,59,62]],ROOTS=[33,29,36,31];
 for(let i=0;i*HALF<duration;i++){
  const t=i*HALF,bar=Math.floor(i/8)%4,s=i%8;
  if(t<low){if(s%2===0)pluck(t,CHORDS[bar][(s/2)%3],.13);if(s===0)bass(t,ROOTS[bar],.9);}
  else if(t>=go&&t<last){if(s%2===0)kick(t);hat(t,s%2?.13:.06);bass(t,ROOTS[bar]+(s%4===3?12:0),HALF);pluck(t,CHORDS[bar][s%3]+12,.1);}
  else if(t>=win+.3&&t<duration-1.4){if(s%2===0)kick(t,.7);hat(t,s%2?.13:.06);bass(t,ROOTS[(bar+2)%4],HALF);pluck(t,CHORDS[(bar+2)%4][s%3]+12,.13);}
 }
 put(music,low,2,u=>(sin(P2*55*u)+.5*sin(P2*58.3*u))*exp(-u/.7)*min(1,u/.01),.4);
 for(let t=last;t<win-.2;t+=.8){kick(t,.75);kick(t+.2,.5);}
 let soft=0;put(music,win-1.4,1.4,u=>{soft+=(rnd()-soft)*(.03+.4*(u/1.4)**2);return soft*(u/1.4)**2;},.5);
 steps.slice(1).forEach((s,i)=>{const p=steps[i],a=s.s[0]-p.s[0],b=s.s[1]-p.s[1];if(s.t>=win)return;if(b)bell(s.t+.1,55-b,.13,.5);if(a&&s.t>low)bell(s.t+.12,72+min(12,s.s[0]),.17,.6);});
 for(const [t,g] of snaps){let q=0;put(fx,t-.05,.09,u=>{const w=rnd(),o=w-q;q=w;return (o*.6+sin(P2*170*u)*.7)*min(1,u/.002)*exp(-u/.018);},.42*g);}
 [60,64,67,72,76].forEach((m,i)=>bell(win+.25+i*.07,m+12,.2,2));
 const recorded=new Map();
 for(const [t,q,name] of voices){
  const file=path.join(ASSETS,VOICES[q],name+'.mp3');if(!fs.existsSync(file))continue;
  if(!recorded.has(file)){const raw=await ffmpeg(['-i',file,'-f','f32le','-ac','1','-ar',String(SR),'-']);recorded.set(file,new Float32Array(raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.length-raw.length%4)));}
  const said=recorded.get(file),a=Math.round(t*SR);for(let i=0;i<said.length&&a+i<N;i++)voice[a+i]+=said[i];
 }
 // The music goes down while somebody speaks.
 const mix=new Float32Array(N);let duck=0,peak=1e-6;
 for(let i=0;i<N;i++){duck=Math.max(Math.abs(voice[i]),duck*.99992);mix[i]=Math.tanh(music[i]*(1-.6*min(1,duck*2))*.55+fx[i]*.8+voice[i])*min(1,(N-i)/(SR*.8));peak=Math.max(peak,Math.abs(mix[i]));}
 const wav=Buffer.alloc(44+N*2);wav.write('RIFF');wav.writeUInt32LE(36+N*2,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(SR,24);wav.writeUInt32LE(SR*2,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(N*2,40);
 for(let i=0;i<N;i++)wav.writeInt16LE(Math.round(mix[i]/peak*.89*32767),44+i*2);
 return wav;
}
// data: {game, names, note}. Gives back the MP4 (moov at the front, no edit list, as Instagram asks).
async function makeVideo(data,{parts=Math.max(1,Math.min(6,os.availableParallelism()))}={}){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'comeback-')),at=f=>path.join(dir,f);
 const workers=[];
 try{
  fs.writeFileSync(at('data.json'),JSON.stringify(data));
  const drawn=Array.from({length:parts},(_,i)=>new Promise((ok,no)=>{
   const p=fork(__filename,['part',at('data.json'),String(i),String(parts),at('p'+i+'.mp4')],{execArgv:[]});workers.push(p);
   p.on('error',no);p.on('exit',code=>code===0?ok():no(new Error('part '+i+' ended with '+code)));
  }));
  await Promise.all([...drawn,soundOf(sceneOf(data)).then(wav=>fs.writeFileSync(at('sound.wav'),wav))]);
  fs.writeFileSync(at('parts.txt'),drawn.map((_,i)=>`file 'p${i}.mp4'`).join('\n'));
  await ffmpeg(['-f','concat','-safe','0','-i',at('parts.txt'),'-i',at('sound.wav'),'-map','0:v','-map','1:a','-c:v','copy','-c:a','aac','-b:a','128k','-t','59.8','-use_editlist','0','-movflags','+faststart',at('video.mp4')]);
  return fs.readFileSync(at('video.mp4'));
 }finally{for(const p of workers)if(p.exitCode===null)p.kill();fs.rmSync(dir,{recursive:true,force:true});}
}
module.exports={art,sceneOf,makeVideo,soundOf,ffmpeg};
if(require.main===module&&process.argv[2]==='part'){
 const [file,part,parts,out]=process.argv.slice(3);
 renderPart(JSON.parse(fs.readFileSync(file,'utf8')),Number(part),Number(parts),out).then(()=>process.exit(0),e=>{console.error('Comeback part',e.message);process.exit(1);});
}
