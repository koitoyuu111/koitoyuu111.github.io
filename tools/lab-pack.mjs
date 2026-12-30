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
// Retainers and ball races on both bearing faces
for(const z of [-99,99]){
 ring('bearing',steel,0,0,z,90,81,19)
 ring('bearing',ink,0,0,z,59,43,17)
 part('bearing',light,'sphere(10) | move(70,0,'+z+') | radial(14)')
 ring('bearing',gold,0,0,z+Math.sign(z)*7,73,69,4)
}
for(const z of [-59,-38,-17,4,25,46])ring('core',steel,0,0,z,187,183,7)
box('rotor',steel,387,0,0,6,9,118,0,polar(28))
box('rotor',amber,379,0,89,15,11,6,0,polar(14))
box('rotor',blue,379,0,89,15,11,6,0,' | rot(0,0,12.857143)'+polar(14))
box('winding',ink,302,0,0,8,70,182,2,polar(24))
for(const [i,c] of [amber,blue,light].entries()){
 cyl('leads',c,-53+53*i,-215,-142,11,330,'y')
 cyl('leads',gold,-53+53*i,-401,-142,8,48,'y')
}
box('leads',ink,0,-351,-142,166,48,42,10)
cyl('encoder',ink,0,0,-151,31,38)
bake('motor')
