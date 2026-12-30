import {CanvasTexture,SRGBColorSpace} from 'three'
import type {RecordInfo} from './library'
import {sealFor} from './insignia'
import {transfer,labMark} from './opticalInk'

type Context = CanvasRenderingContext2D
type Brush = string | CanvasGradient
const tau = 2*Math.PI
const motifs = {
 orbit:   ['EQUILIBRIUM','#0e4a8c','#76e2ff'],
 pcb:     ['DIFFERENTIAL','#a12113','#ff9767'],
 reticle: ['TRACKING','#1648a3','#76cdff'],
 hex:     ['ROBOTICS','#9f540d','#ffda84'],
 signal:  ['FREQUENCY','#007768','#74ffc8'],
 foc:     ['FLUX','#5733a5','#ce9dff'],
 seal:    ['KOITOYUU','#876047','#ffe5b8']
}
function canvas(w:number,h:number){
 const c=document.createElement('canvas');c.width=w;c.height=h
 return c.getContext('2d')!
}
function map(ctx:Context){
 const t=new CanvasTexture(ctx.canvas);t.colorSpace=SRGBColorSpace;t.anisotropy=4;return t
}
function stops(g:CanvasGradient,...colors:string[]){
 colors.forEach((color,i)=>g.addColorStop(i/(colors.length-1),color))
 return g
}
function seed(key:string){
 let n=1
 for(const ch of key)n=Math.imul(n,31)+ch.charCodeAt(0)
 return ()=>((n=Math.imul(n,1664525)+1013904223|0)>>>0)/4294967296
}
export function spine(r:RecordInfo,mark=true){
 const c=canvas(96,1152)
 c.translate(48,0);c.rotate(Math.PI/2)
 c.fillStyle=r.color;c.fillRect(0,-48,1152,96)
 c.fillStyle=stops(c.createLinearGradient(0,-48,0,48),'#0004','#fff1','#fff0','#0002','#0006')
 c.fillRect(0,-48,1152,96)
 // The folded edge catches a thin stripe of light along the printed stock.
 c.fillStyle='#ffffff44';c.fillRect(0,-46,1152,2);c.fillRect(0,43,1152,1)
 c.fillStyle='#0004';c.fillRect(0,-43,1152,1);c.fillRect(0,44,1152,2)
 c.textBaseline='middle';c.fillStyle='#fffaf1'
 c.font='italic 900 73px "Segoe UI","Microsoft YaHei",sans-serif'
 c.shadowColor='#0009';c.shadowOffsetY=2;c.shadowBlur=3
 c.fillText(r.label,111,0,752)
 c.shadowBlur=c.shadowOffsetY=0
 c.fillStyle='#fffaf174';c.fillRect(95,-30,2,60)
 c.fillStyle='#fffaf1'
 c.font='bold 31px Consolas,monospace';c.textAlign='right';c.fillText(r.code,1126,1,231)
 const stop=1126-Math.min(231,c.measureText(r.code).width)-18
 c.fillStyle='#0006';c.fillRect(stop,-24,3,48)
 c.fillStyle='#fffaf1a8';c.fillRect(stop+3,-24,2,48)
 c.fillStyle='#fffaf175';c.fillRect(stop+20,-31,1126-stop-20,2)
 c.fillRect(stop+20,30,1126-stop-20,2)
 const label=map(c)
 if(mark)transfer(label,sealFor(r.slug),48,53,77,70,.98)
 return label
}

// A shared density map keeps wispy highlights visible beneath the
// translucent lid. Generate it once, at low resolution, on first use.
let dust:HTMLCanvasElement|undefined
function cloud(){
 if(dust)return dust
 const s=384,c=canvas(s,s),image=c.createImageData(s,s),random=seed('dust')
 const grid=Float32Array.from({length:256*256},random)
 function noise(x:number,y:number){
  const i=Math.floor(x),j=Math.floor(y)
  let u=x-i,v=y-j
  u*=u*(3-2*u);v*=v*(3-2*v)
  const a=i&255,b=(i+1)&255,p=(j&255)<<8,q=((j+1)&255)<<8
  return (grid[p+a]*(1-u)+grid[p+b]*u)*(1-v)+(grid[q+a]*(1-u)+grid[q+b]*u)*v
 }
 for(let y=0,i=0;y<s;y++)for(let x=0;x<s;x++){
  const u=x*512/(s*86),v=y*512/(s*61)
  const a=u+1.6*noise(u,v)+.3*noise(u*4,v*4)
  const b=v+2.4*noise(u+30,v)+.4*noise(u*4,v*4+14)
  let value=0
  for(let k=1;k<=32;k*=2)value+=noise(a*k,b*k)/Math.sqrt(k)
  image.data[i++]=255;image.data[i++]=255;image.data[i++]=255
  image.data[i++]=255*Math.max(0,value-.78)**2
 }
 c.putImageData(image,0,0)
 return dust=c.canvas
}

