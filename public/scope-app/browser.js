// Web host for Koitoyuu Scope 3.9.1. Only the offline speed-loop CSV workflow is exposed.
// No native bridge, serial port, network device or filesystem access.
(() => {
  const style = document.createElement('style')
  style.textContent = `
    #btnQuickConnect,#ksProject,.ko-drive,#btnMcpStatus,#btnCutSlice,#btnClear,#btnWbSaveAllCsv,
    [data-lab],#fsGroups,#wbBench,#koAddBtn,#koToolsBtn,#btnLockLayout,.wb-tile-menu-btn,
    .rail-btn:not([data-page=scope],[data-page=workbench],[data-page=about]){display:none!important}
    #webStats{color:var(--ink);background:var(--sheet);border:1px solid var(--border-strong);width:min(580px,96vw);max-height:94dvh;overflow:auto;font:12px/1.55 system-ui;margin:auto;padding:16px}
    #webStats::backdrop{background:#06112091}
    #webStats canvas,#webStats table{width:100%;border-collapse:collapse}
    #webStats td,#webStats th{padding:4px 7px;border-bottom:1px solid var(--border);text-align:right;font-variant-numeric:tabular-nums}
    #webStats td:first-child,#webStats th:first-child{text-align:left}
    #webStats div,#webStats header{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
    #webStats header{justify-content:space-between;font-size:15px}
    #webStats p{margin:8px 0;overflow-wrap:anywhere}
    #webStats [hidden]{display:none}
    @media(max-width:960px){
      .right-drawer,.drawer-width-splitter,#btnToggleDrawer,#btnAddPlotQuick{display:none!important}
      .scope-subbar,.fs-tools,.topbar{overflow-x:auto;scrollbar-width:thin}
      .fs-tools>*,.scope-subbar>*,.topbar>*{flex-shrink:0}
      .nav-rail{width:48px}.rail-btn{width:44px}
    }
    @media(max-width:670px){
      .fs-brand,.topbar .tb-sep,.fs-tools .ko-index,.nav-rail,.statusbar,#btnKeys,.topbar #btnToggleTheme{display:none!important}
      .topbar{height:38px;padding:0 4px;gap:0}
      .topbar .btn,.fs-tools .btn{font-size:11px;padding:0 6px}
      .topbar #btnOpenCsv span{display:inline}
      .scope-subbar{padding:0 5px;gap:4px}
      .fs-tools{padding:0 4px;gap:3px}
      .scope-main,.workspace-body,.page-view{min-width:0}
      .topbar .fs-brand{display:none}
      .fs-tools .tb-sep,.fs-tools .tb-spacer{display:none}
      .plots-stack{padding:3px;gap:3px}
      #webStats{padding:9px}
    }
    .fs-brand small{color:#cf9239!important}
  `
  document.head.append(style)
  document.querySelector('#wbWorkspace').disabled=true
  const workbench=document.querySelector('#page-workbench')
  function restrictControls(){
    for(const tile of workbench.querySelectorAll('.wb-tile:not(.wb-tile-plot,.wb-tile-value,[inert])')){
      tile.inert=true
      tile.style.opacity='.55'
    }
  }
  new MutationObserver(restrictControls).observe(workbench,{childList:true,subtree:true})
  try{
    if(innerWidth<=670||!['scope','workbench','about'].includes(sessionStorage.foc_active_page))
      sessionStorage.foc_active_page='scope'
  }catch{}

  document.querySelector('.fs-brand small').textContent = '3.9.1 / CSV 离线预览'
  document.querySelector('#selMode').disabled = true
  const profile = {
    theme:'dark',right_drawer_open:true,right_drawer_width:270,drawer_data_source:'latest',
    baudrate:115200,nominal_sample_hz:5000,replay_speed:1,replay_start_mode:'zero',
    follow_enabled:false,follow_anchor_ratio:.9,follow_span_sec:5,follow_custom_sec:5,
    layout_locked:true,spike_filter_enabled:false,spike_threshold:0,
    connection:{interface_type:'serial',last_port:'',baudrate:115200,data_bits:8,stop_bits:1,
      parity:'none',flow_control:'none',protocol:'justfloat',udp_bind_addr:'',tcp_remote_addr:''},
    status_decode:{state_enum_map:{},fault_bit_map:{}}, channels:[],math_channels:[],plots:[],
    xy_config:{},widgets_initialized:false,drawer_widgets:[],workbench_pages:[]
  }
  window.Foc4310.applyGroupToProfile(profile,3)
  const query=new URLSearchParams(location.search)
  const mobile=matchMedia('(max-width:670px)')
  mobile.addEventListener('change',()=>{
    if(mobile.matches)document.querySelector('[data-page="scope"].rail-btn').click()
  })
  const param=name=>query.has(name)&&Number.isFinite(+query.get(name))?+query.get(name):null
  let dataset, seq=0, t=[], columns=[], derived=[], n=0, source='', file, hz=0, revision=0
  let restartCursors
  document.querySelector("#btnRestartReplay").addEventListener("click",()=>{restartCursors={...cursor}},{capture:true})
  let playing=false, paused=false, origin=0, start=0, speed=1, replay=false
  let loopOrigin=0,ready=false,resolveBoot,startCapture=false
  let cursor={cursor_enabled:false,cursor_t1:1,cursor_t2:1.1}
  let group, pendingRange, sent='', scheduled=0, screenshot, validated
  const clamped=time=>Math.max(t[0],Math.min(t.at(-1),time))
  function parse(blob){
    return new Promise((resolve,reject)=>{
      const task=new Worker('../csv-worker.js')
      task.onmessage=({data})=>{
        task.terminate()
        if(data.error)reject(Error(data.error))
        else resolve(data)
      }
      task.onerror=()=>{task.terminate();reject(Error('无法解析文件，请检查本地资源'))}
      task.postMessage(blob)
    })
  }
  async function load(blob,label,initial=false){
    const request=++revision
    const parsed=validated?.blob===blob?validated.parsed:await parse(blob)
    validated=null
    if(request!==revision)throw Error('已切换文件')
    dataset=parsed
    ;({t,columns,derived,hz}=dataset)
    n=t.length;source=label
    playing=paused=replay=false;seq++
    pendingRange=null;restartCursors=null;startCapture=false
    const at=initial?param('t'):null, at2=initial?param('t2'):null
    cursor={cursor_enabled:at!==null||at2!==null,
      cursor_t1:clamped(at??t[0]+.2*(t[n-1]-t[0])),cursor_t2:clamped(at2??t[0]+.22*(t[n-1]-t[0]))}
    group?.cursorSamples.clear()
    if(initial&&param('start')!==null&&param('end')!==null&&param('start')<param('end'))
      pendingRange=[clamped(param('start')),clamped(param('end'))]
    report()
    notify()
  }
  // The browser host receives only an offline snapshot. No serial handle is
  // shared with the desktop UI, and no CSV bytes are placed in a URL.
  function announceReady(){
    if(ready||parent===window)return
    ready=true
    parent.postMessage({type:'scope:ready'},location.origin)
  }
  async function capture({id,blob,rate}){
    const receipt={type:'scope:received',id}
    try{
      if(!(blob instanceof Blob)||![2500,5000].includes(rate))throw Error('录波格式无效')
      await load(blob,'组 3 串口录波 · 标称 '+(rate/1000)+' kHz')
      file=null
      startCapture=true
    }catch(error){
      receipt.error=error.message
    }
    sent=''
    parent.postMessage(receipt,location.origin)
    notify()
  }
  async function bootstrap(){
    if(parent!==window&&query.has('capture')){
      // First visit from the serial tab should not download or render demo.csv.
      const first=await new Promise(resolve=>{
        const timeout=setTimeout(()=>{resolveBoot=null;resolve(null)},5000)
        resolveBoot=data=>{clearTimeout(timeout);resolveBoot=null;resolve(data)}
        announceReady()
      })
      if(first)await capture(first)
    }
    if(!n)await load(await fetch('../demo.csv').then(r=>r.blob()),'速度环示例 CSV',true)
  }
  // Keep the original chart's drag and zoom implementation. Observe transient
  // cursor changes as well as set_cursors_cmd, which only fires at drag end.
  window.ScopeGroup=class extends window.ScopeGroup{
    constructor(api){
      super({...api,overlay:()=>overlay(api.overlay),cursor:(t1,t2,enabled,commit)=>{
        if(enabled&&n){
          cursor={cursor_enabled:true,cursor_t1:clamped(t1),cursor_t2:clamped(t2)}
          replay=false
          notify()
        }
        api.cursor(t1,t2,enabled,commit)
      }})
      group=this
    }
    setData(vp){
      super.setData(vp)
      if(pendingRange){
        const [lo,hi]=pendingRange;pendingRange=null
        if(hi>lo)setTimeout(()=>this.api.range(lo,hi,'history'),0)
      }
      notify()
    }
  }
  function notify(){
    if(window.parent===window||scheduled||!n)return
    scheduled=requestAnimationFrame(()=>{
      scheduled=0
      announceReady()
      if(startCapture&&group?.vp){
        startCapture=false
        // Reuse native speed, follow range, pause and chart reset behaviour.
        document.querySelector('[data-page="scope"].rail-btn').click()
        if(!window.frameElement?.closest('[hidden]'))document.querySelector('#btnRestartReplay').click()
      }
      update()
      const active=playing&&!paused
      const i=active||replay?n-1:index(cursor.cursor_t1)
      const msg={type:'scope:sample',source,playing:active,t:t[i],t2:cursor.cursor_t2,
        rpm:columns[1][i],iq:columns[4]?.[i]??null,angle:dataset.angles[i],target:columns[0][i],
        start:group?.viewTMin??t[0],end:group?.viewTMax??t[n-1],min:t[0],max:t.at(-1)}
      const key=JSON.stringify(msg)
      if(key!==sent){window.parent.postMessage(msg,location.origin);sent=key}
      if(active)notify()
    })
  }
  function seek(data){
    if(!n||!group)return
    const lo=Number.isFinite(data.start)?clamped(data.start):group.viewTMin
    const hi=Number.isFinite(data.end)?clamped(data.end):group.viewTMax
    playing=paused=replay=false;n=t.length
    cursor={cursor_enabled:true,cursor_t1:Number.isFinite(data.t)?clamped(data.t):cursor.cursor_t1,
      cursor_t2:Number.isFinite(data.t2)?clamped(data.t2):cursor.cursor_t2}
    seq++
    if(hi>lo){
      if(!Number.isFinite(data.start)&&(cursor.cursor_t1<lo||cursor.cursor_t1>hi)){
        const span=hi-lo,left=Math.max(t[0],Math.min(cursor.cursor_t1-span/2,t.at(-1)-span))
        group.api.range(left,left+span,'history')
      }else group.api.range(lo,hi,'history')
    }
    notify()
  }
  window.addEventListener('message',event=>{
    if(event.origin!==location.origin||event.source!==window.parent)return
    if(parent!==window&&event.data?.type==='scope:capture'){
      if(resolveBoot)resolveBoot(event.data)
      else void capture(event.data)
    }
    if(event.data?.type==='scope:seek')seek(event.data)
    if(event.data?.type==='scope:hide'&&playing&&!paused){
      update();paused=true;seq++;notify()
    }
  })
  function index(time,times=t){
    let l=0,r=times.length
    while(l<r){const m=(l+r)>>>1;if(times[m]<=time)l=m+1;else r=m}
    return Math.max(0,l-1)
  }
  // Each bucket emits the two extrema in chronological order. Use complete
  // precomputed intervals when possible and scan the remaining boundaries.
  function sample(data,y,id,first,last,width){
    const count=last-first
    if(count<=0)return {t:[],y:[]}
    if(count<=width*2)return {t:data.t.subarray(first,last),y:y.subarray(first,last)}
    const times=new Float64Array(width*2+2),points=new Float64Array(times.length)
    let used=0,prev=-1
    function push(i){
      if(i===prev)return
      prev=i;times[used]=data.t[i];points[used++]=y[i]
    }
    push(first)
    const levels=data.levels[id]
    for(let j=0;j<width;j++){
      let i=first+Math.floor(j*count/width),low=i,high=i
      const end=first+Math.floor((j+1)*count/width)
      while(i<end){
        let a=i,b=i,step=1
        for(let k=levels.length-1;k>=0;k--){
          const {span,pairs}=levels[k]
          if(i%span===0&&i+span<=end){
            step=span;a=pairs[i/span*2];b=pairs[i/span*2+1];break
          }
        }
        if(y[a]<y[low])low=a
        if(y[b]>y[high])high=b
        i+=step
      }
      push(Math.min(low,high));push(Math.max(low,high))
    }
    push(last-1)
    return {t:times.subarray(0,used),y:points.subarray(0,used)}
  }
  let comparison=null,comparisonName=''
  const panel=document.createElement('dialog')
  panel.id='webStats'
  panel.innerHTML=`
    <header><strong>速度环 · 数据对比</strong><button class="btn" data-dismiss>关闭 ×</button></header>
    <p>按 CSV 的 time_s 时间轴叠加实测转速。支持 16 MiB 以内的组 3 文件，至少包含 time_s、CH0、CH1。</p>
    <div><button class="btn" data-import>叠加对比 CSV</button><input hidden type="file" accept=".csv">
      <button class="btn" data-remove>移除对比</button><button class="btn" data-example>恢复示例</button></div>
    <p role="status"></p>
    <canvas width="1040" height="350" aria-label="目标转速与各份记录的实测转速"></canvas>
    <table><thead><tr><th>速度环指标</th><th>当前</th><th>对比</th></tr></thead><tbody></tbody></table>
    <p>误差取完整记录的目标与实测转速之差。阶跃指标取目标转速变化量最大的首个阶跃，观察至下次目标改变。调节时间采用阶跃幅度 ±2% 误差带。</p>
    <div><button class="btn" data-report>导出报告</button><button class="btn" data-snap>对比 PNG</button><button class="btn" data-wave>波形截图</button><button class="btn" data-zoom>放大 T1–T2</button></div>`
  const $=selector=>panel.querySelector(selector)
  const toolbar=document.querySelector('#koReplayBtn')
  const loopLabel=document.createElement('label')
  loopLabel.style.cssText='display:flex;align-items:center;gap:6px;padding:5px 8px'
  const loop=document.createElement('input')
  loop.type='checkbox';loop.id='webReplayLoop'
  loopLabel.append(loop,'循环回放')
  document.querySelector('#koReplay').append(loopLabel)
  const toggle=document.createElement('button')
  toggle.className='btn';toggle.textContent='对比与分析';toggle.id='webCompare'
  toolbar.after(toggle);document.body.append(panel)
  const statusLine=$('[role=status]')
  toggle.onclick=()=>{report();panel.showModal()}
  $('[data-dismiss]').onclick=()=>panel.close()
  $('[data-zoom]').onclick=()=>{
    const [start,end]=[cursor.cursor_t1,cursor.cursor_t2].sort((a,b)=>a-b)
    if(start===end){statusLine.textContent='请先分开两个游标';return}
    seek({start,end});panel.close()
  }
  $('[data-example]').onclick=async()=>{
    try{
      await load(await fetch('../demo.csv').then(r=>r.blob()),'速度环示例 CSV')
      file=null;group.resetZoomFull();panel.close()
    }catch(e){statusLine.textContent=e.message}
  }
  $('[data-import]').onclick=()=>$('input').click()
  $('input').onchange=async event=>{
    const input=event.target,blob=input.files[0];input.value=''
    if(!blob)return
    statusLine.textContent='正在校验…'
    try{
      comparison=await parse(blob)
      comparisonName=blob.name
      group.repaint();report()
    }catch(e){statusLine.textContent=e.message}
  }
  $('[data-remove]').onclick=()=>{comparison=null;comparisonName='';group.repaint();report()}
  function download(blob,name){
    const a=document.createElement('a')
    a.href=URL.createObjectURL(blob);a.download=name;a.click()
    setTimeout(()=>URL.revokeObjectURL(a.href),5000)
  }
  $('[data-snap]').onclick=()=>$('canvas').toBlob(blob=>download(blob,'scope-speed.png'))
  $('[data-wave]').onclick=async()=>{
    panel.close()
    await screenshot?.({payload:{target:'full_window'}})
  }
  $('[data-report]').onclick=()=>{
    const text=['Koitoyuu Scope 3.9.1',statusLine.textContent,...Array.from(panel.querySelectorAll('tr'),tr=>Array.from(tr.cells,c=>c.textContent).join('\t')),$('table + p').textContent]
    download(new Blob([text.join('\n')],{type:'text/plain;charset=utf-8'}),'scope-speed.txt')
  }
  function report(){
    if(!dataset)return
    statusLine.textContent='当前 · '+source+' / '+t.length.toLocaleString()+' 帧'+(comparison?'　  对比 · '+comparisonName:'')
    $('[data-remove]').disabled=!comparison
    const rows=[['采样率 (Hz)',d=>d.hz],['最大误差 (rpm)',d=>d.stats.maxError],['平均绝对误差 (rpm)',d=>d.stats.mae],
      ['均方根误差 (rpm)',d=>d.stats.rmse],['峰值 (rpm)',d=>d.stats.peak],['阶跃起点 (s)',d=>d.stats.step],
      ['目标变化 (rpm)',d=>d.stats.goal-d.stats.from],['超调量 (%)',d=>d.stats.overshoot],['调节时间 (ms)',d=>d.stats.settling]]
    const body=$('tbody')
    body.replaceChildren()
    for(const [label,get] of rows){
      const row=body.insertRow();row.insertCell().textContent=label
      for(const data of [dataset,comparison]){
        const value=data&&get(data)
        row.insertCell().textContent=Number.isFinite(value)?value.toFixed(3):data?.stats.settling===null&&label.startsWith('调节')?'未稳定':'—'
      }
    }
    const canvas=$('canvas'),ctx=canvas.getContext('2d')
    ctx.fillStyle='#101c2d';ctx.fillRect(0,0,1040,350)
    const series=[[dataset,0,'目标','#7cafff'],[dataset,1,'实测','#30dcb1']]
    if(comparison)series.push([comparison,1,'对比','#e7aa43'])
    const lo=Math.min(...series.map(([d])=>d.t[0])),hi=Math.max(...series.map(([d])=>d.t.at(-1)))
    let min=Infinity,max=-Infinity
    for(const [d,i] of series)for(const v of d.columns[i]){min=Math.min(min,v);max=Math.max(max,v)}
    if(max===min){max++;min--}
    ctx.font='20px monospace';ctx.strokeStyle='#34465e'
    for(let k=0;k<=4;k++){
      const y=48+63*k
      ctx.beginPath();ctx.moveTo(115,y);ctx.lineTo(1018,y);ctx.stroke()
      ctx.fillStyle='#ccd9ea';ctx.fillText((max-(max-min)*k/4).toFixed(1),8,y+7,98)
      ctx.fillText((lo+(hi-lo)*k/4).toFixed(3)+'s',100+k*208,336,110)
    }
    ctx.fillText('rpm',8,25)
    series.forEach(([d,i,label,color],j)=>{
      ctx.strokeStyle=ctx.fillStyle=color;ctx.fillText(label,120+j*170,25)
      const s=sample(d,d.columns[i],i,0,d.t.length,920)
      ctx.beginPath();ctx.lineWidth=2
      for(let k=0;k<s.t.length;k++)ctx.lineTo(115+903*(s.t[k]-lo)/(hi-lo),48+252*(max-s.y[k])/(max-min))
      ctx.stroke()
    })
  }
  function overlay(native){
    const original=native()
    if(!comparison||!group?.vp)return original
    const {viewTMin:lo,viewTMax:hi}=group,time=comparison.t
    if(lo>time.at(-1)||hi<time[0])return original
    const series=sample(comparison,comparison.columns[1],1,index(lo,time),Math.min(index(hi,time)+2,time.length),Math.max(150,innerWidth))
    const ref={...series,key:'REF_webReference',sourceKey:'CH1',label:'对比转速',unit:'RPM',color:'#e7aa43',width:1.5,gain:1,legend:true}
    return {...original,traces:[...(original.traces||[]),ref]}
  }
  function update(){
    if(!playing||paused)return
    const now=performance.now()
    let current=origin+(now-start)*speed/1000
    if(loop.checked&&current>=t.at(-1)&&loopOrigin<t.at(-1)){
      origin=current=loopOrigin+(current-loopOrigin)%(t.at(-1)-loopOrigin)
      start=now
    }
    const next=index(current)+1
    if(next!==n){n=next;seq++}
    if(n===t.length)playing=false
  }
  function status(){
    update()
    return {data_seq:seq,is_streaming:playing,paused,source_label:'CSV · '+source,protocol:'CSV',
      interface_type:'file',buffered_frames:n,sample_rate_hz:hz,rx_kbps:0,
      full_t_min:t[0],full_t_max:t[n-1],...cursor}
  }
  function readout(time){
    const i=Math.min(n-1,index(time??t[n-1]))
    return {has_data:true,sample_time:t[i],spike_rejected:0,status_decode_enabled:false,
      state_enabled:false,state_label:'',state_color:'',fault_enabled:false,fault_code:0,active_faults:[],
      isr_enabled:false,isr_label:'',isr_full_scale:0,isr_unit:'',isr_cycles:0,cards:[],
      channel_vals:{...Object.fromEntries(columns.map((col,j)=>['CH'+j,col[i]])),M0:derived[0]?.[i],M1:derived[1][i]},
      channel_peaks:{},channel_mins:{},series_tails:{},live_channel_count:columns.length}
  }
  function viewport(a){
    const info=status(), end=t[n-1]
    const hi=a.tMax??(n===1?t[1]:end), lo=a.tMin??(a.followTailSec?Math.max(t[0],end-a.followTailSec):t[0])
    const first=index(lo), last=Math.min(n,index(hi)+2)
    const width=a.pixelWidth?Math.min(4096,Math.max(64,Math.floor(a.pixelWidth))):n
    const traces=columns.map((col,i)=>{
      const ch=profile.channels[i]
      return {key:'CH'+i,plot_id:ch.plot_id,label:ch.name,color:ch.color,width:ch.width,
        gain:1,...sample(dataset,col,i,first,last,width)}
    })
    derived.forEach((col,j)=>{
      if(!col)return
      const ch=profile.math_channels[j]
      traces.push({key:ch.id,plot_id:ch.plot_id,label:ch.name,color:ch.color,width:ch.width,
        gain:1,...sample(dataset,col,columns.length+j,first,last,width)})
    })
    return {...info,...readout(),view_t_min:lo,view_t_max:hi,traces,xy_x:[],xy_y:[],
      math_errors:{},bookmark_count:0,console_count:0}
  }
  function pick(){
    return new Promise(resolve=>{
      const input=document.createElement('input')
      input.type='file';input.accept='.csv'
      input.oncancel=()=>resolve(null)
      // The desktop application clears charts immediately after choosing a
      // path. Reject invalid files before handing it a selection.
      input.onchange=async()=>{
        const blob=input.files[0]
        if(!blob)return resolve(null)
        const version=++revision
        try{
          const parsed=await parse(blob)
          if(version!==revision)return resolve(null)
          validated={blob,parsed};file=blob
          resolve('local.csv')
        }catch(error){
          const warning=document.createElement('div')
          warning.role='alert';warning.textContent=error.message
          warning.style.cssText='position:fixed;top:52px;left:5%;right:5%;z-index:50000;background:#382613;color:#ffdba7;padding:10px;text-align:center;pointer-events:none'
          document.body.append(warning);setTimeout(()=>warning.remove(),5500)
          resolve(null)
        }
      }
      input.click()
    })
  }
  function save(a){
    const rows=['time_s,'+columns.map((_,i)=>'CH'+i).join(',')]
    for(let i=0;i<n;i++)if(t[i]>=Math.min(a.t1,a.t2)&&t[i]<=Math.max(a.t1,a.t2))
      rows.push([t[i],...columns.map(col=>col[i])].join(','))
    const link=document.createElement('a')
    link.href=URL.createObjectURL(new Blob([rows.join('\n')],{type:'text/csv'}))
    link.download='scope-selection.csv';link.click()
    setTimeout(()=>URL.revokeObjectURL(link.href),2000)
    return {samples:rows.length-1}
  }
  async function invoke(cmd,a={}){
    const args=a.args||{}
    switch(cmd){
      case 'submit_screenshot_data':{
        const aTag=document.createElement('a')
        aTag.href=a.dataUrl;aTag.download='koitoyuu-scope.png';aTag.click()
        return
      }
      case 'get_bootstrap':
        if(!n)await bootstrap()
        return {profile,ports:[],mcp_online:false,mcp_tools:[],ai_prompt:'',data_dir:'',mcp_exe_path:'',mcp_http_url:''}
      case 'check_data_seq':return status()
      case 'get_viewport':return viewport(a)
      case 'get_readout_at':return readout(a.inspectTime)
      case 'set_cursors_cmd':
        cursor={cursor_enabled:a.enabled??cursor.cursor_enabled,cursor_t1:a.t1??cursor.cursor_t1,cursor_t2:a.t2??cursor.cursor_t2}
        if(cursor.cursor_enabled)replay=false
        notify()
        return cursor
      case 'save_profile':return profile
      case 'get_bookmarks_and_console':return {bookmarks:[],console:[]}
      case 'get_analysis_run_cmd':
        return {slice_id:a.sliceId,name:source,hz,raw_count:n,t:t.slice(0,n),
          channels:columns.map((col,i)=>({...profile.channels[i],key:'CH'+i,data:col.slice(0,n)}))}
      case 'record_action':
        if(args.action==='journal_list')return {items:[],unreadable:0}
        break
      case 'get_analysis_overview_cmd':return {slices:[],live_buffer:{available:true,frames:n,sample_rate_hz:hz,source_label:source,data_seq:seq}}
      case 'pick_file_dialog':return a.filterType!=='csv'?null:a.mode==='save'?'selection.csv':pick()
      case 'export_cursor_csv_cmd':return save(a)
      case 'serial_action':
        if(args.action==='list_ports')return {ports:[]}
        if(args.action==='set_replay_speed'){
          update();origin=t[n-1];start=performance.now();speed=args.replay_speed
          return status()
        }
        if(['pause','resume'].includes(args.action)){
          update();paused=args.action==='pause';origin=t[n-1];start=performance.now();seq++
          return status()
        }
        if(['load_csv','replay_csv','restart_replay'].includes(args.action)){
          if(args.action!=='restart_replay'&&file){
            if(file.size>16*1024*1024)throw Error('网页预览支持 16 MiB 以内的 CSV')
            try{await load(file,'本地 CSV')}catch(e){seq++;group.repaint();throw e}
          }
          if(args.action!=='load_csv'){
            speed=Math.max(.01,Number(args.replay_speed)||1)
            if(args.action==='restart_replay'&&restartCursors)cursor=restartCursors
            restartCursors=null
            origin=cursor.cursor_enabled&&['t1','t2'].includes(args.start_mode)
              ?cursor['cursor_'+args.start_mode]:t[0]
            loopOrigin=origin
            n=index(origin)+1;replay=true
            start=performance.now();playing=true;paused=false;seq++
          }
          notify()
          return {frames_loaded:t.length,duration_s:t.at(-1)-t[0]}
        }
    }
    console.debug('Desktop only',cmd,args.action||'')
    throw Error('此操作请使用 Koitoyuu Scope 桌面版')
  }
  window.__TAURI__={core:{invoke},event:{listen:async(event,callback)=>{
    if(event==='request-screenshot')screenshot=callback
    return ()=>{if(screenshot===callback)screenshot=null}
  }}}
})()
