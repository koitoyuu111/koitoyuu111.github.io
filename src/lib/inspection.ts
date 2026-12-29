import * as T from 'three'
import {MotionTrack} from './rackMotion'

const views=[[0,0],[Math.PI,0],[0,Math.PI/2],[Math.PI/2,0],[.98,.26]]
// Free inspection is independent of the spring-return reader camera.
export class Inspection {
  selected=-1
  solo=false
  orbit=false
  scanning=false
  flipped=false
  private section=new MotionTrack()
  private auto=true
  private phase=0
  private plane=.5
  private cursor=document.getElementById('scan-plane')!
  private readout=document.getElementById('readout')!
  scan(value:boolean){
    this.scanning=value;this.auto=true;this.phase=0
    this.section.to(+value,performance.now(),360)
    this.invalidate()
  }
  probe(x:number){
    if(!this.scanning)return
    this.auto=x<0
    if(!this.auto)this.plane=T.MathUtils.clamp(x/this.host.clientWidth,0,1)
    this.invalidate()
  }
  slice(now:number,dt:number,reduced:boolean,plane:T.Vector3,width:number){
    const fade=this.section.sample(now,reduced)
    if(this.scanning&&this.auto){
      if(!reduced)this.phase+=Math.min(dt,.09)*1.04
      this.plane=reduced?.54:.5-.33*Math.cos(this.phase)
    }
    plane.set(width*this.plane,1/width,fade)
    if(this.scanning){
      this.cursor.style.left=(this.plane*100).toFixed(2)+'%'
      const value='X  /  '+Math.round(100*this.plane)+'%'
      if(this.readout.textContent!==value)this.readout.textContent=value
    }
    return this.section.active||(this.scanning&&this.auto&&!reduced)
  }
  private yaw=.98
  private pitch=.26
  private center=new T.Vector3()
  private zoom=new MotionTrack()
  private lastProgress=-1
  private aim=new T.Vector3()
  private yawTrack=new MotionTrack()
  private pitchTrack=new MotionTrack()
  private size=new MotionTrack()
  private tracking=true
  constructor(private host:HTMLElement,private invalidate:()=>void){
    this.zoom.snap(1)
    this.size.snap(1)
    this.yawTrack.snap(this.yaw);this.pitchTrack.snap(this.pitch)
  }
  get active(){
    return this.orbit||this.tracking||this.zoom.active||this.size.active||this.yawTrack.active||this.pitchTrack.active
  }
  view(i:number){
    this.orbit=false
    const [yaw,pitch]=views[i],now=performance.now()
    const delta=yaw-this.yaw
    this.yawTrack.to(this.yaw+Math.atan2(Math.sin(delta),Math.cos(delta)),now,480)
    this.pitchTrack.to(pitch,now,480)
    this.invalidate()
  }
  drag(x:number,y:number){
    this.orbit=false
    this.yawTrack.snap(this.yaw+=x*.009)
    this.pitch=T.MathUtils.clamp(this.pitch+y*.009,-Math.PI/2,Math.PI/2)
    this.pitchTrack.snap(this.pitch)
    this.invalidate()
  }
  magnify(factor:number){
    const scale=factor?T.MathUtils.clamp(this.zoom.target*factor,.55,3.2):1
    this.zoom.to(scale,performance.now(),190)
    this.invalidate()
    return Math.round(scale*100)+'%'
  }
  choose(i:number){
    this.selected=i;this.solo=false
    this.size.to(i<0?1:[1.24,1.55,3.9,1.58,1.24][i],performance.now(),420)
    this.invalidate()
  }
  apply(focus:T.Group,now:number,elapsed:number,reduced:boolean,w:number,h:number,phase:number,progress:(p:number)=>void){
    if(this.orbit){
      this.yawTrack.snap(this.yaw+.27*Math.min(elapsed,.08))
    }
    this.yaw=this.yawTrack.sample(now,reduced)
    this.pitch=this.pitchTrack.sample(now,reduced)
    focus.rotation.set(this.pitch,this.yaw,0)
    const height=this.host.clientHeight
    const available=h*Math.max(.27,1-272/height)
    const base=Math.min(w*.405,available*.59)
    const scale=base*Math.max(.5,this.size.sample(now,reduced))*T.MathUtils.clamp(this.zoom.sample(now,reduced),.55,3.2)
    focus.scale.setScalar(scale)
    const parts:T.Mesh[]=focus.userData.parts
    if(this.selected>=0)this.aim.copy(parts[this.selected].position)
    else this.aim.set(0,0,0)
    this.center.lerp(this.aim,reduced?1:1-Math.exp(-elapsed*14))
    this.tracking=this.center.distanceToSquared(this.aim)>1e-7
    if(!this.tracking)this.center.copy(this.aim)
    focus.position.copy(this.center).multiplyScalar(-scale).applyEuler(focus.rotation)
    focus.position.y+=h*39/height
    const step=Math.round(phase*1000)
    if(step!==this.lastProgress){progress(step);this.lastProgress=step}
  }
}
