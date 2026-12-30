import type { Samples } from './serialProtocol'

export const pens=['#56c4ff','#38d8a9','#ffac42','#b896ff']
export const margin={left:58,right:22}
export function format(v:number){
  const a=Math.abs(v)
  if(a>=1e5||a>0&&a<.001)return v.toExponential(1)
  return String(+v.toFixed(a<1?4:a<100?3:2))
}

// Indices are relative to the oldest retained sample. In live view the
// left edge can be negative until one complete time window is filled.
export interface PlotView {
  start:number
  span:number
  rate:number
  cursors?:number[]
}
export function drawPlot(canvas:HTMLCanvasElement,frames:Samples,ids:number[],view:PlotView,index:number,
  {w=canvas.clientWidth,h=canvas.clientHeight,dpr=Math.min(devicePixelRatio,2)}={}){
  const ctx=canvas.getContext('2d')
  if(w<100||h<60||!ctx)return
  if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)){
    canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr)
  }
  ctx.setTransform(dpr,0,0,dpr,0,0)
  ctx.clearRect(0,0,w,h)
  const {left,right}=margin,top=14,width=w-left-right,height=h-top-24
  const {start,span,rate,cursors}=view,first=Math.max(0,start),last=start+span-1
  const x=(i:number)=>left+width*(i-start)/(span-1)
  let lo=Infinity,hi=-Infinity
  for(const id of ids){
    if(id<0)continue
    for(let i=first;i<=last;i++){
      const v=frames.at(i,id);lo=Math.min(lo,v);hi=Math.max(hi,v)
    }
  }
  const empty=!Number.isFinite(lo)
  if(empty){lo=-1;hi=1}
  const pad=(hi-lo)*.12||Math.max(.01,Math.abs(hi)*.1)
  lo-=pad;hi+=pad
  ctx.font='11px Consolas, monospace'
  ctx.fillStyle='#a5b9ce';ctx.strokeStyle='#2b3c51';ctx.lineWidth=1
  ctx.beginPath()
  ctx.textAlign='right'
  const rows=height<80?2:4
  for(let i=0;i<=rows;i++){
    const y=top+height*i/rows
    ctx.moveTo(left,y+.5);ctx.lineTo(left+width,y+.5)
    ctx.fillText(format(hi-(hi-lo)*i/rows),left-7,y+4,left-8)
  }
  const ticks=width<260?2:width<500?4:8
  ctx.textAlign='center'
  for(let i=0;i<=ticks;i++){
    const px=left+i*width/ticks
    ctx.moveTo(px+.5,top);ctx.lineTo(px+.5,top+height)
    const ms=(start+i/ticks*(span-1)-frames.size+1)*1000/rate
    ctx.fillText(String(+ms.toFixed(2))+(i===ticks?' ms':''),px,h-5,Math.min(width/ticks-3,i===ticks?2*right:90))
  }
  ctx.stroke()
  if(empty){
    ctx.fillText(frames.size?'曲线已隐藏':'等待 12 路 JustFloat 数据',left+width/2,top+height/2)
    return
  }
  const y=(v:number)=>top+(hi-v)*height/(hi-lo)
  const rule=frames.triggerRule
  if(rule){
    ctx.save()
    ctx.fillStyle='#ffaf5120'
    let startBand=-1
    for(let i=first;i<=last+1;i++){
      const value=i<=last?frames.at(i,rule.index):NaN
      const inside=rule.rising?value>=rule.level:value<=rule.level
      if(inside&&startBand<0)startBand=i
      if(!inside&&startBand>=0){
        ctx.fillRect(x(startBand),top,Math.max(1,x(Math.min(last,i))-x(startBand)),height)
        startBand=-1
      }
    }
    if(ids.includes(rule.index)&&rule.level>=lo&&rule.level<=hi){
      const py=y(rule.level)
      ctx.fillStyle=ctx.strokeStyle='#ffc681'
      ctx.setLineDash([5,4]);ctx.beginPath()
      ctx.moveTo(left,py);ctx.lineTo(left+width,py);ctx.stroke()
      ctx.textAlign='right'
      ctx.fillText('CH'+rule.index+(rule.rising?' ≥ ':' ≤ ')+format(rule.level),left+width-5,py<top+14?py+12:py-4,width*.55)
    }
    ctx.restore()
  }
  // Plot both extrema of every pixel bucket, preserving their order.
  for(const [pen,id] of ids.entries()){
    if(id<0)continue
    ctx.beginPath();ctx.lineWidth=1.4;ctx.strokeStyle=pens[2*index+pen]
    let prev=-1,min=0,max=0,minAt=0,maxAt=0
    const draw=()=>{
      ctx.lineTo(prev,y(minAt<=maxAt?min:max))
      if(min!==max)ctx.lineTo(prev,y(minAt<=maxAt?max:min))
    }
    for(let i=first;i<=last;i++){
      const px=Math.round(x(i)),v=frames.at(i,id)
      if(px!==prev){
        if(prev>=0)draw()
        prev=px;min=max=v;minAt=maxAt=i
      }else if(v<min){min=v;minAt=i}
      else if(v>max){max=v;maxAt=i}
    }
    draw();ctx.stroke()
    ctx.fillStyle=ctx.strokeStyle
    ctx.fillRect(left+width-2,y(frames.at(last,id))-2,4,4)
  }
  const trigger=frames.triggerIndex
  if(trigger!==undefined&&trigger>=first&&trigger<=last){
    const px=x(trigger)
    ctx.save()
    ctx.strokeStyle=ctx.fillStyle='#ffad64'
    ctx.lineWidth=1;ctx.setLineDash([2,3]);ctx.beginPath()
    ctx.moveTo(px,top);ctx.lineTo(px,top+height);ctx.stroke()
    ctx.beginPath();ctx.moveTo(px-4,top-5);ctx.lineTo(px+4,top-5);ctx.lineTo(px,top+1);ctx.fill()
    ctx.fillText('T',px<left+width-18?px+10:px-10,top-3)
    ctx.restore()
  }
  if(!cursors)return
  ctx.save()
  ctx.fillStyle='#94d4ff0a'
  ctx.fillRect(x(cursors[0]),top,x(cursors[1])-x(cursors[0]),height)
  ctx.lineWidth=1
  ctx.setLineDash([4,3])
  for(const [k,i] of cursors.entries()){
    const px=x(i)
    ctx.strokeStyle=ctx.fillStyle=k?'#ffbf77':'#8be3ff'
    ctx.beginPath();ctx.moveTo(px,top);ctx.lineTo(px,top+height);ctx.stroke()
    ctx.fillText(k?'B':'A',px,10)
    for(const id of ids)if(id>=0){
      ctx.beginPath()
      ctx.arc(px,y(frames.at(i,id)),3,0,2*Math.PI);ctx.fill()
    }
  }
  ctx.restore()
}
