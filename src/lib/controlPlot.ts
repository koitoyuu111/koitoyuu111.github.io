import { rad, type Vec } from './controlCycle'

const colors=['#92dbff','#ffc77b','#c79bff'],ink='#c9dbef',grid='#314860'
const pi=Math.PI
function prepare(canvas:HTMLCanvasElement){
 const c=canvas.getContext('2d')!, w=canvas.clientWidth,h=canvas.clientHeight
 const scale=Math.min(devicePixelRatio,2)
 if(canvas.width!==Math.round(w*scale))canvas.width=Math.round(w*scale)
 if(canvas.height!==Math.round(h*scale))canvas.height=Math.round(h*scale)
 c.setTransform(scale,0,0,scale,0,0)
 c.clearRect(0,0,w,h)
 c.font=(w<220?'10':'11')+'px monospace'
 c.textAlign='center'
 c.textBaseline='middle'
 function segment(x:number,y:number,u:number,v:number,color:string,width=1){
   c.beginPath();c.moveTo(x,y);c.lineTo(u,v)
   c.lineWidth=width;c.strokeStyle=color;c.stroke()
 }
 return {c,w,h,segment}
}

export function dial(canvas:HTMLCanvasElement,deg:number,v:Vec,max:number,sector:number){
 const {c,w,h,segment}=prepare(canvas)
 const r=Math.min(w,h-22)*.39
 if(r<8)return
 c.translate(w/2,(h-22)/2)
 c.lineWidth=1;c.strokeStyle='#42617e'
 for(const f of [.5,1]){
   c.beginPath();c.arc(0,0,f*r,0,pi*2);c.stroke()
 }
 for(let k=0;k<6;k++){
   const a=k*pi/3,b=a+pi/3
   if(sector===k+1){
     c.beginPath();c.moveTo(0,0);c.arc(0,0,r,-a,-b,true);c.closePath()
     c.fillStyle='rgba(255,190,115,.12)';c.fill()
   }
   segment(0,0,r*Math.cos(a),-r*Math.sin(a),grid)
   segment(r*Math.cos(a),-r*Math.sin(a),r*Math.cos(b),-r*Math.sin(b),'#43607a')
 }
 for(let k=0;k<72;k++){
   const a=k*pi/36,x=r*Math.cos(a),y=r*Math.sin(a),f=k%6?1.025:1.06
   segment(x,y,f*x,f*y,k%6?'#506884':'#97b8d9')
 }
 segment(-r,0,r,0,'#7896b3')
 segment(0,-r,0,r,'#7896b3')
 c.fillStyle=ink
 c.fillText('α',r+10,3);c.fillText('β',0,-r-9)
 c.save()
 c.rotate(-deg*rad)
 c.setLineDash([3,4])
 segment(-r,0,r,0,colors[0]);segment(0,-r,0,r,colors[0])
 const x=v[0]*r/max,y=-v[1]*r/max
 const proj=x*Math.cos(deg*rad)-y*Math.sin(deg*rad)
 segment(proj,0,proj,x*Math.sin(deg*rad)+y*Math.cos(deg*rad),colors[1])
 c.restore()
 c.fillStyle=colors[0]
 const u=Math.cos(deg*rad),t=Math.sin(deg*rad)
 c.fillText('d',r*.78*u+9*t,-r*.78*t+9*u)
 c.fillText('q',-r*.78*t+9*u,-r*.78*u-9*t)
 segment(0,0,x,y,colors[1],2)
 c.fillStyle=colors[1]
 c.beginPath();c.arc(0,0,3,0,2*pi);c.fill()
 if(Math.hypot(x,y)>8){
   c.translate(x,y);c.rotate(Math.atan2(y,x))
   c.beginPath();c.moveTo(0,0);c.lineTo(-9,-4);c.lineTo(-9,4);c.fill()
 }
}

export interface Trace{labels:string[];values:number[][];lo:number;hi:number}
export function angleAt(canvas:HTMLCanvasElement,x:number){
 return Math.min(359,Math.max(0,Math.round(360*(x-canvas.getBoundingClientRect().left-34)/(canvas.clientWidth-46))))
}
export function scope(canvas:HTMLCanvasElement,angle:number,traces:Trace[]){
 const {c,w,h,segment}=prepare(canvas)
 const x=(i:number)=>34+(w-46)*i/360,bh=(h-18)/2
 for(const [row,{labels,values,lo,hi}] of traces.entries()){
   const y=(a:number)=>bh*row+25+(hi-a)/(hi-lo)*(bh-31)
   let offset=9
   c.textAlign='left'
   labels.forEach((s,i)=>{
     c.fillStyle=colors[i];c.fillText(s,offset,bh*row+12)
     offset+=c.measureText(s).width+10
   })
   c.textAlign='right';c.fillStyle=ink
   for(const a of [hi,(lo+hi)/2,lo]){
     segment(x(0),y(a),x(360),y(a),grid)
     c.fillText(String(Number(a.toFixed(2))),29,y(a))
   }
   for(let i=0;i<=360;i+=60){
     segment(x(i),y(lo),x(i),y(hi),grid)
     if(row===1 && (w>265 || i%120===0)){
       c.textAlign=i===360?'right':'center'
       c.fillText(i+'°',x(i),h-10)
     }
   }
   values.forEach((line,i)=>{
     c.beginPath();c.strokeStyle=colors[i];c.lineWidth=1.55
     line.forEach((a,k)=>c.lineTo(x(k),y(a)));c.stroke()
   })
   segment(x(angle),y(lo),x(angle),y(hi),colors[1])
   values.forEach((line,i)=>{
     c.fillStyle=colors[i];c.beginPath();c.arc(x(angle),y(line[angle]),2.7,0,2*pi);c.fill()
   })
 }
}
