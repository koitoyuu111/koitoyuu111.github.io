import * as T from 'three'
import {loadBatches} from './labMesh'
import {grade,session} from './preferences'
import type {Sample} from './focStation'
import {motorFinish} from './motorFinish'
import {motorDiagram} from './motorDiagram'
import {sectionPass,vectors} from './motorStudy'

const labels:Record<string,string>={bearing:'双轴承',leads:'三相线',core:'定子铁芯',rotor:'转子与磁钢',winding:'铜绕组',encoder:'编码器板'}
const clamp=T.MathUtils.clamp
export async function install(dialog:HTMLElement,id:string,signal:AbortSignal){
 const get=<E extends HTMLElement=HTMLElement>(s:string)=>dialog.querySelector<E>(s)!
 const batches=await loadBatches(id,signal)
 if(signal.aborted)return
 const canvas=get<HTMLCanvasElement>('canvas')
 const slow=matchMedia('(prefers-reduced-motion:reduce)')
 let power=grade()===3
 const renderer=new T.WebGLRenderer({canvas,alpha:true,antialias:true,stencil:true})
 renderer.localClippingEnabled=true
 const plane=new T.Plane(new T.Vector3(-.88,0,-.475).normalize(),1)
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
 const electrical={value:0},visual={value:0},currents={value:new T.Vector3()}
 const diagnostic={value:0},economy={value:+power}
 const m:Record<string,T.Mesh<T.BufferGeometry,T.MeshStandardMaterial>>={}
 for(const [name,geo] of Object.entries(batches)){
   const color=geo.getAttribute('color')
   if(!(color.array instanceof Float32Array)){
   const values=new Float32Array(color.count*3),linear=new T.Color()
   for(let i=0;i<color.count;i++)
     linear.fromBufferAttribute(color,i).convertSRGBToLinear().toArray(values,3*i)
   geo.setAttribute('color',new T.BufferAttribute(values,3))
   }
   const mat=motorFinish(name,plane,{electrical,visual,currents,diagnostic,economy})
   const mesh=m[name]=new T.Mesh(geo,mat)
   mesh.name=name;root.add(mesh)
 }
 const section=sectionPass(scene,m,plane)
 const names=Object.keys(m)
 const field=get<HTMLSelectElement>('[data-field]'),fault=get<HTMLSelectElement>('[data-fault]')
 const toggle=get<HTMLButtonElement>('[data-vectors]')
 const legend=get('#vector-legend')
 const diagram=motorDiagram(dialog.querySelector<SVGSVGElement>('#motor-diagram')!)
 let showing=false
 let sync=false,sample:Sample|undefined
 const dial=get('#rotor-state'),status=get('#motor-status')
 const lead=dialog.querySelector<SVGSVGElement>('.leader')!
 const play=get('button[data-play]'),split=get('[data-split]'),solo=get('[data-isolate]')
 const label=get('#unit-label'),value=get('#unit-value')
 const scope=get('.scope'),waves=scope.querySelectorAll('polyline'),vector=scope.querySelector('line')!
 scope.hidden=false
 let dragging=false,moved=false,downX=0,downY=0,turn=0,tilt=0
 let paused=slow.matches||power,spread=0,opened=false,isolate=false,selected='',over=''
 let moving=false,interactive=false
 let adaptive=1,measured=0,duration=0,statsAt=0,mean=0,auto=grade()===0
 let frame=0,last=0,actualQ=0,actualRpm=0
 let level=0,zoom=1,cutPosition=1,previousTheta=NaN,pending:PointerEvent|undefined,phase=0
 const ray=new T.Raycaster(),mouse=new T.Vector2()
 const setText=(el:HTMLElement,s:string)=>{if(el.textContent!==s)el.textContent=s}
 function controls(){
   play.textContent=paused?'运行':'暂停'
   split.setAttribute('aria-pressed',String(opened))
   split.textContent=opened?'合拢':'分解'
   solo.setAttribute('aria-pressed',String(isolate))
   solo.textContent=isolate?'显示全部':'单独显示'
   solo.toggleAttribute('disabled',!selected)
   pick.value=selected
   if(details[selected||over])get('#unit-help').textContent=details[selected||over]
   else get('#unit-help').textContent=originalHelp
   label.textContent=labels[selected||over]||'总成　/　'+names.length+' 组'
   toggle.setAttribute('aria-pressed',String(showing))
   request()
 }
 function interact(e:PointerEvent){
   const rect=canvas.getBoundingClientRect()
   mouse.set((e.clientX-rect.left)*2/rect.width-1,1-(e.clientY-rect.top)*2/rect.height)
   ray.setFromCamera(mouse,camera)
   const contacts=ray.intersectObjects(Object.values(m),false).filter(i=>plane.distanceToPoint(i.point)>=0&&(!isolate||selected===i.object.name))
   const hit=contacts[0]
   const choice=hit?.object.name||''
   if(over!==choice){over=choice;controls()}

 }
 canvas.addEventListener('pointerdown',e=>{
   pending=undefined;canvas.setPointerCapture(e.pointerId);dragging=true;moved=false
   downX=e.clientX;downY=e.clientY;interact(e);request()
 },{signal})
 canvas.addEventListener('pointermove',e=>{
   if(dragging){
     const dx=e.clientX-downX,dy=e.clientY-downY
     if(!moved&&Math.hypot(dx,dy)<4)return
     moved=true;turn+=dx*.009;tilt=clamp(tilt+dy*.008,-1.7,1.7)
     downX=e.clientX;downY=e.clientY;request()
   }else{pending=e;request()}
 },{signal})
 canvas.addEventListener('pointerup',e=>{
   dragging=false
   if(!moved){interact(e);selected=over===selected?'':over;if(!selected)isolate=false}
   controls()
 },{signal})
 canvas.addEventListener('lostpointercapture',()=>{dragging=false;request()},{signal})
 canvas.addEventListener('pointerleave',()=>{if(!dragging){pending=undefined;over='';controls()}},{signal})
 canvas.addEventListener('keydown',e=>{
   const dir=({ArrowLeft:-1,ArrowRight:1,ArrowUp:-1,ArrowDown:1} as Record<string,number>)[e.key]
   if(dir){e.preventDefault();if(e.key==='ArrowLeft'||e.key==='ArrowRight')turn+=dir*.16;else tilt+=dir*.16}
   else if(e.key==='Enter'){selected=names[(names.indexOf(selected)+1)%names.length]}
   else return
   controls()
 },{signal})
 canvas.addEventListener('wheel',e=>{
   e.preventDefault();zoom=clamp(zoom*Math.exp(-e.deltaY*.001),.6,2.6)
   magnify.value=String(Math.round(100*zoom));request()
 },{signal,passive:false})
 toggle.addEventListener('click',()=>{showing=!showing;controls()},{signal})
 play.addEventListener('click',()=>{paused=!paused;last=0;controls()},{signal})
 split.addEventListener('click',()=>{setLevel(opened?0:1);controls()},{signal})
 solo.addEventListener('click',()=>{isolate=!isolate;controls()},{signal})
 get('[data-reset]').addEventListener('click',()=>{
   turn=tilt=0;showing=false
   selected=over='';isolate=false;setLevel(0);phase=0;previousTheta=NaN;resetInputs();controls()
 },{signal})
 const originalHelp=get('#unit-help').textContent||''
 const pick=get<HTMLSelectElement>('[data-choose]')
 const splitRange=get<HTMLInputElement>('[data-explode]'),magnify=get<HTMLInputElement>('[data-zoom]'),cut=get<HTMLInputElement>('[data-cut]')
 const panel=get('#machine-controls')
 function setLevel(v:number){level=v;opened=v>0;splitRange.value=String(v*100)}
 const details:Record<string,string>={encoder:'MT6835 · 21 位角度反馈',winding:'24 槽 · 漆包铜线',rotor:'28 极 · 外转子磁钢',
   bearing:'双轴承 · 支撑转轴',core:'定子叠片 · 磁通回路',leads:'U / V / W · 三相引出'}
 pick.replaceChildren(new Option('选择部件',''),...names.map(n=>new Option(labels[n]||n,n)))
 pick.onchange=()=>{selected=pick.value;isolate=false;controls()}
 splitRange.oninput=()=>{setLevel(splitRange.valueAsNumber/100);controls()}
 magnify.oninput=()=>{zoom=magnify.valueAsNumber/100;request()}
 cut.oninput=()=>{cutPosition=cut.valueAsNumber/100;request()}
 panel.replaceChildren()
 const knobs:Record<string,number>={}
 const defaults=new Map<HTMLInputElement,number>()
 function knob(key:string,title:string,low:number,high:number,initial:number){
   const l=document.createElement('label'),input=document.createElement('input'),out=document.createElement('output')
   input.type='range';input.min=String(low);input.max=String(high);input.value=String(initial)
   defaults.set(input,initial);knobs[key]=initial;out.textContent=String(initial)
   input.oninput=()=>{knobs[key]=input.valueAsNumber;out.textContent=input.value;request()}
   l.append(title,input,out);panel.append(l)
 }
   knob('speed','转速 rpm',-60,60,2);knob('q','Iq 目标',-10,10,3)
   const mode=document.createElement('select')
   mode.ariaLabel='矢量显示'
   for(const name of ['UVW','Clarke αβ','Park dq','SVPWM','编码器','电流环','速度环'])mode.add(new Option(name))
   mode.onchange=()=>{request()};panel.append(mode)
 function resetInputs(){
   actualQ=actualRpm=0;zoom=cutPosition=1;cut.value=magnify.value='100'
   defaults.forEach((v,input)=>{input.value=String(v);input.dispatchEvent(new Event('input'))})
   mode.selectedIndex=field.selectedIndex=fault.selectedIndex=0
 }
 const snapshot=()=>[turn,tilt,level,zoom,cutPosition,selected,Number(isolate),knobs.speed,knobs.q,mode.selectedIndex,Number(paused),phase,field.selectedIndex,fault.selectedIndex,actualRpm,actualQ,+showing].join(',')
 const state=new URL(location.href).searchParams.get('pose')||session.getItem('foc.motor')
 if(state){
   const [a,b,c,d,e,f,g,...extra]=state.split(',')
   if([a,b,c,d,e].every(n=>Number.isFinite(Number(n)))){
     turn=+a;tilt=+b;setLevel(clamp(+c,0,1));zoom=clamp(+d,.6,2.6);cutPosition=clamp(+e,-1,1)
     selected=names.includes(f)?f:'';isolate=!!selected&&g==='1'
     if(extra.length>=9&&extra.every(v=>Number.isFinite(+v))){
       const [rpm,iq,index,freeze,rot,color,err,v,q]=extra.map(Number)
       Array.from(defaults.keys()).forEach((el,i)=>{el.value=String(i?iq:rpm);el.dispatchEvent(new Event('input'))})
       mode.selectedIndex=clamp(index,0,6);field.selectedIndex=clamp(color,0,3);fault.selectedIndex=clamp(err,0,2)
       showing=extra[9]==='1';paused=!!freeze||slow.matches;phase=rot%(Math.PI*2)
       actualRpm=clamp(v,-60,60);actualQ=clamp(q,-10,10)
     }
   }
 }
 magnify.value=String(zoom*100);cut.value=String(cutPosition*100);setLevel(level)
 get('[data-link]').onclick=async()=>{
   const link=new URL('/foc/?tab=motor',location.href)
   link.searchParams.set('pose',snapshot())
   try{await navigator.clipboard.writeText(link.href);get('[data-link]').textContent='已复制'}catch{prompt('分享链接',link.href)}
 }
 get('[data-link]').textContent='分享视角'
 get('[data-image]').onclick=()=>{
   renderer.render(scene,camera)
   const pic=document.createElement('canvas');pic.width=canvas.width;pic.height=canvas.height+56
   const ctx=pic.getContext('2d')!;ctx.fillStyle='#162434';ctx.fillRect(0,0,pic.width,pic.height)
   ctx.drawImage(canvas,0,0);ctx.fillStyle='#e8edf1';ctx.font='15px monospace'
   ctx.fillText('KOITOYUU / '+get('#unit-code').textContent+' / '+label.textContent,16,pic.height-21,pic.width-32)
   const a=document.createElement('a');a.href=pic.toDataURL();a.download=id+'-inspection.png';a.click()
 }
 field.onchange=fault.onchange=()=>{previousTheta=NaN;request()}
 dialog.addEventListener('motor:input',event=>{
   const detail=(event as CustomEvent<{sample?:Sample,sync:boolean}>).detail
   sample=detail.sample
   if(sync!==detail.sync){
     sync=detail.sync
     previousTheta=NaN;last=0;resize()
   }
   request()
 },{signal})
 const leaderPath=lead.querySelector('path')!,dot=lead.querySelector('circle')!,tag=lead.querySelector('text')!
 const point=new T.Vector3()
 function leader(){
   const name=selected||over
   lead.style.visibility=name?'visible':'hidden'
   if(!name)return
   const w=canvas.clientWidth,h=canvas.clientHeight
   const mesh=m[name]
   const radius=({encoder:.13,core:.15,winding:.26,bearing:.08,rotor:.38,leads:.22} as Record<string,number>)[name]
   const offset=name==='encoder'?-.16:name==='leads'?-.14:.085
   point.set(0,name==='leads'?-radius:radius,offset)
   if(name==='rotor')point.applyAxisAngle(axis,-mesh.rotation.z)
   mesh.localToWorld(point);point.project(camera)
   const x=(point.x+1)*w/2,y=(1-point.y)*h/2
   const tx=clamp(x<w*.5?w-98:26,16,w-72),ty=clamp(y-36,75,h-92)
   dot.setAttribute('cx',String(x));dot.setAttribute('cy',String(y))
   leaderPath.setAttribute('d','M'+x+' '+y+' L'+(tx+32)+' '+ty+' H'+tx)
   tag.setAttribute('x',String(tx));tag.setAttribute('y',String(ty-6));tag.textContent='0'+(names.indexOf(name)+1)+'  '+labels[name]
 }
 const axis=new T.Vector3(0,0,1)
 let previousAmp=NaN
 function waveform(theta:number,q:number,err:number){
   const v=vectors(theta,q,err)
   waves.forEach((line,i)=>{
     const pts=Array.from({length:67},(_,k)=>{
       const amplitude=err===1&&!i?0:clamp(q,-10,10)*1.9
       return [k*2,25+amplitude*Math.sin(theta-(66-k)*.12-i*2*Math.PI/3)].join(',')
     })
     line.setAttribute('points',pts.join(' '))
   })
   const length=19/Math.max(10,Math.hypot(v.a,v.b))
   vector.setAttribute('x2',String(162+length*v.a))
   vector.setAttribute('y2',String(25-length*v.b))
 }
 const degrees=(a:number)=>((a*180/Math.PI%360+360)%360).toFixed(1)+'°'
 const center=new T.Vector3()
 const focusScale:Record<string,number>={encoder:1.92,core:1.43,winding:1.18,bearing:2.05,rotor:1.09,leads:1.36}
 let viewAngle=0
 // Inspection keeps its own clock, even while simulation or replay is paused.
 function inspect(dt:number){
   moving=false
   function ease(from:number,to:number,rate=10){
     if(slow.matches||Math.abs(to-from)<.001)return to
     moving=true
     return T.MathUtils.damp(from,to,rate,dt)
   }
   spread=ease(spread,level,6)
   const stage=(start:number,end:number)=>T.MathUtils.smoothstep(spread,start,end)
   m.encoder.position.z=-.52*stage(0,.57)
   m.leads.position.z=-.19*stage(.08,.66)
   m.rotor.position.z=-.32*stage(.18,.79)
   m.winding.position.z=.21*stage(.33,.96)
   m.bearing.position.z=.10*stage(.45,1)
   viewAngle=ease(viewAngle,selected==='encoder'||selected==='leads'?Math.PI+.18+spread*.35:0,8)
   root.rotation.set(tilt+.19,turn-.44-spread*.46+viewAngle,0)
   root.scale.setScalar(zoom*(1-.18*spread))
   center.set(0,selected==='leads'?-.22:0,selected==='encoder'?-.16:selected==='leads'?-.14:0)
   if(selected)center.add(m[selected].position).multiplyScalar(root.scale.x).applyEuler(root.rotation)
   root.position.x=ease(root.position.x,-center.x-(showing&&!scope.hidden&&canvas.clientWidth>=260?.083:0))
   root.position.y=ease(root.position.y,-center.y)
   const scale=ease(camera.zoom,focusScale[selected]||1,8)
   if(camera.zoom!==scale){camera.zoom=scale;camera.updateProjectionMatrix()}
   for(const name of names){
     const mat=m[name].material
     const active=name===selected,hover=name===over&&!active
     const shade=ease(mat.color.r,active||!selected?1:isolate?0:hover?.9:.63,15)
     mat.color.setScalar(shade)
     mat.visible=shade>0
     mat.emissive.setRGB(
       ease(mat.emissive.r,active?.031:hover?.004:0,14),
       ease(mat.emissive.g,active?.018:hover?.027:0,14),
       ease(mat.emissive.b,active?.009:hover?.057:0,14))
   }
   // The cutting plane follows the assembly as it zooms and recentres.
   plane.constant=cutPosition===1?4:cutPosition*.75*root.scale.x-plane.normal.dot(root.position)
   section.update(cutPosition<1)
 }
 function pose(dt:number){
   if(!sync){
     const before=actualRpm
     actualQ=T.MathUtils.damp(actualQ,knobs.q,9,dt)
     actualRpm=T.MathUtils.damp(actualRpm,knobs.speed,3.4,dt)
     if(Math.abs(actualQ-knobs.q)<.001)actualQ=knobs.q
     if(Math.abs(actualRpm-knobs.speed)<.001)actualRpm=knobs.speed
     phase=(phase+(knobs.speed*dt+(before-actualRpm)/3.4)*Math.PI/30)%(2*Math.PI)
   }
   const angle=sync?sample?.angle:phase, q=sync?sample?.iq:actualQ
   const err=sync?0:fault.selectedIndex
   m.rotor.rotation.z=angle??0
   const theta=m.rotor.rotation.z*14
   const v=vectors(theta,q??0,err)
   currents.value.set(v.u,v.v,v.w)
   visual.value=sync&&(angle==null||q==null)&&field.selectedIndex>=2?0:field.selectedIndex
   electrical.value=Math.atan2(v.b,v.a)
   const unavailable=angle==null||q==null
   if(scope.hidden!==unavailable)scope.hidden=unavailable
   if(!unavailable&&(theta!==previousTheta||previousAmp!==q)){
     previousTheta=theta;previousAmp=q??0;waveform(theta,q??0,err)
   }
   diagnostic.value=+(showing&&!scope.hidden)
   diagram(!!diagnostic.value,v,theta)
   if(legend.hidden===!!diagnostic.value)legend.hidden=!diagnostic.value
   if(toggle.disabled!==unavailable){
     toggle.disabled=unavailable
     toggle.title=unavailable?'需要转速和 Iq 信号':'显示电角度、相电流和合成电流'
   }
   if(sync){
     setText(status,sample?sample.t.toFixed(4)+' s':'等待数据')
     setText(value,!sample?'等待波形…':(sample.rpm==null?'—':sample.rpm.toFixed(1))+' rpm　Iq '+(q==null?'—':q.toFixed(3))+' A')
     setText(dial,angle==null?'缺少转速，无法估算角度':'θm ≈ '+degrees(angle)+'　θe ≈ '+degrees(theta))
   }else{
     setText(status,['教学演示','U 相断流示意','编码器偏移示意'][err])
     const sector=Math.hypot(v.a,v.b)<1e-4?'—':String(1+Math.floor(((electrical.value+Math.PI*2)%(Math.PI*2))/(Math.PI/3)))
     const display=['U '+v.u.toFixed(1)+'　V '+v.v.toFixed(1)+'　W '+v.w.toFixed(1),
       'α '+v.a.toFixed(2)+'　β '+v.b.toFixed(2),'Id '+v.d.toFixed(2)+'　Iq '+v.q.toFixed(2),
       '矢量扇区示意　'+sector,'读数 θe '+degrees(v.angle),
       'Iq '+knobs.q+' → '+actualQ.toFixed(2)+' A','rpm '+knobs.speed+' → '+actualRpm.toFixed(2)]
     setText(value,display[mode.selectedIndex])
     setText(dial,'θm '+degrees(phase)+'　θe '+degrees(theta))
   }
 }
 function request(){
   if(dialog.hidden||(!frame&&!moving&&(sync||paused)))last=0
   interactive=true;schedule()
 }
 function schedule(){
   if(!frame&&!signal.aborted&&!document.hidden&&!dialog.hidden)frame=requestAnimationFrame(render)
 }
 function render(now:number){
   frame=0
   if(signal.aborted||dialog.hidden||document.hidden){last=0;return}
   const dt=last?Math.max(0,(now-last)*.001):0
   if(!interactive&&!moving&&dt<(power?.048:.029)&&dt>0){schedule();return}
   // The idle motor is capped to 30 Hz. Sample only its running frames.
   if(dt>0&&dt<.18&&!sync&&!paused&&!slow.matches){
     duration+=dt*1000
     if(++measured>=42){
       mean=duration/measured
       duration=measured=0
       const old=adaptive
       if(auto&&mean>50)adaptive=Math.max(.7,old-.1)
       else if(auto&&mean<37)adaptive=Math.min(1,old+.05)
       if(old!==adaptive)resize()
     }
   }
   last=now;interactive=false
   if(pending){const pointer=pending;pending=undefined;interact(pointer)}
   pose(paused?0:dt)
   inspect(Math.min(dt||.016,.12))
   renderer.render(scene,camera)
   leader()
   if(now-statsAt>600||!moving&&(sync||paused)){
     statsAt=now
     const info=renderer.info
     dialog.dataset.renderStats=['电机检视',canvas.width+' × '+canvas.height,info.render.calls+' 次绘制',
       info.memory.geometries+' 几何体','色深缓冲约 '+Math.round(canvas.width*canvas.height*8/1048576)+' MiB',
       !sync&&!paused&&mean?mean.toFixed(1)+' ms/帧（采样）':''].filter(Boolean).join(' · ')
     if(document.querySelector('dialog[open]'))window.dispatchEvent(new Event('rhine:graphics'))
   }
   if((!sync&&!paused)||moving)schedule()
 }
 function resize(){
   const w=canvas.clientWidth,h=canvas.clientHeight
   if(!w||!h){last=0;return}
   const quality=grade()
   auto=quality===0
   if(!auto)adaptive=1
   power=quality===3;economy.value=+power
   const ratio=Math.min(devicePixelRatio,[w<680?1.35:1.75,2,1.35,1][quality],Math.sqrt((power?920000:2600000)/(w*h)))*adaptive
   if(renderer.getPixelRatio()!==ratio)renderer.setPixelRatio(ratio)
   renderer.setSize(w,h,false)
   const scale=.59/Math.min(w,h)
   camera.left=-w*scale;camera.right=w*scale;camera.top=h*scale;camera.bottom=-h*scale
   camera.updateProjectionMatrix();request()
 }
 const size=new ResizeObserver(resize)
 size.observe(canvas)
 window.addEventListener('rhine:quality',resize,{signal})
 document.addEventListener('visibilitychange',()=>{last=0;request()},{signal})
 slow.addEventListener('change',()=>{if(slow.matches){paused=true;controls()}},{signal})
 signal.addEventListener('abort',()=>{
   size.disconnect();cancelAnimationFrame(frame)
   session.setItem('foc.motor',snapshot())
   section.dispose()
   for(const mesh of Object.values(m))mesh.material.dispose()
   Object.values(batches).forEach(g=>g.dispose())
   renderer.dispose();renderer.forceContextLoss()
 },{once:true})
 window.addEventListener('pagehide',()=>session.setItem('foc.motor',snapshot()),{signal})
 resize();controls()
}
