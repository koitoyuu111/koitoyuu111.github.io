// Offline conversion of the quantized source from optics-pack.py. The
// moulded covers now come from Sculta, so omit the legacy tag-0 faces.
import {readFileSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const raw=readFileSync(new URL('optics-parts.bin',import.meta.url))
let pos=0
for(const theme of ['paper','glass']){
  const n=raw.readUInt32LE(pos),count=raw.readUInt32LE(pos+4)
  pos+=8
  const vertices=[],remap=[],faces=[]
  for(let i=0;i<n;i++,pos+=10){
    if(raw[pos+9]===0)continue
    remap[i]=vertices.length
    vertices.push(raw.subarray(pos,pos+10))
  }
  for(let i=0;i<count;i+=3,pos+=6){
    const tri=[0,2,4].map(d=>remap[raw.readUInt16LE(pos+d)])
    if(tri.every(id=>id===undefined))continue
    assert.ok(tri.every(Number.isInteger))
    faces.push(...tri)
  }
  const header=Buffer.alloc(8),indices=Buffer.alloc(faces.length*2)
  header.writeUInt32LE(vertices.length)
  header.writeUInt32LE(faces.length,4)
  faces.forEach((id,i)=>indices.writeUInt16LE(id,2*i))
  const data=Buffer.concat([header,...vertices,indices])
  writeFileSync(new URL('optics-parts-'+theme+'.bin',import.meta.url),data)
  console.log(theme,data.length,'bytes')
}
assert.equal(pos,raw.length)
