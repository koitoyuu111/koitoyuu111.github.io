// node tools/lab-pack.mjs [Sculta executable] [unit]
// Coordinates in the assembled frame. Moving joints use a local pivot.
import {execFileSync} from 'node:child_process'
import {mkdtempSync,readFileSync,writeFileSync,mkdirSync,rmSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {Matrix4,Matrix3,Vector3,Quaternion} from 'three'
import assert from 'node:assert/strict'
const bin=process.argv[2]??(process.platform==='win32'?'C:/sculta/sculta.exe':'sculta')
const out=fileURLToPath(new URL('../public/lab/',import.meta.url))
mkdirSync(out,{recursive:true})
let parts=[]
const steel='a4b5c6',light='e5e6df',ink='242d37',dark='101823',blue='73d3ff',amber='f8ab45',gold='dcaa62',copper='ce6538',green='245456'
const part=(group,color,shape)=>parts.push({group,color,shape})
const box=(g,c,x,y,z,w,h,d,r=0,s='')=>part(g,c,`box(${w},${h},${d},at=(${x},${y},${z}))`+(r?` | bevel(vertical,${Math.min(r,w*.48,h*.48,d*.48)},segs=3)`:'')+s)
const cyl=(g,c,x,y,z,r,h,axis='z',n=32,s='')=>part(g,c,`cyl(${r},${h},axis=${axis},segs=${n},at=(${x},${y},${z}))`+s)
const ring=(g,c,x,y,z,r,i,h,rot='0,0,0',s='')=>part(g,c,`pipe(${r},${i},${h},segs=64) | rot(${rot}) | move(${x},${y},${z})`+s)
const row=(n,...v)=>' | array('+n+',('+v+'))'
const polar=n=>' | radial('+n+')'
function bake(unit){
 const list=parts;parts=[]
 if(process.argv[3]&&process.argv[3]!==unit)return
 const temp=mkdtempSync(join(tmpdir(),'rhine-lab-'))
 let bytes
 try{
  writeFileSync(join(temp,'build.sculta'),list.map(({shape},i)=>'piece_'+i+' = '+shape).join('\n'))
  const report=execFileSync(bin,['eval','--strict','--scene','--out','asset.glb','build.sculta'],{cwd:temp,encoding:'utf8'})
  assert.doesNotMatch(report,/WARN:/)
  bytes=readFileSync(join(temp,'asset.glb'))
 }finally{rmSync(temp,{recursive:true,force:true})}
 const end=20+bytes.readUInt32LE(12)
 const doc=JSON.parse(bytes.subarray(20,end))
 function read(id){
  const a=doc.accessors[id],v=doc.bufferViews[a.bufferView]
  const Type={5123:Uint16Array,5125:Uint32Array,5126:Float32Array}[a.componentType]
  assert.ok(Type&&!v.byteStride)
  return new Type(bytes.buffer,bytes.byteOffset+end+8+(v.byteOffset??0)+(a.byteOffset??0),a.count*(a.type==='VEC3'?3:1))
 }
 const batches=new Map()
 assert.equal(doc.nodes.length,list.length)
 for(const node of doc.nodes){
  const mesh=doc.meshes[node.mesh]
  const matrix=new Matrix4().compose(new Vector3(...(node.translation??[])),new Quaternion(...(node.rotation??[])),new Vector3(...(node.scale??[1,1,1])))
  const normal=new Matrix3().getNormalMatrix(matrix)
  const {group,color}=list[Number(node.name.split('_')[1])]
  if(!batches.has(group))batches.set(group,{v:[],ix:[]})
  const {v,ix}=batches.get(group)
  for(const {attributes,indices} of mesh.primitives){
   const p=read(attributes.POSITION),n=read(attributes.NORMAL),base=v.length
   for(let i=0;i<p.length;i+=3){
    const b=Buffer.alloc(12)
    const pt=new Vector3().fromArray(p,i).applyMatrix4(matrix).toArray()
    const dir=new Vector3().fromArray(n,i).applyNormalMatrix(normal).toArray()
    for(const [j,k] of [0,2,1].entries()){
     const sign=j===1?-1:1
     b.writeInt16LE(Math.round(sign*pt[k]*10),2*j)
     b.writeInt8(Math.round(sign*dir[k]*127),6+j)
    }
    b.write(color,9,3,'hex');v.push(b)
   }
   for(const i of read(indices))ix.push(i+base)
  }
 }
 const chunks=[]
 let triangles=0
 for(const [group,{v,ix}] of batches){
  assert.ok(v.length<65536&&group.length<24)
  const head=Buffer.alloc(32)
  head.write(group);head.writeUInt32LE(v.length,24);head.writeUInt32LE(ix.length,28)
  chunks.push(head,Buffer.concat(v),Buffer.from(Uint16Array.from(ix).buffer))
  triangles+=ix.length/3
 }
 const data=Buffer.concat(chunks)
 writeFileSync(join(out,unit+'.bin'),data)
 console.log(unit,batches.size,triangles,data.length)
}

// Shuttle runs parallel to Z. Extend the two guide rods from the bottom.
box('rail',ink,0,0,0,88,48,5400)
for(const x of [-47,47])cyl('rail',steel,x,-13,0,10,5400,'z',8)
box('rail',steel,0,26,0,78,5,5400)
box('rail',dark,0,31,0,18,6,5400)
box('rail',amber,29,30,-2500,15,4,8,0,row(26,0,0,200))
for(const z of [-2630,2630]){
 cyl('rail',steel,0,6,z,53,96,'x',12)
 cyl('rail',dark,52,6,z,33,16,'x',12)
 cyl('rail',amber,61,6,z,12,5,'x',6)
 box('rail',ink,0,443,z,72,815,86)
 box('rail',steel,38,443,z,6,815,60)
 box('rail',ink,42,443,z,5,815,16)
 box('rail',steel,0,78,z,95,84,108,7)
 box('rail',amber,49,87,z,4,10,89)
}
box('car',ink,0,0,0,166,92,158,9)
box('car',light,0,44,0,180,23,172,10)
box('car',steel,87,-7,0,16,68,146)
box('car',dark,96,5,0,6,29,118)
box('car',amber,100,5,-29,4,13,42)
box('car',dark,56,57,-54,15,4,7,0,row(7,0,0,18))
box('car',dark,0,-59,0,115,32,120)
box('cable',ink,0,0,0,22,24,1000)
box('cable',steel,0,12,-480,24,3,6,0,row(17,0,0,60))
for(const z of [-33,33])cyl('rod',steel,0,-500,z,12,1000,'y',8)
box('head',steel,0,0,0,104,47,164,7)
box('head',dark,0,21,0,93,13,112,5)
box('head',light,0,31,0,57,5,17)
box('head',amber,53,-9,0,12,3,116)
for(const x of [-35,35])cyl('head',ink,x,25,-67,8,4,'y',6,row(2,0,0,134))
box('head',ink,52,0,0,10,40,136)
cyl('head',blue,60,0,0,13,9,'x',12)
for(const sign of [-1,1]){
 const g=sign<0?'jawA':'jawB'
 box(g,light,0,-28,0,95,85,18,5)
 box(g,ink,0,-24,sign*10,58,41,3)
 box(g,steel,0,-24,sign*12,37,24,3)
 box(g,amber,0,-24,sign*15,24,9,3)
 box(g,ink,0,-64,-sign*11,87,24,9)
 box(g,amber,49,-33,0,5,26,17)
}
bake('shuttle')

// 24-slot / 28-pole external rotor, laminated steel and wound teeth.
ring('core',steel,0,0,0,185,100,135)
ring('core',dark,0,0,0,103,58,167)
for(const z of [-76,76])ring('core',steel,0,0,z,92,43,20)
ring('core',ink,0,0,68,171,168,4)
ring('core',dark,0,0,88,84,60,8)
ring('core',steel,0,0,92,65,52,6)
ring('core',gold,0,0,95,56,54,2)
cyl('core',dark,135,0,69,19,6,'z',24,polar(8))
cyl('core',steel,135,0,74,15,7,'z',24,polar(8))
cyl('core',ink,135,0,78,9,3,'z',6,polar(8))
box('core',dark,131,0,69,40,17,4,1,' | rot(0,0,22.5)'+polar(8))
box('core',ink,245,0,0,150,30,127,0,polar(24))
box('core',steel,320,0,0,22,77,132,4,polar(24))
for(let j=0;j<7;j++)box('winding',j%2?copper:'ed9350',200+j*16,0,0,15,48+j*3,167,6,polar(24))
for(const j of [-1,1])box('rotor',j<0?steel:light,351,0,0,27,73,141,3,(j<0?'':' | rot(0,0,12.857143)')+polar(14))
ring('rotor',ink,0,0,0,389,366,158)
ring('rotor',steel,0,0,82,390,365,7)
ring('rotor',amber,0,0,87,387,384,4)
ring('rotor',ink,0,0,-92,389,311,26)
box('rotor',ink,199,0,-91,265,44,24,8,polar(7))
cyl('rotor',steel,0,0,-100,86,25)
cyl('rotor',steel,0,0,17,42,351)
ring('rotor',dark,0,0,179,43,39,6)
box('rotor',dark,0,41,146,16,5,63)
cyl('rotor',ink,0,0,195,19,9,'z',6)
cyl('rotor',light,349,0,-108,12,11,'z',6,polar(14))
ring('encoder',green,0,0,-160,146,33,12)
box('encoder',dark,99,0,-174,38,29,16,1,polar(8))
ring('encoder',gold,0,0,-168,59,47,5)
bake('motor')

box('board',green,0,0,0,873,572,21,27)
for(const i of [-1,1])for(const j of [-1,1]){
 ring('board',gold,i*394,j*241,14,26,13,8)
 cyl('board',ink,i*394,j*241,13,13,7)
}
box('board','79a290',-222,0,12,364,382,3,8)
box('board',green,-222,0,14,357,375,3,8)
box('logic',dark,-186,0,37,180,180,37,9)
cyl('logic',light,-251,65,57,6,4)
for(const j of [-1,1]){
 box('logic',steel,-186+j*101,-75,24,29,6,12,0,row(16,0,10,0))
 box('logic',steel,-261,j*101,24,6,29,12,0,row(16,10,0,0))
 box('board','478885',-249,j*142,16,3,65,2,0,row(11,12,0,0))
 box('board',gold,-250,j*178,18,7,7,3,0,row(11,12,0,0))
}
for(let i=-1;i<=1;i++){
 const y=i*156
 box('power',gold,179,y,14,323,108,6,9)
 box('power',dark,99,y,40,87,91,40,4,row(2,114,0,0))
 box('power',steel,72,y-52,27,10,27,15,0,row(4,18,0,0)+row(2,114,0,0))
 cyl('ports',gold,344,y,29,43,35)
 cyl('ports',ink,344,y,49,27,8,'z',6)
}
box('ports',light,-374,0,43,92,130,63,11)
box('ports',dark,-386,0,77,72,101,8)
box('ports',gold,-388,-32,82,43,6,5,0,row(5,0,16,0))
box('logic',gold,-297,-232,16,13,25,10,0,row(20,21,0,0))
box('logic',dark,25,-246,24,52,32,21,4,row(6,54,0,0))
for(const j of [-1,1]){
 box('board',light,-184,j*124,17,256,3,2)
 box('board',light,-186+124*j,0,17,3,251,2)
 box('board',gold,-41,j*180,14,8,8,4,0,row(5,0,j*15,0))
 box('logic',steel,-320,j*36,25,24,12,11,0,row(4,0,j*18,0))
 box('logic',dark,-320,j*36,32,15,12,5,0,row(4,0,j*18,0))
 box('board','367371',-266,j*211,13,3,27,3,0,row(14,15,0,0))
}
for(const y of [-156,0,156]){
 box('power',steel,72,y+52,27,10,27,15,0,row(4,18,0,0)+row(2,114,0,0))
 box('power','696e76',79,y+20,61,40,4,2,0,row(2,114,0,0))
 box('power','696e76',72,y+10,61,26,3,2,0,row(2,114,0,0))
 cyl('ports',steel,344,y,55,22,9,'z',6)
 cyl('ports',dark,344,y,61,13,5,'z',6)
 box('board',light,282,y,14,4,112,3)
}
box('logic','98a5ad',-187,27,57,96,6,2)
box('logic','98a5ad',-199,12,57,72,4,2,0,row(3,0,-10,0))
box('logic','98a5ad',-231,-38,57,6,24,2,0,row(9,9,0,0))
box('logic',blue,-350,158,30,28,12,21)
box('probe',amber,0,0,85,25,25,108,4)
cyl('probe',steel,0,0,16,4,32)
bake('pcb')


// Optical deck. +Y is the spindle axis, +Z is the tray opening.
box('frame',ink,0,-90,0,960,100,810,44)
box('frame',steel,0,-132,0,951,6,810,34)
box('frame',dark,0,-37,0,833,12,791,25)
for(const i of [-1,1]){
 box('frame',light,i*444,10,0,72,136,805,17)
 cyl('frame',steel,i*400,12,0,13,775)
 box('frame',ink,i*443,80,-342,33,4,6,0,row(34,0,0,20))
 cyl('frame',dark,i*443,81,355,13,6,'y',6)
 box('frame',ink,i*405,-151,285,98,22,96,15,row(2,0,0,-570))
}
box('frame',amber,-345,-88,408,119,9,9)
box('frame',steel,288,-95,407,187,5,8)
box('tray',ink,0,-11,0,790,37,760,18)
box('tray',light,0,-3,395,802,76,25,7)
box('tray',dark,0,0,411,295,9,9)
ring('tray',steel,0,10,0,371,360,10,'90,0,0')
ring('disc',steel,0,36,0,347,60,9,'90,0,0')
ring('disc',light,0,42,0,333,91,4,'90,0,0')
ring('disc',ink,0,46,0,226,218,4,'90,0,0')
box('disc',ink,273,46,0,48,3,6,0,' | rot(90,0,0)'+polar(60)+' | rot(-90,0,0)')
box('disc',amber,151,47,0,83,5,34)
cyl('tray',ink,0,39,0,59,61,'y')
cyl('tray',steel,0,70,0,35,8,'y')
box('glass',blue,0,86,0,810,11,733,16)
box('glass',light,0,93,-348,784,3,6)
ring('disc',gold,0,45,0,341,337,3,'90,0,0')
ring('disc',dark,0,46,0,125,121,3,'90,0,0')
box('pickup',ink,0,120,0,88,45,105,13)
ring('pickup',steel,0,145,0,34,25,8,'90,0,0')
cyl('pickup',blue,0,148,0,24,16,'y')
cyl('pickup',blue,0,73,0,3,50,'y',8)
for(const z of [-38,38])cyl('frame',steel,232,128,z,6,407,'x')
bake('reader')

// Differential chassis shared by the tracker and the balancing rig.
function chassis(){
 box('base',ink,0,0,0,547,126,454,32)
 box('base',steel,0,67,0,559,11,469,22)
 box('base',green,0,82,0,420,21,300,25)
 box('base',dark,0,101,-40,126,26,116,13)
 box('base',gold,-152,102,114,12,16,19,0,row(16,20,0,0))
 for(const i of [-1,1]){
 cyl('base',steel,236*i,79,-202,12,16,'y',6,row(2,0,0,404))
 box('base',steel,-45,99,-40+i*68,5,11,24,0,row(10,10,0,0))
 box('base',light,i*165,100,75,42,21,23,3)
 box('base',dark,i*165,99,-17,47,22,15,0,row(3,0,0,-24))
}
box('base',amber,0,13,229,241,15,8)
 for(const i of [-1,1]){
  const g=i>0?'right':'left'
  cyl('base',steel,264*i,0,0,87,95,'x')
  cyl(g,ink,0,0,0,149,82,'x',48)
  cyl(g,steel,i*43,0,0,109,12,'x')
  cyl(g,dark,i*53,0,0,90,17,'x')
  cyl(g,amber,i*64,0,0,39,8,'x')
  box(g,dark,146,0,0,14,12,86,0,polar(34)+' | rot(0,90,0)')
  cyl(g,light,66,0,i*65,9,7,'z',6,polar(6)+' | rot(0,90,0)')
 }
}
chassis()
box('sensor',dark,0,-75,278,74,82,212)
box('sensor',green,0,-105,356,435,24,85,12)
box('sensor',blue,-180,-95,392,16,13,21,0,row(9,45,0,0))
box('base',light,-165,132,-33,53,66,170,8,row(2,330,0,0))
bake('rover')
chassis()
box('base',light,0,191,-64,135,171,81,13)
cyl('base',ink,0,263,-29,79,122)
cyl('tube',steel,0,0,0,57,90)
box('tube',ink,0,0,58,271,21,22)
ring('glass',blue,0,53,56,48,44,980,'0,90,0')
for(const i of [-1,1]){
 cyl('tube',light,i*493,53,56,52,24,'x')
 ring('tube',steel,i*126,53,56,56,48,24,'0,90,0')
}
part('ball',light,'sphere(40)')
bake('balance')

function pedestal(){
 cyl('base',ink,0,-275,0,285,63,'y',64)
 cyl('base',steel,0,-238,0,276,11,'y',64)
 ring('base',amber,0,-230,0,201,194,6,'90,0,0')
 cyl('yaw',dark,0,-204,0,182,52,'y',64)
 cyl('yaw',light,0,-176,0,170,7,'y',64)
}
pedestal()
for(const i of [-1,1]){
 box('yaw',light,i*174,-57,0,43,256,121,19)
 cyl('yaw',ink,i*186,58,0,79,74,'x')
 cyl('yaw',amber,i*227,58,0,32,12,'x')
}
box('camera',ink,0,0,0,281,220,204,25)
box('camera',steel,0,0,102,260,192,9,15)
cyl('camera',dark,0,0,148,89,85)
ring('camera',steel,0,0,191,89,72,13)
cyl('camera','265887',0,0,192,70,6)
ring('camera',ink,0,0,196,68,50,9)
ring('camera',steel,0,0,201,60,58,4)
ring('camera','173353',0,0,198,44,35,4)
cyl('camera',blue,-17,16,197,16,5)
box('camera',green,0,0,-112,246,190,13,12)
box('camera',dark,0,0,-128,94,111,22)
box('camera',amber,-92,72,-124,14,22,8,0,row(9,23,0,0))
bake('gimbal')
pedestal()
box('yaw',steel,0,-120,0,145,115,140,17)
for(const [g,h] of [['arm',318],['wrist',257]]){
 box(g,light,0,h/2,0,102,h,93,23)
 box(g,ink,0,h/2,47,46,h-62,9,6)
 box(g,steel,0,h/2,53,9,h-74,5)
 cyl(g,ink,0,0,0,74,146)
 cyl(g,steel,0,0,76,54,12)
 cyl(g,amber,0,0,84,26,8)
}
cyl('hand',ink,0,0,0,53,116)
box('hand',steel,0,53,0,144,34,74,4)
for(const i of [-1,1]){
 const g=i<0?'jawA':'jawB'
 box(g,ink,0,105,0,22,93,56,6)
 box(g,amber,-i*14,137,0,12,33,54)
}
bake('arm')
for(const i of [-1,1]){
 box('shell',ink,i*323,-91,0,186,392,133,78)
 box('shell',steel,i*323,-103,0,191,12,134,5)
 cyl('shell',dark,i*229,49,79,90,57)
 const g=i<0?'stickA':'stickB'
 cyl(g,steel,0,0,53,21,106)
 cyl(g,ink,0,0,103,68,39)
 ring(g,steel,0,0,125,51,46,9)
}
box('shell',light,0,19,0,831,344,138,74)
box('board',green,0,0,-78,702,238,14,31)
box('board',dark,-231,0,-97,111,119,31,7,row(3,219,0,0))
box('board',gold,-300,96,-93,17,14,11,0,row(21,30,0,0))
box('shell',dark,-77,147,70,4,28,5,0,row(12,14,0,0))
box('shell',ink,0,53,71,202,137,11,11)
box('shell',blue,-60,56,78,10,36,6,0,row(7,20,0,0))
cyl('keys',amber,-60,-79,85,27,42,'z',24,row(3,60,0,0))
bake('pad')
