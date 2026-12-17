import * as T from 'three'
import {RowMotion,glide,liftAt,rackLamp,rackWave} from './rackMotion'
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
 let entered=-5000,fromZoom=0,frame=0,previous=0,w=0,h=0,asleep=false,first=true
 let spinTimer=0
 // The physical slot and the selected post are independent. Hover changes
 // the selection in place, whereas the wheel moves the lane under the lamp.
 let slot=0,oldSlot=0,slide=0,selectTime=-5000,slideTime=360
 const travel=new RowMotion()
 let lanes=[{items:all,base:0}],laneIndex=0,direction=0
 const laneAt=(n:number)=>lanes[((n%lanes.length)+lanes.length)%lanes.length]
 const labelStrength=(glass:number,distance:number)=>lerp(glass?.105:0,1,1-smooth(Math.abs(distance)))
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
 function art(r:RecordInfo){
   let pair=prints.get(r.slug)
   if(pair)return pair
   if(prints.size>=3){
     const oldest=prints.keys().next().value!
     prints.get(oldest)!.forEach(map=>map.dispose())
     prints.delete(oldest)
   }
   pair=[spine(r),disc(r)]
   prints.set(r.slug,pair)
   return pair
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
   scene.add(focus,ledge)
   return {focus,ledge}
 }
 const details=new Map<number,ReturnType<typeof makeDetail>>()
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
   const ratio=Math.min(devicePixelRatio,Math.sqrt(2073600/(W*H)),2)
   if(renderer.getPixelRatio()!==ratio)renderer.setPixelRatio(ratio)
   if(canvas.width!==Math.floor(W*ratio)||canvas.height!==Math.floor(H*ratio))renderer.setSize(W,H,false)
   w=mobile.matches?Math.max(1.57,W/H*(view==='detail'?1.22:1.48)):Math.max(3.91,1.89*W/H)
   h=w*H/W
   cam.left=-w/2;cam.right=w/2;cam.top=h/2;cam.bottom=-h/2;cam.updateProjectionMatrix()
   request()
 }
 const observer=new ResizeObserver(fit);observer.observe(host)
 function render(now:number){
   frame=0
   if(asleep||document.hidden||!w)return
   const dt=Math.min(.14,Math.max(.003,(now-previous)/1000));previous=now
   const phone=mobile.matches
   const goal=+(view==='detail'||(phone&&view==='rack')),top=+(view==='axis')
   const approach=(a:number,b:number,s:number)=>Math.abs(a-b)<.001||reduce.matches?b:lerp(a,b,1-Math.exp(-s*dt))
   const age=reduce.matches?Infinity:Math.max(0,now-entered)
   zoom=lerp(fromZoom,goal,smooth(age/485))
   high=approach(high,top,6)
   const track=reduce.matches?1:clamp((now-selectTime)/slideTime)
   const cross=travel.update(now,reduce.matches)
   const rowArc=travel.pitch/.116
   const glimpse=Math.sin(track*Math.PI)
   hover=approach(hover,marker?1:0,21)
   offset=slide*(1-glide(track))
   if(!drag){dx=approach(dx,0,7);dy=approach(dy,0,7)}
   const t=zoom,u=smooth(high)
   const start=reduce.matches||view!=='rack'||phone?1:clamp((now-arrival)/720)
   const moving=!reduce.matches&&(now-wave)<550
   const beam=goal&&!phone&&age<700?age/700:cross<1?cross:track<1?track:moving?clamp((now-wave)/550):start
   optics.keyLight.set(lerp(-.36,1.15,beam),Math.sin(beam*Math.PI),hover)
   const skin=(delay:number)=>moving&&(now-wave)<delay?1-theme:theme
   const raise=(delay:number)=>moving?.051*Math.sin(Math.PI*clamp((now-wave-delay+76)/152)):0
   const roll=(i:number)=>start===1?0:-.17*(1-smooth((start-.014*(i+9))/.55))
   const shelfWidth=lerp(1-.045*rowArc,w/13.9,u)
   grid.rotation.set(pitch+u*.365+travel.pitch,yaw+u*.269+travel.yaw,0)
   grid.scale.setScalar(shelfWidth)
   grid.position.set((-w*.309+.675*Math.cos(yaw))*(1-u),
     (.09*h-.5*Math.cos(pitch)+.675*Math.sin(yaw)*Math.sin(pitch))*(1-u)-t*h*2.5,-t*2)
   grid.updateMatrix()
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
   }
   slots.length=0
   if(grid.visible){
     optics.sun.begin()
     getShelf(theme)
     const m=grid.matrix.elements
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
           const lamp=rackLamp(i,lane,cross)*.86
           // Hand the detailed carrier over only after the latch closes.
           if(release>0 && prints.has(item.slug)){
             raised.visible=true
             raised.scale.z=zScale
             raised.position.set(x,y,z)
             raised.userData.setArtwork(...art(item))
             raised.userData.light(release,lamp+.45*release)
             continue
           }
           const id=tiles.get(item.slug)
           transform.makeScale(1,1,zScale).setPosition(x,y,z)
           stock.add(transform,((id??0)+.5)/capacity,lamp,id===undefined?0:fade)
         }
       }
       for(let i=-10;i<capacity-10;i++){
         const delay=(i+10)*13,dist=i+offset
         if(skin(delay)!==k||(i===slot&&t>0))continue
         const selected=i===slot
         const delta=dist-(lerp(oldSlot,slot,change)+offset)
         const growth=cross<1?liftAt(clamp((cross-.48)/.52)):liftAt(track)
         const rising=selected?growth:0
         const falling=!selected&&i===oldSlot&&cross===1?1-smooth(track/.67):0
         const lift=(rising+falling)*(height(dist)+.022*hover)*(1-u)
         const pass=glimpse*.03*Math.exp(-.62*delta*delta)
         const ripple=rackWave(i,0,cross)
         const base=bankLevel(travel.shift,dist)
         const y=base+lift+pass+raise(delay)+roll(i)+ripple
         const light=(1-smooth(Math.abs(delta)/3.4))*(.45+.29*glimpse+.12*hover)+.92*rackLamp(i,0,cross)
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
           const id=tiles.get(at(index+i-slot).slug)!
           const cast=delta>0&&delta<1.7?smooth(1-Math.abs(delta-1)):0
           const repeated=pool.length<4&&Math.abs(i-slot)>pool.length
           stock.add(transform,(id+.5)/capacity,light-.61*cast,labelStrength(k,travel.shift)*(repeated?.69:1))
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
     if(spin&&!drag)angle-=dt*.114
     rotated.set(0,height(slot)-dip(slot),slot*spacing).applyEuler(grid.rotation).add(grid.position);rotated.y+=t*h*2.5
     const scale=phone?Math.min(w*.60,h*(view==='detail'?.81:.64)):Math.min(w*.354,h*.527)
     focus.visible=true;focus.userData.setArtwork(s,d)
     focus.userData.reveal(smooth((age-170)/530))
     focus.position.set(lerp(rotated.x,phone?0:-.216*w,t),lerp(rotated.y,phone?(view==='detail'?0:-.087*h):.012*h,t)+Math.sin(Math.PI*Math.pow(t,.72))*.275+raise(140),lerp(rotated.z,1,t))
     focus.scale.setScalar(lerp(1,scale,t))
     const turn=smooth((zoom-.22)/.78)
     focus.rotation.set(lerp(pitch,.225+dy,turn),lerp(yaw,.277+dx,turn),0)
     if((!phone||view==='rack')&&t>.1){
       shadow.visible=true
       shadow.position.set(focus.position.x+(phone?.019:.046)*scale,focus.position.y-(phone?.026:.064)*scale,-1)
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
   }
   renderer.render(scene,cam)
   if(track<1||cross<1||hover!==Number(!!marker)||(age<700&&goal)||zoom!==goal||high!==top||moving||start!==1||offset!==0||(!drag&&(dx||dy)))request()
   else if(spin&&t>0&&!drag){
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
   view=v;offset=slide=0;dx=dy=0;drag=false;previous=performance.now()
   oldSlot=slot;travel.reset();selectTime=-5000;marker=null;hover=0
   if(first){zoom=+(v==='detail'||mobile.matches&&v==='rack');high=+(v==='axis');first=false}
   entered=previous;fromZoom=zoom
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
 canvas.addEventListener('webglcontextrestored',request)
 return {activate,pick,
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
     slot=nextSlot;index=n;angle=0;fillAtlas();request()
   },
   changeRow(items:RecordInfo[],n:number,step:number){
     previous=performance.now()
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
   sleep(value:boolean){asleep=value;if(!value)request()},
   turn(x:number,y:number){entered=-5000;drag=true;dx+=x*.009;dy+=y*.009;request()},
   reset(){drag=false;dx=Math.atan2(Math.sin(dx),Math.cos(dx));dy=Math.atan2(Math.sin(dy),Math.cos(dy));request()},
   toggle(){spin=!spin;request();return spin},
   spinning(){return spin}
 }
}
