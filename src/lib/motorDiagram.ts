import type {vectors} from './motorStudy'

// An electrical reference frame, intentionally separate from the mechanical
// camera: the pole pair count and encoder offset are already in the angles.
export function motorDiagram(svg:SVGSVGElement){
  const arms=svg.querySelectorAll<SVGPathElement>('[data-phase]')
  const dq=svg.querySelector<SVGGElement>('[data-dq]')!
  const poles=svg.querySelector<SVGGElement>('[data-poles]')!
  const sum=svg.querySelector<SVGPathElement>('[data-sum]')!
  const angle=svg.querySelector<SVGTextElement>('[data-theta]')!
  const labels=svg.querySelectorAll<SVGTextElement>('[data-axis]')
  const degree=(a:number)=>(a*180/Math.PI%360+360)%360
  function arrow(value:number,scale:number){
    const n=Math.abs(value)*scale
    if(n<.5)return ''
    const x=n*Math.sign(value),h=x-Math.sign(value)*Math.min(n,6)
    return 'M0 0H'+x+' M'+h+' -3L'+x+' 0L'+h+' 3'
  }
  let priorAngle=NaN,priorPhase=NaN,priorU=NaN,priorV=NaN
  return (enabled:boolean,v:ReturnType<typeof vectors>,theta:number)=>{
    const visibility=enabled?'visible':'hidden'
    if(svg.style.visibility!==visibility)svg.style.visibility=visibility
    if(!enabled||priorAngle===v.angle&&priorPhase===theta&&priorU===v.u&&priorV===v.v)return
    priorAngle=v.angle;priorPhase=theta;priorU=v.u;priorV=v.v
    const length=Math.hypot(v.a,v.b)
    const scale=68/Math.max(5,length,Math.abs(v.u),Math.abs(v.v),Math.abs(v.w))
    const currents=[v.u,v.v,v.w]
    arms.forEach((arm,i)=>arm.setAttribute('d',arrow(currents[i],scale)))
    dq.setAttribute('transform','rotate('+-degree(v.angle)+')')
    poles.setAttribute('transform','rotate('+-degree(theta)+')')
    labels.forEach((el,i)=>{
      const a=v.angle+i*Math.PI*.5
      el.setAttribute('x',String(99*Math.cos(a)))
      el.setAttribute('y',String(-99*Math.sin(a)))
    })
    sum.setAttribute('transform','rotate('+-degree(Math.atan2(v.b,v.a))+')')
    sum.setAttribute('d',arrow(length,scale))
    const text='θe '+(Math.round(degree(v.angle))%360)+'°'
    if(angle.textContent!==text)angle.textContent=text
  }
}
