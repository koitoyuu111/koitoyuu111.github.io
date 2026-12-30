import {comparison,currentCycle,initialParams,type LabSample,type Vec} from './controlCycle'
import {angleAt,dial,scope,type Trace} from './controlPlot'

const lessons=[
 ['三相电流采样','从三相电流获得反馈。星形绕组没有中性线电流，任意两相即可重建第三相。','iᵤ + iᵥ + iw = 0','iu, iv = sample()\niw = -iu - iv'],
 ['Clarke · 静止坐标','把三相电流投影到固定的 α、β 轴。这里保留相电流峰值，α 轴与 U 相同向。','iα = (2iᵤ − iᵥ − iw) / 3\niβ = (iᵥ − iw) / √3','alpha = iu\nbeta = (iv - iw) / sqrt(3)'],
 ['Park · 同步坐标','将坐标系旋转至转子磁链方向。d 轴对齐磁链，q 轴超前 90°。观察电流矢量在两轴的投影。','id = iα cos θ + iβ sin θ\niq = −iα sin θ + iβ cos θ','c, s = cos(theta), sin(theta)\nid = alpha*c + beta*s\niq = beta*c - alpha*s'],
 ['PI · 电流调节','d 轴给定为零。叠加交叉耦合与反电动势前馈，电压幅值超过线性区时等比例限幅并冻结积分。','ud = PI(−id) − ωLiq\nuq = PI(iq* − iq) + ω(Lid + ψ)','e = [-id, iq_ref - iq]\nu = Kp*e + integral + feedforward\nif norm(u) <= Udc/sqrt(3):\n    integral += Ki*e*dt\nu = limit_norm(u, Udc/sqrt(3))'],
 ['逆 Park · 电压变换','将旋转坐标系下的电压指令变回静止坐标系。此时矢量方向决定下一步调制所处的扇区。','uα = ud cos θ − uq sin θ\nuβ = ud sin θ + uq cos θ','alpha = ud*c - uq*s\nbeta = ud*s + uq*c'],
 ['SVPWM · 空间矢量调制','逆 Clarke 得到三相电压指令。注入相同的零序分量，将开关时间居中，得到各桥臂占空比。','u₀ = −(max(u) + min(u)) / 2\nDₖ = ½ + (uₖ + u₀) / Udc','u = inverse_clarke(alpha, beta)\nmid = (max(u) + min(u)) / 2\nduty = 0.5 + (u - mid)/Udc'],
 ['逆变器 · 平均相电压','用占空比计算一个开关周期内的桥臂平均电压。减去浮动中性点电位，得到绕组相电压。','uₙ = Udc · mean(D)\nuₖₙ = Udc · Dₖ − uₙ','bridge = Udc * duty\nphase = bridge - mean(bridge)'],
 ['PMSM · 电流反馈','相电压经 Clarke 与 Park 变换后驱动电机方程。由当前电流估算转矩，下一拍重新采样形成闭环。','L·did/dt = ud − Rid + ωLiq\nL·diq/dt = uq − Riq − ω(Lid + ψ)\nTe = 1.5 p ψ iq','Te = 1.5 * pole_pairs * flux * iq\nid, iq = [id, iq] + dt * di_dt\nuvw = phases(rotate([id,iq], theta_next))']
]

const fmt=(v:number,d=2)=>(Math.abs(v)<.5*10**(-d)?0:v).toFixed(d)
function trace(labels:string[],values:number[][],lo?:number,hi?:number):Trace{
 const max=Math.max(.1,Math.ceil(Math.max(...values.flat().map(Math.abs))*10)/10)
 return {labels,values,lo:lo??-max,hi:hi??max}
}
const channels=(data:number[][])=>data[0].map((_,i)=>data.map(v=>v[i]))
const fields=['i','ab','dq','cmd','v','duty','output','dq'] as const
const names=[['U','V','W'],['α','β'],['d','q'],['d','q'],['α','β'],['U','V','W'],['U','V','W'],['d','q']]
const units=['A','A','A','V','V','%','V','A']

function cycleTraces(data:LabSample[],step:number){
 const line=channels(data.map(p=>p[fields[step]]))
 const labels=names[step].map(n=>n+' '+units[step])
 const top=step===5?trace(labels,line.map(a=>a.map(n=>n*100)),0,100):trace(labels,line)
 const bottom=step===7?trace(['Te  N·m'],[data.map(p=>p.torque)]):
   trace(['iq* A','iq A'],[data.map(p=>p.ref),data.map(p=>p.dq[1])])
 return [top,bottom]
}

