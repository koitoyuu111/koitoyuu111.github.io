// Node 24+ reads the TypeScript module directly. This test has no DOM or device dependencies.
import assert from 'node:assert/strict'
import {comparison,currentCycle,initialParams,clarke,rotate,rad} from '../src/lib/controlCycle.ts'
const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-9, x+' differs from '+y)
for(const amp of [1,5,10])for(const bus of [12,24,48])for(const gain of [.2,1.6,4]){
 const cycle=currentCycle({...initialParams,amp,bus,gain})
 assert.equal(cycle.length,360)
 for(const [deg,s] of cycle.entries()){
   near(s.i.reduce((sum,x)=>sum+x,0),0)
   const [d,q]=rotate(clarke(s.output),-deg*rad)
   near(d,s.cmd[0]);near(q,s.cmd[1])
   near(s.torque,s.dq[1]*.09)
   assert.ok(Math.hypot(...s.v)<=bus/Math.sqrt(3)+1e-9)
   assert.ok(s.duty.every(x=>x>=-1e-9&&x<=1+1e-9))
   assert.ok(s.sector>=1&&s.sector<=6)
   assert.equal(s.ref,deg>=60&&deg<240?amp:0)
 }
}
const normal=currentCycle(initialParams)
assert.equal(normal[60].saturated,false)
assert.equal(currentCycle({...initialParams,bus:12})[60].saturated,true)
assert.ok(Math.abs(normal[230].dq[1]-5)<.1)
for(const trapezoid of [false,true])for(const six of [false,true]){
 const {points,ripple}=comparison({...initialParams,trapezoid},six)
 if(trapezoid===six)near(ripple,0)
 else assert.ok(ripple>13&&ripple<16)
 near(points.reduce((sum,p)=>sum+p.torque,0)/360,1)
 for(const p of points){
   near(Math.hypot(...clarke(p.i)),initialParams.amp)
   const direction=(Math.atan2(p.v[1],p.v[0])/rad+360)%360
   const center=p.sector*60-30
   assert.ok(Math.abs(((direction-center+540)%360)-180)<=30+1e-8)
   if(six)assert.equal(p.i.filter(i=>Math.abs(i)<1e-9).length,1)
 }
}
console.log('Control principles verified across 27 operating points and 4 ideal commutation scenarios.')
