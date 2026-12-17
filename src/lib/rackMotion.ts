// Normalized to a short web gesture from the two crests, independent lamp
// and damped lift in LBEILC/RhineLabUI motion.ts and film-motion.ts.
// MIT © 2026 LBEILC. See /rhine/LICENSE.txt.
export const rowDuration=840
const clamp=(t:number)=>Math.min(1,Math.max(0,t))
export function glide(time:number){
 const t=clamp(time)
 return t*t*t*(10+t*(-15+6*t))
}
const bell=(d:number)=>Math.exp(-.5*d*d)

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

 reset(){
   this.start=-Infinity
   this.shift=this.velocity=this.pitch=this.yaw=this.from=0
 }
 move(delta:number,period:number,now:number){
   const d=delta-period*Math.round(delta/period)
   this.from=this.shift-d
   if(Math.abs(this.from)>period/2)this.from-=Math.sign(this.from)*period
   this.initialSpeed=Math.min(2,Math.max(-2,this.velocity))
   this.initialPitch=this.pitch
   this.initialYaw=this.yaw
   this.start=now
 }
 update(now:number,reduced:boolean){
   const t=reduced?1:clamp((now-this.start)/rowDuration)
   if(t===1){this.reset();return 1}
   const u=clamp(t/.92),tail=1-u
   this.shift=this.from*(1-glide(u))+this.initialSpeed*u*tail**3
   this.velocity=-30*this.from*u*u*tail*tail+this.initialSpeed*tail*tail*(1-4*u)
   const pull=glide(t/.42)*(1-glide((t-.42)/.58))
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

export function rackLamp(column:number,lane:number,t:number){
 if(t>=1||t<=0)return 0
 const pos=17*(1-glide((t-.09)/.71))
 return bell((column+lane*5-pos)/2.35)*glide(t/.22)*(1-glide((t-.76)/.24))
}

export function liftAt(t:number){
 // Preload the latch, lift, then settle with a small overtravel.
 return .16*glide(t/.34)+.84*glide((t-.25)/.57)+.055*bell((t-.8)/.065)*(1-glide((t-.84)/.16))
}
