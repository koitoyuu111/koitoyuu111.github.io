import * as T from 'three'
import {assemblyPose,pivotX} from './assembly'
import {lens} from './lens'
import {Inspection} from './inspection'
import {assemblyGuide} from './assemblyGuide'
import {BankSprings,standby} from './interactionMotion'
import {positionMarker} from './marker'
import {effect} from './mechanicalFx'
import {RackBudget} from './rackBudget'
import {grade,preferences} from './preferences'
import {MotionTrack,RowMotion,glide,liftAt,rackLamp,rackWave} from './rackMotion'
import {createOptics} from './optics'
import {spine,disc} from './art'
import {prepareInk} from './opticalInk'
import type {RecordInfo} from './library'

const clamp=(x:number)=>Math.min(1,Math.max(0,x))
const smooth=(x:number)=>{const t=clamp(x);return t*t*(3-2*t)}
const lerp=T.MathUtils.lerp
const mobile=matchMedia('(max-width:767px),(orientation:portrait)')
const reduce=matchMedia('(prefers-reduced-motion:reduce)')
const pitch=.391, yaw=.921, spacing=.20
const editionTime=1400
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
 const dust=document.createElement('div'),flash=document.createElement('div')
 dust.className='dust';flash.className='rail-flash'
 for(let i=0;i<19;i++){
   const dot=document.createElement('i'),size=1+i%3*.6
   dot.style.cssText='width:'+size+'px;height:'+size+'px;left:'+(i*37%92)+'%;top:'+(i*67%100)+'%;animation-delay:-'+(i*.71)+'s;animation-duration:'+(8+i%7)+'s'
   dust.append(dot)
 }
 host.replaceChildren(canvas,dust,flash)
 renderer.info.autoReset=false
 const crane=new MotionTrack()
 let gripX=0,gripY=0,rollX=0,rollY=0,swapSign=1,statsTime=0
 const scene=new T.Scene(),cam=new T.OrthographicCamera(-1,1,1,-1,.05,100)
 cam.position.z=24
 cam.layers.enable(1)
 let post:ReturnType<typeof lens>|undefined
 const laneRadius=4,bankSize=42
 const shelfCapacity=(2*laneRadius+1)*bankSize
 const optics=createOptics(shelfCapacity),grid=new T.Group()
 scene.add(grid)
 const hits=new Map<string,number>()
 let searchTime=-5000
 let pool=all,index=0,offset=0,view='',spin=false,angle=0,dx=0,dy=0,drag=false,zoom=0,high=0
 let theme=+(document.documentElement.dataset.theme==='glass'),wave=-5000,arrival=-5000
 let entered=-5000,frame=0,previous=0,w=0,h=0,asleep=false,first=true
 let spinTimer=0
 let bench:Inspection|undefined,reportProgress=(p:number)=>{}
 let activeFocus:T.Group|undefined
 let savedOpening=0,savedLayers=0
 let guide:ReturnType<typeof assemblyGuide>|undefined,hot=-1,pointerX=-1,pointerY=-1
 // Play the same mechanical sequence in either direction, including when
 // the button is pressed before the previous motion finishes.
 let outgoing:RecordInfo|undefined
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
 const springs=new BankSprings()
 const budget=new RackBudget()
 let hingeAudio=false,lockAudio=false,choreography=false
 let auto=true,continuous=false,returnLift=0,returnSpeed=0,returnLean=0,returnTurn=0
 let touchTilt=0,thumb=0
 let standbyEnabled=preferences.getItem('rhine-standby')!=='0'
 let quietSince=performance.now(),idleTimer=0,pointing=false,glow=0,drift=0,fill=0
 let carryHeight=0,carryTilt=0,carrySpin=0,lastRaised=0,lastTilt=0,lastSpin=0,idleSpin=0
 function wake(){
   if(!frame&&(drift||fill))previous=performance.now()
   quietSince=performance.now()
   clearTimeout(idleTimer)
   if(!asleep&&view==='rack')request()
 }
 window.addEventListener('rhine:standby',()=>{
   standbyEnabled=preferences.getItem('rhine-standby')!=='0'
   wake()
 })
 for(const event of ['pointerdown','keydown','wheel'])document.addEventListener(event,wake,{passive:true})
 document.addEventListener('visibilitychange',wake)
 document.addEventListener('close',wake,true)
 function touchSlot(hit:number|null){
   if(view!=='rack'||mobile.matches||reduce.matches)return
   springs.point(hit===null?null:slot+hit,performance.now(),slot,height(slot))
   wake()
 }
 let marker:HTMLElement|null=null,hover=0
 const stableMatrix=new T.Matrix4(),anchor=new T.Vector3(),inv=new T.Matrix4(),localRay=new T.Ray()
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
 let inkLoaded=false
 void prepareInk(all).then(()=>{
   inkLoaded=true
   // Atlas tiles are snapshots. Refresh just these tiles once after decode,
   // preserving their IDs and the existing disc thumbnail sheet.
   for(const r of all){
     const id=tiles.get(r.slug)
     if(id!==undefined)printSpine(r,id)
   }
   request()
 })
 function printSpine(r:RecordInfo,id:number){
   const label=spine(r,inkLoaded)
   brush.drawImage(label.image as HTMLCanvasElement,id*64,0,64,sheet.height)
   label.dispose()
   atlas.needsUpdate=true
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
     printSpine(r,id)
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
   scene.add(focus,ledge)
   return {focus,ledge}
 }
 const details=new Map<number,ReturnType<typeof makeDetail>>()
 const hardware=optics.basic.slice(),loading=[false,false],attempts=[0,0]
 let retryTimer=0
 function hardwareState(value:string){
   if(host.dataset.hardware===value)return
   const wasLoading=host.dataset.hardware==='loading'
   host.dataset.hardware=value
   host.dispatchEvent(new Event('hardware'))
   if(wasLoading&&!bench&&expanded)arrange()
 }
 function arrange(){
   choreography=false
   const now=performance.now()
   const separate=expanded&&host.dataset.hardware!=='loading'
   const close=separate&&door.value>0?345:0
   const duration=Math.max(240,760*Math.sqrt(Math.abs(+separate-layers.value)))
   const stack=!separate&&layers.value>0?duration:0
   layers.to(+separate,now+close,duration)
   door.to(+(lidOpen&&!separate),now+stack,separate?345:590)
   request()
 }
 async function loadDetail(){
   if(view!=='detail')return
   const k=theme
   if(quality===3||hardware[k].complete){hardwareState('ready');return}
   if(loading[k]||retryTimer){hardwareState('loading');return}
   if(attempts[k]>=2){hardwareState('fallback');return}
   loading[k]=true;attempts[k]++
   hardwareState('loading')
   try{
     hardware[k]=await optics.loadDetail(k)
   }catch(error){console.warn('Using basic cartridge',error)}
   loading[k]=false
   if(theme!==k||view!=='detail')return
   if(quality===3||hardware[k].complete)hardwareState('ready')
   else if(attempts[k]<2&&focusGoal()){
     retryTimer=window.setTimeout(()=>{retryTimer=0;loadDetail()},700)
   }else hardwareState('fallback')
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
   const preference=grade()
   if(auto!==!preference)budget.reset()
   auto=!preference
   quality=preference||(mobile.matches?2:1)
   if(preference===1||(auto&&quality===1&&budget.enhanced))post??=lens()
   else if(post){post.dispose();post=undefined}
   host.dataset.quality=String(quality)
   const limit=[0,2880000,1764000,921600][quality]
   const ratio=Math.min(devicePixelRatio,Math.sqrt(limit/(W*H)),quality===3?1:2)*budget.scale
   host.dataset.resolution=budget.scale.toFixed(2)
   if(focusGoal()!==extraction.target)extraction.snap(focusGoal())
   if(oldQuality!==quality){
     if(!loading[theme]){clearTimeout(retryTimer);retryTimer=attempts[theme]=0}
     else if(quality!==3)hardwareState('loading')
   }
   // The persistent canvas travels between pages. A rack using only
   // built-in meshes must never signal that a reader's files are ready.
   if(view==='detail')void loadDetail()
   else delete host.dataset.hardware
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
 reduce.addEventListener('change',fit)
 function render(now:number){
   frame=0
   if(asleep||document.hidden||!w)return
   renderer.info.reset()
   if(auto&&budget.sample(now,continuous&&!reduce.matches))fit()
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
   if(hingeAudio&&age>=980){hingeAudio=false;if(!bench&&lidOpen)effect('hinge')}
   if(lockAudio&&age>=lockStart){lockAudio=false;effect('lock')}
   if(unlocking&&age>=1600)document.body.classList.remove('extracting')
   zoom=clamp(extraction.sample(now,reduce.matches))
   const phase=clamp(layers.sample(now,reduce.matches))
   const spread=glide(phase/.95)
   let opening=clamp(door.sample(now,reduce.matches))
   if(choreography&&!bench&&!reduce.matches){
     opening=.04*glide((age-100)/120)+.56*clamp((age-980)/270)+.15*clamp((age-1250)/95)+.25*clamp((age-1345)/255)
     door.value=opening
   }
   const swapping=!!outgoing&&age<1050&&!bench&&!drag&&!reduce.matches
   if(outgoing&&!swapping)outgoing=undefined
   if(swapping)opening=age<490?1-glide(age/320):glide((age-630)/420)
   const pose=assemblyPose(opening,phase)
   if(choreography&&age>=1600)choreography=false
   const swing=pose.swing
   const scanning=bench?.slice(now,elapsed,reduce.matches,optics.section.value,canvas.width)??false
   if(!bench)optics.section.value.z=0
   const hasParallax=!bench&&!reduce.matches&&!phone&&quality!==3
   const resting=view==='rack'&&standbyEnabled&&hasParallax&&!document.querySelector('dialog[open],#boot:not([hidden])')
   if(!resting)clearTimeout(idleTimer)
   const idle=standby(resting?now-quietSince:0)
   if(host.hasAttribute('data-sweeping')!==(idle.scan>=0))host.toggleAttribute('data-sweeping',idle.scan>=0)
   // Fade out the last camera and softbox offsets on the first input after idle.
   const easingOut=!resting||now-quietSince<3000
   drift=easingOut?approach(drift*100,0,14)/100:idle.pan
   fill=easingOut?approach(fill,0,14):idle.light
   const px=hasParallax?targetX:0,py=hasParallax?targetY:0
   const lightGoal=pointing&&hasParallax?1:0
   glow=approach(glow,lightGoal,13)
   pan=approach(pan,px,12);tilt=approach(tilt,py,12)
   const latch=unlocking&&!bench?glide((age-95)/125)*(1-glide((age-720)/255)):0
   if(!phone||quality===3||reduce.matches)touchTilt=0
   thumb=approach(thumb,touchTilt,15)
   high=clamp(crane.sample(now,reduce.matches))
   rollX=approach(rollX,gripX,16);rollY=approach(rollY,gripY,16)
   const track=reduce.matches?1:clamp((now-selectTime)/slideTime)
   const cross=travel.update(now,reduce.matches)
   const rowArc=travel.pitch/.116
   const glimpse=Math.sin(track*Math.PI)
   hover=approach(hover,marker?1:0,21)
   if(reduce.matches||phone)springs.reset()
   springs.sample(now,slot,height(slot))
   const dwell=springs.age(now)
   const poised=marker?glide((dwell-245)/255):0
   if(!marker||reduce.matches)idleSpin=0
   else if(resting&&dwell>=1500&&dwell<30000)
     idleSpin-=.14*glide((dwell-1500)/510)*(1-glide((dwell-28000)/2000))*Math.min(elapsed,.16)
   optics.readHead.value=resting&&marker&&dwell>=3000&&dwell<30000?
     .17+.79*(.5-.5*Math.cos((dwell-3000)*.00185)):-1
   optics.signal.value=unlocking&&!bench?glide(age/95)*(1-glide((age-520)/300)):0
   const sweep=marker&&dwell>460&&dwell<970?(dwell-460)/510:idle.scan
   const probe=springs.target!==null?glide(dwell/75):0
   offset=transport.sample(now,reduce.matches)
   if(!drag&&!bench){dx=approach(dx,0,7);dy=approach(dy,0,7)}
   const t=zoom,u=high,arcLift=Math.sin(Math.PI*u)
   const docking=smooth(u/.68)
   flash.style.opacity=String(Math.max(0,1-Math.abs(u-.71)*6)*.86)
   flash.style.translate=(u-.71)*360+'% 0'
   const hideDust=phone||quality!==1||!theme||reduce.matches||asleep||view==='axis'||!standbyEnabled||!!bench
   if(dust.hidden!==hideDust)dust.hidden=hideDust
   const start=reduce.matches||view!=='rack'||phone?1:clamp((now-arrival)/720)
   const moving=!reduce.matches&&(now-wave)<editionTime
   const edition=moving?lerp(1-theme,theme,clamp((now-wave)/editionTime)):theme
   const searchAge=reduce.matches?Infinity:now-searchTime
   const finding=hits.size>0&&searchAge<860&&view==='rack'
   const beam=opening>0&&opening<1?opening:phase>0&&phase<1?phase:goal&&!phone&&age<700?age/700:cross<1?cross:track<1?track:moving?edition:start
   const rayPhase=finding?searchAge/860:crane.active?high:sweep>=0?sweep:beam
   optics.keyLight.set(lerp(-.36,1.15,rayPhase),Math.sin(rayPhase*Math.PI),hover+.35*idle.led)
   optics.pointer.set(pan+.13*fill,tilt,glow+.28*Math.abs(fill),sweep)
   // The damped head lags the pointer. Stretch the reflection between
   // them during fast sweeps without adding a wake-up timer at rest.
   optics.probeSlip.set(px-pan,py-tilt).clampLength(0,.35)
   optics.instrument.set(probe,poised,idle.led,travel.intensity)
   // One reversible wavefront drives both the lift and the material swap.
   const front=edition*750-80
   const skin=(delay:number)=>+(front>=delay*1.4)
   const raise=(delay:number)=>moving?.051*Math.sin(Math.PI*clamp((front-delay*1.4+80)/160)):0
   const roll=(i:number)=>start===1?0:-.17*(1-smooth((start-.014*(i+9))/.55))
   const shelfWidth=lerp(1-.068*rowArc,w/13.9,u)*(1-.086*arcLift)
   const parallax=(1-u)*(1-t)
   grid.rotation.set(pitch+u*.365+travel.pitch,yaw+u*.269+travel.yaw,.038*arcLift)
   if((view==='rack'||unlocking)&&!phone){
     const blur=quality===3||post?0:(theme?1.55:2.1)+rowArc*1.45+hover*.48+.42*glimpse+3*glide((t-.14)/.72)
     host.style.setProperty('--rack-focus',blur.toFixed(2)+'px')
   }
   grid.scale.setScalar(shelfWidth)
   grid.position.set((-w*.309+.675*Math.cos(yaw))*(1-docking)+.028*w*arcLift,
     (.09*h-.5*Math.cos(pitch)+.675*Math.sin(yaw)*Math.sin(pitch))*(1-docking)-.32*shelfWidth*docking+.07*h*arcLift-t*h*2.5,-t*2)
   // Cull against the stable rig, with a margin for pointer parallax.
   grid.updateMatrix()
   const stable=stableMatrix.copy(grid.matrix)
   grid.rotation.x-=.012*tilt*parallax
   grid.rotation.y+=(.017*pan+drift)*parallax
   grid.visible=t<.86&&!phone&&u<.71
   for(const bank of overview.values())bank.visible=false
   if(!phone&&u>=.71){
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
     bank.position.copy(grid.position);bank.position.y+=raise(205)
     bank.userData.cull(w,h)
   }
   slots.length=0
   if(grid.visible){
     optics.sun.begin()
     getShelf(theme)
     const m=stable.elements
     const focalSlot=lerp(oldSlot,slot,glide(track))+offset
     optics.focusDepth.value=cam.position.z-(m[14]+m[10]*spacing*focalSlot+m[6]*height(focalSlot)+m[2]*travel.shift*1.39+rowArc*.34)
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
           const release=lane===Math.round(-travel.from)&&i===oldSlot&&cross<.28?1-glide(cross/.28):0
           const falling=(returnLift+returnSpeed*.238*cross/.28*release)*release
           const y=bankLevel(depthLane,i)+falling+rackWave(i,lane,cross)+raise(delay)+roll(i+lane)
           const sy=m[1]*x+m[5]*y+m[9]*z+m[13]
           if(Math.abs(sy)>h*.5+.78)continue
           const item=items[((labels.base+i)%items.length+items.length)%items.length]
           const lamp=rackLamp(i,lane,travel)*.86
           // Hand the detailed carrier over only after the latch closes.
           if(release>0 && prints.has(item.slug)){
             raised.visible=true
             raised.scale.z=zScale
             raised.rotation.set(0,0,-returnLean*release);raised.getObjectByName("disc")!.rotation.z=returnTurn*release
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
         if(quality!==3&&Math.abs(dist)<15&&Math.abs(projectedX)<w*.5+.51){
           transform.makeScale(1,1,1).setPosition(travel.shift*1.39,bankLevel(travel.shift,dist)+rackWave(i,0,cross),dist*spacing)
           stock.seat(transform,Math.abs(i-slot)<=1)
         }
         if(i===slot&&t>0)continue
         const selected=i===slot
         const delta=dist-(lerp(oldSlot,slot,change)+offset)
         const growth=cross<1?liftAt(clamp((cross-.48)/.52)):liftAt(track)
         const rising=selected?growth:0
         const falling=!selected&&i===oldSlot&&cross===1?1-smooth(track/.67):0
         const spring=springs.enabled&&cross===1&&(!slide||track===1)
         const lift=(spring?springs.lift(i):(rising+falling)*height(dist))*(1-u)
         const neighbor=Math.abs(i-slot)
         const coupling=neighbor===1?.024:neighbor===2?.009:0
         const rebound=track<1?Math.sin(11*track)*glimpse*Math.exp(-2*track):0
         const returnTime=(age-lockStart)/420
         const echo=relocking&&returnTime>0&&returnTime<1?
           .031*Math.sin(returnTime*11)*Math.exp(-3*returnTime)*Math.exp(-.55*neighbor):0
         const pass=echo+(spring?0:glimpse*.042*Math.exp(-.62*delta*delta)+coupling*(.68*glimpse+.86*rebound)*(1-u))
         const ripple=rackWave(i,0,cross)
         const base=bankLevel(travel.shift,dist)
         const y=unlocking&&selected?carryHeight:base+lift+pass+raise(delay)+roll(i)+ripple
         const calibration=start===1?0:.71*Math.exp(-.5*Math.pow((i+8-start*26)/1.55,2))
         const rank=hits.get(at(index+i-slot).href)
         const ping=(searchAge-62*Math.min(6,rank??0))/440
         const match=rank===undefined?0:.74*smooth(ping*2.4)+.54*Math.sin(Math.PI*clamp(ping))
         const light=match+calibration+(1-smooth(Math.abs(delta)/3.4))*(.45+.29*glimpse+.12*hover)+.92*rackLamp(i,0,travel)
           +(springs.target===i?.36*probe:0)+.18*lift+.16*idle.led*Number(selected)
         const rowX=travel.shift*1.39
         const z=dist*spacing
         slots.push({pos:i,y,z,depth:zScale*.046})
         if(selected&&cross>=.48){
           raised.visible=true
           raised.scale.z=zScale
           raised.position.set(rowX,y,z)
           const lean=unlocking?carryTilt:marker?poised*(.028+.014*pan):lastTilt*hover
           raised.rotation.set(rollY*.085,-.009*poised+rollX*.108,-lean-rollX*.036)
           const turntable=unlocking?carrySpin:marker?-poised*.075*glide((dwell-490)/610)+idleSpin:lastSpin*hover
           raised.getObjectByName('disc')!.rotation.z=turntable
           if(!t)lastRaised=y
           if(marker){lastTilt=lean;lastSpin=Math.atan2(Math.sin(turntable),Math.cos(turntable))}
           else if(!hover)lastTilt=lastSpin=0
           const [s,d]=art(at(index))
           raised.userData.setArtwork(s,d)
           raised.userData.light(clamp(rising),light)
           raised.userData.unlock(latch+(relocking&&age<lockStart+210?.68*(1-glide((age-lockStart)/210)):0)+.54*hover+.52*glimpse+.34*probe)
           if(marker){
             // Anchor the leader on the raised spine, including both
             // the local tilt and the small camera displacement.
             raised.updateWorldMatrix(true,false)
             anchor.set(-.674,.454,0).applyMatrix4(raised.matrixWorld).project(cam)
             const x=(anchor.x+1)*host.clientWidth/2
             const top=(1-anchor.y)*host.clientHeight/2
             positionMarker(marker,x,top,host.clientWidth,host.clientHeight)
           }
         }else{
           transform.makeScale(1,1,zScale).setPosition(rowX,y,z)
           if(neighbor>0&&neighbor<=2&&quality!==3&&k&&host.clientHeight/h>140)stock.neighbor(transform)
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
     ledge.visible=!bench&&!phone&&t>.60
     if(ledge.visible){
       ledge.rotation.set(.29,.30,0)
       ledge.scale.setScalar(Math.min(w*.373,h*.58))
       ledge.position.set(-w*.25,-h*(.31+1-t)-.5*ledge.scale.y,-2)
     }
     const displayed=outgoing&&age<490?outgoing:at(index)
     const [s,d]=art(displayed)
     if(spin&&!drag&&view==='detail')angle-=Math.min(.14,elapsed)*.114
     rotated.set(0,unlocking?carryHeight:height(slot)-dip(slot),slot*spacing).applyEuler(grid.rotation).add(grid.position);rotated.y+=t*h*2.5
     const closedScale=phone?Math.min(w*.60,h*(view==='detail'?.81:.64)):Math.min(w*.354,h*.527)
     const openScale=guide?(phone?Math.min(w*.37,h*.48):Math.min(w*.206,h*(host.clientHeight<480?.268:.307))):
       phone?Math.min(w*.377,h*.58):Math.min(w*.222,h*.365)
     const hingeScale=phone?Math.min(w*.438,h*.64):Math.min(w*.225,h*.389)
     const scale=lerp(lerp(closedScale,hingeScale,swing),openScale,spread)
     focus.visible=true
     const projected=scale*canvas.height/h
     const lite=quality===3||(phone&&view==='rack')||(!bench&&projected<105&&!guide&&!expanded)
     focus.userData.install(lite?optics.basic[k]:hardware[k])
     focus.userData.setArtwork(s,d,displayed)
     const shadowDepth=focus.userData.separate(pose)
     focus.userData.unlock(Math.max(latch,pose.latch))
     focus.userData.reveal(relocking?1:smooth((age-165)/525))
     // Clear the rack before rotating. Settle the spindle after the lift.
     const arc=Math.sin(Math.PI*Math.pow(t,.64))
     const follow=arc*glide(t/.42)
     const mechanicalTime=relocking?lockStart+235-age:age
     const rackRelease=glide((mechanicalTime-220)/240)*(1-glide((mechanicalTime-460)/270))
     const settle=unlocking&&age<980?Math.sin((age-735)*.023)*glide((age-735)/75)*(1-glide((age-810)/170)):0
     focus.position.set(lerp(rotated.x,phone?w*(.14*swing-(guide?.01:.04)*spread):-(.216-.004*spread-.053*swing)*w,t),
       lerp(rotated.y,phone?(view==='detail'?0:-.087*h):.012*h,t)+arc*.40+raise(140)+.028*settle,lerp(rotated.z,1,t))
     focus.scale.setScalar(lerp(1,scale,t)*(1+.04*follow))
     focus.position.x+=.045*follow
     if(swapping){
       const leaving=age<490
       const away=leaving?glide((age-145)/345):glide((820-age)/330)
       focus.position.y-=away*h*1.21
       focus.position.x+=away*w*swapSign*(leaving?-.24:.24)
       focus.position.z-=away*.48
       focus.userData.unlock?.(Math.sin(Math.PI*clamp(age/330)))
     }
     if((unlocking||relocking)&&!phone)focus.position.x-=.125*rackRelease
     const turn=(unlocking||relocking)&&!phone?smooth((mechanicalTime-720)/260):smooth((zoom-.58)/.42)
     const easeOut=arc*(2*t-1)
     focus.rotation.set(lerp(pitch,.225+(phone?.004:.069)*spread+dy-.036*tilt,turn)-.113*easeOut+.018*settle,
       lerp(yaw,.277+.704*spread-.42*swing+dx+.049*pan,turn)-.095*easeOut,-.055*arc-.035*spread-carryTilt*(1-turn))
     focus.scale.z*=lerp(depth(!!k),1,turn)
     activeFocus=focus
     focus.userData.isolate(bench?.selected??-1,bench?.solo??false)
     if(bench)bench.apply(focus,now,elapsed,reduce.matches,w,h,phase,reportProgress)
     if(!bench&&(!phone||view==='rack')&&t>.1){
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
       focus.rotation.y+=turn+thumb*.19
       focus.rotation.z-=thumb*.052
       focus.rotation.x+=rowArc*.16
       focus.position.y+=h*.045*rowArc*direction
       focus.position.x+=w*turn*.16
     }
     const seat=glide((opening-.75)/.25)
     const spindle=seat<1?Math.sin(seat*Math.PI)*.076:0
     focus.getObjectByName('disc')!.rotation.z=(bench?angle:lerp(carrySpin,angle,turn)+spindle)
     if(guide&&view==='detail'){
       if(!bench)focus.position.y+=h*spread*(phone?.086:.045)
       guide.update(focus,cam,phone,hot,pointerX,pointerY,pivotX(!!k),!!bench,bench?.selected)
     }else focus.userData.highlight(-1)
   }
   optics.setLiveGlass(quality===1&&(theme===1||moving))
   if(post&&view!=='axis'){
     let plane=optics.focusDepth.value

     if(t>0&&activeFocus){
       const subject=activeFocus.userData.parts[bench&&bench.selected>=0?bench.selected:3]
       anchor.copy(subject.position).multiply(activeFocus.scale).applyEuler(activeFocus.rotation).add(activeFocus.position)
       plane=cam.position.z-anchor.z
     }
     post.render(renderer,scene,cam,plane,bench?.selected===-1?0:lerp(1,.46,t)+rowArc*.36,!!theme)
   }else renderer.render(scene,cam)
   continuous=!!(crane.active||rollX!==gripX||rollY!==gripY||swapping||scanning||(easingOut&&(drift||fill))||thumb!==touchTilt||bench?.active||door.active||springs.active||glow!==lightGoal||!!marker&&dwell>0&&dwell<1120||layers.active||extraction.active||transport.active||pan!==px||tilt!==py||(relocking&&age<lockStart+420)||(unlocking&&age<1600)||track<1||cross<1||hover!==Number(!!marker)||(age<700&&goal)||zoom!==goal||high!==top||moving||start!==1||offset!==0||(!drag&&(dx||dy)))
   continuous ||= finding
   if(now-statsTime>500||!continuous){
     statsTime=now
     const mem=renderer.info.memory,calls=renderer.info.render.calls
     const pixels=canvas.width*canvas.height
     const estimate=Math.round(pixels*(8+(post?40.25:0))/1048576)
     host.dataset.renderStats=['光盘阵列',canvas.width+' × '+canvas.height,calls+' 次绘制',mem.textures+' 纹理',mem.geometries+' 几何体',
       '色深缓冲约 '+estimate+' MiB',post&&view!=='axis'?'景深开启':'标准光学',
       auto&&budget.average?budget.average.toFixed(1)+' ms/帧（采样）':''].filter(Boolean).join(' · ')
     if(document.querySelector('dialog[open]'))window.dispatchEvent(new Event('rhine:graphics'))
   }
   if(continuous)request()
   else if(resting){
     clearTimeout(idleTimer)
     const motor=marker&&springs.enabled&&dwell<30000?(dwell<1500?1500-dwell:idle.motorDelay):Infinity
     idleTimer=window.setTimeout(request,Math.min(idle.delay,idle.cameraDelay,motor))
   }
   else if(spin&&view==='detail'&&t>0&&!drag){
     clearTimeout(spinTimer)
     spinTimer=window.setTimeout(request,40)
   }
 }
 function activate(v:string,items:RecordInfo[],n:number,rows:typeof lanes,row:number){
   if(v==='rack'||v==='axis'){lanes=rows;laneIndex=row}
   const sameDisc=at(index)?.slug===items[n]?.slug
   outgoing=v==='detail'&&view==='detail'&&!sameDisc&&!reduce.matches?at(index):undefined
   if(outgoing){
     const forward=(n-items.findIndex(r=>r.slug===outgoing?.slug)+items.length)%items.length
     swapSign=forward>items.length/2?-1:1
   }
   gripX=gripY=rollX=rollY=0
   const extracting=view==='rack'&&v==='detail'&&sameDisc
   const returning=view==='detail'&&v==='rack'&&sameDisc
   // Preserve the exact hovered slot and the filtered atlas while extracting.
   if(!extracting&&!returning&&!(v==='axis'||(view==='axis'&&v==='rack'&&sameDisc)))slot=0
   if(!extracting){pool=items;index=n}
   carryHeight=extracting?lastRaised:height(slot)-dip(slot)
   carryTilt=extracting?lastTilt*hover:0
   carrySpin=extracting?lastSpin*hover:0
   if(!returning)angle=0
   idleSpin=0;thumb=touchTilt=0;continuous=false
   previous=entered=performance.now()
   bench=undefined;activeFocus=undefined;reportProgress=()=>{}
   guide=undefined;hot=pointerX=-1
   expanded=false;lidOpen=true;relocking=returning;unlocking=extracting&&!mobile.matches
   const lock=returning&&Math.max(layers.value,door.value)>.001?425:0
   choreography=unlocking;hingeAudio=extracting;lockAudio=returning
   lockStart=lock+745
   document.body.classList.toggle('extracting',unlocking)
   if(v==='detail'){
     door.snap(0);door.to(1,previous+(unlocking?925:80),unlocking?675:725)
   }else if(returning)door.to(0,previous,400)
   else door.snap(0)
   springs.reset();pointing=false;quietSince=previous;clearTimeout(idleTimer)
   if(returning)layers.to(0,previous,375)
   else layers.snap(0)
   hits.clear()
   view=v;offset=slide=0;dx=dy=0;drag=false
   targetX=targetY=0
   if(v!=='detail')spin=false
   transport.snap(0)
   oldSlot=slot;travel.reset();selectTime=-5000;marker=null;hover=0
   if(first)crane.snap(+(v==='axis'))
   else if(crane.target!==+(v==='axis'))crane.to(+(v==='axis'),previous,v==='axis'?1200:1040)
   if(first){
     extraction.snap(focusGoal());high=+(v==='axis');first=false
   }else if(extraction.target!==focusGoal()){
     extraction.to(focusGoal(),previous+(unlocking?220:lock),unlocking?760:returning?760:630)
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
 document.addEventListener('rhine:reveal',()=>{
   if(view!=='rack')return
   asleep=false;arrival=performance.now();wake()
 })
 reduce.addEventListener('change',()=>{spin=false;request()})
 canvas.addEventListener('webglcontextrestored',()=>{optics.sun.invalidate();request()})
 return {activate,pick,
   search(hrefs:string[],target:string){
     // Moving between results retains the illumination of existing hits.
     if(hrefs.length!==hits.size||hrefs.some((url,i)=>hits.get(url)!==i)){
       hits.clear()
       hrefs.forEach((url,i)=>hits.set(url,i))
       searchTime=performance.now()
     }
     if(target&&!hits.has(target))hits.set(target,0)
     request()
   },
   workshop(progress?: (value:number)=>void){
     bench=progress?new Inspection(host,request):undefined
     reportProgress=progress??(()=>{})
     if(bench){
       choreography=false
       savedOpening=door.target;savedLayers=layers.target
       extraction.snap(1);door.snap(0);layers.snap(1)
       drag=false;dx=dy=0
     }else{
       door.snap(savedOpening);layers.snap(savedLayers)
       arrange()
     }
     fit()
     return bench
   },
   pickPart(x:number,y:number){
     return activeFocus&&guide?guide.pick(activeFocus,cam,x,y):-1
   },
   travelTo(value:number,animate=false){
     if(!bench)return
     if(animate)layers.to(value,performance.now(),870)
     else layers.snap(value)
     request()
   },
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
     if(host.dataset.hardware!=='fallback'||loading[theme])return
     attempts[theme]=0;void loadDetail()
   },
   grip(x:number,y:number){
     if(reduce.matches||quality===3||mobile.matches)return
     gripX=Math.tanh(x/85);gripY=Math.tanh(y/76);request()
   },
   press(value:boolean){
     if(!value){gripX=gripY=0;request()}
     if(view!=='rack'||reduce.matches||mobile.matches)return
     springs.hold(value,performance.now(),slot);request()
   },
   tiltTouch(value:number){
     if(!mobile.matches||view!=='rack'||reduce.matches||quality===3)value=0
     touchTilt=Math.max(-1,Math.min(1,value));request()
   },
   preview(hit:number|null){
     touchSlot(hit)
   },
   mark(node:HTMLElement|null){
     if(marker===node){if(node)request();return}
     marker=node;if(!node)touchSlot(null);previous=performance.now();request()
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
     if(!inPlace)springs.reset()
     if(inPlace)transport.snap(0)
     else transport.to(0,previous,slideTime,slide-transport.value)
     idleSpin=0
     slot=nextSlot;index=n;angle=0;fillAtlas();request()
   },
   changeRow(items:RecordInfo[],n:number,step:number){
     previous=performance.now()
     transport.snap(0)
     returnLift=travel.shift===0?Math.max(0,lastRaised+dip(slot)):height(slot)
     returnSpeed=springs.enabled?Math.max(-1,Math.min(1,springs.speed(slot))):0
     returnLean=lastTilt*hover;returnTurn=lastSpin*hover
     springs.reset();travel.move(step,lanes.length,previous)
     oldSlot=slot
     lanes[laneIndex].base=index-slot
     laneIndex=((laneIndex+step)%lanes.length+lanes.length)%lanes.length
     lanes[laneIndex].base=n
     pool=items;index=n;slot=offset=slide=angle=0
     direction=Math.sign(travel.from);arrival=selectTime=-5000
     fillAtlas();request()
   },
   theme(){
     const next=+(document.documentElement.dataset.theme==='glass')
     if(next===theme)return
     const now=performance.now()
     wave=now-(reduce.matches?0:editionTime*(1-clamp((now-wave)/editionTime)))
     theme=next
     clearTimeout(retryTimer);retryTimer=0
     if(view==='detail')void loadDetail()
     request()
   },
   sleep(value:boolean){
     asleep=value
     if(value){dust.hidden=true;clearTimeout(idleTimer);clearTimeout(spinTimer);cancelAnimationFrame(frame);frame=0}
     else{previous=performance.now();request()}
   },
   aim(x:number,y:number,inside=true){
     if(!frame)previous=performance.now()
     pointing=inside
     if(!reduce.matches&&quality!==3)wake()
     if(reduce.matches||quality===3)return
     targetX=x;targetY=y;request()
   },
   turn(x:number,y:number){if(bench){bench.drag(x,y);return}entered=-5000;drag=true;dx+=x*.009;dy+=y*.009;request()},
   reset(){drag=false;previous=performance.now();dx=Math.atan2(Math.sin(dx),Math.cos(dx));dy=Math.atan2(Math.sin(dy),Math.cos(dy));request()},
   expand(value:boolean,open=lidOpen){
     if(view!=='detail'||bench||(expanded===value&&open===lidOpen))return
     lidOpen=open;expanded=value
     if(host.dataset.hardware!=='loading'||!value)arrange()
   },
   spinTo(value:boolean){spin=value;clearTimeout(spinTimer);request()},
   spinning(){return spin}
 }
}
