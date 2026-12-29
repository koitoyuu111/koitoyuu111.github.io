// Run on Node 24. Read the exact quantized meshes served to the browser.
import {readFileSync} from 'node:fs'
import {inflateRawSync} from 'node:zlib'
import assert from 'node:assert/strict'
import {Vector3,Box3,Triangle} from 'three'
import {assemblyPose,pivotX,pivotZ,latchX,latchY,latchAngle} from '../src/lib/assembly.ts'

function readBatches(name){
 const bytes=inflateRawSync(readFileSync(new URL('../tools/'+name+'.bin',import.meta.url)))
 const batches=[]
 let offset=0
 while(offset<bytes.length){
   const n=bytes.readUInt32LE(offset),count=bytes.readUInt32LE(offset+4)
   offset+=8
   const vertices=[],tags=[],indices=[]
   for(let i=0;i<n;i++){
     const component=j=>{
       const lo=offset+i+2*n*j
       return (bytes[lo]|(bytes.readInt8(lo+n)<<8))/40000
     }
     vertices.push(new Vector3(component(0),component(1),component(2)))
     tags.push(bytes[offset+9*n+i])
   }
   offset+=n*10
   let prev=0
   for(let i=0;i<count;i++,offset+=2){
     prev=(prev+bytes.readUInt16LE(offset))&65535
     assert.ok(prev<n)
     indices.push(prev)
   }
   batches.push({vertices,indices,tags})
 }
 return batches
}
const [clasp,windowMesh,,,joint]=readBatches('shelf')
const [tray,hinges,hub]=readBatches('cartridge')
const fixed=clasp.vertices.filter((_,i)=>clasp.tags[i]<5)
const foot=new Box3().setFromPoints(fixed.filter(v=>v.z<-.034))
const rail=new Box3(new Vector3(-.673,.488,-.0445),new Vector3(.673,.5,.0265))
assert.ok(foot.intersectsBox(rail)&&foot.min.y<.488&&foot.max.y>.5,'Saddle misses rail')
assert.ok(fixed.some(v=>Math.abs(Math.hypot(v.x-latchX,v.y-latchY)-.0032)<.00003),'Missing spring axle')
const shafts=[]
for(const mesh of [hinges,joint]){
 const shaft=mesh.vertices.filter((_,i)=>mesh.tags[i]===16)
 assert.ok(shaft.every(v=>Math.hypot(v.x+.549,v.z-pivotZ)<.00603))
 for(const side of [-1,1]){
   const stations=shaft.map(p=>p.y*side).filter(y=>y>0)
   shafts.push({side,min:Math.min(...stations),max:Math.max(...stations)})
   assert.ok(stations.some(y=>y>.41)&&stations.some(y=>y>.23&&y<.27),'Incomplete hinge pin')
 }
}
const barrel=windowMesh.vertices.filter((v,i)=>windowMesh.tags[i]===3&&v.x<-.544)
assert.ok(barrel.length>20)
const bore=Math.min(...barrel.map(v=>Math.hypot(v.x+.549,v.z-pivotZ)))
assert.ok(bore>.00635&&bore<.00645)
const inner=Math.min(...barrel.map(v=>Math.abs(v.y)))
const bottom=new Box3().setFromPoints(tray.vertices)
assert.ok(bottom.min.z<-.04&&bottom.max.z<=.03575)
assert.ok(new Box3().setFromPoints(hub.vertices).max.z<.045)
const triangle=new Triangle(),box=new Box3()
const {vertices,indices}=windowMesh
const points=vertices.map(()=>new Vector3())
let tested=0
for(const glass of [false,true]){
 const pin=pivotX(glass),scale=glass?1:.934,center=glass?.051:.002
 const source=vertices.map(v=>new Vector3(glass?v.x:v.x-.059*Math.min(1,(.676-v.x)/1.176),v.y,v.z))
 function check(open,spread){
   const pose=assemblyPose(open,spread)
   assert.ok(pose.base<=pose.tray&&pose.tray<=pose.hub&&pose.hub+.043<=pose.record)
   if(pose.record>.04301)assert.ok(pose.unclamp>.999)
   if(pose.swing>.0001)assert.equal(pose.latch,1)
   const spin=pose.hinge+pose.tilt,c=Math.cos(spin),s=Math.sin(spin)
   const x=pin-pin*Math.cos(pose.hinge)-pivotZ*Math.sin(pose.hinge)
   const z=pivotZ+pin*Math.sin(pose.hinge)-pivotZ*Math.cos(pose.hinge)+pose.cover
   for(const {min,max,side} of shafts){
     const tip=side*max-side*pose.pinRetraction
     assert.ok(min-pose.pinRetraction>.11&&side*tip<.431,'Pin beyond its stops')
     if(side*tip>=inner){
       const eccentricity=Math.hypot(x+c*pin+s*pivotZ-pin,z-s*pin+c*pivotZ-pose.base-pivotZ)
       assert.ok(eccentricity+.00603<bore,'Pin intersects moving knuckle at '+spread)
     }
   }
   if(!spread){
     assert.ok(Math.hypot(x+c*pin+s*pivotZ-pin,z-s*pin+c*pivotZ-pivotZ)<1e-8)
   }
   // The open end lifts, while the root remains concentric with the axle.
   const angle=pose.latch*latchAngle
   const tongueY=latchY+.118*Math.sin(angle)-.007*Math.cos(angle)
   assert.ok(tongueY>=.4999&&tongueY<.509)
   // Conservative swept plate test: use the full square enclosing the disc,
   // including the moulded inner ridge. SAT tests all lid triangles.
   const r=.462*scale
   box.min.set(center-r,-r,pose.record-.008*scale)
   box.max.set(center+r,r,pose.record+.0008*scale)
   for(let i=0;i<points.length;i++){
     const v=source[i]
     points[i].set(c*v.x+s*v.z+x,v.y,-s*v.x+c*v.z+z)
   }
   for(let i=0;i<indices.length;i+=3){
     const a=points[indices[i]],b=points[indices[i+1]],d=points[indices[i+2]]
     if(Math.min(a.z,b.z,d.z)>box.max.z||Math.max(a.x,b.x,d.x)<box.min.x)continue
     if(box.intersectsTriangle(triangle.set(a,b,d)))throw Error('Disc penetration at '+[glass,open,spread,i])
   }
   tested++
 }
 for(let i=0;i<=180;i++){
   check(i/180,0)
   check(0,i/180)
   check(0,1-i/180)
 }
}
console.log(tested,'poses OK. Fixed saddle, spring axle, sliding pins, hinge bore, layer order and disc clearance.')
