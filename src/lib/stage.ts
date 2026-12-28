import * as T from 'three'
import {assemblyPose,pivotX} from './assembly'
import {assemblyGuide} from './assemblyGuide'
import {grade} from './preferences'
import {MotionTrack,RowMotion,glide,liftAt,rackLamp,rackWave} from './rackMotion'
import {createOptics} from './optics'
import {spine,disc} from './art'
import type {RecordInfo} from './library'

const clamp=(x:number)=>Math.min(1,Math.max(0,x))
const smooth=(x:number)=>{const t=clamp(x);return t*t*(3-2*t)}
const lerp=T.MathUtils.lerp
const mobile=matchMedia('(max-width:767px),(orientation:portrait)')
const reduce=matchMedia('(prefers-reduced-motion:reduce)')
const pitch=.391, yaw=.921, spacing=.20
const depth=(glass:boolean)=>glass?1.97:1.14
function slotMatrix(row:number,slot:number,g:boolean,bottom=0){
 return new T.Matrix4().makeScale(1,1,depth(g)).setPosition(row*1.39,bottom,slot*spacing)
}

export function mountStage(host:HTMLElement,all:RecordInfo[]){
 const canvas=document.createElement('canvas')
 const context=canvas.getContext('webgl2',{antialias:true,alpha:true})
 if(!context)throw new Error('WebGL 2 unavailable')
 const renderer=new T.WebGLRenderer({canvas,context,alpha:true,antialias:true})
 renderer.outputColorSpace=T.SRGBColorSpace
 host.replaceChildren(canvas)
 const scene=new T.Scene(),cam=new T.OrthographicCamera(-1,1,1,-1,.05,100)
 cam.position.z=24
 const laneRadius=4,bankSize=42
 const shelfCapacity=(2*laneRadius+1)*bankSize
 const optics=createOptics(shelfCapacity),grid=new T.Group()
 scene.add(grid)
 let pool=all,index=0,offset=0,view='',spin=false,angle=0,dx=0,dy=0,drag=false,zoom=0,high=0
 let theme=+(document.documentElement.dataset.theme==='glass'),wave=-5000,arrival=-5000
 let entered=-5000,frame=0,previous=0,w=0,h=0,asleep=false,first=true
 let spinTimer=0
 let guide:ReturnType<typeof assemblyGuide>|undefined,hot=-1,pointerX=-1,pointerY=-1
 // Play the same mechanical sequence in either direction, including when
 // the button is pressed before the previous motion finishes.
 let lockStart=0,relocking=false,lidOpen=true,expanded=false,unlocking=false
 const door=new MotionTrack(),layers=new MotionTrack(),extraction=new MotionTrack(),transport=new MotionTrack()
 let targetX=0,targetY=0,pan=0,tilt=0,quality=1
 const focusGoal=()=>+(view==='detail'||(mobile.matches&&view==='rack'))
 // The physical slot and the selected post are independent. Hover changes
 // the selection in place, whereas the wheel moves the lane under the lamp.
 let slot=0,oldSlot=0,slide=0,selectTime=-5000,slideTime=360
 const travel=new RowMotion()
 let lanes=[{items:all,base:0}],laneIndex=0,direction=0
 const laneAt=(n:number)=>lanes[((n%lanes.length)+lanes.length)%lanes.length]
 const labelStrength=(glass:number,distance:number)=>lerp(glass?.105:0,1,1-smooth(Math.abs(distance)))
 let previewSlot:number|null=null,prelift=0
 let marker:HTMLElement|null=null,hover=0
 const anchor=new T.Vector3(),inv=new T.Matrix4(),localRay=new T.Ray()
 const point=new T.Vector3(),bounds=new T.Box3()
 const slots:{pos:number,y:number,z:number,depth:number}[]=[]
 const dip=(i:number)=>Math.min(.48,Math.abs(i)*(i<0?.051:.029))
 const height=(i:number)=>.236+Math.min(.115,Math.abs(i)*.014)
 function bankLevel(lane:number,i:number){
   const distance=Math.abs(lane)
   const arc=Math.min(.5,.024*Math.abs(i+5.25*lane))
   const terrace=lane<0?-.47-arc:-.055-arc-.042*Math.max(0,lane-1)
   return lerp(-dip(i),terrace,smooth(distance))
 }
 const at=(i:number)=>pool[((i%pool.length)+pool.length)%pool.length]
 // Only one sleeve needs a full resolution print. Keep adjacent selections
 // warm without generating the entire blog's artwork on the first frame.
 const prints=new Map<string,[T.Texture,T.Texture]>()
 let recent:[T.Texture,T.Texture]|undefined
 function art(r:RecordInfo){
   let pair=prints.get(r.slug)
   if(pair){
     if(pair!==recent){
       prints.delete(r.slug);prints.set(r.slug,pair)
     }
     return recent=pair
   }
   if(prints.size>=3){
     const oldest=prints.keys().next().value!
     prints.get(oldest)!.forEach(map=>map.dispose())
     prints.delete(oldest)
   }
   pair=[spine(r),disc(r)]
   prints.set(r.slug,pair)
   return recent=pair
 }
 // A single 2K-wide atlas holds the visible spines even with a large archive.
 const capacity=32
 const sheet=document.createElement('canvas')
 sheet.width=64*capacity;sheet.height=768
 const brush=sheet.getContext('2d')!
 const atlas=new T.CanvasTexture(sheet)
 atlas.colorSpace=T.SRGBColorSpace
 atlas.anisotropy=4
 const tiles=new Map<string,number>()
 // Pack low resolution copies of the same prints into a single map. Only
 // the raised disc needs the 1024px original. The sheet stays lazy on paper.
 const sleeveSheet=document.createElement('canvas')
 sleeveSheet.width=1024;sleeveSheet.height=512
 const sleeves=new T.CanvasTexture(sleeveSheet)
 sleeves.colorSpace=T.SRGBColorSpace
 const thumbnails=new Map<string,number>()
 function fillPrints(){
   const ctx=sleeveSheet.getContext('2d')!
   for(const [slug,id] of tiles){
     if(thumbnails.get(slug)===id)continue
     const entry=all.find(r=>r.slug===slug)
     if(!entry)continue
     const thumb=disc(entry,128)
     ctx.drawImage(thumb.image as HTMLCanvasElement,(id%8)*128,(3-Math.floor(id/8))*128)
     thumb.dispose()
     thumbnails.set(slug,id)
     sleeves.needsUpdate=true
   }
 }
 function fillAtlas(){
   const visible=new Set(Array.from({length:capacity},(_,i)=>at(index-slot+i-10)))
   for(const r of all){if(visible.size>=capacity)break;visible.add(r)}
   const keys=new Set(Array.from(visible,r=>r.slug))
   for(const key of tiles.keys())if(!keys.has(key)){tiles.delete(key);thumbnails.delete(key)}
   const occupied=new Set(tiles.values())
   for(const r of visible){
     if(tiles.has(r.slug))continue
     let id=0
     while(occupied.has(id))id++
     occupied.add(id);tiles.set(r.slug,id)
     const label=spine(r)
     brush.drawImage(label.image as HTMLCanvasElement,id*64,0,64,sheet.height)
     label.dispose()
     atlas.needsUpdate=true
   }
   if(shelves.has(1))fillPrints()
 }

 // All visible rows share their instance buffers, including the background.
 function makeShelf(g:boolean){
   if(g)fillPrints()
   const stock=optics.makeShelf(g,shelfCapacity,atlas,sleeves)
   const raised=optics.makeCase(g)
   grid.add(stock.group,raised)
   return {stock,raised}
 }
 const shelves=new Map<number,ReturnType<typeof makeShelf>>()
 function getShelf(k:number){
   if(!shelves.has(k))shelves.set(k,makeShelf(!!k))
   return shelves.get(k)!
 }
 // Defer the overview and the high-detail hardware until their first visit.
 function makeDetail(k:number){
   const glass=!!k
   const focus=optics.makeCase(glass,null,null,true)
   const ledge=optics.makeRack(glass,Array.from({length:6},(_,i)=>slotMatrix(0,i,glass)))
   focus.userData.install(quality===3?optics.basic:hardware)
   scene.add(focus,ledge)
   return {focus,ledge}
 }
 const details=new Map<number,ReturnType<typeof makeDetail>>()
 let hardware=optics.basic,loading=false,attempts=0,retryTimer=0
 function hardwareState(value:string){
   if(host.dataset.hardware===value)return
   host.dataset.hardware=value
   host.dispatchEvent(new Event('hardware'))
 }
 function install(){
   for(const {focus} of details.values())focus.userData.install(quality===3?optics.basic:hardware)
 }
 function arrange(){
   const now=performance.now()
   const separate=expanded&&host.dataset.hardware!=='loading'
   const close=separate&&door.value>0?345:0
   const stack=!separate&&layers.value>0?635:0
   layers.to(+separate,now+close,Math.max(240,635*Math.sqrt(Math.abs(+separate-layers.value))))
   door.to(+(lidOpen&&!separate),now+stack,separate?345:590)
   request()
 }
 async function loadDetail(){
   if(quality===3||hardware.complete){hardwareState('ready');return}
   if(!focusGoal()||loading||attempts>=2||retryTimer)return
   loading=true;attempts++
   hardwareState('loading')
   try{
     hardware=await optics.loadDetail()
     install()
   }catch(error){console.warn('Using basic cartridge',error)}
   loading=false
   if(quality===3||hardware.complete)hardwareState('ready')
   else if(attempts<2&&focusGoal()){
     retryTimer=window.setTimeout(()=>{retryTimer=0;loadDetail()},700)
   }else hardwareState('fallback')
   if(expanded&&host.dataset.hardware!=='loading')arrange()
   request()
 }
 const shadow=optics.makeShadow()
 scene.add(shadow)
 const overview=new Map<number,T.Group>()
 const ray=new T.Raycaster(),rotated=new T.Vector3(),transform=new T.Matrix4()
 function request(){
   if(!frame&&!asleep&&!document.hidden)frame=requestAnimationFrame(render)
 }
 function fit(){
   if(!host.clientWidth||!host.clientHeight)return
   const W=host.clientWidth,H=host.clientHeight
   const oldQuality=quality
   quality=grade()||(mobile.matches?2:1)
   host.dataset.quality=String(quality)
   const limit=[0,2880000,1764000,921600][quality]
   const ratio=Math.min(devicePixelRatio,Math.sqrt(limit/(W*H)),quality===3?1:2)
   if(focusGoal()!==extraction.target)extraction.snap(focusGoal())
   if(oldQuality!==quality){
     install()
     if(!loading){clearTimeout(retryTimer);retryTimer=attempts=0}
     else if(quality!==3)hardwareState('loading')
     if(quality===3&&expanded){hardwareState('ready');arrange()}
   }
   if(focusGoal())void loadDetail()
   if(renderer.getPixelRatio()!==ratio)renderer.setPixelRatio(ratio)
   if(canvas.width!==Math.floor(W*ratio)||canvas.height!==Math.floor(H*ratio))renderer.setSize(W,H,false)
   w=mobile.matches?Math.max(1.57,W/H*(view==='detail'?1.22:1.48)):Math.max(3.91,1.89*W/H)
   h=w*H/W
   cam.left=-w/2;cam.right=w/2;cam.top=h/2;cam.bottom=-h/2;cam.updateProjectionMatrix()
   request()
 }
 const observer=new ResizeObserver(fit);observer.observe(host)
 window.addEventListener('rhine:quality',fit)
 mobile.addEventListener('change',fit)
 function render(now:number){
   frame=0
   if(asleep||document.hidden||!w)return
   // Damping is analytic. Use actual elapsed time so a slow GPU does not
   // stretch the last few pixels of hover into extra frames at rest.
   const elapsed=Math.max(0,(now-previous)/1000);previous=now
   const phone=mobile.matches
   const goal=focusGoal(),top=+(view==='axis')
   const approach=(a:number,b:number,s:number)=>{
     const remaining=(a-b)*Math.exp(-s*elapsed)
     return reduce.matches||Math.abs(remaining)<.001?b:b+remaining
   }
   const age=reduce.matches?Infinity:Math.max(0,now-entered)
   zoom=clamp(extraction.sample(now,reduce.matches))
   const phase=clamp(layers.sample(now,reduce.matches))
   const spread=glide(phase/.95)
   const opening=clamp(door.sample(now,reduce.matches))
   const pose=assemblyPose(opening,phase)
   const swing=pose.swing
   const hasParallax=!reduce.matches&&!phone&&quality!==3
   const px=hasParallax?targetX:0,py=hasParallax?targetY:0
   pan=approach(pan,px,12);tilt=approach(tilt,py,12)
   const latch=unlocking?glide(age/116)*(1-glide((age-630)/237)):0
   high=approach(high,top,6)
   const track=reduce.matches?1:clamp((now-selectTime)/slideTime)
   const cross=travel.update(now,reduce.matches)
   const rowArc=travel.pitch/.116
   const glimpse=Math.sin(track*Math.PI)
   hover=approach(hover,marker?1:0,21)
   prelift=approach(prelift,previewSlot===null?0:1,26)
   offset=transport.sample(now,reduce.matches)
   if(!drag){dx=approach(dx,0,7);dy=approach(dy,0,7)}
   const t=zoom,u=smooth(high)
   const start=reduce.matches||view!=='rack'||phone?1:clamp((now-arrival)/720)
   const moving=!reduce.matches&&(now-wave)<550
   const beam=opening>0&&opening<1?opening:phase>0&&phase<1?phase:goal&&!phone&&age<700?age/700:cross<1?cross:track<1?track:moving?clamp((now-wave)/550):start
   optics.keyLight.set(lerp(-.36,1.15,beam),Math.sin(beam*Math.PI),hover)
   const skin=(delay:number)=>moving&&(now-wave)<delay?1-theme:theme
   const raise=(delay:number)=>moving?.051*Math.sin(Math.PI*clamp((now-wave-delay+76)/152)):0
   const roll=(i:number)=>start===1?0:-.17*(1-smooth((start-.014*(i+9))/.55))
   const shelfWidth=lerp(1-.045*rowArc,w/13.9,u)
   const parallax=(1-u)*(1-t)
   grid.rotation.set(pitch+u*.365+travel.pitch,yaw+u*.269+travel.yaw,0)
   if(view==='rack'&&!phone){
     const blur=quality===3?0:(theme?1.55:2.1)+rowArc*1.45+hover*.48+.42*glimpse
     host.style.setProperty('--rack-focus',blur.toFixed(2)+'px')
   }
   grid.scale.setScalar(shelfWidth)
   grid.position.set((-w*.309+.675*Math.cos(yaw))*(1-u),
     (.09*h-.5*Math.cos(pitch)+.675*Math.sin(yaw)*Math.sin(pitch))*(1-u)-t*h*2.5,-t*2)
   // Cull against the stable rig, with a margin for pointer parallax.
   grid.updateMatrix()
   grid.rotation.x-=.012*tilt*parallax
   grid.rotation.y+=.017*pan*parallax
   grid.visible=t<.86&&!phone&&u<.62
   for(const bank of overview.values())bank.visible=false
   if(!phone&&u>=.62){
     const k=skin(205)
     let bank=overview.get(k)
     if(!bank){
       const instances=Array.from({length:15*91},(_,i)=>{
         const row=Math.floor(i/91)-7
         return slotMatrix(row,i%91-45,!!k,row*.25)
       })
       bank=optics.makeRack(!!k,instances,true)
       overview.set(k,bank);scene.add(bank)
     }
     bank.visible=true;bank.rotation.copy(grid.rotation)
     bank.scale.setScalar(shelfWidth)
     bank.position.set(0,-.32*shelfWidth+raise(205),0)
     bank.userData.cull(w,h)
   }
   slots.length=0
   if(grid.visible){
     optics.sun.begin()
     getShelf(theme)
     const m=grid.matrix.elements
     const focalSlot=lerp(oldSlot,slot,glide(track))+offset
     optics.focusDepth.value=cam.position.z-(m[14]+m[10]*spacing*focalSlot+m[6]*height(focalSlot)+m[2]*travel.shift*1.39)
     for(const [k,{stock,raised}] of shelves){
       stock.begin()
       raised.visible=false
       if(!moving&&k!==theme){stock.end();continue}
       const zScale=depth(!!k)
       const change=glide(track)
       // Center on the closest row. Frustum-test projected carrier
       // bounds before filling the shared buffer. No extra draw per row.
       const nearest=Math.round(-travel.shift)
       for(let lane=nearest-laneRadius;lane<=nearest+laneRadius;lane++){
         if(lane===0)continue
         const depthLane=lane+travel.shift
         const x=depthLane*1.39
         const labels=laneAt(laneIndex-lane)
         const items=labels.items
         const begin=-14-Math.round(depthLane*5.25)
         const fade=labelStrength(k,depthLane)
         for(let i=begin;i<begin+bankSize;i++){
           const delay=clamp((i+10+lane*7)/32)*416
           if(skin(delay)!==k)continue
           const z=spacing*i
           const sx=m[0]*x+m[8]*z+m[12]
           if(Math.abs(sx)>w*.5+.61)continue
           const release=lane===Math.round(-travel.from)&&i===oldSlot&&cross<.38?1-glide(cross/.38):0
           const falling=height(i)*release
           const y=bankLevel(depthLane,i)+falling+rackWave(i,lane,cross)+raise(delay)+roll(i+lane)
           const sy=m[1]*x+m[5]*y+m[9]*z+m[13]
           if(Math.abs(sy)>h*.5+.78)continue
           const item=items[((labels.base+i)%items.length+items.length)%items.length]
           const lamp=rackLamp(i,lane,travel)*.86
           // Hand the detailed carrier over only after the latch closes.
           if(release>0 && prints.has(item.slug)){
             raised.visible=true
             raised.scale.z=zScale
             raised.position.set(x,y,z)
             raised.userData.setArtwork(...art(item))
             raised.userData.light(release,lamp+.45*release)
             raised.userData.unlock(.37*release)
             continue
           }
           const id=tiles.get(item.slug)
           transform.makeScale(1,1,zScale).setPosition(x,y,z)
           const facing=k?items[((labels.base+i+1)%items.length+items.length)%items.length]:null
           stock.add(transform,((id??0)+.5)/capacity,lamp,id===undefined?0:fade,facing?tiles.get(facing.slug)??0:0)
         }
       }
       for(let i=-10;i<capacity-10;i++){
         const delay=(i+10)*13,dist=i+offset
         if(skin(delay)!==k)continue
         const projectedX=m[12]+m[0]*travel.shift*1.39+m[8]*dist*spacing
         if(i!==slot&&Math.abs(projectedX)>w*.5+.66)continue
         if(quality!==3&&Math.abs(dist)<15){
           transform.makeScale(1,1,1).setPosition(travel.shift*1.39,bankLevel(travel.shift,dist)+rackWave(i,0,cross),dist*spacing)
           stock.seat(transform)
         }
         if(i===slot&&t>0)continue
         const selected=i===slot
         const delta=dist-(lerp(oldSlot,slot,change)+offset)
         const growth=cross<1?liftAt(clamp((cross-.48)/.52)):liftAt(track)
         const rising=selected?growth:0
         const falling=!selected&&i===oldSlot&&cross===1?1-smooth(track/.67):0
         const lift=(rising+falling)*(height(dist)+.022*hover)*(1-u)
         const neighbor=Math.abs(i-slot)
         const coupling=neighbor===1?.024:neighbor===2?.009:0
         const rebound=track<1?Math.sin(11*track)*glimpse*Math.exp(-2*track):0
         const liftPreview=i===previewSlot?.047*prelift:selected&&slide===0&&oldSlot!==slot?.04*(1-glide(track/.55)):0
         const pass=liftPreview+glimpse*.042*Math.exp(-.62*delta*delta)+coupling*(hover+.68*glimpse+.86*rebound)*(1-u)
         const ripple=rackWave(i,0,cross)
         const base=bankLevel(travel.shift,dist)
         const y=base+lift+pass+raise(delay)+roll(i)+ripple
         const light=(1-smooth(Math.abs(delta)/3.4))*(.45+.29*glimpse+.12*hover)+.92*rackLamp(i,0,travel)
         const rowX=travel.shift*1.39
         const z=dist*spacing
         slots.push({pos:i,y,z,depth:zScale*.046})
         if(selected&&cross>=.48){
           raised.visible=true
           raised.scale.z=zScale
           raised.position.set(rowX,y,z)
           const [s,d]=art(at(index))
           raised.userData.setArtwork(s,d)
           raised.userData.light(clamp(rising),light)
           raised.userData.unlock(latch+(relocking&&age<lockStart+210?.68*(1-glide((age-lockStart)/210)):0)+.28*hover+.52*glimpse)
           if(marker){
             anchor.set(rowX-.675,.5+y,z).applyMatrix4(grid.matrix)
             const x=(anchor.x/w+.5)*host.clientWidth
             const top=(.5-anchor.y/h)*host.clientHeight
             const nearText=x>host.clientWidth*.46&&top>host.clientHeight*.42
             marker.hidden=nearText
             marker.style.transform='translate3d('+Math.max(9,Math.min(host.clientWidth-145,x-3))+'px,'+Math.max(9,top-30)+'px,0)'
           }
         }else{
           transform.makeScale(1,1,zScale).setPosition(rowX,y,z)
           if(neighbor>0&&neighbor<=2&&quality!==3&&k)stock.neighbor(transform)
           const id=tiles.get(at(index+i-slot).slug)!
           const cast=delta>0&&delta<1.7?smooth(1-Math.abs(delta-1)):0
           const repeated=pool.length<4&&Math.abs(i-slot)>pool.length
           stock.add(transform,(id+.5)/capacity,light-.61*cast,labelStrength(k,travel.shift)*(repeated?.69:1),k?tiles.get(at(index+i-slot+1).slug)??0:0)
         }
       }
       if(raised.visible){
         raised.updateMatrix()
         optics.sun.add(raised.matrix)
       }
       stock.end()
     }
     optics.sun.render(renderer)
   }
   for(const {focus,ledge} of details.values())focus.visible=ledge.visible=false
   shadow.visible=false
   if(t>0){
     const k=skin(140)
     if(!details.has(k))details.set(k,makeDetail(k))
     const {focus,ledge}=details.get(k)!
     ledge.visible=!phone&&t>.60
     if(ledge.visible){
       ledge.rotation.set(.29,.30,0)
       ledge.scale.setScalar(Math.min(w*.373,h*.58))
       ledge.position.set(-w*.25,-h*(.31+1-t)-.5*ledge.scale.y,-2)
     }
     const [s,d]=art(at(index))
     if(spin&&!drag&&view==='detail')angle-=Math.min(.14,elapsed)*.114
     rotated.set(0,height(slot)-dip(slot),slot*spacing).applyEuler(grid.rotation).add(grid.position);rotated.y+=t*h*2.5
     const closedScale=phone?Math.min(w*.60,h*(view==='detail'?.81:.64)):Math.min(w*.354,h*.527)
     const openScale=guide?(phone?Math.min(w*.37,h*.48):Math.min(w*.206,h*(host.clientHeight<480?.268:.307))):
       phone?Math.min(w*.377,h*.58):Math.min(w*.222,h*.365)
     const hingeScale=phone?Math.min(w*.438,h*.64):Math.min(w*.225,h*.389)
     const scale=lerp(lerp(closedScale,hingeScale,swing),openScale,spread)
     focus.visible=true;focus.userData.setArtwork(s,d)
     const shadowDepth=focus.userData.separate(pose)
     focus.userData.unlock(Math.max(latch,pose.latch))
     focus.userData.reveal(relocking?1:smooth((age-165)/525))
     // Clear the rack before rotating. Settle the spindle after the lift.
     const arc=Math.sin(Math.PI*Math.pow(t,.64))
     const settle=unlocking&&age<770?Math.sin((age-460)*.023)*glide((age-460)/100)*(1-glide((age-570)/200)):0
     focus.position.set(lerp(rotated.x,phone?w*(.14*swing-(guide?.01:.04)*spread):-(.216-.004*spread-.053*swing)*w,t),
       lerp(rotated.y,phone?(view==='detail'?0:-.087*h):.012*h,t)+arc*.40+raise(140)+.028*settle,lerp(rotated.z,1,t))
     focus.scale.setScalar(lerp(1,scale,t))
     const turn=smooth((zoom-.21)/.79)
     const easeOut=arc*(2*t-1)
     focus.rotation.set(lerp(pitch,.225+(phone?.004:.069)*spread+dy-.036*tilt,turn)-.113*easeOut+.018*settle,
       lerp(yaw,.277+.704*spread-.42*swing+dx+.049*pan,turn)-.095*easeOut,-.055*arc-.035*spread)
     focus.scale.z*=lerp(depth(!!k),1,turn)
     if((!phone||view==='rack')&&t>.1){
       shadow.visible=true
       shadow.position.copy(focus.position)
       anchor.set(0,0,shadowDepth).applyEuler(focus.rotation)
       shadow.position.addScaledVector(anchor,scale)
       shadow.position.x+=(phone?.019:.046)*scale
       shadow.position.y-=(phone?.026:.064)*scale
       shadow.position.z=-1
       shadow.rotation.copy(focus.rotation)
       shadow.scale.copy(focus.scale)
       shadow.material.uniforms.opacity.value=smooth(t)*(k?.52:.20)
     }
     if(phone&&view==='rack'){
       const turn=glimpse*.17*Math.sign(slide)+rowArc*.14*direction
       focus.rotation.y+=turn
       focus.rotation.x+=rowArc*.16
       focus.position.y+=h*.045*rowArc*direction
       focus.position.x+=w*turn*.16
     }
     focus.getObjectByName('disc')!.rotation.z=angle
     if(guide&&view==='detail'){
       focus.position.y+=h*spread*(phone?.086:.045)
       guide.update(focus,cam,phone,hot,pointerX,pointerY,pivotX(!!k))
     }else focus.userData.highlight(-1)
   }
   optics.setLiveGlass(quality===1&&(theme===1||moving))
   renderer.render(scene,cam)
   if(door.active||prelift!==Number(previewSlot!==null)||layers.active||extraction.active||transport.active||pan!==px||tilt!==py||(relocking&&age<lockStart+210)||(unlocking&&age<770)||track<1||cross<1||hover!==Number(!!marker)||(age<700&&goal)||zoom!==goal||high!==top||moving||start!==1||offset!==0||(!drag&&(dx||dy)))request()
   else if(spin&&view==='detail'&&t>0&&!drag){
     clearTimeout(spinTimer)
     spinTimer=window.setTimeout(request,40)
   }
 }
 function activate(v:string,items:RecordInfo[],n:number,rows:typeof lanes,row:number){
   if(v==='rack'||v==='axis'){lanes=rows;laneIndex=row}
   const sameDisc=at(index)?.slug===items[n]?.slug
   const extracting=view==='rack'&&v==='detail'&&sameDisc
   const returning=view==='detail'&&v==='rack'&&sameDisc
   // Preserve the exact hovered slot and the filtered atlas while extracting.
   if(!extracting&&!returning)slot=0
   if(!extracting){pool=items;index=n}
   previous=entered=performance.now()
   guide=undefined;hot=pointerX=-1
   expanded=false;lidOpen=true;relocking=returning;unlocking=extracting&&!mobile.matches
   const lock=returning&&Math.max(layers.value,door.value)>.001?425:0
   lockStart=lock+535
   if(v==='detail'){
     door.snap(0);door.to(1,previous+(unlocking?625:80),unlocking?1000:725)
   }else if(returning)door.to(0,previous,400)
   else door.snap(0)
   previewSlot=null;prelift=0
   if(returning)layers.to(0,previous,375)
   else layers.snap(0)
   view=v;offset=slide=0;dx=dy=0;drag=false
   targetX=targetY=0
   if(v!=='detail')spin=false
   transport.snap(0)
   oldSlot=slot;travel.reset();selectTime=-5000;marker=null;hover=0
   if(first){
     extraction.snap(focusGoal());high=+(v==='axis');first=false
   }else if(extraction.target!==focusGoal()){
     extraction.to(focusGoal(),previous+(unlocking?110:lock),focusGoal()?630:550)
   }
   if(v!=='rack')arrival=-5000
   if(v==='rack'||v==='axis')fillAtlas()
   asleep=v==='rack'&&!!document.querySelector('#boot:not([hidden])')
   theme=+(document.documentElement.dataset.theme==='glass');fit()
 }
 function pick(x:number,y:number){
   if(mobile.matches)return 0
   ray.setFromCamera(new T.Vector2(x/host.clientWidth*2-1,1-y/host.clientHeight*2),cam)
   if(!grid.visible||!slots.length||Math.abs(travel.shift)>.05)return
   // Only test visible carrier bounds, never the high-poly lid. Occlude
   // the paper cases behind the raised front row, even across spine gaps.
   localRay.copy(ray.ray).applyMatrix4(inv.copy(grid.matrixWorld).invert())
   let best=Infinity,choice:number|undefined
   function test(x:number,y:number,z:number,d:number,i?:number){
     bounds.min.set(x-.675,y-.5,z-d)
     bounds.max.set(x+.675,y+.5,z+d)
     if(!localRay.intersectBox(bounds,point))return
     const distance=point.distanceToSquared(localRay.origin)
     if(distance<best){best=distance;choice=i}
   }
   for(const c of slots)test(0,c.y,c.z,c.depth,c.pos)
   if(!theme)for(let i=-9;i<=32;i++)test(-1.39,bankLevel(-1,i),i*spacing,.052)
   return choice===undefined?undefined:choice-slot
 }
 document.addEventListener('visibilitychange',request)
 document.addEventListener('rhine:reveal',()=>{
   if(view!=='rack')return
   asleep=false;arrival=performance.now();request()
 })
 reduce.addEventListener('change',()=>{spin=false;request()})
 canvas.addEventListener('webglcontextrestored',()=>{optics.sun.invalidate();request()})
 return {activate,pick,
   guide(node:HTMLElement|null){
     guide=node?assemblyGuide(node):undefined
     hot=pointerX=-1
     request()
   },
   pointAt(i:number,x=-1,y=-1){
     if(!guide)return
     hot=i;pointerX=x;pointerY=y;request()
   },
   retry(){
     if(host.dataset.hardware!=='fallback'||loading)return
     attempts=0;void loadDetail()
   },
   preview(hit:number|null){
     if(hit===null&&previewSlot===null)return
     previewSlot=hit===null?null:slot+hit
     prelift=0;previous=performance.now();request()
   },
   mark(node:HTMLElement|null){
     if(marker===node)return
     marker=node;previous=performance.now();request()
   },
   select(n:number,step:number,inPlace=false){
     selectTime=previous=performance.now();arrival=-5000
     const nextSlot=inPlace?Math.max(-10,Math.min(capacity-11,slot+step)):0
     oldSlot=inPlace?slot:-step
     slide=inPlace?0:offset+slot+step
     // Rebase long moves onto the same visible sequence to keep the
     // viewport inside the finite instance buffer even on rapid input.
     if(pool.length<=10){
       while(slide>8)slide-=pool.length
       while(slide< -8)slide+=pool.length
     }
     slide=Math.max(-8,Math.min(8,slide))
     slideTime=inPlace?315:350+Math.min(185,Math.abs(slide)*30)
     if(inPlace)transport.snap(0)
     else transport.to(0,previous,slideTime,slide-transport.value)
     slot=nextSlot;index=n;angle=0;fillAtlas();request()
   },
   changeRow(items:RecordInfo[],n:number,step:number){
     previous=performance.now()
     transport.snap(0)
     travel.move(step,lanes.length,previous)
     oldSlot=slot
     lanes[laneIndex].base=index-slot
     laneIndex=((laneIndex+step)%lanes.length+lanes.length)%lanes.length
     lanes[laneIndex].base=n
     pool=items;index=n;slot=offset=slide=angle=0
     direction=Math.sign(travel.from);arrival=selectTime=-5000
     fillAtlas();request()
   },
   theme(){theme=+(document.documentElement.dataset.theme==='glass');wave=performance.now();request()},
   sleep(value:boolean){
     asleep=value
     if(value){clearTimeout(spinTimer);cancelAnimationFrame(frame);frame=0}
     else{previous=performance.now();request()}
   },
   aim(x:number,y:number){
     if(reduce.matches||quality===3)return
     if(!frame)previous=performance.now()
     targetX=x;targetY=y;request()
   },
   turn(x:number,y:number){entered=-5000;drag=true;dx+=x*.009;dy+=y*.009;request()},
   reset(){drag=false;previous=performance.now();dx=Math.atan2(Math.sin(dx),Math.cos(dx));dy=Math.atan2(Math.sin(dy),Math.cos(dy));request()},
   expand(value:boolean,open=lidOpen){
     if(view!=='detail'||(expanded===value&&open===lidOpen))return
     lidOpen=open;expanded=value
     if(host.dataset.hardware!=='loading'||!value)arrange()
   },
   spinTo(value:boolean){spin=value;clearTimeout(spinTimer);request()},
   spinning(){return spin}
 }
}
