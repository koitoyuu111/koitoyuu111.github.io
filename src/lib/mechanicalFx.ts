import {preferences} from './preferences'

// Short, non-tonal filtered impacts and sliding friction. No audio files.
const profiles={
  select:[[0,.042,4300,.065],[.023,.034,2300,.034]],
  rail:[[0,.23,680,.12],[.14,.32,1450,.06],[.435,.068,3200,.07]],
  release:[[0,.043,2500,.10],[.055,.084,5100,.057]],
  hinge:[[0,.24,1150,.064],[.246,.048,2900,.06]],
  lock:[[0,.085,720,.14],[.037,.044,3600,.075],[.095,.035,1800,.039]]
}
let context:AudioContext|undefined
let last=-Infinity
export function effect(kind:keyof typeof profiles){
 if(preferences.getItem('rhine-fx')!=='1'||!window.AudioContext||document.hidden)return
 if(kind==='select'&&performance.now()-last<68)return
 last=performance.now()
 try{
   const ctx=context??=new AudioContext()
   if(ctx.state==='suspended')void ctx.resume().catch(()=>{})
   for(const [offset,length,hz,level] of profiles[kind]){
     const buffer=ctx.createBuffer(1,Math.ceil(ctx.sampleRate*length),ctx.sampleRate)
     const data=buffer.getChannelData(0)
     for(let i=0;i<data.length;i++){
       const t=i/data.length
       const amp=length>.18?Math.sin(t*Math.PI)**2*(.8+.2*Math.cos(83*t)):Math.min(1,t*60)*Math.exp(-6*t)
       data[i]=(Math.random()*2-1)*amp*level
     }
     const source=ctx.createBufferSource(),filter=ctx.createBiquadFilter()
     filter.type='bandpass';filter.frequency.value=hz;filter.Q.value=1.2
     source.buffer=buffer;source.connect(filter).connect(ctx.destination);source.start(ctx.currentTime+offset)
   }
 }catch{/* The archive remains usable with audio disabled by the browser. */}
}