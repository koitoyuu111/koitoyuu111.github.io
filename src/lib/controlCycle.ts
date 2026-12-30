// Stand-alone teaching model. One bin per electrical degree, at a fixed
// electrical frequency of 60 Hz. Never reads or writes any device.
export const rad=Math.PI/180
const sqrt3=Math.sqrt(3), frequency=60, dt=1/(360*frequency)
const w=2*Math.PI*frequency, R=.35, L=.0008, flux=.015, poles=4, ki=480
export type Vec=[number,number]
type Trio=[number,number,number]
export interface LabParams{amp:number;bus:number;gain:number;trapezoid:boolean}
export const initialParams:LabParams={amp:5,bus:24,gain:1.6,trapezoid:false}
export const clarke=([u,v,w]:Trio):Vec=>[(2*u-v-w)/3,(v-w)/sqrt3]
export const phases=([a,b]:Vec):Trio=>[a,(-a+sqrt3*b)/2,(-a-sqrt3*b)/2]
export const rotate=([x,y]:Vec,t:number):Vec=>[x*Math.cos(t)-y*Math.sin(t),x*Math.sin(t)+y*Math.cos(t)]
const pairs:Trio[]=[[0,1,-1],[-1,1,0],[-1,0,1],[0,-1,1],[1,-1,0],[1,0,-1]]
const phaseNames='UVW'
const voltSector=([a,b]:Vec)=>1+(Math.floor(Math.atan2(b,a)/(Math.PI/3)+1e-10)+6)%6

// A single cycle starting from zero phase currents. Kp, Ki on both axes,
// cross-coupling and EMF feed-forward. Freeze the integrator on saturation.
export function currentCycle({amp,bus,gain}:LabParams){
 let d=0,q=0,xd=0,xq=0
 return Array.from({length:360},(_,angle)=>{
   const theta=angle*rad,ref=angle>=60&&angle<240?amp:0
   const i=phases(rotate([d,q],theta)),ab=clarke(i),dq=rotate(ab,-theta)
   const ed=-dq[0],eq=ref-dq[1]
   const vd=xd+gain*ed-w*L*q,vq=xq+gain*eq+w*(L*d+flux)
   const limit=Math.min(1,bus/sqrt3/Math.max(1e-9,Math.hypot(vd,vq)))
   if(limit===1){xd+=ki*dt*ed;xq+=ki*dt*eq}
   const cmd:Vec=[vd*limit,vq*limit],v=rotate(cmd,theta),raw=phases(v)
   // Center the voltage references in the available DC link interval.
   const mid=(Math.max(...raw)+Math.min(...raw))/2
   const duty=raw.map(a=>.5+(a-mid)/bus) as Trio
   const mean=(duty[0]+duty[1]+duty[2])/3
   const output=duty.map(a=>(a-mean)*bus) as Trio
   const [ud,uq]=rotate(clarke(output),-theta)
   const torque=1.5*poles*flux*q
   const nextD=d+dt*(ud-R*d+w*L*q)/L
   q+=dt*(uq-R*q-w*(L*d+flux))/L
   d=nextD
   return {ref,i,ab,dq,cmd,v,duty,output,torque,saturated:limit<1,sector:voltSector(v)}
 })
}
export type LabSample=ReturnType<typeof currentCycle>[number]

// A separate, idealized waveform comparison. Equal current space-vector
// magnitudes. Phase EMF has a 120-degree plateau and 60-degree ramp in the
// trapezoidal case. Voltage arrows show modulation references, not the
// instantaneous voltage required to produce ideal discontinuous currents.
function emf(deg:number,trapezoid:boolean){
 const a=(deg+360)%360
 if(!trapezoid)return -Math.sin(deg*rad)
 return a<=180?-Math.min(1,a/30,(180-a)/30):Math.min(1,(a-180)/30,(360-a)/30)
}
export function comparison({amp,bus,trapezoid}:LabParams,six:boolean){
 const points=Array.from({length:360},(_,angle)=>{
   const index=Math.floor((angle+30)/60)%6
   const unit:Vec=six?clarke(pairs[index].map(x=>x*sqrt3/2) as Trio):rotate([0,1],angle*rad)
   const current:Vec=[unit[0]*amp,unit[1]*amp],i=phases(current)
   const v:Vec=[unit[0]*bus/sqrt3,unit[1]*bus/sqrt3]
   const torque=i.reduce((sum,a,k)=>sum+a*emf(angle-120*k,trapezoid),0)
   const pair=pairs[index]
   const route=six?phaseNames[pair.indexOf(1)]+'+ → '+phaseNames[pair.indexOf(-1)]+'−　'+phaseNames[pair.indexOf(0)]+' 悬空':'三相调制'
   return {i,v,torque,sector:voltSector(v),route}
 })
 const mean=points.reduce((sum,p)=>sum+p.torque,0)/points.length
 for(const p of points)p.torque/=mean
 const t=points.map(p=>p.torque)
 return {points,ripple:(Math.max(...t)-Math.min(...t))*100}
}
