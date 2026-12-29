// Change internal resolution only after sustained load. Exclude startup,
// idle timers and isolated compilation frames from the measurement.
export class RackBudget {
  scale=1
  private count=0
  private sum=0
  private last=0
  reset(){this.last=this.sum=this.count=0;this.scale=1}
  sample(time:number,active:boolean){
    const dt=time-this.last
    this.last=active?time:0
    if(!active||dt<5||dt>100||dt===time)return false
    this.sum+=dt
    if(++this.count<36)return false
    const avg=this.sum/this.count
    this.sum=this.count=0
    const old=this.scale
    if(avg>27)this.scale=Math.max(.70,old-.10)
    else if(avg<18.5)this.scale=Math.min(1,old+.05)
    return old!==this.scale
  }
}
