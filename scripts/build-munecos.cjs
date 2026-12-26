// Builds the light files of the Lobby Virtual's people from the full characters.
// Usage: node scripts/build-munecos.cjs <folder with hombre.json/raw and mujer.json/raw, from maqueta-munecos/exportar.html>
// Writes bar3d/munecos/{hombre,mujer}.glb (all the clothes, simplified and packed; read by bar3d/munecos.js)
// and bar3d/munecos-catalogo.js (names, labels and colors; the server's list comes from it too).
const fs=require('node:fs'),path=require('node:path'),zlib=require('node:zlib');
const root=path.resolve(__dirname,'..'),src=process.argv[2];
// How far the surface may move (meters, on a body 1.4 m tall), by slot: small things keep more detail.
const TOL={cuerpo:.0011,pelo:.0014,torso:.0014,abrigo:.0016,piernas:.0015,vestido:.0016,calzado:.0011,sombrero:.0013},TOL_SMALL=.0006;
const BEND=1,LOOSE=1.7;
const MAX_EDGE=.075,MAX_EDGE_SOFT=.05;

// ---------- simplification: edges collapse, the cheapest first (quadric error), onto one of their ends ----------
function simplify(m,tol,maxEdge){
 const {pos,nor,si,sw}=m,n=pos.length/3;
 // Same place and nearly the same normal → one vertex. Same place, another normal → a crease: it stays.
 const rep=new Int32Array(n),at=new Map(),crease=new Uint8Array(n);
 for(let i=0;i<n;i++){const k=Math.round(pos[i*3]*2e4)+','+Math.round(pos[i*3+1]*2e4)+','+Math.round(pos[i*3+2]*2e4),list=at.get(k);rep[i]=i;
  if(!list){at.set(k,[i]);continue;}
  const same=list.find(j=>nor[i*3]*nor[j*3]+nor[i*3+1]*nor[j*3+1]+nor[i*3+2]*nor[j*3+2]>.9);if(same!=null)rep[i]=same;else{list.push(i);for(const j of list)crease[j]=1;}}
 let tri=[];for(let i=0;i<m.idx.length;i+=3){const a=rep[m.idx[i]],b=rep[m.idx[i+1]],c=rep[m.idx[i+2]];if(a!==b&&b!==c&&a!==c)tri.push([a,b,c]);}
 const Q=new Float64Array(n*10),W=new Float64Array(n),inc=new Map(),add=(v,a,b,c,d,w)=>{const o=v*10;Q[o]+=w*a*a;Q[o+1]+=w*a*b;Q[o+2]+=w*a*c;Q[o+3]+=w*a*d;Q[o+4]+=w*b*b;Q[o+5]+=w*b*c;Q[o+6]+=w*b*d;Q[o+7]+=w*c*c;Q[o+8]+=w*c*d;Q[o+9]+=w*d*d;W[v]+=w;};
 const P=i=>[pos[i*3],pos[i*3+1],pos[i*3+2]],sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]],cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],len=a=>Math.hypot(a[0],a[1],a[2]);
 const alive=new Uint8Array(tri.length).fill(1),edges=new Map(),ek=(a,b)=>a<b?a*n+b:b*n+a;
 const link=(v,t)=>{let s=inc.get(v);if(!s)inc.set(v,s=new Set());s.add(t);};
 tri.forEach(([a,b,c],t)=>{link(a,t);link(b,t);link(c,t);const N=cross(sub(P(b),P(a)),sub(P(c),P(a))),l=len(N);if(l>1e-14){const [x,y,z]=N.map(q=>q/l),p=P(a),d=-(x*p[0]+y*p[1]+z*p[2]);for(const v of [a,b,c])add(v,x,y,z,d,l);}
  for(const [u,v] of [[a,b],[b,c],[c,a]]){const k=ek(u,v);const e=edges.get(k);if(e)e.n++;else edges.set(k,{u,v,n:1,t});}});
 const border=new Uint8Array(n);
 for(const e of edges.values())if(e.n===1){border[e.u]=border[e.v]=1;const [a,b,c]=tri[e.t],N=cross(sub(P(b),P(a)),sub(P(c),P(a))),E=sub(P(e.v),P(e.u)),M=cross(E,N),l=len(M);if(l>1e-14){const [x,y,z]=M.map(q=>q/l),p=P(e.u),d=-(x*p[0]+y*p[1]+z*p[2]);const w=2*len(N);add(e.u,x,y,z,d,w);add(e.v,x,y,z,d,w);}}
 const err=(u,v)=>{const p=P(v),[x,y,z]=p;const q=k=>Q[u*10+k]+Q[v*10+k];return (q(0)*x*x+2*q(1)*x*y+2*q(2)*x*z+2*q(3)*x+q(4)*y*y+2*q(5)*y*z+2*q(6)*y+q(7)*z*z+2*q(8)*z+q(9))/((W[u]+W[v])||1);};
 // Collapse u onto v.
 const ver=new Uint32Array(n),dead=new Uint8Array(n),heap=[],up=i=>{const x=heap[i];while(i){const p=(i-1)>>1;if(heap[p].e<=x.e)break;heap[i]=heap[p];i=p;}heap[i]=x;},pop=()=>{const r=heap[0],x=heap.pop();if(heap.length){let i=0;for(;;){let c=2*i+1;if(c>=heap.length)break;if(c+1<heap.length&&heap[c+1].e<heap[c].e)c++;if(heap[c].e>=x.e)break;heap[i]=heap[c];i=c;}heap[i]=x;}return r;};
 const shared=(u,v)=>{let k=0;for(const t of inc.get(u))if(tri[t].includes(v))k++;return k;};
 const lim=tol*tol*LOOSE**2;
 const offer=(u,v)=>{for(const [a,b] of [[u,v],[v,u]]){if(crease[a]||border[a]&&!(border[b]&&shared(a,b)===1))continue;
   const l=len(sub(P(a),P(b)));if(l>maxEdge)continue;
   // Turning normals cost too: round things stay round.
   const bend=1-(nor[a*3]*nor[b*3]+nor[a*3+1]*nor[b*3+1]+nor[a*3+2]*nor[b*3+2]),e=Math.max(0,err(a,b))+bend*lim*BEND;if(e<lim){heap.push({e,a,b,va:ver[a],vb:ver[b]});up(heap.length-1);}}};
 for(const e of edges.values())offer(e.u,e.v);
 while(heap.length){const {a,b,va,vb}=pop();if(dead[a]||dead[b]||ver[a]!==va||ver[b]!==vb)continue;
  const ta=[...inc.get(a)];
  // No triangle may flip, and none may grow an edge past the limit.
  let ok=true;for(const t of ta){const T=tri[t];if(T.includes(b))continue;const before=cross(sub(P(T[1]),P(T[0])),sub(P(T[2]),P(T[0]))),R=T.map(x=>x===a?b:x),after=cross(sub(P(R[1]),P(R[0])),sub(P(R[2]),P(R[0]))),la=len(before),lb=len(after);
   if(lb<1e-12||(before[0]*after[0]+before[1]*after[1]+before[2]*after[2])<.5*la*lb){ok=false;break;}
   for(const x of R)if(x!==b&&len(sub(P(x),P(b)))>maxEdge){ok=false;break;}if(!ok)break;}
  // Neighbours in common must be only those of the shared triangles (else the surface folds onto itself).
  if(ok){const nb=v=>{const s=new Set();for(const t of inc.get(v))for(const x of tri[t])if(x!==v)s.add(x);return s;},A=nb(a),B=nb(b);let k=0;for(const x of A)if(B.has(x))k++;if(k!==shared(a,b))ok=false;}
  if(!ok)continue;
  for(const t of ta){const T=tri[t];if(T.includes(b)){alive[t]=0;for(const x of T)inc.get(x)?.delete(t);}else{tri[t]=T.map(x=>x===a?b:x);inc.get(b).add(t);}}
  dead[a]=1;inc.delete(a);for(let k=0;k<10;k++)Q[b*10+k]+=Q[a*10+k];W[b]+=W[a];ver[b]++;
  const seen=new Set();for(const t of inc.get(b))for(const x of tri[t])if(x!==b&&!seen.has(x)){seen.add(x);offer(b,x);}}
 // Only the vertices in use, in the order they are used; each triangle next to the one before (it packs smaller).
 const order=new Map(),idx=[],left=new Set();tri.forEach((T,t)=>{if(alive[t])left.add(t);});let recent=[];
 while(left.size){let best=-1,score=-1;for(let r=recent.length-1;r>=0&&score<2;r--)for(const t of inc.get(recent[r]))if(left.has(t)){let k=0;for(const v of tri[t])if(order.has(v))k++;if(k>score){score=k;best=t;}}
  if(best<0)best=left.values().next().value;left.delete(best);const T=tri[best],j=T.findIndex(v=>!order.has(v)),R=j<0?T:[T[(j+1)%3],T[(j+2)%3],T[j]];
  for(const v of R){if(!order.has(v))order.set(v,order.size);idx.push(order.get(v));}recent=recent.filter(v=>!R.includes(v)).slice(-10).concat(R);}
 const list=[...order.keys()],take=(A,z)=>{const o=new A.constructor(list.length*z);list.forEach((v,i)=>{for(let j=0;j<z;j++)o[i*z+j]=A[v*z+j];});return o;};
 return {pos:take(pos,3),nor:take(nor,3),si:take(si,4),sw:take(sw,4),idx};
}

