export type Sample={type:'scope:sample',t:number,t2:number,rpm:number|null,iq:number|null,angle:number|null,target:number|null,source:string,playing:boolean,start:number,end:number,min:number,max:number}
document.addEventListener('astro:page-load',()=>{
 const host=document.querySelector<HTMLElement>('#foc-station')
 if(!host)return
 const abort=new AbortController(),{signal}=abort
 document.addEventListener('astro:before-swap',()=>abort.abort(),{once:true})
 const find=<E extends HTMLElement=HTMLElement>(s:string)=>host.querySelector<E>(s)!
 const course=find<HTMLIFrameElement>('#foc-frame'),scope=find<HTMLIFrameElement>('#scope-frame')
 const pane=find('#scope-pane'),motor=find('#instrument'),files=find('#foc-files')
 const serial=find('#serial-console')
 const principles=find('#control-lab'),wipe=find('.station-wipe')
 let mounted=false,first=true
 wipe.addEventListener('animationend',e=>{if(e.animationName==='station-fade')wipe.classList.remove('active')},{signal})
 let serialLoaded=false
 let setSerialVisible:((visible:boolean)=>void)|undefined
 const tabs=Array.from(host.querySelectorAll<HTMLButtonElement>('[data-tab-key]'))
 const url=new URL(location.href)
 const scrub=find<HTMLInputElement>('[data-scrub]')
 scrub.oninput=()=>scope.contentWindow?.postMessage({type:'scope:seek',t:scrub.valueAsNumber},location.origin)
 const cursor=['t','t2','start','end'] as const
 let sample:Sample|undefined,loading=false
 const transferNote=find('#transfer-note')
 let transferId=0,transferTimer=0,scopeReady=false
 let transfer:{id:number,blob:Blob,rate:number}|undefined
 function sendTransfer(){
   if(!scopeReady||!transfer)return
   scope.contentWindow?.postMessage({type:'scope:capture',...transfer},location.origin)
 }
 function finishTransfer(error?:string){
   window.clearTimeout(transferTimer)
   transfer=undefined
   transferNote.hidden=!error
   transferNote.textContent=error?'录波导入失败 · '+error+'。请返回实时串口重试或导出 CSV。':''
 }
 signal.addEventListener('abort',()=>window.clearTimeout(transferTimer),{once:true})
 serial.addEventListener('serial:replay',event=>{
   const {csv,rate}=(event as CustomEvent<{csv:string,rate:number}>).detail
   const blob=new Blob([csv],{type:'text/csv'})
   if(!blob.size||blob.size>16*1024*1024||![2500,5000].includes(rate)){
     find('#serial-hint').textContent='请检查组 3 录波内容与标称帧率，记录不能超过 16 MiB。'
     return
   }
   transfer={id:++transferId,blob,rate}
   window.clearTimeout(transferTimer)
   transferTimer=window.setTimeout(()=>finishTransfer('等待示波器超时'),15000)
   transferNote.hidden=false
   transferNote.textContent='正在校验组 3 串口录波…'
   find('#trace-source').textContent='等待录波数据…'
   for(const k of cursor)url.searchParams.delete(k)
   sample=undefined;scrub.disabled=true
   switchTab('sync')
   sendTransfer()
 },{signal})
 async function load(){
   if(loading)return
   loading=true
   find('[data-reload]').hidden=true
   try{
     const {install}=await import('./instruments')
     if(signal.aborted)return
     await install(motor,'motor',signal)
     if(signal.aborted)return
     find('.unit-message').textContent=''
     relay()
   }catch(err){
     if(signal.aborted)return
     console.error(err);loading=false
     find('.unit-message').textContent='模型载入失败，请检查网络或 WebGL 支持'
     find('[data-reload]').hidden=false
   }
 }
 function relay(){
   motor.dispatchEvent(new CustomEvent('motor:input',{detail:{sample,sync:host!.dataset.tab==='sync'}}))
 }
 function switchTab(tab:string){
   if(tab!=='serial'&&!tabs.some(b=>b.dataset.tabKey===tab))tab='learn'
   if(!first&&host!.dataset.tab!==tab&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
     wipe.dataset.from=host!.dataset.tab
     wipe.classList.add('active')
     for(const animation of wipe.getAnimations({subtree:true}))animation.currentTime=0
   }
   first=false
   host!.dataset.tab=tab
   principles.hidden=tab!=='principles'
   if(!principles.hidden&&!mounted){
     mounted=true
     void import('./controlLab').then(({mountControlLab})=>{
       if(signal.aborted)return
       principles.querySelector('[data-retry]')?.remove()
       mountControlLab(principles,signal)
     }).catch(()=>{
       mounted=false
       if(signal.aborted||principles.querySelector('[data-retry]'))return
       const retry=document.createElement('button')
       retry.textContent='控制原理加载失败，点击重试'
       retry.dataset.retry=''
       retry.onclick=()=>switchTab('principles')
       principles.prepend(retry)
     })
   }
   for(const b of tabs)b.ariaPressed=String(b.dataset.tabKey===(tab==='serial'?'scope':tab))
   serial.hidden=tab!=='serial'
   setSerialVisible?.(!serial.hidden)
   if(!serial.hidden&&!serialLoaded){
     serialLoaded=true
     void import('./serialConsole').then(({mountSerial})=>{
       if(!signal.aborted)setSerialVisible=mountSerial(serial,signal)
     }).catch(()=>{serialLoaded=false;find('#serial-hint').textContent='串口组件加载失败，请刷新页面后重试。'})
   }
   course.hidden=tab!=='learn';files.hidden=tab!=='files'
   motor.hidden=tab!=='motor'&&tab!=='sync';pane.hidden=tab!=='scope'&&tab!=='sync'
   url.searchParams.set('tab',tab)
   history.replaceState(history.state,'',url)
   if(!course.hidden&&!course.getAttribute('src'))course.src='/foc-site/index.html'
   if(!pane.hidden&&!scope.getAttribute('src')){
     const src=new URL('/scope-app/ui/index.html',location.origin)
     if(transfer)src.searchParams.set('capture','1')
     for(const k of cursor)if(url.searchParams.has(k))src.searchParams.set(k,url.searchParams.get(k)!)
     scope.src=src.href
   }
   if(pane.hidden&&scope.getAttribute('src'))scope.contentWindow?.postMessage({type:'scope:hide'},location.origin)
   if(!motor.hidden)void load()
   find('#model-note').textContent=tab==='sync'?'角度由 CH1 转速从零积分估算。缺少 CH4 时不显示 Iq。':'结构与相序为教学示意。蓝、橙表示两种磁极，非实测磁场。'
   find('#telemetry-title').textContent=tab==='sync'?'CH1 · 转速　/　CH4 · 电流':'电角度与矢量'
   relay()
   document.querySelector('.aux')!.scrollTop=0
   if(!pane.hidden)requestAnimationFrame(()=>scope.contentWindow?.dispatchEvent(new Event('resize')))
 }
 window.addEventListener('message',e=>{
   if(e.source!==scope.contentWindow||e.origin!==location.origin)return
   if(e.data?.type==='scope:ready'){
     scopeReady=true
     sendTransfer()
     return
   }
   if(e.data?.type==='scope:received'){
     if(transfer&&e.data.id===transfer.id)finishTransfer(e.data.error)
     return
   }
   if(transfer||e.data?.type!=='scope:sample'||!Number.isFinite(e.data.t))return
   sample=e.data as Sample
   find('#trace-source').textContent=sample.source+'　/　'+sample.t.toFixed(4)+' s'
   scrub.disabled=false
   scrub.min=String(sample.min);scrub.max=String(sample.max);scrub.value=String(sample.t)
   find('[data-seconds]').textContent=sample.t.toFixed(4)+' s'
   if(!motor.hidden)relay()
 },{signal})
 for(const b of tabs)b.onclick=()=>switchTab(b.dataset.tabKey!)
 find('[data-open-serial]').onclick=()=>switchTab('serial')
 find('#serial-back').onclick=()=>switchTab('scope')
 find('[data-reload]').onclick=load
 find('[data-sync]').onclick=()=>switchTab('sync')
 find('[data-range-scope]').onclick=()=>{
   if(!sample)return
   const {t,t2,min,max}=sample
   const pad=Math.max(Math.abs(t-t2)*.24,(max-min)/1000)
   scope.contentWindow?.postMessage({type:'scope:seek',t,t2,start:Math.max(min,Math.min(t,t2)-pad),end:Math.min(max,Math.max(t,t2)+pad)},location.origin)
 }
 const share=find('[data-share-scope]')
 share.onclick=async()=>{
   const link=new URL('/foc/',location.origin)
   link.searchParams.set('tab',host.dataset.tab!)
   if(sample)for(const k of cursor)if(Number.isFinite(sample[k]))link.searchParams.set(k,String(sample[k]))
   try{await navigator.clipboard.writeText(link.href);share.textContent='已复制 · 不含本地文件';setTimeout(()=>share.textContent='复制游标链接',2600)}
   catch{prompt('链接仅包含时间范围，本地文件需单独提供',link.href)}
 }
 const initial=url.searchParams.get('tab')||(url.searchParams.get('unit')==='motor'?'motor':'learn')
 // Load the outline while the gate is on screen. Defer GPU and scope startup
 // on deep links until the transition ends, including keyboard/pointer skips.
 if(initial!=='learn'&&document.body.classList.contains('enter-lab')){
   course.hidden=true
   document.body.addEventListener('lab:revealed',()=>switchTab(initial),{once:true,signal})
 }else switchTab(initial)
})
