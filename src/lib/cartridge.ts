import {latchAngle,latchX,latchY} from './assembly'
import {studioShader} from './studio'
import * as T from 'three'
import {inflateSync} from 'three/addons/libs/fflate.module.js'
import shelf from '../../tools/shelf.bin?url&inline'
import cartridge from '../../tools/cartridge.bin?url'

// Tiny shelf batch is available on the first frame. The much denser
// turntable and hinge assemblies load on entry to the close-up.
export function shelfParts(){
  const read=batchReader(Uint8Array.from(atob(shelf.slice(shelf.indexOf(',')+1)),c=>c.charCodeAt(0)))
  const clasp=read(),cover=read(),guide=read()
  cover.setAttribute('layerId',cover.getAttribute('finish'))
  return {clasp,cover,guide,lite:read(),joint:read(),core:read(),bank:read(),sled:read()}
}
export async function fetchBinary(url:string){
  const response=await fetch(url,{signal:AbortSignal.timeout(8000)})
  if(!response.ok)throw Error('Model download failed ('+response.status+')')
  return new Uint8Array(await response.arrayBuffer())
}
export async function cartridgeParts(){
  const read=batchReader(await fetchBinary(cartridge))
  return {tray:read(),hinge:read(),hub:read()}
}
function batchReader(compressed:Uint8Array){
  const bytes=inflateSync(compressed)
  const data=new DataView(bytes.buffer,bytes.byteOffset,bytes.length)
  let cursor=0
  function read(){
    const count=data.getUint32(cursor,true),size=data.getUint32(cursor+4,true)
    cursor+=8
    if(!count||count>65535||size%3||cursor+10*count+2*size>bytes.length)throw Error('Invalid mesh batch')
    const geometry=new T.BufferGeometry()
    const p=new Float32Array(3*count),n=new Int8Array(3*count),tag=new Uint8Array(count)
    for(let i=0;i<count;i++){
      for(let d=0;d<3;d++){
        const lo=cursor+i+2*d*count
        const fixed=bytes[lo]|(data.getInt8(lo+count)<<8)
        p[3*i+d]=fixed/40000
        n[3*i+d]=data.getInt8(cursor+i+(6+d)*count)
      }
      tag[i]=bytes[cursor+i+9*count]
    }
    cursor+=10*count
    geometry.setAttribute('position',new T.BufferAttribute(p,3))
    geometry.setAttribute('normal',new T.BufferAttribute(n,3,true))
    geometry.setAttribute('finish',new T.BufferAttribute(tag,1))
    const indices=new Uint16Array(bytes.buffer,bytes.byteOffset+cursor,size)
    for(let i=1;i<size;i++)indices[i]+=indices[i-1]
    geometry.setIndex(new T.BufferAttribute(indices,1))
    cursor+=size*2
    return geometry
  }
  return read
}