// ---------- packing: whole numbers, differences and split bytes, which compress well on the way ----------
const zz=x=>(x<<1)^(x>>31);
function pack16(list,out,step){const a=new Uint8Array(list.length),b=new Uint8Array(list.length);let k=0;const n=list.length/step;for(let c=0;c<step;c++){let last=0;for(let i=0;i<n;i++){const v=list[i*step+c],d=zz((v-last)<<16>>16)&65535;last=v;a[k]=d&255;b[k++]=d>>8;}}out.push(a,b);}
function pack8(list,out,step){const a=new Uint8Array(list.length);let k=0;const n=list.length/step;for(let c=0;c<step;c++){let last=0;for(let i=0;i<n;i++){const v=list[i*step+c]&255;a[k++]=(v-last)&255;last=v;}}out.push(a);}

// Names without the color they come in: the color can be changed.
const LABEL={hombre:{blanca:'Remera',camisa:'Camisa',celeste:'Camiseta',shortnegro:'Short',zapatos:'Zapatos',blancos:'Championes'},mujer:{futbol:'Camiseta entallada',zapatos:'Zapatos',blancos:'Championes',argollas:'Argollas',esclavas:'Pulseras finas'}};
const catalog={};let report=[];
for(const quien of ['hombre','mujer']){
 const J=JSON.parse(fs.readFileSync(path.join(src,quien+'.json'),'utf8')),raw=fs.readFileSync(path.join(src,quien+'.raw')),ab=raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.length);
 const targets=new Set();for(const p of J.parts)for(const t of p.d.tapa||[])targets.add(t);
 const skinBase=quien==='hombre'?'#d9a26c':'#e0aa7c',groups=new Map(),first={};
 for(const p of J.parts){const d=p.d,it=J.items[p.slot][p.item],f=(first[p.slot+'/'+p.item]??=d);
  const main=!d.fijo&&d.color===it.color&&p.slot!=='cuerpo'?1:0,skin=d.color===skinBase&&!main?1:0,bone=d.bone||'torso';
  const rule={b:J.bones.findIndex(x=>x.n===bone),...(main&&{m:1}),...(skin&&{s:1}),...(d.cuello&&{cu:1}),...(d.volado&&{vo:1}),...(d.bulto!=null&&{bu:d.bulto}),...(d.bajo_ropa&&{br:1}),...(d.ancha&&{an:1}),...(d.cuelga&&{co:1}),...(d.tapa?.length&&{ta:d.tapa}),...(targets.has(p.name)&&{n:p.name})};
  const key=[p.slot,p.item,d.color,JSON.stringify(rule)].join('|');if(!groups.has(key))groups.set(key,{slot:p.slot,item:p.item,c:d.color,rule,list:[]});groups.get(key).list.push(p);}
 const out=[];let size=0,tb=0,ta=0;const parts=[],items={};
 for(const slot in J.items){items[slot]={};for(const [item,it] of Object.entries(J.items[slot])){const d=first[slot+'/'+item];
  items[slot][item]={l:it.label,c:it.color,o:d.orden??999,...(d.oculto&&{h:1}),...(d.con_sombrero&&{cs:d.con_sombrero}),...(d.pelo_completo&&{pc:1}),...(d.voluminoso&&{vl:1}),...(d.cerrado&&{ce:1}),...(d.semi&&{se:1})};}}
 for(const g of groups.values()){let n=0;const m={pos:[],nor:[],si:[],sw:[],idx:[]};
  for(const p of g.list){const F=(o,k)=>new Float32Array(ab,o,k);m.pos.push(F(p.pos,p.c*3));m.nor.push(F(p.nor,p.c*3));m.si.push(new Uint8Array(ab,p.si,p.c*4));m.sw.push(F(p.sw,p.c*4));m.idx.push(new Uint32Array(ab,p.idx,p.t).map(x=>x+n));n+=p.c;}
  const cat=(l,A)=>{const o=new A(l.reduce((a,b)=>a+b.length,0));let q=0;for(const x of l){o.set(x,q);q+=x.length;}return o;};
  const M={pos:cat(m.pos,Float32Array),nor:cat(m.nor,Float32Array),si:cat(m.si,Uint8Array),sw:cat(m.sw,Float32Array),idx:cat(m.idx,Uint32Array)};
  const rigid=M.sw.every((w,i)=>i%4?w===0:w===1)&&M.si.every((b,i)=>i%4||b===M.si[0]);
  const s=simplify(M,TOL[g.slot]||TOL_SMALL,rigid?MAX_EDGE:MAX_EDGE_SOFT),v=s.pos.length/3;tb+=M.idx.length/3;ta+=s.idx.length/3;if(!v)continue;if(v>65535)throw Error('too big '+g.item);
  const bytes=[];pack16(Array.from(s.pos,x=>Math.round(x*1e4)),bytes,3);pack8(Array.from(s.nor,x=>Math.round(x*127)),bytes,3);
  if(!rigid){pack8(s.si,bytes,4);const w=Array.from(s.sw,x=>Math.round(x*255));pack8(w,bytes,4);}
  // Triangles: how far back from the newest vertex so far (0 = a new one).
  let top=0;const back=Array.from(s.idx,i=>{const d=top-i;if(i===top)top++;return d;});bytes.push(Uint8Array.from(back,x=>x&255),Uint8Array.from(back,x=>x>>8));
  const at=size;for(const b of bytes){out.push(b);size+=b.length;}
  parts.push({k:g.slot+'/'+g.item,c:g.c,...g.rule,v,t:s.idx.length,at,...(rigid?{r:M.si[0]}:{})});}
 const head={bones:J.bones,items,parts};
 let json=Buffer.from(JSON.stringify(head));json=Buffer.concat([json,Buffer.alloc((4-json.length%4)%4,32)]);const bin=Buffer.concat([...out,Buffer.alloc((4-size%4)%4)]);
 const h=Buffer.alloc(20);h.writeUInt32LE(0x46546C67,0);h.writeUInt32LE(2,4);h.writeUInt32LE(28+json.length+bin.length,8);h.writeUInt32LE(json.length,12);h.writeUInt32LE(0x4E4F534A,16);const h2=Buffer.alloc(8);h2.writeUInt32LE(bin.length,0);h2.writeUInt32LE(0x004E4942,4);
 const file=Buffer.concat([h,json,h2,bin]);fs.writeFileSync(path.join(root,'bar3d/munecos',quien+'.glb'),file);
 catalog[quien]=items;report.push(quien+': '+tb+' → '+ta+' triángulos; '+file.length+' bytes, comprimido '+zlib.brotliCompressSync(file,{params:{[zlib.constants.BROTLI_PARAM_QUALITY]:9}}).length+', partes '+parts.length);
}
// The names the editor shows and the server accepts.
const lists={};for(const q in catalog){lists[q]={};for(const slot in catalog[q]){if(slot==='cuerpo')continue;lists[q][slot]=Object.entries(catalog[q][slot]).filter(([,i])=>!i.h).sort((a,b)=>a[1].o-b[1].o).map(([k,i])=>[k,LABEL[q][k]||i.l,i.c]);}}
fs.writeFileSync(path.join(root,'bar3d/munecos-catalogo.js'),'// Built by scripts/build-munecos.cjs: every garment and accessory of the people, [name, label, its own color], by slot.\nexport const CATALOGO='+JSON.stringify(lists).replace(/\],\["/g,'],\n ["')+';\n');
console.log(report.join('\n'));
