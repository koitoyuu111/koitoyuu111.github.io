import * as T from 'three'

export type Part={p:number[],n:number[],tag:number[],idx:number[]}

// Mill a clipped rectangle in the XZ plane. The sloping shoulder is a
// separate ring so it reflects at grazing angles even on a subpixel edge.
function shoulder(part:Part,tag:number,x:number,z:number,w:number,d:number,y:number,h:number,b:number){
 const start=part.tag.length
 const ring=(inset:number,level:number)=>{
   const u=w*.5-inset,v=d*.5-inset,c=Math.min(.011,v*.42)
   for(const [dx,dz] of [[-u+c,-v],[-u,-v+c],[-u,v-c],[-u+c,v],[u-c,v],[u,v-c],[u,-v+c],[u-c,-v]]){
     part.p.push(x+dx,level,z+dz)
     part.n.push(0,0,0)
     part.tag.push(tag)
   }
 }
 ring(0,y-h);ring(0,y-b);ring(b,y)
 for(let j=0;j<2;j++)for(let i=0;i<8;i++){
   const a=start+8*j+i,c=start+8*j+(i+1)%8
   part.idx.push(a,c,c+8,a,c+8,a+8)
 }
 for(let i=1;i<7;i++)part.idx.push(start+16,start+16+i,start+17+i)
 // The plateau stays flat right up to the bevel.
 for(let j=0;j<3;j++)for(let i=0;i<8;i++){
   const a=3*(start+8*j+i)
   const dx=[-.38,-.92,-.92,-.38,.38,.92,.92,.38][i]
   const dz=[-.92,-.38,.38,.92,.92,.38,-.38,-.92][i]
   const f=j===2?0:j===1?.77:1
   part.n[a]=dx*f;part.n[a+1]=Math.sqrt(1-f*f);part.n[a+2]=dz*f
 }
}

export function buildCarrier(part:Part,glass:boolean){
 if(!glass)shoulder(part,9,0,0,1.35,.092,.5,.016,.004)
 shoulder(part,12,-.603,0,.094,.067,.504,.014,.004)
 shoulder(part,13,-.603,.001,.052,.016,.506,.005,.002)
 if(glass){
   // The spine is visible through the lid. The hinge wraps around it.
   shoulder(part,12,.637,0,.042,.062,.501,.01,.003)
 }
}

// Two radiused long edges on the clear rail. Keep the reflection UV
// continuous around both radii instead of stretching the top across them.
export function makeRail(){
 const p:number[]=[],uv:number[]=[],idx:number[]=[]
 for(const [y,z] of [[.488,.046],[.496,.046],[.499,.044],[.5,.041],[.5,-.041],[.499,-.044],[.496,-.046],[.488,-.046]]){
   const a=p.length/3
   for(const side of [-1,1]){
     p.push(side*.675,y,z)
     uv.push(.5+side*.5,.5-z/.092)
   }
   if(a)idx.push(a-2,a-1,a,a,a-1,a+1)
 }
 const geo=new T.BufferGeometry()
 geo.setAttribute('position',new T.Float32BufferAttribute(p,3))
 geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
 geo.setIndex(idx)
 geo.computeVertexNormals()
 return geo
}