export function machinedMetal(glass:boolean,keyLight:{value:T.Vector3},studio:{value:T.Texture},probeLight:{value:T.Vector4},instrument:{value:T.Vector4}){
  return new T.ShaderMaterial({
    uniforms:{keyLight,studio,probeLight,instrument,ghost:{value:0},latch:{value:0},inspect:{value:0},open:{value:0}},
    defines:glass?{GLASS_CASE:1}:{},
    vertexShader:`
      attribute float finish;
      uniform float latch;
      uniform float open;
      varying float metal;
      varying vec3 p,n,tangent;
      varying vec2 projected;
      void main(){
        p=position;
        n=normalMatrix*normal;
        metal=finish;
        tangent=mat3(modelViewMatrix)*vec3(-p.y,p.x,0.);
        vec4 pt=vec4(p,1.);
        #ifndef USE_INSTANCING
          // The label, tongue and ribs share the spring's local axle.
          // Tags 0..4 include the foot, frame and both stationary bearings.
          if(finish>=5.){
            float angle=latch*${latchAngle};
            vec2 pivot=vec2(${latchX},${latchY});
            mat2 hinge=mat2(cos(angle),sin(angle),-sin(angle),cos(angle));
            pt.xy=pivot+hinge*(p.xy-pivot);
            n=normalMatrix*vec3(hinge*normal.xy,normal.z);
            metal=finish==5.?2.:finish==6.?1.:4.;
          }
          float radial=length(p.xy);
          float finger=smoothstep(.016,.021,radial)*(1.-smoothstep(.030,.035,radial));
          float sequence=.035*(1.+cos(6.*atan(p.y,p.x)));
          float closure=smoothstep(sequence,.95+sequence*.5,open);
          pt.xy*=1.-.15*finger*smoothstep(.017,.039,p.z)*closure;
          pt.z-=.003*closure*finger*smoothstep(.031,.043,p.z);
        #endif
        #ifdef USE_INSTANCING
          pt=instanceMatrix*pt;
        #endif
        gl_Position=projectionMatrix*modelViewMatrix*pt;
        projected=gl_Position.xy;
      }`,
    fragmentShader:`
      ${studioShader}
      varying float metal;
      varying vec3 p,n,tangent;
      varying vec2 projected;
      uniform vec3 keyLight;
      uniform vec4 probeLight,instrument;
      uniform float latch,inspect,ghost;
      uniform float open;
      void main(){
        vec3 N=normalize(n);
        vec3 R=reflect(vec3(0.,0.,-1.),N);
        float d=length(p.xy);
        vec2 delta=probeLight.xy-projected;
        float proximity=probeLight.z*exp(-5.*dot(delta,delta));
        vec3 L=normalize(vec3(-.52,.73,.48)+vec3(delta.x+.25,delta.y-.47,.14)*proximity);
        float fill=max(0.,dot(N,L));
        float a=dot(normalize(tangent),normalize(L+vec3(0.,0.,1.)));
        float brush=exp(-18.*a*a)+.46*exp(-180.*a*a);
        float window=R.x-.39*R.y+.15*p.y;
        float box=1.-smoothstep(.035,.24,abs(window-.55));
        float strip=1.-smoothstep(.004,.045,abs(window+.26));
        float edge=pow(1.-abs(N.z),3.);
        float pass=keyLight.y*(1.-smoothstep(.0,.21,abs(.5+p.x*.74-.25*(p.y+.5)-keyLight.x)));
        float sheen=.33*fill+.29*brush+.25*box+.48*strip+.13*edge+.34*pass;
        #ifdef GLASS_CASE
          vec3 dark=vec3(.045,.083,.137),bright=vec3(.81,.925,1.);
          vec3 light=vec3(.49,.86,1.);
        #else
          vec3 dark=vec3(.182,.156,.14),bright=vec3(.99,.975,.92);
          vec3 light=vec3(1.,.817,.405);
        #endif
        vec3 c=mix(dark,bright,.49*sheen);
        if(metal>.5)c=mix(dark,bright,.27+.91*sheen);
        if(metal>1.5)c=mix(vec3(.48,.207,.071),vec3(1.,.89,.53),.21+.9*sheen);
        if(metal>2.5)c=light*(.68+.36*sheen+.35*pass);
        if(metal>3.5)c=mix(vec3(1.,.51,.14),vec3(1.,.99,.82),.18+.45*keyLight.z+.4*pass+.51*latch);
        vec3 reflection=softbox(R,1.55+2.6*abs(a));
        c+=reflection*(.055+.25*brush+.19*edge)*mix(vec3(1.),light,step(1.5,metal));
        c+=light*proximity*(.18*edge+.34*brush+.43*exp(-54.*abs(delta.x-.31*delta.y)));
        if(metal>2.5)c+=light*(.28*instrument.z+.27*instrument.x+.52*pass+.38*instrument.w);
        // Self-shadow under the lip fades when the pressing lifts clear.
        float occlusion=(1.-smoothstep(.457,.483,d))*smoothstep(.025,.047,d);
        #ifndef USE_INSTANCING
          c*=1.-.56*(1.-open)*occlusion;
          float mount=1.-smoothstep(.0,.016,abs(p.y-.499));
          c*=1.-.34*mount*(1.-smoothstep(-.01,.01,p.y-.503));
          c+=vec3(.19,.092,.02)*latch*exp(-52.*length(p.xy-vec2(-.470,.510)));
          c*=1.-.26*exp(-75.*abs(d-.149))*(1.-open);
          c+=vec3(.12,.35,.52)*inspect*(.41+edge);
          float slot=length((p.xz-vec2(-.491,0.))*vec2(1.,2.5));
          c+=vec3(.39,.18,.038)*exp(-48.*slot)*smoothstep(.497,.505,p.y);
        #else
          c*=.57+.33*fill+.28*pass;
          if(metal>2.5)c+=light*.26;
          float streak=projected.y-.34*projected.x-.12*sin(projected.x*7.+probeLight.x*3.)-.21*probeLight.y;
          c+=light*proximity*(.35*exp(-112.*abs(streak))+.14*exp(-92.*abs(streak-.026)));
        #endif
        c*=.79+.21*smoothstep(-.023,.012,p.z);
        float bounce=1.-smoothstep(.0,.26,abs(.31*p.x+p.y-.31));
        c+=vec3(.08,.115,.155)*bounce*open;
        gl_FragColor=sRGBTransferEOTF(vec4(clamp(c,0.,1.),1.-.88*ghost));
        #include <colorspace_fragment>
      }`
  })
}
