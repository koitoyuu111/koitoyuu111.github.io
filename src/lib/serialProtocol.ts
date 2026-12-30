// 4310 App 3.9.1: 12 little-endian float32s and +Inf. USB status
// replies can appear between binary frames, split across any read boundary.
export const channels=12
const payload=channels*4, frame=payload+4
const marker=[10,64,52,51,49,48,44] // LF @4310,
export class JustFloat {
  private rest=new Uint8Array(0)
  private values=new Float32Array(channels)
  skipped=0
  constructor(private sample:(values:Float32Array)=>void, private status:(fields:number[])=>void){}
  push(chunk:Uint8Array){
    const data=new Uint8Array(this.rest.length+chunk.length)
    data.set(this.rest);data.set(chunk,this.rest.length)
    const view=new DataView(data.buffer)
    let start=0
    for(let i=0;i<data.length;i++){
      if(data[i]===10 && i+marker.length<=data.length && marker.every((b,k)=>data[i+k]===b)){
        let end=i+marker.length
        while(end<data.length&&end-i<152&&(data[end]===44||(data[end]>=48&&data[end]<=57)))end++
        if(end===data.length&&end-i<152){
          this.skipped+=i-start
          this.rest=data.slice(i);return
        }
        if(data[end]===10){
          const line=new TextDecoder().decode(data.subarray(i+marker.length,end))
          if(/^\d{1,10}(,\d{1,10}){12}$/.test(line)){
            this.skipped+=i-start
            this.status(line.split(',').map(Number))
            start=end+1;i=end;continue
          }
        }
      }
      if(data[i]!==127||i+1-start<frame||view.getUint32(i-3,true)!==0x7f800000)continue
      const pos=i-frame+1
      let ok=true
      for(let k=0;k<channels;k++){
        const v=view.getFloat32(pos+4*k,true)
        if(!Number.isFinite(v)){ok=false;break}
        this.values[k]=v
      }
      if(!ok)continue
      this.skipped+=pos-start;start=i+1
      this.sample(this.values)
    }
    const keep=Math.max(start,data.length-frame+1)
    this.skipped+=keep-start
    this.rest=data.slice(keep)
  }
}

// CMD_HW_QUERY is the only command allowed by the 4310 view.
export function statusQuery(token:number){
  if(!Number.isInteger(token)||token<1||token>999999)throw Error('查询编号无效')
  const bytes=new Uint8Array([255,254,111,0,0,0,0])
  new DataView(bytes.buffer).setFloat32(3,token,true)
  return bytes
}

export function terminalBytes(value:string,hex:boolean,end:string){
  if(!value)throw Error('请输入发送内容')
  if(!hex)return new TextEncoder().encode(value+({lf:'\n',cr:'\r',crlf:'\r\n'}[end]||''))
  const cleaned=value.replace(/\s/g,'')
  if(!/^(?:[a-f\d]{2})+$/i.test(cleaned))throw Error('HEX 需要完整的字节，例如 41 42 0D 0A')
  return Uint8Array.from(cleaned.match(/../g)!,s=>parseInt(s,16))
}

export class Samples {
  readonly capacity=50000
  readonly data=new Float32Array(this.capacity*channels)
  total=0
  triggerIndex?:number
  triggerRule?:{index:number,level:number,rising:boolean}
  get size(){return Math.min(this.total,this.capacity)}
  append(values:Float32Array){this.data.set(values,(this.total++%this.capacity)*channels)}
  at(index:number,ch:number){return this.data[((this.total-this.size+index)%this.capacity)*channels+ch]}
  // Copy a contiguous time window, including when the ring wrapped.
  snapshot(count=this.size){
    const capture=new Samples()
    capture.total=Math.min(this.size,count)
    const start=(this.total-capture.total)%this.capacity
    const head=Math.min(capture.total,this.capacity-start)
    capture.data.set(this.data.subarray(start*channels,(start+head)*channels))
    if(head<capture.total)capture.data.set(this.data.subarray(0,(capture.total-head)*channels),head*channels)
    return capture
  }
  csv(rate:number){
    const lines=['time_s,'+Array.from({length:channels},(_,i)=>'CH'+i).join(',')]
    for(let i=0;i<this.size;i++){
      const offset=((this.total-this.size+i)%this.capacity)*channels
      lines.push((i/rate).toFixed(6)+','+this.data.subarray(offset,offset+channels).join(','))
    }
    return lines.join('\n')
  }
}
