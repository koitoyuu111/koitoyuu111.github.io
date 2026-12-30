import { drawPlot, margin, pens, type PlotView } from './serialPlot'
import type { Samples } from './serialProtocol'
import '../styles/waveStudy.css'

const clamp=(v:number,lo:number,hi:number)=>Math.max(lo,Math.min(hi,v))
const fmt=(value:number)=>String(+value.toPrecision(6))

export function waveStudy(root:HTMLElement,signal:AbortSignal){
  const get=<T extends HTMLElement=HTMLElement>(id:string)=>root.querySelector<T>('#'+id)!
  const button=(id:string)=>get<HTMLButtonElement>('wave-'+id)
  const hold=get<HTMLButtonElement>('serial-hold'),time=get<HTMLSelectElement>('serial-time'),rate=get<HTMLSelectElement>('serial-rate')
  const plots=root.querySelector<HTMLElement>('.serial-plots')!
  const canvases=Array.from(plots.querySelectorAll('canvas'))
  const traces=Array.from(plots.querySelectorAll<HTMLSelectElement>('.serial-trace'))
  const toggles=Array.from(plots.querySelectorAll<HTMLButtonElement>('.wave-toggle'))
  const measure=button('measure'),image=button('image'),reset=button('reset')
  const zoom=get('wave-zoom'),panel=get('wave-panel'),channel=get<HTMLSelectElement>('wave-channel')
  const fields=Array.from(panel.querySelectorAll('dd'))
  let samples:Samples,locked=false,measuring=false,requestMeasure=false
  let options='',previousTime='',lockedSignature=''
  const view:PlotView={start:0,span:2,rate:5000}
  const ids=()=>traces.map((el,i)=>toggles[i].ariaPressed==='true'?Number(el.value):-1)
  const label=(i:number)=>traces[i].selectedOptions[0]?.textContent||''
  const available=()=>locked&&samples.size>=2
  const minSpan=()=>Math.min(8,samples.size)
  const end=()=>view.start+view.span-1
  const duration=()=>fmt(1000*(view.span-1)/view.rate)+' ms'
  function setCursors(){
    view.cursors=measuring?[Math.floor(view.start+.25*(view.span-1)),Math.ceil(view.start+.75*(view.span-1))]:undefined
  }
  function resetView(){
    const requested=Math.round(+time.value*view.rate)
    view.span=available()?Math.min(requested,samples.size):requested
    view.start=samples.size-view.span
    setCursors()
  }
  function inspect(active:number[]){
    const cursor=view.cursors
    if(!cursor)return
    const names=active.map((id,i)=>id>=0?label(i):'')
    const key=names.join('|')
    if(key!==options){
      options=key
      const prev=channel.value
      channel.replaceChildren(...names.flatMap((v,i)=>v?[new Option(v,String(i))]:[]))
      if(prev&&names[+prev])channel.value=prev
    }
    if(channel.selectedIndex<0){
      fields.forEach(field=>{field.textContent='—';field.title=''})
      return
    }
    const pen=+channel.value,ch=active[pen]
    channel.style.color=pens[pen]
    let lo=Infinity,hi=-Infinity,sum=0
    // Use the original samples, including peaks between rendered pixels.
    for(let i=view.start;i<=end();i++){
      const v=samples.at(i,ch)
      lo=Math.min(lo,v);hi=Math.max(hi,v);sum+=v
    }
    const a=samples.at(cursor[0],ch),b=samples.at(cursor[1],ch)
    const values=[a,b,b-a,(cursor[1]-cursor[0])*1000/view.rate,lo,hi,sum/view.span,hi-lo]
    values.forEach((v,i)=>{
      fields[i].textContent=fmt(v)
      fields[i].title=String(v)
    })
  }
  function updateMeasurement(){
    if(!samples)return
    measure.disabled=samples.size<2||(!measuring&&!ids().some(id=>id>=0))||(!locked&&hold.disabled)
    measure.title=locked?'读取双游标差值及窗口统计':'冻结画面并测量，采集继续'
  }
  const controls=new MutationObserver(updateMeasurement)
  controls.observe(hold,{attributeFilter:['disabled']})
  signal.addEventListener('abort',()=>controls.disconnect(),{once:true})
  function render(){
    if(!samples||signal.aborted||root.hidden)return
    if(!locked)view.start=samples.size-view.span
    const active=ids(),canStudy=available()
    const hasVisible=active.some(id=>id>=0)
    image.disabled=!samples.size||!hasVisible
    updateMeasurement()
    measure.ariaPressed=String(measuring)
    zoom.hidden=!canStudy;panel.hidden=!measuring
    plots.toggleAttribute('data-locked',canStudy)
    if(canStudy){
      reset.textContent=duration()
      button('in').disabled=view.span<=minSpan()
      button('out').disabled=view.span>=samples.size
    }
    if(measuring)inspect(active)
    canvases.forEach((canvas,i)=>{
      drawPlot(canvas,samples,active.slice(i*2,i*2+2),view,i)
    })
  }
  function draw(next:Samples,isLocked:boolean){
    const changed=next!==samples||locked!==isLocked||previousTime!==time.value||view.rate!==+rate.value
    if(isLocked){
      // A frozen capture is immutable even while bytes keep arriving.
      const key=[next.size,plots.clientWidth,plots.clientHeight,devicePixelRatio,...traces.map((_,i)=>label(i))].join('|')
      if(!changed&&!requestMeasure&&lockedSignature===key)return
      lockedSignature=key
    }
    samples=next;locked=isLocked;previousTime=time.value;view.rate=+rate.value
    if(!available())measuring=false
    else if(requestMeasure)measuring=true
    if(!available()||changed||requestMeasure)resetView()
    requestMeasure=false
    render()
  }
  measure.onclick=()=>{
    if(!locked){
      if(!hold.disabled){requestMeasure=true;hold.click()}
      return
    }
    measuring=!measuring;setCursors();render()
  }
  channel.onchange=render
  toggles.forEach((toggle,k)=>{
    toggle.style.setProperty('--pen',pens[k])
    toggle.onclick=()=>{
      toggle.ariaPressed=String(toggle.ariaPressed!=='true')
      render()
    }
  })
  function zoomBy(factor:number,anchor=.5){
    if(!available())return
    const span=clamp(Math.round(view.span*factor),minSpan(),samples.size)
    const start=clamp(Math.round(view.start+(view.span-span)*anchor),0,samples.size-span)
    view.span=span;view.start=start
    if(view.cursors){
      const [a,b]=view.cursors
      if(b<=start||a>=end())setCursors()
      else view.cursors=[Math.max(a,start),Math.min(b,end())]
    }
    render()
  }
  function pan(start:number){
    start=clamp(Math.round(start),0,samples.size-view.span)
    if(view.cursors)view.cursors=view.cursors.map(i=>i+start-view.start)
    view.start=start
    render()
  }
  function moveCursor(k:number,pos:number){
    const c=view.cursors
    if(!c)return
    c[k]=clamp(Math.round(pos),k===0?view.start:c[0]+1,k===0?c[1]-1:end())
    render()
  }
  button('in').onclick=()=>zoomBy(.5)
  button('out').onclick=()=>zoomBy(2)
  reset.onclick=()=>{resetView();render()}
  for(const canvas of canvases){
    const width=()=>canvas.clientWidth-margin.left-margin.right
    const fraction=(e:MouseEvent)=>clamp((e.clientX-canvas.getBoundingClientRect().left-margin.left)/width(),0,1)
    let drag:{id:number,x:number,start:number,cursor:number}|undefined
    canvas.tabIndex=0
    canvas.title='冻结后滚轮缩放，拖动平移。方向键移动窗口，Shift 或 Alt 搭配方向键移动 A 或 B。'
    canvas.addEventListener('wheel',e=>{
      if(!available()||e.ctrlKey||!e.deltaY)return
      e.preventDefault()
      zoomBy(e.deltaY<0?.8:1.25,fraction(e))
    },{signal,passive:false})
    canvas.onpointerdown=e=>{
      if(!available()||e.button!==0||!e.isPrimary)return
      const x=fraction(e),threshold=e.pointerType==='touch'?24:14
      const [a,b]=view.cursors?.map(i=>Math.abs((i-view.start)/(view.span-1)-x)*width())??[Infinity,Infinity]
      drag={id:e.pointerId,x,start:view.start,cursor:Math.min(a,b)>threshold?-1:a<=b?0:1}
      canvas.setPointerCapture(e.pointerId)
    }
    canvas.onpointermove=e=>{
      if(!drag||drag.id!==e.pointerId||!available())return
      if(drag.cursor<0)pan(drag.start+(drag.x-fraction(e))*(view.span-1))
      else moveCursor(drag.cursor,view.start+fraction(e)*(view.span-1))
    }
    canvas.onlostpointercapture=()=>{drag=undefined}
    canvas.onkeydown=e=>{
      if(!available())return
      const dir=e.key==='ArrowLeft'?-1:e.key==='ArrowRight'?1:0
      if(!dir)return
      e.preventDefault()
      if(view.cursors&&(e.shiftKey||e.altKey)){
        const k=e.shiftKey?0:1
        moveCursor(k,view.cursors[k]+dir)
      }else pan(view.start+dir*Math.max(1,Math.round(view.span/10)))
    }
  }
  image.onclick=()=>{
    // Draw only the two plots and their measurement legend. Serial logs and
    // other browser content are never captured.
    render()
    const active=ids(),out=document.createElement('canvas')
    const width=out.width=2200
    const scale=width/1100
    const height=224
    out.height=Math.ceil((96+height*2+(measuring?76:0))*scale)
    const ctx=out.getContext('2d')!
    ctx.scale(scale,scale)
    ctx.fillStyle='#0f1b2d';ctx.fillRect(0,0,1100,out.height/scale)
    ctx.fillStyle='#f0f5ff';ctx.font='bold 17px Consolas, sans-serif'
    ctx.fillText('Koitoyuu Scope   /   4310   ·   '+duration()+'   ·   '+view.rate+' Hz 标称   ·   '+new Date().toLocaleString(),18,25)
    const chart=document.createElement('canvas')
    canvases.forEach((_,p)=>{
      const top=64+p*(height+32)
      for(let i=p*2;i<p*2+2;i++)if(active[i]>=0){
        ctx.fillStyle=pens[i];ctx.font='15px Consolas, sans-serif'
        ctx.fillText(label(i),18+(i%2)*540,top-10,510)
      }
      drawPlot(chart,samples,active.slice(p*2,p*2+2),view,p,{w:1100,h:height,dpr:scale})
      ctx.drawImage(chart,0,top,1100,height)
    })
    if(measuring){
      ctx.font='15px Consolas, sans-serif';ctx.fillStyle='#dceaff'
      const y=2*height+119
      ctx.fillText('窗口统计 · '+label(+channel.value),18,y)
      fields.forEach((field,k)=>ctx.fillText(field.previousElementSibling!.textContent+' '+field.textContent,18+135*k,y+28,128))
    }
    out.toBlob(blob=>{
      if(!blob)return
      const link=document.createElement('a')
      link.download='4310-scope-'+Date.now()+'.png'
      link.href=URL.createObjectURL(blob);link.click()
      setTimeout(()=>URL.revokeObjectURL(link.href),2000)
    })
  }
  return {draw}
}
