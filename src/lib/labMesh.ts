import * as T from 'three'

// tools/lab-pack.mjs stores one indexed batch per independent joint.
export async function loadBatches(unit:string,signal?:AbortSignal){
 const response=await fetch('/lab/'+unit+'.bin',{signal})
 if(!response.ok)throw Error('model '+response.status)
 const bytes=await response.arrayBuffer(),view=new DataView(bytes)
 const batches:Record<string,T.BufferGeometry>={}
 let at=0
 while(at<bytes.byteLength){
  const name=new TextDecoder().decode(new Uint8Array(bytes,at,24)).split('\0')[0]
  const count=view.getUint32(at+24,true),indices=view.getUint32(at+28,true)
  at+=32
  if(!/^\w+$/.test(name)||count>65535||at+12*count+indices*2>bytes.byteLength)throw Error('Invalid assembly')
  const positions=new Float32Array(count*3),normals=new Int8Array(count*3),colors=new Uint8Array(count*3)
  for(let i=0;i<count;i++,at+=12){
   for(let j=0;j<3;j++){
    positions[3*i+j]=view.getInt16(at+2*j,true)/10000
    normals[3*i+j]=view.getInt8(at+6+j)
    colors[3*i+j]=view.getUint8(at+9+j)
   }
  }
  const geo=new T.BufferGeometry()
  geo.setIndex(new T.BufferAttribute(new Uint16Array(bytes,at,indices),1))
  at+=indices*2
  geo.setAttribute('position',new T.BufferAttribute(positions,3))
  geo.setAttribute('normal',new T.BufferAttribute(normals,3,true))
  geo.setAttribute('color',new T.BufferAttribute(colors,3,true))
  batches[name]=geo
 }
 return batches
}

// Guide rails, sliding cable, telescopic piston and two jaws share one submission.
export async function shuttle(){
 const parts=await loadBatches('shuttle')
 const positions:number[]=[],normals:number[]=[],colors:number[]=[],ids:number[]=[],indices:number[]=[]
 for(const [id,name] of ['rail','car','cable','rod','head','jawA','jawB'].entries()){
  const geo=parts[name],base=ids.length
  for(const i of geo.index!.array)indices.push(base+i)
  for(const [key,list] of [['position',positions],['normal',normals],['color',colors]] as const){
   const a=geo.getAttribute(key)
   for(let i=0;i<a.count;i++)list.push(a.getX(i),a.getY(i),a.getZ(i))
  }
  for(let i=0;i<geo.getAttribute('position').count;i++)ids.push(id)
 }
 const geo=new T.BufferGeometry().setIndex(indices)
 for(const [key,list] of Object.entries({position:positions,normal:normals,color:colors,joint:ids}))
  geo.setAttribute(key,new T.Float32BufferAttribute(list,key==='joint'?1:3))
 const travel=new T.Vector4()
 const mat=new T.ShaderMaterial({
  uniforms:{travel:{value:travel}},
  vertexShader:`
   attribute float joint;
   attribute vec3 color;
   uniform vec4 travel;
   varying vec3 tint,N;
   void main(){
    vec3 p=position;
    if(joint==2.){
     p.z=(p.z+.5)*(travel.x+2.65)-2.65;
     p.y+=.056+.035*sin((position.z+.5)*3.14159);
    }else if(joint>0.)p.z+=travel.x;
    if(joint==3.)p.y=p.y*(travel.y-.055)-.055;
    if(joint>=4.)p.y-=travel.y;
    if(joint>=5.)p.z+=(joint==5.?-1.:1.)*travel.z;
    tint=color;
    if(color.b>.98||color.r>.94)tint+=vec3(.2,.13,.05)*travel.w;
    N=normalMatrix*normal;
    gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
   }`,
  fragmentShader:`
   varying vec3 tint,N;
   void main(){
    vec3 n=normalize(N);
    float key=dot(n,normalize(vec3(.4,.8,.35)));
    float edge=pow(1.-abs(n.z),3.);
    vec3 rim=vec3(.45,.72,1.)*(.25*edge+.26*pow(max(dot(n,normalize(vec3(-.8,.4,.4))),0.),9.));
    gl_FragColor=vec4(tint*(.65+.45*key)+rim,1.);
   }`
 })
 const mesh=new T.Mesh(geo,mat)
 mesh.frustumCulled=false
 mesh.visible=false
 return {mesh,travel}
}