type Readout=[string,string]
function chart(panel:HTMLElement){
 const dialCanvas=panel.querySelector<HTMLCanvasElement>('.cl-dial canvas')!
 const scopeCanvas=panel.querySelector<HTMLCanvasElement>('.cl-scope canvas')!
 const key=panel.querySelector('[data-key]')!,state=panel.querySelector('[data-state]')!
 const meters=Array.from({length:3},()=>{
   const div=document.createElement('div'),label=document.createElement('small'),out=document.createElement('span')
   div.append(label,out);panel.querySelector('.cl-meter')!.append(div)
   return {label,out}
 })
 return (angle:number,vector:Vec,max:number,sector:number,traces:Trace[],legend:string,status:string,values:Readout[])=>{
   dial(dialCanvas,angle,vector,max,sector)
   scope(scopeCanvas,angle,traces)
   key.textContent=legend
   state.textContent=status
   values.forEach(([name,value],i)=>{
     meters[i].label.textContent=name;meters[i].out.textContent=value
   })
 }
}

export function mountControlLab(root:HTMLElement,signal:AbortSignal){
 const el=<T extends HTMLElement=HTMLElement>(selector:string)=>root.querySelector<T>(selector)!
 const list=(selector:string)=>[...root.querySelectorAll<HTMLButtonElement>(selector)]
 const controls=['amp','bus','gain'] as const
 const angleSlider=el<HTMLInputElement>('[data-angle]'),emf=el<HTMLSelectElement>('[data-emf]')
 const buttons=list('[data-step]'),tabs=list('[data-study]')
 const cycleChart=chart(el('.cl-loop .cl-chart'))
 const charts=[...root.querySelectorAll<HTMLElement>('.cl-pair .cl-chart')].map(chart)
 const config={...initialParams}
 let step=2,angle=72,compare=false,playing=false,frame=0,last=0
 let data=currentCycle(config),traces=cycleTraces(data,step)
 function compareData(){
   return [true,false].map(six=>{
     const {points,ripple}=comparison(config,six)
     const waves=[
       trace(['U A','V A','W A'],channels(points.map(p=>p.i)),-config.amp,config.amp),
       trace(['Te  p.u.'],[points.map(p=>p.torque)],.86,1.14)
     ]
     return {points,ripple,waves}
   })
 }
 let drives=compareData()
 function draw(){
   if(root.hidden||document.hidden||signal.aborted)return
   angleSlider.value=String(angle);el('[data-degree]').textContent=angle+'°'
   if(compare){
     drives.forEach(({points,ripple,waves},i)=>{
       const p=points[angle]
       charts[i](angle,p.v,config.bus/Math.sqrt(3),p.sector,waves,'电压参考 · '+fmt(config.bus/Math.sqrt(3),1)+' V','S'+p.sector+'　'+p.route,[
         ['U 相电流',fmt(p.i[0])+' A'],['转矩 / 均值',fmt(p.torque,3)],['转矩脉动',fmt(ripple)+' %']
       ])
     })
     return
   }
   const p=data[angle],amps=step<3||step===7,vector=amps?p.ab:p.v
   const limit=amps?Math.max(config.amp,Math.hypot(...vector)):config.bus/Math.sqrt(3)
   const readout=names[step].map((name,i):Readout=>[name+(step===5?' 占空比':step===0||step===6?' 相':' 轴'),fmt(p[fields[step]][i]*(step===5?100:1))+' '+units[step]])
   if(readout.length<3)readout.push(step===7?['转矩',fmt(p.torque,3)+' N·m']:['矢量幅值',fmt(Math.hypot(...vector))+' '+units[step]])
   cycleChart(angle,vector,limit,amps?0:p.sector,traces,amps?'i · αβ / dq':'u · αβ / dq',
     (amps?'θe '+angle+'°':'扇区 S'+p.sector)+'　'+(p.saturated?'电压限幅':'线性区'),readout)
   const values=['U '+fmt(p.i[0]),'α '+fmt(p.ab[0]),'q '+fmt(p.dq[1]),'q '+fmt(p.cmd[1]),'α '+fmt(p.v[0]),'U '+fmt(p.duty[0]*100,1),'U '+fmt(p.output[0]),fmt(p.torque,3)]
   buttons.forEach((b,i)=>b.querySelector('span')!.textContent=values[i]+(i===7?' Nm':' '+units[i]))
 }
 function select(index:number){
   step=index
   traces=cycleTraces(data,step)
   buttons.forEach((b,i)=>b.setAttribute('aria-pressed',String(step===i)))
   const [title,purpose,math,code]=lessons[step]
   el('[data-step-name]').textContent=title
   el('[data-purpose]').textContent=purpose
   el('.cl-math').textContent=math
   el('.cl-code pre').textContent=code
   el('[data-stage]').textContent='0'+(step+1)+' / 08'
   el('[data-plot-name]').textContent=(step<3||step===7?'电流':'电压')+'空间矢量'
   el<HTMLButtonElement>('[data-back]').disabled=step===0
   el('[data-next]').textContent=step===7?'回到采样 ↺':'下一步 →'
   draw()
 }
 function refresh(){
   controls.forEach((name,i)=>{
     const input=el<HTMLInputElement>('[data-'+name+']')
     input.value=String(config[name])
     input.parentElement!.querySelector('output')!.textContent=input.value+[' A',' V',' V/A'][i]
   })
   emf.value=config.trapezoid?'trap':'sine'
   data=currentCycle(config)
   traces=cycleTraces(data,step)
   drives=compareData()
   draw()
 }
 function tick(now:number){
   if(!last)last=now
   const steps=Math.floor((now-last)/40)
   if(steps){
     angle=(angle+Math.min(steps,3)*2)%360
     last+=steps*40
     draw()
   }
   frame=requestAnimationFrame(tick)
 }
 function sync(){
   cancelAnimationFrame(frame)
   last=0
   if(signal.aborted||root.hidden||document.hidden)return
   draw()
   if(playing)frame=requestAnimationFrame(tick)
 }
 function play(value:boolean){
   playing=value
   el('[data-run]').textContent=value?'暂停':'慢放'
   sync()
 }
 function seek(deg:number){
   angle=deg
   if(playing)play(false)
   else draw()
 }
 buttons.forEach((button,i)=>button.addEventListener('click',()=>select(i),{signal}))
 el('[data-next]').addEventListener('click',()=>select((step+1)%8),{signal})
 el('[data-back]').addEventListener('click',()=>select(Math.max(step-1,0)),{signal})
 el('[data-run]').addEventListener('click',()=>play(!playing),{signal})
 el('[data-home]').addEventListener('click',()=>{
   angle=72
   Object.assign(config,initialParams)
   refresh();select(2);play(false)
 },{signal})
 angleSlider.addEventListener('input',()=>seek(angleSlider.valueAsNumber),{signal})
 for(const name of controls){
   const input=el<HTMLInputElement>('[data-'+name+']')
   input.addEventListener('input',()=>{config[name]=input.valueAsNumber;refresh()},{signal})
 }
 emf.addEventListener('change',()=>{config.trapezoid=emf.value==='trap';refresh()},{signal})
 tabs.forEach(tab=>tab.addEventListener('click',()=>{
   compare=tab.dataset.study==='compare'
   tabs.forEach(t=>t.setAttribute('aria-pressed',String(t===tab)))
   el('.cl-loop').hidden=el('[data-gain-row]').hidden=compare
   el('.cl-pair').hidden=el('[data-emf-row]').hidden=!compare
   draw()
 },{signal}))
 for(const canvas of root.querySelectorAll<HTMLCanvasElement>('.cl-scope canvas')){
   canvas.addEventListener('pointerdown',e=>{
     if(e.button!==0)return
     canvas.setPointerCapture(e.pointerId)
     seek(angleAt(canvas,e.clientX))
   },{signal})
   canvas.addEventListener('pointermove',e=>{
     if(canvas.hasPointerCapture(e.pointerId))seek(angleAt(canvas,e.clientX))
   },{signal})
 }
 const size=new ResizeObserver(draw),visibility=new MutationObserver(sync)
 root.querySelectorAll('.cl-view').forEach(v=>size.observe(v))
 visibility.observe(root,{attributes:true,attributeFilter:['hidden']})
 document.addEventListener('visibilitychange',sync,{signal})
 signal.addEventListener('abort',()=>{
   cancelAnimationFrame(frame)
   size.disconnect();visibility.disconnect()
 },{once:true})
 select(step)
}