export function disc(r:RecordInfo,size=1024){
 const c=canvas(size,size),random=seed(r.code)
 c.scale(size/1024,size/1024)
 const [title,base,light]=Object.hasOwn(motifs,r.motif)?motifs[r.motif as keyof typeof motifs]:motifs.seal
 c.translate(512,512)
 function path(fill:Brush|null,stroke?:Brush,width=1){
  if(fill){c.fillStyle=fill;c.fill()}
  if(stroke){c.lineWidth=width;c.strokeStyle=stroke;c.stroke()}
 }
 function circle(x:number,y:number,radius:number,fill:Brush|null,stroke?:Brush,width=1){
  c.beginPath();c.arc(x,y,radius,0,tau);path(fill,stroke,width)
 }
 function line(stroke:Brush,width:number,...points:number[]){
  c.beginPath();c.moveTo(points[0],points[1])
  for(let i=2;i<points.length;i+=2)c.lineTo(points[i],points[i+1])
  path(null,stroke,width)
 }
 function ring(a:number,b:number,angle:number,stroke:Brush,width=1){
  c.beginPath();c.ellipse(0,0,a,b,angle,0,tau);path(null,stroke,width)
 }
 function glow(x:number,y:number,radius:number,color=light){
  circle(x,y,radius,stops(c.createRadialGradient(x,y,0,x,y,radius),color+'fb',color+'66',color+'16',color+'00'))
 }
 function flare(x:number,y:number,size:number,color=light){
  c.save();c.translate(x,y);c.globalCompositeOperation='lighter'
  glow(0,0,size,color)
  c.scale(1.65,.048);glow(0,0,size,color)
  c.restore();circle(x,y,size*.065,'#fff')
 }
 function mist(x:number,y:number,width:number,height:number,angle:number,opacity:number){
  c.save();c.translate(x,y);c.rotate(angle);c.globalAlpha=opacity
  c.globalCompositeOperation='lighter';c.drawImage(cloud(),-width/2,-height/2,width,height)
  c.restore()
 }
 c.fillStyle=stops(c.createRadialGradient(-120,-170,25,0,0,576),base,r.color,'#030917')
 c.fillRect(-512,-512,1024,1024)
 mist(0,0,1510,1510,random()*tau,.16)
 function stars(){
  for(let i=0;i<1450;i++){
   const x=random()*1024-512,y=random()*1024-512,size=.45+random()**5*2.8
   c.fillStyle=i%4?'#fff9':light;c.fillRect(x,y,size,size)
   if(i%100===0)flare(x,y,5+19*random())
  }
 }

 c.save()
 if(r.motif==='orbit'){
  // Two banks of ionized mist sit behind the dark limb. Fade the
  // most distant tracks into the terminator before drawing the foreground.
  c.fillStyle='#000526e6';c.fillRect(-512,-512,1024,1024)
  c.save();c.translate(-66,-149);c.rotate(-.53);c.scale(1,.32)
  glow(0,0,740,'#0035fd');glow(-40,0,415,'#008fff')
  c.restore()
  mist(0,0,1600,1460,-.53,.18)
  mist(-40,-80,1650,1260,-.51,.24)
  circle(0,0,512,stops(c.createRadialGradient(-45,-69,105,0,0,512),'#00004400','#00075a40','#000631f5'))
  stars()
  c.rotate(-.52)
  ring(462,150,.12,'#fff6',1.6)
  ring(429,179,-.06,'#ffc879bd',2.6)
  ring(402,289,.6,'#ffffff63')
  const planet=c.createRadialGradient(0,42,0,0,42,300)
  for(const [i,color] of ['#010615','#020819','#07224a','#0b5992','#5acefe','#f3ffff','#65deff66','#1385ff00'].entries()){
   planet.addColorStop([0,.53,.71,.782,.811,.818,.826,1][i],color)
  }
  circle(0,42,300,planet)
  c.save()
  c.beginPath();c.arc(0,42,243,0,tau);c.clip()
  glow(-60,-168,241,'#00afff')
  mist(0,0,760,840,.52,.78)
  mist(-12,0,745,840,-.41,.41)
  circle(0,42,244,stops(c.createLinearGradient(0,-205,0,190),'#00154100','#00176c88','#00082dfa'))
  c.restore()
  c.beginPath();c.ellipse(0,0,429,179,-.06,0,Math.PI);path(null,'#ffdc9c',3)
  c.beginPath();c.ellipse(0,0,462,150,.12,0,Math.PI);path(null,'#fff9',1.6)
  ring(460,66,-.045,'#ffde9dbd',1.8)
  flare(-123,-171,162)
  flare(-123,-171,65,'#fff3d4')
  flare(295,112,68,'#ffac4a')
  circle(295,112,24,stops(c.createRadialGradient(286,98,1,295,113,25),'#fffde2','#ffbf69','#cb4827','#381c27'),'#ffde9b',2)
  flare(-314,62,32,'#ffba68')
 }else if(r.motif==='pcb'){
  c.rotate(-.46)
  for(let k=0;k<4;k++){
   c.rotate(tau/4)
   for(let i=-11;i<=11;i++){
    const y=i*13,start=181+random()*68,end=300+random()*184,bend=i*(5+random()*8)
    const color=i%3?light+'99':'#ffe4b6'
    line(color,2+random()*3,146,y,start,y,start+Math.abs(bend),y+bend,end,y+bend)
    circle(end,y+bend,6,'#35120b',color,3)
    if(random()<.23)flare(end,y+bend,36,'#ff6424')
    c.fillStyle='#ffcea5';c.fillRect(146,y-4,27,8)
   }
  }
  c.fillStyle=stops(c.createLinearGradient(-155,-155,155,156),'#ffa570','#4c1c21','#200f19','#84271a')
  c.fillRect(-155,-155,310,310);c.strokeStyle=light;c.lineWidth=4;c.strokeRect(-155,-155,310,310)
  c.strokeRect(-126,-126,252,252);flare(-154,-154,128,'#ff8852')
 }else if(r.motif==='reticle'){
  c.rotate(-.24)
  for(let k=0;k<9;k++){
   c.rotate(tau/9)
   c.beginPath();c.arc(0,0,337,-.7,0);c.lineTo(111,118);c.arc(0,0,162,.815,.115,true);c.closePath()
   path(stops(c.createLinearGradient(322,-202,236,81),'#7cc8ff','#1b60b4','#0c254d','#000f29'),light+'af',2)
  }
  circle(0,0,155,'#000f25',light,3)
  for(let i=0;i<120;i++){
   c.rotate(tau/120)
   line(i%10?'#9bd9ff99':'#fff',i%10?2:5,350,0,i%10?363:388,0)
  }
  for(let i=0;i<4;i++){
   c.rotate(tau/4);line('#fff',8,143,230,230,230,230,143);line('#fff',3,95,0,204,0)
  }
  flare(-217,-146,113);flare(192,51,89)
 }else if(r.motif==='hex'){
  c.rotate(.14)
  for(let j=-4;j<=4;j++)for(let i=-5;i<=5;i++){
   const x=i*86,y=(j+(i&1)*.5)*99
   if(Math.hypot(x,y)>460)continue
   const h=27+random()*27
   c.beginPath()
   for(let n=0;n<6;n++)c.lineTo(x+h*Math.cos(tau*n/6),y+h*Math.sin(tau*n/6))
   c.closePath()
   const color=random()>.6?'#ffbb45':'#6b3312'
   path(stops(c.createLinearGradient(x-h,y-h,x+h,y+h),light,color,'#351209'),light,1.5)
   line('#ffe9adad',2,x-h*.5,y-h*.866,x,y,x+h,y)
   line('#fff6',1.8,x,y,x-h*.5,y+h*.866)
  }
  flare(-104,-151,140);flare(215,-55,72)
 }else if(r.motif==='signal'){
  stars();c.rotate(-.34)
  for(const sign of [-1,1]){
   c.save();c.translate(142*sign,0)
   for(let k=0;k<6;k++)ring(183+k*21,183+k*21,0,light+'54',2)
   c.restore()
   for(let k=0;k<54;k++){
    c.beginPath()
    for(let x=-530;x<=530;x+=4){
     const envelope=Math.exp(-x*x/101000)
     c.lineTo(x,sign*envelope*(223-k*2.6)*Math.sin(x/97+k*.026))
    }
    path(null,k%16?light+'4a':'#e1fff3',k%16?1.6:3.2)
   }
   flare(sign*128,-180,80)
  }
 }else if(r.motif==='foc'){
  for(let k=0;k<24;k++){
   c.rotate(tau/24)
   const color=k%3===0?'#ff9580':light
   const ink=stops(c.createLinearGradient(154,0,362,0),'#241a43',color,'#fbddff',color,'#3d1858')
   for(let i=0;i<8;i++){
    const x=163+i*24,w=x*.092
    line(ink,17,x,-w,x,w)
   }
   circle(374,0,5,color)
  }
  c.rotate(-.62)
  for(let j=0;j<6;j++){
   c.rotate(tau/6);line('#f5b9ff',3,392,0,196,339.48)
  }
  line('#fff',9,82,0,328,0,284,-22);line('#fff',9,328,0,284,22)
  flare(328,0,110)
 }else{
  stars();c.rotate(.47)
  circle(0,0,308,stops(c.createRadialGradient(-96,-202,12,0,0,308),'#fde5aa','#9a7257','#483335','#251d28','#302029'),light,4)
  for(let k=1;k<=8;k++){
   ring(k*34,308,0,'#ffebc6a1',2)
   for(const sign of [-1,1]){
    const y=sign*k*34,w=Math.sqrt(308**2-y**2)
    line('#ffebc680',2,-w,y,w,y)
   }
  }
  ring(413,127,-.8,'#ffeac2',4);ring(406,110,-.8,'#ffd7a4',2)
  flare(-179,-250,135);flare(287,-98,70)
 }
 c.restore()
 // Keep the type quiet and legible through both the paper and glass covers.
 c.fillStyle=stops(c.createLinearGradient(0,156,0,436),'#04081500','#040815b5','#040815f5','#040815b5')
 c.fillRect(-512,156,1024,356)
 circle(0,0,512,stops(c.createRadialGradient(0,0,351,0,0,512),'#03081400','#03081426','#030814e6'))
 // Printed registration marks stay inside the shader's diffractive edge.
 // Leave the lower title clear even when the album is viewed at an angle.
 c.save()
 c.beginPath();c.rect(-512,-512,1024,778);c.rect(-512,416,1024,96);c.clip()
 ring(470,470,0,'#020811a6',32)
 ring(453,453,0,'#ffffff4a',1.8);ring(486,486,0,'#fff5',1.6)
 const stamp=Array.from('KOITOYUU  /  '+r.code)
 const step=Math.min(.034,.95/stamp.length),gap=(stamp.length/2+1)*step
 c.font='bold 22px Consolas,monospace';c.textAlign='center';c.textBaseline='middle'
 c.fillStyle='#fffef7d9'
 c.save();c.rotate(-step*(stamp.length-1)/2)
 for(const ch of stamp){c.fillText(ch,0,-469,step*448);c.rotate(step)}
 c.restore()
 for(let i=0;i<180;i++){
  const angle=(i-90)*tau/180
  if(Math.abs(angle)<gap)continue
  c.save();c.rotate(angle)
  if(i%45===0){
   c.beginPath();c.moveTo(-9,-479);c.lineTo(9,-479);c.lineTo(0,-460)
   path(light)
  }else{
   line(i%5?'#ffffff68':light+'bf',i%5?1.5:3.5,0,-479,0,i%5?-471:-462)
  }
  c.restore()
 }
 c.restore()
 // A shallow annular press surrounds the clear hub. The fine return edge
 // and three recessed seats stay visible when the lid softens the print.
 const bevel=stops(c.createLinearGradient(-74,-74,74,74),'#fff8','#0a121d8a',light+'8a','#070c1959','#fff9')
 ring(92,92,0,'#0308149e',29)
 ring(81,81,0,bevel,3.5);ring(105,105,0,bevel,4)
 ring(110,110,0,'#0005',2);ring(114,114,0,'#fff7',1.5)
 c.save()
 for(let i=0;i<3;i++){
  c.beginPath();c.arc(0,0,93,-1.38,.33);path(null,'#ffffff52',2.4)
  if(i)circle(0,-93,4.5,'#030814',light+'c0',2.5)
  c.rotate(tau/3)
 }
 c.restore()
 c.fillStyle='#fffef7';c.textAlign='center'
 function tracked(text:string,y:number,width:number){
  const step=width/text.length
  Array.from(text).forEach((letter,i)=>c.fillText(letter,(i+.5)*step-width/2,y,step*.87))
 }
 c.font='400 78px "Segoe UI",sans-serif'
 tracked(title,343,Math.min(668,title.length*96))
 c.font='bold 25px Consolas,monospace';tracked(r.code+'  /  '+r.date,396,482)
 const face=map(c)
 if(size>=512)transfer(face,labMark,size/2,size*419/1024,size*33/1024,size*19/1024,.96)
 return face
}
