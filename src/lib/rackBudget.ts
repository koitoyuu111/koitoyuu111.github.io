// Use consecutive animation frames, never the deliberate gaps at rest.
// The multisample pass has a higher entry threshold and cooldown so that a
// marginal GPU doesn't keep reallocating render targets.
export class RackBudget {
  scale=1
  enhanced=false
  average=0
  private count=0
  private sum=0
  private last=0
  private fast=0
  private retryAt=0
  reset(){
    this.last=this.sum=this.count=this.fast=this.retryAt=this.average=0
    this.scale=1
    this.enhanced=false
  }
  sample(time:number,active:boolean){
    const dt=time-this.last
    this.last=active?time:0
    if(!active||dt<4||dt>120||dt===time)return false
    this.sum+=dt
    if(++this.count<36)return false
    const avg=this.average=this.sum/this.count
    this.sum=this.count=0
    const old=this.scale
    this.fast=avg<17.8&&old===1?this.fast+1:0
    if(this.enhanced&&avg>23){
      this.enhanced=false
      this.retryAt=time+30000
      return true
    }
    if(!this.enhanced&&this.fast>=3&&time>=this.retryAt){
      this.enhanced=true
      return true
    }
    if(avg>27)this.scale=Math.max(.70,old-.10)
    else if(avg<18.5)this.scale=Math.min(1,old+.05)
    return old!==this.scale
  }
}
