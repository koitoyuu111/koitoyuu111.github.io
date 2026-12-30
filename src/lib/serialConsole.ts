import {channels,JustFloat,Samples,statusQuery,terminalBytes} from './serialProtocol'
import {pens} from './serialPlot'
import {waveStudy} from './waveStudy'
import {preferences} from './preferences'

interface Port extends EventTarget {
  open(options:{baudRate:number,bufferSize:number,dataBits:8,stopBits:1,parity:'none',flowControl:'none'}):Promise<void>
  close():Promise<void>
  readable:ReadableStream<Uint8Array>|null
  writable:WritableStream<Uint8Array>|null
}
interface Group {id:number;shortName:string;channels:[string,string,string][]}
type SerialApi={requestPort:()=>Promise<Port>}
type Link='offline'|'choosing'|'opening'|'active'|'closing'
const hex=(bytes:Uint8Array)=>Array.from(bytes,v=>v.toString(16).toUpperCase().padStart(2,'0')).join(' ')
const describe=(err:unknown)=>err instanceof Error?err.message:String(err)
const unsupported='需在 HTTPS 或 localhost 下使用支持 Web Serial 的桌面 Chrome / Edge，也可以下载完整版。'

export function mountSerial(root:HTMLElement,signal:AbortSignal){
  const serial=(navigator as Navigator&{serial?:SerialApi}).serial
  const get=<E extends HTMLElement=HTMLElement>(id:string)=>root.querySelector<E>('#serial-'+id)!
  const select=(id:string)=>get<HTMLSelectElement>(id)
  const button=(id:string)=>get<HTMLButtonElement>(id)
  const connect=button('connect'),query=button('query'),hold=button('hold'),save=button('export'),send=button('send')
  const mode=select('mode'),baud=select('baud'),group=select('group'),time=select('time'),rate=select('rate')
  const format=select('format'),txFormat=select('tx-format'),eol=select('eol'),tx=get<HTMLInputElement>('tx')
  const traces=Array.from(root.querySelectorAll<HTMLSelectElement>('.serial-trace'))
  const study=waveStudy(root,signal)
  const trigger=button('trigger'),replay=button('replay'),panel=get<HTMLDialogElement>('trigger-panel')
  const watch=select('watch'),threshold=get<HTMLInputElement>('threshold')
  let capture:Samples|undefined
  let armed:{index:number,level:number,rising:boolean,side:number,end:number,position:number}|undefined
  const key=(id:string)=>'scope:4310:'+id
  function restore(el:HTMLSelectElement,id:string){
    const stored=preferences.getItem(key(id))
    if(stored!==null&&Array.from(el.options).some(o=>o.value===stored))el.value=stored
  }
  restore(baud,'baud');restore(time,'time');restore(rate,'rate')
  baud.onchange=()=>preferences.setItem(key(motor()?'baud':'terminal-baud'),baud.value)
  const log=get('log'),hint=get('hint'),state=get('state'),device=get('device')
  const frames=new Samples()
  const decoder=new TextDecoder()
  const values=Array.from({length:channels},(_,i)=>{
    const row=document.createElement('div'),id=document.createElement('small'),label=document.createElement('span'),output=document.createElement('output')
    id.textContent='CH'+i;row.append(id,label,output)
    return {row,label,output}
  })
  get('values').replaceChildren(...values.map(v=>v.row))
  let groups:Group[]=[],mapped:Group|undefined
  let link:Link='offline',port:Port|undefined,reader:ReadableStreamDefaultReader<Uint8Array>|undefined
  let reading:Promise<void>|undefined,writer:WritableStreamDefaultWriter<Uint8Array>|undefined
  let rx=0,sent=0,frozen=false,dirty=true,token=0,pending=0,deadline=0,lastRead=0
  let raw=new Uint8Array(0),parser:JustFloat,started=0,baseline=0,fps=0
  const motor=()=>mode.value==='4310'
  const supported=!!serial&&window.isSecureContext
  const idleNote=()=>!supported?unsupported:motor()?'USB 可查询上报组，手选映射只改变显示。组 3 速度环支持同步回放。':'通用终端仅用于已知协议的设备。请核对目标串口，勿向电机发送任意数据。'
  function refresh(){
    const online=link==='active',idle=link==='offline'
    state.textContent=({offline:'未连接',choosing:'等待选口',opening:'正在打开',active:'已连接',closing:'正在关闭'})[link]
    state.dataset.online=String(online)
    connect.disabled=!supported||(!idle&&!online)
    connect.textContent=online?'断开串口':'选择串口并连接'
    mode.disabled=baud.disabled=!idle
    query.hidden=!motor()
    query.disabled=send.disabled=!online||!!writer||!!pending||!port?.writable
    hold.disabled=(!online&&!capture)||!!pending||online&&motor()&&!frames.size
    query.disabled||=frozen||!!armed
    trigger.hidden=replay.hidden=!motor()
    trigger.disabled=!online||frozen||!!pending
    trigger.textContent=armed?'取消触发':'触发录波'
    trigger.toggleAttribute('data-armed',!!armed)
    hold.disabled||=!!armed
    if(!online)panel.close()
    for(const el of [group,rate,format])el.disabled=frozen||!!armed
    hold.textContent=frozen?(idle?'查看全部缓存':'恢复显示'):'冻结显示'
    get('readout').textContent=capture?'快照读数':online?'实时读数':'通道读数'
    save.textContent=motor()?'导出 CSV ↓':'导出接收数据 ↓'
    save.disabled=motor()?!(capture??frames).size:!raw.length
    replay.disabled=mapped?.id!==3||(capture??frames).size<2
    get('scope').hidden=!motor()
    get('terminal').hidden=motor()
    get('counts').textContent='RX '+rx.toLocaleString()+' B　TX '+sent.toLocaleString()+' B'
  }
  function mapGroup(){
    mapped=groups.find(g=>g.id===Number(group.value))
    for(const [i,{label}] of values.entries()){
      const spec=mapped?.channels[i]
      label.textContent=spec?spec[0]+(spec[2]?' / '+spec[2]:''):'原始值'
      label.title=label.textContent
    }
    const defaults=mapped?.id===3?[0,1,3,4]:[0,1,2,3]
    traces.forEach((el,k)=>{
      el.style.color=pens[k]
      el.replaceChildren(...values.map(({label},i)=>new Option('CH'+i+(mapped?' '+label.textContent:''),String(i))))
      el.value=String(defaults[k])
      restore(el,'trace-'+group.value+'-'+k)
    })
    dirty=true
  }
  group.replaceChildren(new Option('原始 CH0 – CH11','-1'))
  mapGroup()
  // Reuse desktop firmware channel labels without enabling the desktop controller.
  const definitions='/scope-app/ui/foc4310.js'
  void import(/* @vite-ignore */ definitions).then(()=>{
    if(signal.aborted)return
    groups=(window as Window&{Foc4310?:{GROUPS:Group[]}}).Foc4310?.GROUPS??[]
    for(const g of groups)group.add(new Option(g.id+' · '+g.shortName,String(g.id)))
    restore(group,'group')
    if(device.dataset.group)group.value=device.dataset.group
    mapGroup()
  }).catch(()=>{if(!signal.aborted)device.textContent='通道映射不可用，显示原始值'})
  group.onchange=()=>{preferences.setItem(key('group'),group.value);mapGroup();refresh()}
  for(const [i,el] of traces.entries())el.onchange=()=>{
    preferences.setItem(key('trace-'+group.value+'-'+i),el.value);dirty=true
  }
  for(const el of [time,rate,format])el.onchange=()=>{
    if(el!==format)preferences.setItem(key(el===time?'time':'rate'),el.value)
    dirty=true
  }
  function board(fields:number[]){
    if(!pending||fields[0]!==pending)return
    pending=0
    const [,runMode,runState,,,,,,reason,id]=fields
    const name=groups.find(g=>g.id===id)?.shortName
    device.dataset.group=String(id)
    group.value=name?String(id):'-1'
    mapGroup()
    device.textContent='查询快照 · '+new Date().toLocaleTimeString()+'　模式 '+runMode+'　状态 '+(['停止','校准','运行'][runState]??runState)+'　上报组 '+id+' '+(name??'')+'　停止原因码 '+reason
    hint.textContent='已收到 4310 USB 状态回复。显示映射跟随本次查询结果。'
    refresh()
  }
  trigger.onclick=()=>{
    if(armed){
      armed=undefined;hint.textContent='已取消触发，继续采集。';refresh();return
    }
    watch.replaceChildren(...values.map(({label},i)=>new Option('CH'+i+' '+label.textContent,String(i))))
    watch.value=traces[1].value
    panel.showModal()
  }
  button('dismiss').onclick=()=>panel.close()
  get<HTMLFormElement>('trigger-form').onsubmit=e=>{
    e.preventDefault()
    panel.close()
    if(link!=='active'||frozen||!Number.isFinite(threshold.valueAsNumber))return
    const rising=select('edge').value==='up'
    armed={index:+watch.value,level:threshold.valueAsNumber,rising,side:Math.round(+rate.value*(+select('window').value)/1000),end:0,position:0}
    hint.textContent='等待 CH'+armed.index+(rising?' 上穿 ':' 下穿 ')+armed.level+' · 本地单次触发'
    refresh()
  }
  function sample(v:Float32Array){
    const t=armed
    if(t&&!t.end&&frames.size){
      const before=frames.at(frames.size-1,t.index),now=v[t.index]
      if(t.rising?before<t.level&&now>=t.level:before>t.level&&now<=t.level){
        t.position=Math.min(frames.size,t.side)
        t.end=frames.total+1+t.side
        hint.textContent='CH'+t.index+' 已触发，采集后段…'
      }
    }
    frames.append(v);lastRead=performance.now()
    if(t&&t.end===frames.total){
      capture=frames.snapshot(t.position+1+t.side)
      capture.triggerIndex=t.position
      capture.triggerRule={index:t.index,level:t.level,rising:t.rising}
      frozen=true;armed=undefined;dirty=true
      time.value=String([.1,.5,1,5,10].find(s=>s*(+rate.value)>=capture!.size)??10)
      hint.textContent='CH'+t.index+' 触发已冻结 · '+capture.size+' 帧 · 触发点距末帧 '+(t.side*1000/+rate.value)+' ms，琥珀色区间仅标示满足触发阈值的时段，不代表故障。'
      refresh()
    }
  }
  function clear(){
    capture=armed=undefined
    rx=sent=baseline=fps=pending=lastRead=frames.total=0
    raw=new Uint8Array(0);started=performance.now()
    parser=new JustFloat(sample,board)
    device.textContent='板端状态未读取';delete device.dataset.group
    frozen=false;dirty=true;log.textContent=''
    hint.textContent=idleNote();refresh()
  }
  function display(){
    if(signal.aborted||root.hidden)return
    const now=performance.now(),elapsed=now-started
    if(!dirty&&link!=='active')return
    if(pending&&now>deadline){
      pending=0;hint.textContent='未收到匹配的 USB 应答，请检查固件版本、端口和链路。';refresh()
    }
    if(elapsed>=1000){
      fps=Math.round((frames.total-baseline)*1000/elapsed)
      started=now;baseline=frames.total
    }
    if(document.hidden)return
    if(link==='active'){
      const status=!motor()?'已连接':lastRead&&now-lastRead<1300?'采集中':lastRead?'上报中断':'等待数据'
      if(state.textContent!==status)state.textContent=status
      if(!dirty&&elapsed<1000)return
      get('counts').textContent='RX '+rx.toLocaleString()+' B　TX '+sent.toLocaleString()+' B'
    }
    get('stats').textContent=motor()?frames.size.toLocaleString()+' / 50,000 帧　'+fps+' 帧/s　跳过 '+parser.skipped+' B'+(frozen?' · 显示已冻结':''):''
    if(!dirty)return
    dirty=false
    const shown=capture??frames
    if(link==='active'&&motor()&&!pending&&!armed)hold.disabled=!shown.size
    save.disabled=motor()?!shown.size:!raw.length
    replay.disabled=mapped?.id!==3||shown.size<2
    if(motor()){
      for(const [i,{output}] of values.entries()){
        const v=shown.size?shown.at(shown.size-1,i):null
        output.textContent=v==null?'—':String(+v.toPrecision(6))
      }
      study.draw(shown,frozen||link!=='active')
    }else if(!frozen){
      log.textContent=format.value==='hex'?hex(raw):decoder.decode(raw)
      if(get<HTMLInputElement>('scroll').checked)log.scrollTop=log.scrollHeight
    }
  }
  async function pump(r:ReadableStreamDefaultReader<Uint8Array>){
    try{
      while(link==='active'){
        const {done,value}=await r.read()
        if(done)break
        if(!value||link!=='active')continue
        rx+=value.length
        if(motor())parser.push(value)
        else{
          const next=new Uint8Array(Math.min(16384,raw.length+value.length))
          const keep=Math.max(0,next.length-value.length)
          next.set(raw.subarray(raw.length-keep))
          next.set(value.subarray(Math.max(0,value.length-next.length)),keep)
          raw=next
        }
        if(!capture)dirty=true
      }
    }finally{r.releaseLock()}
  }
  let generation=0
  async function close(message:string){
    if(link==='closing'||link==='offline')return
    generation++;link='closing';pending=0;armed=undefined;refresh()
    const current=port
    current?.removeEventListener('disconnect',unplug)
    try{
      await Promise.allSettled([reader?.cancel(),writer?.abort(),reading])
      await current?.close()
    }catch{message='关闭端口失败，请检查设备连接或拔插设备后重试。'}
    port=reader=writer=reading=undefined
    link='offline';frozen=!!capture;dirty=true;fps=0;baseline=frames.total
    if(!signal.aborted){refresh();hint.textContent=message;display()}
  }
  function unplug(){void close('设备已断开，最近接收的数据仍可导出。')}
  connect.onclick=async()=>{
    if(link==='active')return void close('串口已关闭，最近接收的数据仍可导出。')
    if(!serial||link!=='offline')return
    const ticket=++generation
    link='choosing';refresh()
    try{
      const selected=await serial.requestPort()
      if(signal.aborted||ticket!==generation)return
      link='opening';refresh()
      await selected.open({baudRate:Number(baud.value),dataBits:8,stopBits:1,parity:'none',flowControl:'none',bufferSize:65536})
      if(signal.aborted||ticket!==generation){await selected.close();return}
      port=selected
      if(!port.readable)throw Error('串口无可用的读取流')
      reader=port.readable.getReader()
      port.addEventListener('disconnect',unplug)
      link='active';clear()
      reading=pump(reader)
      reading.then(unplug,err=>void close('接收中断 · '+describe(err)))
    }catch(err){
      if(ticket!==generation)return
      const name=err instanceof Error?err.name:''
      await close(name==='NotFoundError'?'已取消选择串口。':'无法打开串口，请关闭占用端口的软件并检查波特率。'+describe(err))
    }
  }
  async function transmit(bytes:Uint8Array){
    if(link!=='active'||!port?.writable||writer)return
    const ticket=generation
    try{
      writer=port.writable.getWriter();refresh()
      await writer.write(bytes)
      if(ticket!==generation)return
      sent+=bytes.length
      if(!motor())hint.textContent='已写入 '+bytes.length+' 字节　'+hex(bytes.subarray(0,24))+(bytes.length>24?' …':'')
    }catch(err){
      if(ticket===generation){pending=0;hint.textContent='发送失败 · '+describe(err)}
    }finally{
      writer?.releaseLock();writer=undefined
      if(ticket===generation)refresh()
    }
  }
  query.onclick=()=>{
    if(!motor()||link!=='active'||pending||writer)return
    token=token%999999+1;pending=token;deadline=performance.now()+2500
    hint.textContent='等待 USB 状态回复…'
    void transmit(statusQuery(token))
  }
  send.onclick=()=>{
    if(motor()||link!=='active')return
    try{void transmit(terminalBytes(tx.value,txFormat.value==='hex',eol.value))}
    catch(err){hint.textContent=describe(err)}
  }
  txFormat.onchange=()=>{
    const binary=txFormat.value==='hex'
    eol.disabled=binary;tx.placeholder=binary?'十六进制字节，如 41 42 0D 0A':'输入文本，点击发送'
  }
  mode.onchange=()=>{
    baud.value=motor()?'2000000':'115200';restore(baud,motor()?'baud':'terminal-baud');clear()
  }
  hold.onclick=()=>{
    frozen=!frozen
    capture=frozen&&motor()?frames.snapshot():undefined
    dirty=true;refresh()
    hint.textContent=capture?'画面已冻结，导出使用当前快照。后台继续接收。':idleNote()
  }
  replay.onclick=()=>{
    const shown=capture??frames
    if(!motor()||mapped?.id!==3||shown.size<2)return
    root.dispatchEvent(new CustomEvent('serial:replay',{detail:{csv:shown.csv(+rate.value),rate:+rate.value}}))
  }
  button('clear').onclick=clear
  save.onclick=()=>{
    const blob=motor()?new Blob([(capture??frames).csv(+rate.value)],{type:'text/csv'}):new Blob([raw],{type:'application/octet-stream'})
    const a=document.createElement('a')
    a.href=URL.createObjectURL(blob);a.download=motor()?'4310-'+(mapped?'grp'+mapped.id:'raw')+'.csv':'serial-rx.bin'
    a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1500)
  }
  const resize=new ResizeObserver(()=>{dirty=true})
  resize.observe(root)
  let timer:ReturnType<typeof setInterval>|undefined
  function setVisible(visible:boolean){
    clearInterval(timer)
    if(!visible){
      void close('切换标签已断开串口，最近接收的数据仍可导出。')
      return
    }
    dirty=true;display()
    timer=setInterval(display,50)
  }
  window.addEventListener('pagehide',()=>void close('串口已关闭'),{signal})
  signal.addEventListener('abort',()=>{
    resize.disconnect();clearInterval(timer);void close('串口已关闭')
  },{once:true})
  clear();setVisible(!root.hidden)
  return setVisible
}
