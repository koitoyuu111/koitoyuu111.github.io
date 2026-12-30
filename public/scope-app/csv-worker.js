// Decode into a complete dataset before the web host replaces anything.
self.onmessage=async({data:file})=>{
  try {
    if(file.size>16*1024*1024) throw Error('网页预览支持 16 MiB 以内的 CSV')
    const lines=(await file.text()).trim().split(/\r?\n/)
    const header=lines.shift().trim().split(',').map(v=>v.trim())
    const count=lines.length
    if(header[0]!=='time_s'||header.length<3||header.length>13||
      header.slice(1).some((key,i)=>key!=='CH'+i)||count<2||count>150000)
      throw Error('速度环需 time_s、CH0 目标转速、CH1 实测转速，后续可顺序添加至 CH11（2 至 150000 帧）')
    const [t,...columns]=header.map(()=>new Float64Array(count))
    const angles=new Float64Array(count)
    const error=new Float64Array(count)
    const modulation=columns[8]?new Float64Array(count):null
    const [target,rpm]=columns
    let peak=-Infinity,min=Infinity,maxError=0,sumSq=0,sumAbs=0,step=0,change=0
    for(let i=0;i<count;i++){
      const row=lines[i].split(',')
      const invalid=()=>Error('第 '+(i+2)+' 行数据或时间顺序无效')
      if(row.length!==header.length)throw invalid()
      for(let j=0;j<row.length;j++){
        if(!row[j].trim()||!Number.isFinite(+row[j]))throw invalid()
        if(j)columns[j-1][i]=+row[j]
        else t[i]=+row[j]
      }
      if(i){
        const dt=t[i]-t[i-1]
        if(!(dt>0))throw invalid()
        angles[i]=angles[i-1]+(rpm[i]+rpm[i-1])*Math.PI*dt/60
        const d=Math.abs(target[i]-target[i-1])
        if(d>change){change=d;step=i}
      }
      if(modulation)modulation[i]=columns[8][i]/13.8564
      error[i]=target[i]-rpm[i]
      if(!Number.isFinite(angles[i])||!Number.isFinite(error[i]**2))throw invalid()
      peak=Math.max(peak,rpm[i]);min=Math.min(min,rpm[i])
      maxError=Math.max(maxError,Math.abs(error[i]))
      sumSq+=error[i]**2;sumAbs+=Math.abs(error[i])
    }
    const hz=(count-1)/(t[count-1]-t[0])
    if(!Number.isFinite(hz)||hz<=0)throw Error('采样间隔无效')
    const stats={peak,min,maxError,rmse:Math.sqrt(sumSq/count),mae:sumAbs/count}
    // First largest setpoint change, through the next change or the end.
    if(step){
      const goal=target[step],direction=Math.sign(goal-target[step-1])
      let j=step,overshoot=0,lastOutside=step-1
      while(j<count&&target[j]===goal){
        overshoot=Math.max(overshoot,(rpm[j]-goal)*direction)
        if(Math.abs(error[j])>.02*change)lastOutside=j
        j++
      }
      if(j-step>=3)Object.assign(stats,{step:t[step],goal,from:target[step-1],overshoot:overshoot*100/change,
        settling:lastOutside<j-1?1000*(t[lastOutside+1]-t[step]):null})
    }
    // Min/max index levels preserve narrow spikes and their order.
    const derived=[modulation,error]
    const transfers=[t,angles,error,...columns]
    if(modulation)transfers.push(modulation)
    const levels=columns.concat(derived).map(y=>{
      if(!y)return null
      return [32,512,8192].map(span=>{
        const pairs=new Uint32Array(Math.ceil(count/span)*2)
        for(let offset=0,p=0;offset<count;offset+=span){
          let low=offset,high=offset
          for(let i=offset+1;i<Math.min(count,offset+span);i++){
            if(y[i]<y[low])low=i
            if(y[i]>y[high])high=i
          }
          pairs[p++]=low;pairs[p++]=high
        }
        transfers.push(pairs)
        return {span,pairs}
      })
    })
    postMessage({t,columns,angles,derived,hz,stats,levels},transfers.map(a=>a.buffer))
  } catch(e){postMessage({error:e.message})}
}
