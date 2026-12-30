import * as T from 'three'
import type {RecordInfo} from './library'
import {sealFor} from './insignia'
import {transfer} from './opticalInk'

// The scan plane is fixed to the viewing rig. The virtual section continues
// through all five separated meshes, even as the user rotates the model.
export function scanMaterial(mat:T.ShaderMaterial,normal:string,plane:{value:T.Vector3},layer:number){
 mat.uniforms.sectionPlane=plane
 mat.uniforms.density={value:layer===4?.23:layer===3?.43:layer===0?.54:.86}
 mat.fragmentShader='uniform vec3 sectionPlane; uniform float density;\n'+mat.fragmentShader.replace('#include <colorspace_fragment>',`
   if(sectionPlane.z>0.){
     float d=(gl_FragCoord.x-sectionPlane.x)*sectionPlane.y;
     float beam=exp(-abs(d)*350.);
     float cut=sectionPlane.z*(1.-smoothstep(-.018,.008,d));
     vec3 axis=normalize(${normal});
     float edge=max(pow(1.-min(abs(axis.z),1.),4.),min(1.,length(fwidth(axis))*1.4));
     float grid=step(.79,fract(gl_FragCoord.y/5.));
     float hatch=step(.95,fract((gl_FragCoord.x+gl_FragCoord.y)/14.));
     vec3 blueprint=vec3(.008,.042,.075)+vec3(.034,.147,.19)*abs(axis.y)+vec3(.013,.052,.08)*(grid+.7*hatch);
     gl_FragColor.rgb=mix(gl_FragColor.rgb,blueprint,cut*.73);
     gl_FragColor.rgb+=(vec3(.63,.86,1.)*edge*cut+vec3(.51,.94,1.)*beam*sectionPlane.z);
     gl_FragColor.a=mix(gl_FragColor.a,clamp(density+.52*edge+beam,0.,1.),cut);
   }
   #include <colorspace_fragment>`)
}

export function stamp(entry:RecordInfo){
 const c=document.createElement('canvas')
 c.width=c.height=1024
 const g=c.getContext('2d')!
 g.translate(512,512)
 g.strokeStyle=g.fillStyle='#fff';g.lineWidth=2
 const ring=(r:number)=>{g.beginPath();g.arc(0,0,r,0,Math.PI*2);g.stroke()}
 const line=(x:number,y:number,u:number,v:number)=>{g.beginPath();g.moveTo(x,y);g.lineTo(u,v);g.stroke()}
 ring(91);ring(148);ring(152);ring(466)
 g.font='bold 19px monospace';g.textAlign='center'
 const code=entry.code+'   /   '+entry.date+'   /   REV '+entry.revision.replaceAll('-','')+'   /   '
 g.save()
 const step=2*Math.PI/(code.length+5)
 g.rotate(3*step)
 for(let i=0;i<code.length;i++){g.fillText(code[i],0,-113);g.rotate(step)}
 g.restore()
 g.globalAlpha=.65
 for(let i=0;i<120;i++){line(0,469,0,i%10?474:483);g.rotate(Math.PI/60)}
 g.globalAlpha=.46
 const motor=entry.motif==='foc',pcb=entry.motif==='pcb'||entry.motif==='signal'
 const n=motor?6:pcb?8:3
 for(let i=0;i<n;i++){
   if(motor){
     line(0,-165,0,-401);line(-8,-384,0,-401);line(8,-384,0,-401)
     line(0,-401,347,-200.5)
     g.beginPath();g.ellipse(0,-290,44,108,0,0,Math.PI*2);g.stroke()
   }else if(pcb){
     for(let j=0;j<5;j++){
       const x=j*15-34,y=-225-19*j
       line(x,-173,x,y);line(x,y,x+62,y-62);line(x+62,y-62,x+62,-389)
       g.beginPath();g.arc(x+62,-396,7,0,Math.PI*2);g.stroke()
     }
   }else{
     g.save();g.translate(0,-305);ring(65);ring(18)
     for(let j=0;j<12;j++){g.strokeRect(-7,-78,14,13);g.rotate(Math.PI/6)}
     g.restore();line(60,-262,249,99);line(47,-248,235,105)
   }
   g.rotate(Math.PI*2/n)
 }
 const texture=new T.CanvasTexture(c)
 transfer(texture,sealFor(entry.slug),512,395,55,37)
 texture.anisotropy=4
 return texture
}
