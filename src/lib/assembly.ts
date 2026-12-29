import {glide,releaseAt} from './rackMotion.ts'

// Positions in case heights. All separation distances are relative to the
// closed cassette. Put the disc down before the lid can sweep over it.
export const pivotX=(glass:boolean)=>glass?-.549:-.608
export const pivotZ=.025
export const latchX=-.501,latchY=.507,latchAngle=.067
export function assemblyPose(opening:number,travel:number){
 // Withdraw towards the centre before moving the leaf. The two fixed
 // sleeves retain the pins. The same path is valid for direct scrubbing.
 const pinRetraction=.124*glide((travel-.045)/.155)
 const phase=Math.max(0,(travel-.2)/.8)
 const swing=glide((opening-.04)/.71)
 const unclamp=Math.max(glide((opening-.60)/.14),glide((phase-.04)/.13))
 const lift=releaseAt((opening-.75)/.25)
 const cap=releaseAt(phase/.83)
 const disc=releaseAt((phase-.17)/.74)
 const split=glide((phase-.27)/.73)
 // The carrier must always move farther aft than its tray. A common
 // translation plus relative gaps keeps the order even on reversal.
 const tray=-.395*split
 return {
   swing,unclamp,lift,disc,cap,pinRetraction,
   latch:Math.max(glide(opening/.04),glide(travel/.045)),
   hinge:-2.07*swing,tilt:.18*glide((phase-.25)/.7),
   base:tray-.455*glide((phase-.16)/.82),tray,
   hub:-.109*split,record:.043+.203*disc+.145*lift,cover:.785*cap,
 }
}
export type AssemblyPose=ReturnType<typeof assemblyPose>
