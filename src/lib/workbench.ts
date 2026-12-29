import type {mountStage} from './stage'
import type {Inspection} from './inspection'

const descriptions=[
 '底板　/　阳极氧化铝 · 承载导轨与铰链',
 '托盘　/　复合材料 · 支撑盘沿并限制径向位移',
 '夹爪轴心　/　弹簧钢 · 定心并锁紧光盘',
 '光盘　/　聚碳酸酯与反射镀膜 · 存储光学记录',
 '透明盖　/　透明聚碳酸酯 · 隔离灰尘与划伤'
]
export function bindWorkbench(signal:AbortSignal,stage:()=>ReturnType<typeof mountStage>|undefined,
  toggle:(enabled:boolean)=>void){
 const get=(id:string)=>document.getElementById(id)!
 const host=get('stage'),panel=get('workbench'),slider=get('travel') as HTMLInputElement
 const on=(id:string,fn:()=>void)=>get(id).addEventListener('click',fn,{signal})
 let camera:Inspection|undefined
 function sync(){
   if(!camera)return
   const {orbit,selected,solo,scanning,flipped}=camera
   get('scan').setAttribute('aria-pressed',String(scanning))
   get('flip').setAttribute('aria-pressed',String(flipped))
   get('sweep').hidden=get('readout').hidden=!scanning
   panel.classList.toggle('scanning',scanning)
   get('orbit').setAttribute('aria-pressed',String(orbit))
   get('solo').setAttribute('aria-pressed',String(solo))
   for(const id of ['solo','clear-part'])get(id).toggleAttribute('disabled',selected<0)
   get('component-info').textContent=descriptions[selected]??'拖动旋转 · 点击零件查看材质与用途'
   document.querySelectorAll('#assembly-key button').forEach((b,i)=>b.setAttribute('aria-pressed',String(i===selected)))
 }
 function zoom(factor:number){
   if(camera)get('magnification').textContent=camera.magnify(factor)
 }
 function select(i:number){
   if(!camera)return
   camera.flipped=false;camera.choose(camera.selected===i?-1:i)
   zoom(0);sync()
 }
 function home(){
   camera?.view(4);select(-1)
 }
 function progress(value:number){
   slider.value=String(value)
   const percent=Math.round(value/10)+'%'
   get('distance').textContent=percent
   slider.setAttribute('aria-valuetext',percent)
 }
 function open(i=-1){
   if(camera){select(i);return}
   const rig=stage()
   if(!rig)return
   panel.hidden=false
   document.body.classList.add('inspecting')
   toggle(true)
   camera=rig.workshop(progress)
   select(i)
   get('leave-bench').focus({preventScroll:true})
 }
 on('free-disc',()=>open());on('free-mobile',()=>open())
 on('leave-bench',()=>{
   panel.hidden=true
   document.body.classList.remove('inspecting')
   camera=undefined
   stage()?.workshop()
   toggle(false)
   document.querySelectorAll('#assembly-key button').forEach(b=>b.removeAttribute('aria-pressed'))
   const button=get('free-disc').offsetWidth?get('free-disc'):get('free-mobile')
   button.focus({preventScroll:true})
 })
 function mode(kind:'scan'|'flip'){
   if(!camera)open()
   if(!camera)return
   const flip=kind==='flip'&&!camera.flipped
   const scan=kind==='scan'&&!camera.scanning
   camera.scan(scan);camera.flipped=flip
   camera.choose(flip?3:-1);camera.solo=flip
   camera.view(flip?1:scan?4:0)
   if(scan)stage()?.travelTo(.8,true)
   zoom(0);sync()
 }
 on('scan',()=>mode('scan'));on('flip',()=>mode('flip'))
 on('sweep',()=>camera?.probe(-1))
 host.addEventListener('pointermove',e=>{
   if(!e.buttons||e.pointerType==='touch')camera?.probe(e.clientX)
 },{signal})
 on('orbit',()=>{
   if(!camera)return
   camera.orbit=!camera.orbit;sync();stage()?.reset()
 })
 on('solo',()=>{
   if(!camera)return
   camera.solo=!camera.solo;camera.flipped=false;sync();stage()?.reset()
 })
 on('clear-part',()=>select(-1))
 on('pack',()=>stage()?.travelTo(0,true))
 on('unpack',()=>stage()?.travelTo(1,true))
 on('zoom-in',()=>zoom(1.21));on('zoom-out',()=>zoom(1/1.21))
 on('home-camera',home)
 slider.addEventListener('input',()=>stage()?.travelTo(slider.valueAsNumber/1000),{signal})
 for(const button of panel.querySelectorAll<HTMLButtonElement>('[data-viewpoint]')){
   button.addEventListener('click',()=>{const n=Number(button.dataset.viewpoint)
     if(camera){camera.flipped=n===1&&camera.selected===3&&camera.solo;camera.view(n)}
     sync()},{signal})
 }
 host.addEventListener('wheel',e=>{
   if(!camera||e.ctrlKey)return
   e.preventDefault()
   zoom(Math.exp(-Math.sign(e.deltaY)*.115))
 },{signal,passive:false})
 host.addEventListener('dblclick',()=>{if(camera)home()},{signal})
 matchMedia('(prefers-reduced-motion:reduce)').addEventListener('change',()=>{
   if(camera){camera.orbit=false;sync()}
 },{signal})
 return {open,sync,mode,pick(x:number,y:number){
   if(camera)select(stage()?.pickPart(x,y)??-1)
 }}
}
