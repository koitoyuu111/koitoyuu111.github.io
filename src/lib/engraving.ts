import * as T from 'three'
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js'
import type {Part} from './carrier'

// Spring tabs in the bore stay with the case as the disc spins.
export function discRetainer(body:Part,glass:boolean){
 const x=glass?.051:.002
 function segment(radius:number,h:number,z:number,tag:number,start=0,arc=Math.PI*2){
   const cylinder=new T.CylinderGeometry(radius*.93,radius,h,arc<1?4:48,1,false,start,arc)
     .rotateX(Math.PI/2).translate(x,0,z)
   const base=body.tag.length
   body.p.push(...cylinder.attributes.position.array)
   body.n.push(...cylinder.attributes.normal.array)
   for(let i=0;i<cylinder.attributes.position.count;i++)body.tag.push(tag)
   for(const idx of cylinder.index!.array)body.idx.push(base+idx)
   cylinder.dispose()
 }
 segment(.026,.054,.009,14)
 for(let i=0;i<10;i++)segment(.027,.009,.039,14,i*Math.PI/5,.49)
 segment(.017,.008,.040,8)
}

// The transparent lid is a single convex shell. The hinge and fittings
// remain in the opaque draw so the etchings pass in front of them.
export function glassLid(body:Part){
 const lid=new RoundedBoxGeometry(1.351,1,.093,4,.012)
 lid.setAttribute('layerId',new T.Float32BufferAttribute(new Float32Array(lid.attributes.position.count),1))
 function add(source:T.BufferGeometry,tag:number){
   const geo=source.index?source.toNonIndexed():source
   const offset=body.tag.length
   body.p.push(...geo.attributes.position.array)
   body.n.push(...geo.attributes.normal.array)
   for(let i=0;i<geo.attributes.position.count;i++){
     body.tag.push(tag);body.idx.push(offset+i)
   }
   if(geo!==source)geo.dispose()
   source.dispose()
 }
 for(const x of [-.538,.631])for(const y of [-.453,.453]){
   add(new T.TorusGeometry(.016,.0028,6,32).translate(x,y,.042),14)
 }
 // Split hinge with a slight recess at each end.
 for(const side of [-1,1]){
   add(new T.CylinderGeometry(.011,.011,.145,18).translate(-.559,side*.344,.032),14)
   for(const cap of [-1,1])add(new T.CylinderGeometry(.012,.012,.011,18).translate(-.559,side*.344+cap*.068,.032),15)
 }
 return lid
}

// Printed onto the clear front, so the registration marks and the disc
// separate in parallax. The clear window stays free of ink over the artwork.
export function glassEtching(){
 const c=document.createElement('canvas')
 c.width=1728;c.height=1280
 const g=c.getContext('2d')!
 const stroke=(pts:number[][],alpha=.52,width=2)=>{
   g.beginPath()
   pts.forEach(([x,y],i)=>i?g.lineTo(x,y):g.moveTo(x,y))
   g.lineWidth=width
   g.strokeStyle='rgba(173,214,247,'+alpha+')'
   g.stroke()
 }
 stroke([[164,112],[209,112],[245,76],[533,76],[565,44],[1310,44],[1334,68],[1623,68],[1651,96],[1651,551],[1667,567],[1667,895],[1650,912],[1650,1091],[1521,1220],[245,1220],[200,1175],[160,1175]],.37,2.5)
 stroke([[1400,1209],[1515,1209],[1638,1086],[1638,987]],.69,3)
 stroke([[41,40],[41,1240]],.53,3)
 stroke([[130,39],[130,1241]],.32)
 stroke([[140,409],[140,871]],.68,2)
 for(let i=0;i<43;i++){
   const y=356+i*13
   stroke([[1598,y],[i%7?1612:1629,y]],i%7?.33:.7,i%7?2:3)
 }
 g.fillStyle='rgba(217,234,251,.91)'
 g.font='bold 33px Arial'
 g.fillText('KOITOYUU',210,181)
 g.font='bold 17px monospace'
 g.fillText('OPTICAL ARCHIVE',211,211)
 g.fillStyle='rgba(179,213,248,.68)'
 g.font='bold 19px monospace'
 g.fillText('POLYCARBONATE',1358,1139)
 g.fillText('PC   /   01',1358,1164)
 g.save()
 g.translate(78,340);g.rotate(Math.PI/2)
 g.font='bold 28px monospace';g.fillText('K O I T O Y U U   /   L A B',0,0)
 g.restore()
 for(let i=0;i<45;i++)g.fillRect(234+i*4,1091,1+(i*17%3),46)
 for(const [x,y] of [[278,291],[278,987],[1533,290],[1533,987]]){
   stroke([[x-13,y],[x+13,y]],.7);stroke([[x,y-13],[x,y+13]],.7)
 }
 const map=new T.CanvasTexture(c)
 map.colorSpace=T.SRGBColorSpace
 map.anisotropy=4
 return map
}
