// node tools/cartridge-pack.mjs [path to Sculta 0.4.7]
// Bake the Sculta scene into indexed shelf and close-up batches. No GLB loader at runtime.
import {execFileSync} from 'node:child_process'
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {deflateRawSync} from 'node:zlib'
import assert from 'node:assert/strict'
const here=fileURLToPath(new URL('.',import.meta.url))
const tmp=mkdtempSync(join(tmpdir(),'archive-sculta-'))
const path=join(tmp,'assembly.glb')
let bytes
try{
  const bin=process.argv[2]??(process.platform==='win32'?'C:/sculta/sculta.exe':'sculta')
  const report=execFileSync(bin,['eval','--strict','--scene','--out',path,'cartridge.sculta'],{cwd:here,encoding:'utf8'})
  assert.doesNotMatch(report,/WARN:/)
  bytes=readFileSync(path)
}finally{
  rmSync(tmp,{recursive:true,force:true})
}

const end=20+bytes.readUInt32LE(12)
const doc=JSON.parse(bytes.subarray(20,end))
function accessor(id){
  const a=doc.accessors[id],v=doc.bufferViews[a.bufferView]
  const Type={5123:Uint16Array,5125:Uint32Array,5126:Float32Array}[a.componentType]
  assert.ok(Type&&!v.byteStride)
  return new Type(bytes.buffer,bytes.byteOffset+end+8+(v.byteOffset??0)+(a.byteOffset??0),a.count*(a.type==='VEC3'?3:1))
}
const finish={rim:0,steel:1,gold:2,ice:3,clasp_frame:1,clasp_back:0,clasp_strip:7,clasp_fins:6,clasp_leaf:5,clasp_tongue:5,clasp_stop:1,clasp_foot:0,clasp_axle:2,clasp_rivets:2,clasp_ears:1,
  window_bead:2,window_pads:2,window_knuckle:3,window_arm:3,window_bridge:3,window_face:0,window_inner:1,window_rim:2,hinge_pin:15,hinge_shoes:12,hinge_sleeves:14,
  hinge_rebate:12,hinge_trim:14,hinge_heads:14,hinge_rearband:12,hinge_badge:12,hinge_serial:15,hinge_pedestal:12,hinge_collars:15,hinge_spring:15,hinge_catch:14,
  window_ribs:2,window_seam:2,window_web:2,hinge_stop:15,hinge_plaque:12,hinge_legend:15,
  lite_rim:1,lite_lock:2,lite_boss:1,lite_web:0,lite_pin:14,lite_shoe:12,bank_lip:1,lite_catch:15,guide_slot:1,guide_index:3,guide_base:0,guide_catch:1,guide_rails:1,guide_return:2}
const hub=/^(rim_(bearing|bolts|lock)|steel_(seat|socket|tabs|flex|beads|sockettrim)|gold_(race|collar|ring))$/
const groupOf=name=>hub.test(name)?'hub':/^lite_(boss|lock)$/.test(name)?'core':/^lite_(pin|catch|shoe)$/.test(name)?'joint':/^(clasp|window|hinge|guide|lite|bank)_/.test(name)?name.split('_')[0]:'tray'
function batch(group){
  const vertices=[],indices=[]
  for(const {name,primitives} of doc.meshes){
    if(groupOf(name)!==group)continue
    const tag=finish[group==='tray'||group==='hub'?name.split('_')[0]:name]
    assert.ok(tag!==undefined,name)
    for(const {attributes,indices:id} of primitives){
      const p=accessor(attributes.POSITION),n=accessor(attributes.NORMAL)
      const base=vertices.length
      // glTF Y-up to cassette Z-forward. 1/40 drawing unit per step.
      for(let i=0;i<p.length;i+=3){
        const v=Buffer.alloc(10)
        for(const [j,k] of [0,2,1].entries()){
          const sign=j===1?-1:1
          v.writeInt16LE(Math.round(sign*p[i+k]*40),2*j)
          v.writeInt8(Math.round(sign*n[i+k]*127),6+j)
        }
        v[9]=tag
        vertices.push(v)
      }
      for(const i of accessor(id))indices.push(i+base)
    }
  }
  assert.ok(vertices.length>0&&vertices.length<=65535)
  const header=Buffer.alloc(8),faces=Buffer.alloc(indices.length*2)
  header.writeUInt32LE(vertices.length)
  header.writeUInt32LE(indices.length,4)
  // Consecutive triangles usually reuse the same edge. Store the change
  // in vertex number, then group like bytes (flat normals, radii) together.
  indices.forEach((i,j)=>faces.writeUInt16LE((i-(indices[j-1]??0))&65535,j*2))
  const planes=Buffer.alloc(vertices.length*10)
  vertices.forEach((v,i)=>{
    for(let k=0;k<10;k++)planes[k*vertices.length+i]=v[k]
  })
  console.log(group,vertices.length,'vertices',indices.length/3,'triangles')
  return Buffer.concat([header,planes,faces])
}
for(const [file,...groups] of [['shelf','clasp','window','guide','lite','joint','core','bank'],['cartridge','tray','hinge','hub']]){
  const data=deflateRawSync(Buffer.concat(groups.map(batch)),{level:9})
  writeFileSync(join(here,file+'.bin'),data)
  console.log(file,data.length,'bytes')
}
