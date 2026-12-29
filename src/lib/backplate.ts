import type {RecordInfo} from './library'

// Diagram in the left field of the plate. These are visual indexes, not
// wiring plans. The title block is sourced from the same record as the disc.
export function blueprint(g:CanvasRenderingContext2D,r:RecordInfo){
 const circle=(x:number,y:number,radius:number,aspect=1)=>{
   g.beginPath();g.ellipse(x,y,radius,radius*aspect,0,0,Math.PI*2);g.stroke()
 }
 const path=(...points:number[][])=>{
   g.beginPath()
   points.forEach(([x,y],i)=>i?g.lineTo(x,y):g.moveTo(x,y))
   g.stroke()
 }
 const radial=(n:number,draw:(i:number)=>void)=>{
   g.save()
   for(let i=0;i<n;i++){draw(i);g.rotate(Math.PI*2/n)}
   g.restore()
 }
 g.save()
 g.translate(552,537)
 g.lineWidth=2.8;g.strokeStyle='rgba(0,0,0,.79)'
 g.save()
 g.setLineDash([14,8,2,8])
 path([-420,0],[420,0]);path([0,-272],[0,272])
 circle(0,0,231)
 g.restore()
 for(const x of [-417,417])for(const y of [-253,253]){
   path([x*.94,y],[x,y],[x,y*.91])
 }
 let title='OPTICAL ARCHIVE'
 switch(r.motif){
   case 'foc':
     title='FIELD ORIENTATION'
     for(const radius of [41,79,143,169,216])circle(0,0,radius)
     radial(12,()=>g.strokeRect(143,-22,63,44))
     radial(3,i=>{
       path([0,0],[268,0],[248,-8],[248,8],[268,0])
       g.fillText('UVW'[i],278,7)
     })
     for(const x of [-370,-322,-274]){
       for(const y of [-91,58])g.strokeRect(x,y,24,34)
       path([x+12,-143],[x+12,146])
     }
     path([-382,-143],[-238,-143]);path([-382,146],[-238,146])
     break
   case 'orbit':
     title='BALL BALANCING PLATFORM'
     for(const rad of [207,187,38])circle(0,0,rad,.49)
     path([-207,0],[-207,22],[-135,163],[135,163],[207,22],[207,0])
     for(const side of [-1,1]){
       circle(166*side,127,62,.94)
       circle(166*side,127,37)
       path([side*241,-75],[side*290,-75],[side*290,135],[side*241,135])
     }
     circle(53,-83,80);circle(53,-83,80,.31)
     path([-53,-225],[20,-225],[53,-170]);g.fillText('XY',-90,-218)
     break
   case 'reticle':
     title='PAN / TILT TRACKING'
     for(const radius of [57,132,201])circle(0,0,radius)
     radial(60,i=>path([i%5?187:168,0],[201,0]))
     g.strokeRect(43,-147,84,84);circle(85,-105,8)
     path([0,0],[85,-105],[279,-105]);g.fillText('TARGET',293,-98)
     break
   case 'pcb':
     title='DIFFERENTIAL DRIVE'
     g.strokeRect(-186,-185,372,370)
     g.strokeRect(-108,-118,216,237)
     g.strokeRect(-48,-48,96,96)
     radial(4,()=>{for(let j=-36;j<=36;j+=12)path([j,48],[j,67])})
     for(const side of [-1,1]){
       g.strokeRect(side*186,-136,side*80,272)
       for(let y=-119;y<=119;y+=17)path([side*186,y],[side*266,y+8])
       path([side*48,12],[side*85,12],[side*136,63],[side*186,63])
     }
     break
   case 'signal':
     title='WIRELESS CONTROLLER'
     g.strokeRect(-254,-126,508,252)
     for(const x of [-219,219])for(const y of [-96,96])circle(x,y,9)
     for(const x of [-146,146]){circle(x,0,70);circle(x,0,37)}
     g.strokeRect(-41,-41,82,82)
     for(let i=0;i<6;i++){
       path([-76,i*10-25],[-41,i*10-25]);path([76,i*10-25],[41,i*10-25])
     }
     path([0,-41],[0,-164],[96,-164],[96,-186],[42,-186],[42,-210],[124,-210])
     break
   case 'hex':
     title='MOBILE MANIPULATOR'
     for(const x of [-174,174]){circle(x,117,72);circle(x,117,48)}
     g.strokeRect(-246,47,492,74)
     path([-110,47],[-168,-112],[0,-214],[165,-124],[155,-97],[0,-163],[-107,-86],[-50,47])
     for(const [x,y] of [[-136,-99],[0,-187],[160,-112]])circle(x,y,18)
     path([160,-112],[222,-78],[270,-118]);path([160,-112],[198,-41],[254,-41])
     break
   default:
     for(const radius of [66,204,212])circle(0,0,radius)
     radial(8,()=>circle(106,0,79,.53))
 }
 g.restore()
 g.font='bold 25px monospace'
 g.fillText('FIG. 01    /    '+title,167,868)
 g.font='bold 32px monospace'
 g.fillText(r.code,1070,134,374)
 g.font='22px monospace';g.fillText(r.date,1071,179)
 g.font='bold 28px sans-serif';g.fillText(r.label,1085,308,354)
 g.font='23px monospace'
 r.tech.split(/\s*\/\s*/).slice(0,5).forEach((spec,i)=>{
   g.fillText('0'+(i+1)+'    '+spec,1085,404+i*97,354)
 })
 g.fillText('KOI   /   '+r.code+'   ·   '+r.date,100,997)
 for(let i=0;i<79;i++)g.fillRect(1092+i*4,966,1+(r.slug.charCodeAt(i%r.slug.length)+i)%3,50)
 // Unused upper margin doubles as the UV strip for the recessed metal tag.
 g.font='bold 32px monospace'
 g.fillText(r.code,16,36,296)
}
