import {glide} from './rackMotion.ts'

// Closed form of a damped spring. Keeping both state variables lets a
// second sweep reverse the first, including on a low refresh rate display.
class Lift {
  velocity=0
  height=0
  advance(goal:number,dt:number,frequency:number){
    const damping=frequency*.79
    const x=this.height-goal,v=this.velocity
    const fade=Math.exp(-damping*dt)
    const c=fade*Math.cos(frequency*dt),s=fade*Math.sin(frequency*dt)/frequency
    this.height=goal+x*c+(v+damping*x)*s
    this.velocity=v*c-(damping*v+(frequency*frequency+damping*damping)*x)*s
    if(Math.abs(this.height-goal)<.0004&&Math.abs(this.velocity)<.008){
      this.height=goal;this.velocity=0
      return false
    }
    return true
  }
}
export class BankSprings {
  private slots=Array.from({length:32},()=>new Lift())
  private hit:number|null=null
  private started=0
  private previous=0
  private lastHit=0
  private engaged=false
  private pulses:{from:number,dir:number,time:number,amp:number}[]=[]
  private press=new Lift()
  private held=false
  private pressedAt=0
  private pressedSlot=0
  hold(down:boolean,now:number,index:number){
    if(!this.engaged||this.held===down)return
    this.held=down;this.active=true;this.pressedAt=now
    if(down)this.pressedSlot=index
    else this.press.velocity+=.27
  }
  speed(index:number){return this.slots[index+10].velocity}
  active=false
  get enabled(){return this.engaged}
  get target(){return this.hit}
  reset(){
    this.engaged=false;this.active=false;this.hit=null;this.pulses.length=0;this.held=false;this.press.height=this.press.velocity=0
    for(const lift of this.slots)lift.velocity=lift.height=0
  }
  point(index:number|null,now:number,selected:number,initial:number){
    if(index===this.hit)return
    // The previous goal owned the time before the pointer event.
    // Never integrate that time against the newly requested slot.
    if(this.engaged&&now>this.previous)this.sample(now,selected,initial)
    if(!this.engaged){
      if(index===null)return
      this.slots[selected+10].height=initial
      this.engaged=true;this.previous=now
    }
    if(index!==null){
      const old=this.hit??selected,step=Math.sign(index-old)
      const speed=Math.min(1,Math.abs(index-old)*85/Math.max(16,now-this.lastHit))
      if(step&&this.hit!==null&&speed>.18){
        this.pulses.push({from:old,dir:step,time:now,amp:speed*.042})
        if(this.pulses.length>6)this.pulses.shift()
      }
      // Deposit a small impulse in every crossed slot, even when a fast
      // pointer has skipped several spines between two display frames.
      for(let i=old;i!==index;i+=step){
        const lift=this.slots[i+10]
        lift.velocity=Math.min(3,lift.velocity+speed*2.7)
      }
      this.lastHit=now
    }
    this.hit=index;this.started=now;this.active=true
  }
  age(now:number){return this.hit===null?0:Math.max(0,now-this.started)}
  sample(now:number,selected:number,rest:number){
    if(!this.engaged)return
    const dt=Math.max(0,now-this.previous)/1000
    this.previous=now
    const age=this.age(now)
    this.active=this.press.advance(this.held?.034:0,Math.min(dt,Math.max(0,now-this.pressedAt)/1000),22)
    while(this.pulses.length&&now-this.pulses[0].time>530)this.pulses.shift()
    for(let n=0;n<this.slots.length;n++){
      const i=n-10,d=Math.abs(i-(this.hit??selected))
      const target=this.hit===null?(i===selected?rest:0):
        d===0?Math.max(i===selected?rest:0,.32*glide((age-40)/98)):
        d===1?.12:d===2?.05:d===3?.015:0
      let wave=0
      for(const pulse of this.pulses){
        const distance=(i-pulse.from)*pulse.dir
        const t=(now-pulse.time-distance*29)/1000
        if(distance>=0&&distance<=7&&t>0&&t<.32)
          wave+=pulse.amp*Math.sin(t*36)*Math.exp(-t*9-distance*.18)
      }
      const push=i===this.pressedSlot?this.press.height:0
      this.active=this.slots[n].advance(target+Math.max(-.038,Math.min(.062,wave))-push,dt,d===0?15:13-d*.25)||this.active
    }
    if(this.pulses.length||(this.hit!==null&&age<980))this.active=true
    if(!this.active&&this.hit===null)this.reset()
  }
  lift(i:number){return Math.max(0,this.slots[i+10].height)}
}

// The active sweep is short. Outside it the idle controller can wake at
// low frequency without changing the simulation speed.
export function standby(ms:number){
  const on=glide((ms-3000)/1100)
  const lampInterval=ms<30000?110:220
  const cameraDelay=ms<20000?Infinity:ms<30000?66:125
  const lampTime=Math.floor(ms/lampInterval)*lampInterval
  const cameraTime=ms<20000?20000:Math.floor(ms/cameraDelay)*cameraDelay
  const phase=(ms-10000)%24000
  const scan=phase>=0&&phase<2100?phase/2100:-1
  const drift=glide((ms-20000)/2600)
  return {
    led:on*(.5+.5*Math.cos((lampTime-4100)*.00175)),
    light:glide((ms-6000)/2500)*Math.sin((lampTime-6000)*.00046),
    pan:drift*.0087*Math.sin((cameraTime-20000)*.00032),
    // Independent cadences share one wake-up. Long-idle lighting is gentle,
    // camera steps remain subpixel and the motor comes to a stop.
    cameraDelay,
    motorDelay:ms<30000?50:Infinity,
    scan,delay:ms<3000?3000-ms:scan>=0?42:lampInterval
  }
}
