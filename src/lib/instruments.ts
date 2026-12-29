import * as T from 'three'
import {loadBatches} from './labMesh'
import {grade} from './preferences'

const labels:Record<string,string>={
 frame:'底座与导轨',tray:'光驱托盘',pickup:'激光读取头',glass:'透明护罩',disc:'光学盘片',
 core:'定子铁芯',rotor:'转子与磁钢',winding:'铜绕组',encoder:'编码器板',
 logic:'逻辑控制区',power:'功率桥',ports:'接插件',board:'电路板',probe:'测试探针',
 base:'机座',left:'左轮',right:'右轮',sensor:'循迹传感器',tube:'直管支架',ball:'钢球',
 yaw:'回转台',camera:'相机模组',arm:'大臂',wrist:'前臂',hand:'末端执行器',jawA:'左夹爪',jawB:'右夹爪',
 shell:'手柄壳体',stickA:'左摇杆',stickB:'右摇杆',keys:'按键'
}
const clamp=T.MathUtils.clamp
const ease=(n:number)=>T.MathUtils.smoothstep(n,0,1)

export async function install(dialog:HTMLDialogElement,id:string,signal:AbortSignal){
 const get=<E extends HTMLElement=HTMLElement>(s:string)=>dialog.querySelector<E>(s)!
 const batches=await loadBatches(id,signal)
 if(signal.aborted)return
 // A fresh canvas also handles recovery after a context loss.
 const old=get<HTMLCanvasElement>('canvas'),canvas=old.cloneNode() as HTMLCanvasElement
 old.replaceWith(canvas)
 const slow=matchMedia('(prefers-reduced-motion:reduce)')
 const power=grade()===3
 const renderer=new T.WebGLRenderer({canvas,alpha:true,antialias:!power})
 renderer.setPixelRatio(Math.min(devicePixelRatio,power?1:1.75))
 renderer.toneMapping=T.ACESFilmicToneMapping
 renderer.toneMappingExposure=1.15
 const scene=new T.Scene(),root=new T.Group()
 const camera=new T.OrthographicCamera(-1,1,1,-1,.05,10)
 camera.position.z=4
 scene.add(root,new T.HemisphereLight(0xf2f8ff,0x91abc9,1.25))
 function lamp(x:number,y:number,z:number,color:number,strength:number){
   const light=new T.DirectionalLight(color,strength)
   light.position.set(x,y,z);scene.add(light)
 }
 lamp(-2,4,2,0xffedd5,2.55)
 lamp(1,.4,-.75,0x8dccff,3.4)
 lamp(1,-.4,2,0xbfdcff,.84)
 // The reflected light strips and pole field use local part coordinates.
 const electrical={value:0}
 const m:Record<string,T.Mesh<T.BufferGeometry,T.MeshStandardMaterial>>={}
 for(const [name,geo] of Object.entries(batches)){
   const transparent=name==='glass',color=geo.getAttribute('color')
   const values=new Float32Array(color.count*3),linear=new T.Color()
   for(let i=0;i<color.count;i++)
     linear.fromBufferAttribute(color,i).convertSRGBToLinear().toArray(values,3*i)
   geo.setAttribute('color',new T.BufferAttribute(values,3))
   const mat=new T.MeshStandardMaterial({vertexColors:true,roughness:transparent?.18:.36,
     metalness:transparent?.05:.32,transparent,opacity:transparent?.24:1,depthWrite:!transparent,side:transparent?T.DoubleSide:T.FrontSide})
   if(!power){
     const effect=({winding:1,glass:2,disc:3,pickup:4} as Record<string,number>)[name]||0
     mat.customProgramCacheKey=()=>String(effect)
     mat.onBeforeCompile=shader=>{
       shader.uniforms.electrical=electrical
       shader.vertexShader='varying vec3 part;\n'+shader.vertexShader.replace('#include <begin_vertex>',
         '#include <begin_vertex>\n part=position;')
       shader.fragmentShader='varying vec3 part; uniform float electrical;\n'+shader.fragmentShader.replace('#include <opaque_fragment>',`
         vec3 r=reflect(-normalize(vViewPosition),normal);
         float band=dot(r,normalize(vec3(.45,.85,-.18)));
         float strip=exp(-105.*pow(abs(band-.42),2.))+.5*exp(-300.*pow(abs(band+.53),2.));
         float grazing=pow(1.-abs(normal.z),3.);
         outgoingLight+=vec3(.54,.75,1.)*(.18*strip+.09*grazing)*(.35+diffuseColor.g);
         #if ${effect} == 1
           float field=cos(14.*atan(part.y,part.x)-electrical);
           outgoingLight+=mix(vec3(.02,.19,.48),vec3(.46,.13,.01),step(0.,field))*pow(abs(field),4.);
         #elif ${effect} == 2
           outgoingLight+=vec3(.45,.77,1.)*(.7*strip+.45*grazing);
           diffuseColor.a+=.24*strip+.42*grazing;
         #elif ${effect} == 3
           float axis=atan(part.z,part.x)+r.x;
           outgoingLight+=.19*(.55+.45*cos(vec3(0.,2.,4.)+21.*length(part.xz)))*pow(abs(cos(axis)),14.);
         #elif ${effect} == 4
           if(diffuseColor.b>.93)outgoingLight+=vec3(.09,.48,1.);
         #endif
         #include <opaque_fragment>
       `)
     }
   }
   const mesh=m[name]=new T.Mesh(geo,mat)
   mesh.name=name;root.add(mesh)
 }
 const names=Object.keys(m)
 function attach(parent:string,...children:string[]){for(const child of children)m[parent].add(m[child])}
 if(id==='reader')attach('tray','disc')
 if(id==='balance')attach('tube','glass','ball')
 if(id==='gimbal')attach('yaw','camera')
 if(id==='arm'){
   attach('yaw','arm');attach('arm','wrist');attach('wrist','hand');attach('hand','jawA','jawB')
 }
 const play=get('button[data-play]'),split=get('[data-split]'),solo=get('[data-isolate]')
 const label=get('#unit-label'),value=get('#unit-value'),reader=document.querySelector<HTMLElement>('.reader')
 const track=get<HTMLInputElement>('[data-track]')
 track.hidden=id!=='reader'||!dialog.matches(':modal')
 track.addEventListener('input',()=>{
   if(reader)reader.scrollTop=track.valueAsNumber*.001*(reader.scrollHeight-reader.clientHeight)
   request()
 },{signal})
 const scope=get('.scope'),waves=scope.querySelectorAll('polyline'),vector=scope.querySelector('line')!
 scope.hidden=id!=='motor'
 let dragging=false,moved=false,downX=0,downY=0,x=0,y=0,turn=0,tilt=0
 let time=0,paused=slow.matches||power,spread=0,opened=false,isolate=false,selected='',over=''
 let frame=0,last=0,ball=0,velocity=0,wheelL=0,wheelR=0
 const ray=new T.Raycaster(),mouse=new T.Vector2()
 const setText=(el:HTMLElement,s:string)=>{if(el.textContent!==s)el.textContent=s}
 function controls(){
   play.textContent=paused?'运行':'暂停'
   split.setAttribute('aria-pressed',String(opened))
   split.textContent=opened?'合拢':'分解'
   solo.setAttribute('aria-pressed',String(isolate))
   solo.textContent=isolate?'显示全部':'单独显示'
   solo.toggleAttribute('disabled',!selected)
   label.textContent=labels[selected||over]||'总成　/　'+names.length+' 组'
   for(const name of names){
     const material=m[name].material
     const dim=isolate&&selected!==name
     material.color.setHex(dim?0x000000:0xffffff)
     // Keep child transforms intact when the parent mesh is isolated.
     material.visible=!dim
     material.emissive.setHex(name===selected?0x804200:name===over?0x185175:0)
   }
   request()
 }
 function interact(e:PointerEvent){
   const rect=canvas.getBoundingClientRect()
   mouse.set((e.clientX-rect.left)*2/rect.width-1,1-(e.clientY-rect.top)*2/rect.height)
   x=clamp(mouse.x,-1,1);y=clamp(mouse.y,-1,1)
   ray.setFromCamera(mouse,camera)
   const contacts=ray.intersectObject(root).filter(i=>!isolate||selected===i.object.name)
   const hit=contacts.find(i=>i.object.name!=='glass')??contacts[0]
   over=hit?.object.name||''
   controls()
 }
 canvas.addEventListener('pointerdown',e=>{
   canvas.setPointerCapture(e.pointerId);dragging=true;moved=false
   downX=e.clientX;downY=e.clientY;interact(e)
 })
 canvas.addEventListener('pointermove',e=>{
   if(dragging){
     const dx=e.clientX-downX,dy=e.clientY-downY
     if(!moved&&Math.hypot(dx,dy)<4)return
     moved=true;turn+=dx*.009;tilt=clamp(tilt+dy*.008,-1.7,1.7)
     downX=e.clientX;downY=e.clientY;request()
   }else interact(e)
 })
 canvas.addEventListener('pointerup',e=>{
   dragging=false
   if(!moved){interact(e);selected=over===selected?'':over;if(!selected)isolate=false}
   controls()
 })
 canvas.addEventListener('lostpointercapture',()=>{dragging=false;request()})
 canvas.addEventListener('pointerleave',()=>{if(!dragging){over='';x=y=0;controls()}})
 canvas.addEventListener('keydown',e=>{
   const dir=({ArrowLeft:-1,ArrowRight:1,ArrowUp:-1,ArrowDown:1} as Record<string,number>)[e.key]
   if(dir){e.preventDefault();if(e.key==='ArrowLeft'||e.key==='ArrowRight')turn+=dir*.16;else tilt+=dir*.16}
   else if(e.key==='Enter'){selected=names[(names.indexOf(selected)+1)%names.length]}
   controls()
 })
 play.addEventListener('click',()=>{paused=!paused;last=0;controls()},{signal})
 split.addEventListener('click',()=>{opened=!opened;controls()},{signal})
 solo.addEventListener('click',()=>{isolate=!isolate;controls()},{signal})
 get('[data-reset]').addEventListener('click',()=>{
   turn=tilt=time=wheelL=wheelR=ball=velocity=x=y=0
   selected=over='';opened=isolate=false;controls()
 },{signal})
 function waveform(theta:number){
   waves.forEach((line,i)=>{
     const pts=Array.from({length:67},(_,k)=>[k*2,25+16*Math.sin(k*.12-theta+i*2*Math.PI/3)].join(','))
     line.setAttribute('points',pts.join(' '))
   })
   vector.setAttribute('x2',String(162+19*Math.cos(theta)))
   vector.setAttribute('y2',String(25-19*Math.sin(theta)))
 }
 function pose(dt:number){
   const sin=Math.sin,osc=sin(time*1.35),s=spread
   const steady=slow.matches
   root.rotation.set(tilt+(id==='reader'?.66:id==='pcb'||id==='motor'?.19:.32),
     turn+(id==='pcb'?-.16:id==='motor'?-.44:-.39)+(steady?0:.06*osc),0)
   root.scale.setScalar((id==='reader'?.83:id==='arm'?.89:1)*(1-.13*s))
   if(id==='motor'){
     m.rotor.rotation.z=time*.155
     m.rotor.position.z=-.32*s;m.encoder.position.z=-.52*s
     m.winding.position.z=.21*s
     root.rotation.y-=s*.46
     const theta=m.rotor.rotation.z*14
     electrical.value=theta
     waveform(theta)
     setText(value,'U  V  W　/　θe '+Math.round(theta*180/Math.PI%360)+'°')
   }else if(id==='reader'){
     const progress=reader?clamp(reader.scrollTop/Math.max(1,reader.scrollHeight-reader.clientHeight),0,1):0
     if(!track.hidden)track.value=String(Math.round(progress*1000))
     const init=slow.matches||power?1:ease(time/1.32)
     m.tray.position.z=.42*(1-init)+.29*s
     m.disc.rotation.y=-Math.max(0,time-1.25)*ease((time-1.25)/.8)*2.6
     m.disc.position.y=.17*s
     m.glass.position.y=.38*s
     m.glass.position.z=-.42*(1-ease((init-.54)/.46))
     m.pickup.position.set(.098+.213*progress,.26*s,0)
     setText(value,'TRACK　'+(progress*100).toFixed(1)+' %')
   }else if(id==='pcb'){
     m.logic.position.z=.19*s;m.power.position.z=.12*s;m.ports.position.z=.06*s
     const target=selected||over
     const pos=target==='logic'?[-.18,0,.06]:target==='power'?[.1,0,.06]:target==='board'?[-.22,-.178,.019]:[.344,.156,.053]
     m.probe.position.set(pos[0],pos[1],pos[2]+(target&&target!=='probe'?m[target].position.z:m.ports.position.z)+.018+.014*osc)
     setText(value,'X '+Math.round(pos[0]*1000)+'　Y '+Math.round(pos[1]*1000))
   }else if(id==='gimbal'){
     m.camera.position.y=.058+.18*s
     m.yaw.position.y=.11*s
     m.yaw.rotation.y=.32+x*.91+.32*osc
     m.camera.rotation.x=-.17-y*.64+.14*sin(time*1.7)
     setText(value,'PAN '+Math.round(m.yaw.rotation.y*57.3)+'°　TILT '+Math.round(m.camera.rotation.x*57.3)+'°')
   }else if(id==='arm'){
     m.arm.position.y=-.097+.082*s
     m.wrist.position.y=.318+.044*s
     m.hand.position.y=.257+.038*s
     m.yaw.rotation.y=.39+x*.68
     m.arm.rotation.z=.57+.21*osc
     m.wrist.rotation.z=-1.55+.41*y+.31*osc
     m.hand.rotation.z=-1.41-.46*osc
     m.jawA.position.x=-(dragging?.024:.052+.014*osc)-.053*s
     m.jawB.position.x=-m.jawA.position.x
     setText(value,dragging?'GRIP　闭合':'GRIP　待命')
   }else if(id==='pad'){
     m.stickA.position.set(-.229,.049,.08+.13*s)
     m.stickB.position.set(.229,.049,.08+.13*s)
     m.stickA.rotation.set(-y*.46,x*.46,0)
     m.stickB.rotation.set(.13*osc,-x*.39,0)
     m.keys.position.z=(dragging?-.023:0)+s*.1;m.board.position.z=-s*.19
     setText(value,'X '+x.toFixed(2)+'　Y '+y.toFixed(2))
   }else{
     const steer=x+.25*osc
     wheelL+=dt*(1.1+steer);wheelR+=dt*(1.1-steer)
     m.left.position.x=-.347-.13*s;m.right.position.x=.347+.13*s
     m.left.rotation.x=wheelL;m.right.rotation.x=wheelR
     if(id==='balance'){
       root.position.y=-.099
       const angle=-.14*x+.07*osc
       m.tube.position.y=.263+.106*s
       m.tube.rotation.z=angle
       velocity+=(4*angle-1.7*velocity-2.4*ball)*dt
       ball=clamp(ball+velocity*dt,-.434,.434)
       m.ball.position.set(ball,.049+.095*s,.056)
       setText(value,'α '+(angle*57.3).toFixed(1)+'°')
     }else{
       m.sensor.position.z=.14*s
       root.rotation.y+=steer*.29
       setText(value,'L '+(1.1+steer).toFixed(2)+'　R '+(1.1-steer).toFixed(2))
     }
   }
 }
 function request(){
   if(!frame&&!signal.aborted&&!document.hidden)frame=requestAnimationFrame(render)
 }
 function render(now:number){
   frame=0
   if(signal.aborted||!dialog.open)return
   const dt=last?Math.min(.06,(now-last)*.001):0
   if(!paused&&dt<(power?.05:.03)&&dt>0){request();return}
   last=now
   if(!paused)time+=dt
   const target=Number(opened)
   spread=slow.matches||Math.abs(spread-target)<.002?target:T.MathUtils.damp(spread,target,10,dt)
   pose(paused?0:dt)
   renderer.render(scene,camera)
   if(!paused||spread!==target)request()
 }
 function resize(){
   const w=canvas.clientWidth,h=canvas.clientHeight
   if(!w||!h)return
   renderer.setSize(w,h,false)
   const scale=.59/Math.min(w,h)
   camera.left=-w*scale;camera.right=w*scale;camera.top=h*scale;camera.bottom=-h*scale
   camera.updateProjectionMatrix();request()
 }
 const size=new ResizeObserver(resize)
 size.observe(canvas)
 if(id==='reader')reader?.addEventListener('scroll',request,{signal,passive:true})
 document.addEventListener('visibilitychange',()=>{last=0;request()},{signal})
 slow.addEventListener('change',()=>{if(slow.matches){paused=true;controls()}},{signal})
 signal.addEventListener('abort',()=>{
   size.disconnect();cancelAnimationFrame(frame)
   for(const mesh of Object.values(m)){mesh.geometry.dispose();mesh.material.dispose()}
   renderer.dispose();renderer.forceContextLoss()
 },{once:true})
 resize();controls()
}
