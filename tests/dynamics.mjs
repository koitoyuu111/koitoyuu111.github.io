import assert from 'node:assert/strict'
import {BankSprings,standby} from '../src/lib/interactionMotion.ts'
import {RackBudget} from '../src/lib/rackBudget.ts'
import {RowMotion,rowDuration} from '../src/lib/rackMotion.ts'

for(const fps of [20,30,60,120]){
 const bank=new BankSprings()
 const advance=(start,end,index)=>{
   for(let t=start;t<end;t+=1000/fps)bank.sample(t,index,.236)
   bank.sample(end,index,.236)
 }
 bank.point(0,0,0,.236)
 advance(0,1320,0)
 assert.deepEqual([0,1,-1,2,-2,3,-3,4].map(i=>bank.lift(i)),[.32,.12,.12,.05,.05,.015,.015,0])
 bank.point(6,1330,0,.236)
 advance(1330,1390,0)
 assert.ok(bank.lift(4)>0,'Missed a crossed sleeve')
 const before=bank.lift(4)
 bank.point(-3,1390,0,.236)
 assert.equal(bank.lift(4),before,'Reversal snapped')
 advance(1390,2700,-3)
 assert.equal(bank.lift(-3),.32)
 assert.equal(bank.active,false)
 bank.point(null,2700,-3,.236)
 advance(2700,5000,-3)
 assert.equal(bank.active,false)
 assert.equal(bank.enabled,false)
}
for(const gap of [0,110,500,3000]){
 const bank=new BankSprings()
 bank.point(1,0,0,.236)
 for(let t=0;t<=1280;t+=16)bank.sample(t,1,.25)
 const now=1280+gap
 bank.point(4,now,1,.25)
 bank.sample(now+16,1,.25)
 console.log('gap',gap,'height',bank.lift(1))
 assert.ok(bank.lift(1)>.29)
 bank.sample(now+1350,4,.29)
 bank.hold(true,now+1360,4)
 for(let i=1360;i<1800;i+=16)bank.sample(now+i,4,.29)
 assert.ok(bank.lift(4)<.30)
 bank.hold(false,now+1800,4)
 bank.sample(now+2650,4,.29)
 assert.equal(bank.lift(4),.32)
}
const budget=new RackBudget()
let clock=0
for(let i=0;i<110;i++)budget.sample(clock+=34,true)
assert.ok(budget.scale<.8)
for(let i=0;i<300;i++)budget.sample(clock+=16,true)
assert.equal(budget.scale,1)
const row=new RowMotion()
row.move(1,5,0)
row.update(80,false)
assert.equal(row.shift,-1)
row.update(345,false)
const shift=row.shift
row.move(-1,5,345)
row.update(345,false)
assert.equal(row.shift,shift+1)
row.update(345+rowDuration,false)
assert.equal(row.shift,0)
assert.equal(row.pitch,0)
assert.equal(standby(2700).led,0)
assert.ok(standby(4100).led>.8)
assert.notEqual(standby(7400).light,0)
assert.equal(standby(11050).scan,.5)
assert.ok(Math.abs(standby(25200).pan)>.005)
assert.equal(standby(31000).delay,220)
assert.equal(standby(31000).cameraDelay,125)
assert.equal(standby(31000).motorDelay,Infinity)
console.log('Spring heights, skipped slots, reversal, row handoff and idle sequence OK')
