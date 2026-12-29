import * as T from 'three'

// All leaders track the same matrices as the five meshes. The numeric
// datum is signed axial travel from the closed pose, in case heights.
// A local bounding plane clips each rounded part. Hit cost stays
// independent of the number of triangles in the Sculta mesh.
export function assemblyGuide(node:HTMLElement){
 const labels=Array.from(node.querySelectorAll('button'))
 const leaders=Array.from(node.querySelectorAll('path'))
 const dots=Array.from(node.querySelectorAll('circle'))
 const axis=node.querySelector('polyline')!
 const shaft=node.querySelector('line')!
 const axes=node.querySelector('#local-axes')!
 const directions=Array.from(axes.querySelectorAll('g'))
 const p=new T.Vector3(),pointer=new T.Vector2(),ray=new T.Raycaster()
 const inverse=new T.Matrix4(),local=new T.Ray(),hit=new T.Vector3()
 let active=-2
 function attr(el:Element,key:string,value:string){
   if(el.getAttribute(key)!==value)el.setAttribute(key,value)
 }
 function pick(parts:T.Mesh[],camera:T.Camera,x:number,y:number,w:number,h:number){
   pointer.set(2*x/w-1,1-2*y/h)
   ray.setFromCamera(pointer,camera)
   let best=Infinity,index=-1
   parts.forEach((part,i)=>{
     if(!part.visible)return
     const geo=part.geometry
     if(!geo.boundingBox)geo.computeBoundingBox()
     local.copy(ray.ray).applyMatrix4(inverse.copy(part.matrixWorld).invert())
     if(!local.intersectBox(geo.boundingBox!,hit))return
     const radius=Math.hypot(hit.x,hit.y)
     if((i===1&&(radius>.487||radius<.11))||(i===2&&radius>.149)||(i===3&&radius>.462))return
     const distance=hit.applyMatrix4(part.matrixWorld).distanceToSquared(ray.ray.origin)
     if(distance<best){best=distance;index=i}
   })
   return index
 }
 function mark(i:number,focus:T.Group){
   if(active!==i){
     active=i
     labels.forEach((label,j)=>{
       label.classList.toggle('selected',j===i)
       leaders[j].classList.toggle('selected',j===i)
     })
   }
   focus.userData.highlight(i)
 }
 return {
   pick(focus:T.Group,camera:T.Camera,x:number,y:number){
     return pick(focus.userData.parts,camera,x,y,node.clientWidth,node.clientHeight)
   },
   update(focus:T.Group,camera:T.Camera,phone:boolean,hot:number,x:number,y:number,pin:number,free=false,selected=-1){
     const w=node.clientWidth,h=node.clientHeight
     if(!w||!h)return
     focus.updateWorldMatrix(true,true)
     camera.updateWorldMatrix(true,false)
     const parts:T.Mesh[]=focus.userData.parts
     if(hot<0&&x>=0&&!phone){
       hot=pick(parts,camera,x,y,w,h)
     }
     mark(selected>=0?selected:hot,focus)
     const project=(obj:T.Object3D,x:number,y:number,z=0)=>{
       p.set(x,y,z).applyMatrix4(obj.matrixWorld).project(camera)
       return [Math.round((p.x+1)*w/2),Math.round((1-p.y)*h/2)]
     }
     const baseline=free?h-(phone?163:139):phone?h-36:Math.round(Math.min(h*.702,h-135))
     // When the planes coincide, only show the selected callout.
     const stacked=free&&Math.abs(parts[0].position.z-parts[4].position.z)<.13
     const centers=parts.map((part,i)=>{
       const hide=!part.visible||(stacked&&active!==i)
       leaders[i].toggleAttribute('hidden',hide)
       dots[i].toggleAttribute('hidden',hide)
       const lx=Math.round(w*(phone?.1+i*.2:free?.18+i*.16:.073+i*.1))
       const [ax,ay]=project(part,[0,0,0,0,.44][i],[-.32,-.417,-.09,-.32,-.32][i])
       const label=labels[i]
       const transform='translate('+lx+'px,'+baseline+'px) translateX(-50%)'
       if(label.style.transform!==transform)label.style.transform=transform
       const z=part.position.z-(i===3?.043:0)
       const distance=(z>0?'+':'')+z.toFixed(3)+' H'
       if(label.lastElementChild!.textContent!==distance)label.lastElementChild!.textContent=distance
       attr(leaders[i],'d','M'+ax+' '+ay+'L'+lx+' '+(baseline-9)+'V'+baseline)
       attr(dots[i],'cx',String(ax));attr(dots[i],'cy',String(ay))
       return project(part,0,0).join(',')
     })
     const isolated=parts.some(part=>!part.visible)
     axis.toggleAttribute('hidden',isolated||stacked)
     shaft.toggleAttribute('hidden',(isolated||stacked)&&selected!==4)
     attr(axis,'points',centers.join(' '))
     axes.toggleAttribute('hidden',!free||isolated)
     if(free){
       const origin=selected<0?focus:parts[selected]
       const [cx,cy]=project(origin,0,0)
       directions.forEach((g,i)=>{
         const [x,y]=project(origin,i===0?.2:0,i===1?.2:0,i===2?.2:0)
         const line=g.firstElementChild!,name=g.lastElementChild!
         attr(line,'x1',String(cx));attr(line,'y1',String(cy))
         attr(line,'x2',String(x));attr(line,'y2',String(y))
         attr(name,'x',String(x+4));attr(name,'y',String(y-4))
       })
     }
     for(const side of [1,2]){
       const [x,y]=project(parts[4],pin,side===1?-.47:.47,.025)
       attr(shaft,'x'+side,String(x));attr(shaft,'y'+side,String(y))
     }
   }
 }
}
