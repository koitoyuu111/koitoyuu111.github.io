// Normalized to a short web gesture from the two crests, independent lamp
// and damped lift in LBEILC/RhineLabUI motion.ts and film-motion.ts.
// MIT © 2026 LBEILC. See /rhine/LICENSE.txt.
export const rowDuration=850
const clamp=(t:number)=>Math.min(1,Math.max(0,t))
export function glide(time:number){
 const t=clamp(time)
 return t*t*t*(10+t*(-15+6*t))
}
const bell=(d:number)=>Math.exp(-.5*d*d)

// Quintic displacement with a short decaying velocity term. Retarget from
// the last presented frame, even if a gesture interrupts an earlier move.
export class MotionTrack {
 value=0
 target=0
 private origin=0
 private speed=0
 private carry=0
 private start=0
 private duration=0
 get active(){return this.duration>0}
 snap(value:number){
   this.value=this.target=value
   this.speed=this.duration=0
 }
 to(target:number,now:number,duration:number,shift=0){
   this.origin=this.value+=shift
   this.target=target
   this.carry=Math.max(-3,Math.min(3,this.speed*duration))
   this.start=now
   this.duration=duration
 }
 sample(now:number,reduced:boolean){
   if(!this.active)return this.value
   const t=reduced?1:clamp((now-this.start)/this.duration)
   if(t===1){this.snap(this.target);return this.value}
   const tail=1-t,d=this.target-this.origin
   this.value=this.origin+d*glide(t)+this.carry*t*tail**3
   this.speed=(30*d*t*t*tail*tail+this.carry*tail*tail*(1-4*t))/this.duration
   return this.value
 }
}

// A positive overtravel followed by a much smaller kick on the return.
// The endpoints and their velocities are fixed, so layers meet flush.
export function releaseAt(time:number){
 const t=clamp(time)
 return glide(t/.84)+.035*bell((t-.805)/.057)*glide(t/.3)*(1-glide((t-.87)/.13))
}

// Travel in continuous lane units. Reversing a gesture starts from the
// last presented pose, without snapping the incoming row back to its origin.
export class RowMotion {
 start=-Infinity
 from=0
 shift=0
 pitch=0
 yaw=0
 velocity=0
 private initialSpeed=0
 private initialPitch=0
 private initialYaw=0
 private lampStart=17
 lamp=17
 intensity=0
 private initialLight=0

 reset(){
   this.start=-Infinity
   this.lamp=17;this.intensity=0
   this.shift=this.velocity=this.pitch=this.yaw=this.from=0
 }
 move(delta:number,period:number,now:number){
   const d=delta-period*Math.round(delta/period)
   this.from=this.shift-d
   if(Math.abs(this.from)>period/2)this.from-=Math.sign(this.from)*period
   this.initialSpeed=Math.min(2,Math.max(-2,this.velocity))
   this.lampStart=this.lamp
   this.initialLight=this.intensity
   this.initialPitch=this.pitch
   this.initialYaw=this.yaw
   this.start=now
 }
 update(now:number,reduced:boolean){
   const t=reduced?1:clamp((now-this.start)/rowDuration)
   if(t===1){this.reset();return 1}
   const u=clamp((t-.11)/.72),tail=1-u
   this.shift=this.from*(1-glide(u))+this.initialSpeed*t*(1-t)**3
   this.velocity=-30*this.from*u*u*tail*tail/.72+this.initialSpeed*(1-t)**2*(1-4*t)
   this.lamp=this.lampStart*(1-glide((t-.08)/.77))
   this.intensity=(this.initialLight+(1-this.initialLight)*glide(t/.22))*(1-glide((t-.76)/.24))
   const pull=glide(t/.42)*(1-glide((t-.42)/.58))-.082*bell((t-.84)/.06)*(1-glide((t-.86)/.14))
   this.pitch=this.initialPitch*(1-glide(t/.52))+.116*pull
   this.yaw=this.initialYaw*(1-glide(t/.52))+.068*Math.sign(this.from)*pull
   return t
 }
}

// The first pulse moves along a diagonal. The trailing shoulder runs back
// toward the selected slot. Both have zero displacement at either endpoint.
export function rackWave(column:number,lane:number,t:number){
 if(t>=1||t<=0)return 0
 const x=column+lane*4.55
 const a=(x-(t*42-9))/3.3
 const b=(x-(24-32*t))/4.1
 const crest=.19*bell(a)-.056*bell(a+1.65)
 const rebound=.135*bell(b)-.034*bell(b-1.52)
 return (crest+rebound*glide((t-.29)/.24))*glide(t/.2)*(1-glide((t-.7)/.3))
}

export function rackLamp(column:number,lane:number,travel:RowMotion){
 if(!travel.intensity)return 0
 return bell((column+lane*5-travel.lamp)/2.35)*travel.intensity
}

export function liftAt(t:number){
 // Preload the latch, lift, then settle with a small overtravel.
 return .16*glide(t/.34)+.84*glide((t-.25)/.57)+.055*bell((t-.8)/.065)*(1-glide((t-.84)/.16))
}
