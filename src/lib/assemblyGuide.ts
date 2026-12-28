import * as T from 'three'

// All leaders track the same matrices as the five meshes. The numeric
// datum is signed axial travel from the closed pose, in case heights.
export function assemblyGuide(node:HTMLElement){
 const labels=Array.from(node.querySelectorAll('button'))
 const leaders=Array.from(node.querySelectorAll('path'))
 const dots=Array.from(node.querySelectorAll('circle'))
 const axis=node.querySelector('polyline')!
 const shaft=node.querySelector('line')!
 const p=new T.Vector3(),pointer=new T.Vector2(),ray=new T.Raycaster()
 let active=-1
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
   update(focus:T.Group,camera:T.Camera,phone:boolean,hot:number,x:number,y:number,pin:number){
     const w=node.clientWidth,h=node.clientHeight
     if(!w||!h)return
     focus.updateWorldMatrix(true,true)
     camera.updateWorldMatrix(true,false)
     const parts:T.Mesh[]=focus.userData.parts
     if(hot<0&&x>=0&&!phone){
       pointer.set(2*x/w-1,1-2*y/h)
       ray.setFromCamera(pointer,camera)
       const match=ray.intersectObjects(parts,false)[0]
       if(match)hot=parts.indexOf(match.object as T.Mesh)
     }
     mark(hot,focus)
     const project=(obj:T.Object3D,x:number,y:number,z=0)=>{
       p.set(x,y,z).applyMatrix4(obj.matrixWorld).project(camera)
       return [Math.round((p.x+1)*w/2),Math.round((1-p.y)*h/2)]
     }
     const baseline=phone?h-36:Math.round(Math.min(h*.702,h-135))
     const centers=parts.map((part,i)=>{
       const lx=Math.round(w*(phone?.1+i*.2:.073+i*.1))
       const [ax,ay]=project(part,[0,0,0,0,.44][i],[-.32,-.417,-.09,-.32,-.32][i])
       const label=labels[i]
       label.style.transform='translate('+lx+'px,'+baseline+'px) translateX(-50%)'
       const z=part.position.z-(i===3?.043:0)
       const distance=(z>0?'+':'')+z.toFixed(3)+' H'
       if(label.lastElementChild!.textContent!==distance)label.lastElementChild!.textContent=distance
       leaders[i].setAttribute('d','M'+ax+' '+ay+'L'+lx+' '+(baseline-9)+'V'+baseline)
       dots[i].setAttribute('cx',String(ax));dots[i].setAttribute('cy',String(ay))
       return project(part,0,0).join(',')
     })
     axis.setAttribute('points',centers.join(' '))
     for(const side of [1,2]){
       const [x,y]=project(parts[4],pin,side===1?-.47:.47,.025)
       shaft.setAttribute('x'+side,String(x));shaft.setAttribute('y'+side,String(y))
     }
   }
 }
}
