/**
 * Optical archive cases. The original, unbranded GLB hardware has been
 * quantized by tools/optics-pack.py. See /rhine/LICENSE.txt.
 * Coordinates: +Y up, +Z cover, -X spine, centered on the closed case.
 */
import * as T from 'three'
import hardwareURL from '../../tools/optics-parts.bin?url&inline'

import {glassLid,glassEtching,discRetainer} from './engraving'
import {discVertex,discFragment,makeDiscPlate} from './discPlate'
import {buildCarrier,makeRail,type Part} from './carrier'
import {makeRackLight,shadowVertex,shadowProject,shadowFragment} from './rackLight'
const empty = (): Part => ({p:[], n:[], tag:[], idx:[]})

function decodeParts() {
  const raw = atob(hardwareURL.substring(hardwareURL.indexOf(',') + 1))
  const bytes = Uint8Array.from(raw, c => c.charCodeAt(0))
  const source = new DataView(bytes.buffer)
  let offset = 0
  const read = (glass: boolean) => {
    const count = source.getUint32(offset, true)
    const indices = source.getUint32(offset+4, true)
    const body = empty(), cover = empty(), remap:number[] = [], shared:Part[] = []
    offset += 8
    for (let i=0; i<count; i++, offset+=10) {
      const tag = source.getUint8(offset+9)
      const part = tag ? body : cover
      shared.push(part)
      remap.push(part.tag.length)
      part.tag.push(tag)
      for(let d=0; d<3; d++) {
        let pos = source.getInt16(offset+2*d, true) / (11900*3.7)
        if (glass && d===2) pos += .0057
        part.p.push(pos)
        part.n.push(source.getInt8(offset+6+d)/127)
      }
    }
    for(let i=0; i<indices; i++,offset+=2) {
      const src=source.getUint16(offset,true)
      shared[src].idx.push(remap[src])
    }
    return {body,cover}
  }
  return [read(false), read(true)]
}

// Pack the light-weight array LOD into a single indexed draw. Empty cassettes
// don't allocate artwork, alpha maps, or a separate material per instance.
function block(part:Part, tag:number, w:number, h:number, d:number, x=0,y=0,z=0) {
  const box = new T.BoxGeometry(w,h,d).translate(x,y,z)
  const base=part.tag.length
  part.p.push(...box.attributes.position.array)
  part.n.push(...box.attributes.normal.array)
  for(let i=0; i<box.attributes.position.count; i++) part.tag.push(tag)
  for(const idx of box.index!.array) part.idx.push(base+idx)
  box.dispose()
}

function geometry(part:Part) {
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(part.p,3))
  geo.setAttribute('normal', new T.Float32BufferAttribute(part.n,3))
  geo.setAttribute('layerId', new T.Float32BufferAttribute(part.tag,1))
  geo.setIndex(part.idx)
  return geo
}

const vertexShader = `
  attribute float layerId;
  #ifdef LABEL_ATLAS
    varying vec3 spineInfo;
    varying float shelfDepth;
    ${shadowVertex}
  #endif
  varying vec3 P,N,V;
  varying float layer;
  varying vec2 screen;
  void main(){
    #ifdef LABEL_ATLAS
      spineInfo=instanceColor;
      shelfDepth=instanceMatrix[3].x/1.39;
    #endif
    P=position;
    vec4 pt=vec4(position,1.);
    vec3 n=normal;
    #ifdef USE_INSTANCING
      pt=instanceMatrix*pt;
      mat3 basis=mat3(instanceMatrix);
      n=basis*(n/vec3(dot(basis[0],basis[0]),dot(basis[1],basis[1]),dot(basis[2],basis[2])));
      #ifdef LABEL_ATLAS
        ${shadowProject}
      #endif
    #endif
    vec4 mv=modelViewMatrix*pt;
    N=normalize(normalMatrix*n);
    V=normalize(-mv.xyz);
    layer=layerId;
    gl_Position=projectionMatrix*mv;
    screen=gl_Position.xy/gl_Position.w;
  }
`

// The visual reference uses a pale upper strip light and warm reflected light
// between rows. Combine a projected key and analytical contact shading.
 // Clear surfaces also get a view-dependent softbox.
const fragmentShader = `
  varying vec3 P,N,V;
  varying float layer;
  varying vec2 screen;
  uniform sampler2D printMap;
  uniform sampler2D backMap;
  uniform sampler2D sideMap;
  uniform float hasSpine;
  // xyz = travelling strip position, sweep strength, pointer emphasis.
  uniform vec3 keyLight;
  uniform float highlight;
  #ifdef LABEL_ATLAS
    varying vec3 spineInfo;
    varying float shelfDepth;
    ${shadowFragment}
    #define lamp spineInfo.y
  #else
    uniform float lamp;
  #endif
  uniform float clarity;

  float lineAt(float distanceToLine,float thickness){
    float aa=max(.0001, fwidth(distanceToLine)*.6);
    return 1.-smoothstep(thickness-aa,thickness+aa,abs(distanceToLine));
  }
  vec3 encoded(vec3 c){return sRGBTransferOETF(vec4(c,1.)).rgb;}
  void main(){
    vec3 n=normalize(N);
    vec3 eye=normalize(V);
    vec3 r=reflect(-eye,n);
    float rim=pow(1.-clamp(dot(n,eye),0.,1.),3.);
    float panel=exp(-pow(abs((r.x+r.y*.42+.53)*3.),2.));
    float light=clamp(dot(n,normalize(vec3(-.48,.69,.59))),0.,1.);
    float y=P.y+.5;
    vec2 st=vec2(P.x/1.35+.5,y);
    vec3 color;
    float alpha=1.;
    #ifdef GLASS_CASE
      vec3 top=vec3(.238,.318,.433);
      vec3 near=vec3(.055,.091,.154);
      vec3 far=vec3(.108,.163,.235);
      vec3 reflective=vec3(.48,.64,.82);
    #else
      vec3 top=vec3(.967,.949,.908);
      vec3 near=vec3(.733,.614,.516);
      vec3 far=vec3(.918,.838,.739);
      vec3 reflective=vec3(1.,.994,.972);
    #endif

    #ifdef COVER
      // Cover draws after the opaque frame and artwork. Only the outward
      // surface is composited, so opacity is independent of triangle order.
      // Two strip lights, reflected in the actual lid normal. The streaks
      // pass across the plate as the case tilts, without a reflection target.
      float band=st.x-.42*st.y+.31*r.x-.12*r.y;
      float pass=st.x-.28*st.y-keyLight.x;
      float glint=keyLight.y*(1.-smoothstep(.006,.125,abs(pass)));
      float filament=keyLight.y*lineAt(pass+.076,.0023);
      float strip=1.-smoothstep(.025,.18,abs(band-.12));
      float stripEdge=1.-smoothstep(.0,.026,abs(band-.245));
      float edgeDist=min(.6757-abs(P.x),.5-abs(P.y));
      float polished=lineAt(edgeDist-.005,.0011);
      polished=max(polished,lineAt(edgeDist-.011,.00043)*.42);
      #ifdef GLASS_CASE
        color=mix(vec3(.31,.53,.78),vec3(.86,.957,1.),strip*.76+stripEdge*.21);
        alpha=.028+.037*panel+.29*rim+.32*polished+.119*strip+.046*stripEdge;
        alpha+=.17*(1.-smoothstep(0.,.024,edgeDist));
        #ifndef STOCK
          // Twin window returns in the glass. Their spacing changes when
          // the viewer tilts the case, independently of the front etching.
          float window=st.x-.36*st.y+.72*r.x-.19*r.y;
          float sky=1.-smoothstep(.014,.17,abs(window-.38));
          float bars=lineAt(window-.28,.006)+.63*lineAt(window-.259,.0024);
          float roll=pow(max(0.,dot(n,normalize(vec3(-.43,.38,.82)))),16.);
          color+=vec3(.14,.17,.19)*(bars+sky+.81*roll);
          alpha+=.105*sky+.135*bars+.28*roll+.19*rim;
          float haze=1.-smoothstep(.0,.15,edgeDist);
          alpha+=.067*haze;
          if(P.z>.043){
            vec4 marks=texture2D(printMap,st);
            color=mix(color,encoded(marks.rgb),marks.a);
            alpha=mix(alpha,1.,marks.a);
          }
        #endif
      #else
        color=vec3(.975,.959,.935);
        alpha=.246+.081*panel+.21*rim+.17*polished+.082*strip+.029*stripEdge;
        #ifdef STOCK
          color=mix(vec3(.77,.619,.461),vec3(.998,.911,.775),.76*y-.14*P.x);
          alpha=.743+.065*strip-.105*keyLight.z;
          color+=vec3(.071,.058,.029)*smoothstep(.91,.998,y);
        #endif
        vec4 ink=texture2D(printMap,st);
        if(ink.a>.001 && P.z>.039){
          color=mix(color,encoded(ink.rgb),ink.a);
          alpha=mix(alpha,1.,ink.a);
        }
      #endif
      vec3 sourceLight=vec3(.956,.979,1.);
      float gleam=glint*.19+.25*filament;
      color=mix(color,sourceLight,gleam);
      alpha=min(1.,alpha+gleam*.55);
      #ifndef STOCK
        alpha+=.07*(1.-clarity);
        color+=.018*strip;
      #endif
    #else
      float vertical=smoothstep(.12,1.1,y);
      float oblique=clamp(.58-.57*P.x+.06*P.y,0.,1.);
      color=mix(near,far,oblique*.66+vertical*.29);
      color+=vec3(.024*(light-.55)+.02*panel);
      #ifdef GLASS_CASE
        color+=vec3(.006,.014,.03)*panel;
      #else
        color+=vec3(.041,.028,.003)*smoothstep(.1,.75,-P.x);
        color-=vec3(.055,.062,.069)*smoothstep(.15,.74,P.x);
      #endif
      if(layer<1.5){
        color=mix(color,top,.24+.52*light);
        color+=panel*.038;
      }else if(layer<2.5){
        #ifdef GLASS_CASE
          color=color*.64+vec3(.038,.058,.092)*smoothstep(-.3,.58,P.y);
        #else
          color-=vec3(.025,.046,.062);
        #endif
        #ifdef GLASS_CASE
          float footprint=length(P.xy-vec2(.063,-.014));
          float well=length(P.xy-vec2(.051,0.));
          color+=vec3(.092,.147,.214)*lineAt(well-.472,.0014);
          color-=.052*lineAt(well-.477,.0022);
          color+=vec3(.055,.087,.132)*smoothstep(.36,.82,-P.x+P.y);
        #else
          float footprint=length(P.xy-vec2(.018,-.018));
        #endif
        color*=1.-.21*(1.-smoothstep(.43,.49,footprint));
        color*=.89+.11*smoothstep(.0,.065,min(.50-abs(P.y),.67-abs(P.x)));
        if(P.z<-.044){
          vec4 ink=texture2D(backMap,vec2(1.-st.x,st.y));
          #ifdef GLASS_CASE
            color=mix(color,vec3(.77,.85,.952),ink.a);
          #else
            color=mix(color,vec3(.153,.133,.109),ink.a);
          #endif
        }
      }else if(layer<3.5){
        color=mix(color,reflective,.20+.49*light);
      }else if(layer<4.5){
        #ifdef GLASS_CASE
          color=vec3(.195,.264,.384);
        #else
          color=vec3(.89,.844,.788);
        #endif
      }else if(layer<5.5){
        color=vec3(.70,.657,.616);
      }else if(layer<7.5){
        color=mix(vec3(.725,.703,.666),reflective,.58+.36*light);
      }else if(layer<8.5){
        #ifdef GLASS_CASE
          color=mix(vec3(.016,.034,.075),vec3(.4,.5,.65),light*.58+panel*.18);
        #else
          color=mix(vec3(.198,.152,.126),vec3(.76,.732,.711),light*.63+panel*.21);
        #endif
        // A slotted head with a satin rim catches the key on rotation.
        #ifdef GLASS_CASE
          vec2 head=vec2(abs(P.x-.0465)-.5845,abs(P.y)-.453);
        #else
          vec2 head=vec2(abs(P.x-.0075)-.6385,abs(P.y+.0045)-.4575);
        #endif
        color+=.23*lineAt(length(head)-.008,.0012);
        color*=1.-.67*lineAt(head.x+head.y,.0017)*(1.-smoothstep(.005,.01,length(head)));
      }else if(layer<9.5){
        color=mix(color,top,.92);
        float softkey=.55+.45*sin(P.x*2.2+screen.x*2.);
        color+=.027*softkey-.013;
        color+=vec3(.045,.048,.056)*(1.-smoothstep(.0,.012,.046-P.z));
        color-=vec3(.029,.032,.033)*(1.-smoothstep(.0,.035,.046+P.z));
        color-=.018*(1.-smoothstep(.0,.024,.046+P.z));
        float edge=abs(P.z);
        color+=lineAt(edge-.040,.0007)*.04;
        color-=lineAt(edge-.038,.0007)*.065;
        // Seam where the index tab wraps over the upper shoulder.
        color-=lineAt(P.x+.546,.0012)*.035;
        // Heat-pressed lines and a shallow recessed fastener at the hinge.
        float stamp=abs(P.x+.598);
        color-=.067*lineAt(stamp-.039,.0016)*smoothstep(-.024,-.01,P.z);
        color+=.11*lineAt(stamp-.035,.0011)*smoothstep(-.024,-.01,P.z);
        float screw=length(vec2(P.x-.647,P.z*.78));
        color-=.16*(1.-smoothstep(.006,.014,screw));
        color+=.069*lineAt(screw-.013,.001);
        float wash=1.-smoothstep(.02,.84,abs(screen.x+.58*screen.y+.23));
        color+=.026*wash+.044*rim;
        color-=.108*(1.-smoothstep(.0,.034,.046-abs(P.z)));
        color+=.13*lineAt(abs(P.z)-.042,.0013);
        color-=.058*(1.-smoothstep(.04,.102,abs(P.x+.603)));
        color+=.085*pow(max(0.,dot(n,normalize(vec3(-.31,.75,.58)))),14.);
      }else if(layer<10.5){
        #ifdef GLASS_CASE
          color=vec3(.083,.105,.142);
        #else
          color=mix(color,top,.56)+vec3(.018,.012,.01);
        #endif
        vec2 spine=vec2(P.z/.092+.5,y);
        float inset=min(min(spine.x,1.-spine.x)*.092,min(y,1.-y));
        color+=lineAt(inset-.003,.0008)*.056;
        color-=lineAt(inset-.005,.0007)*.064;
        #ifdef WITH_ART
          if(P.x<-.673 && hasSpine>.5){
            #ifdef GLASS_CASE
              vec2 uv=vec2((spine.x-.18)/.64,(spine.y-.02)/.94);
            #else
              vec2 uv=(spine-vec2(.117,.058))/vec2(.766,.884);
            #endif
            vec3 unmarked=color;
            vec2 sampleUV=clamp(uv,0.,1.);
            #ifdef LABEL_ATLAS
              sampleUV.x=spineInfo.x+(sampleUV.x-.5)*.0305;
            #endif
            vec4 label=texture2D(sideMap,sampleUV);
            float mask=min(min(uv.x,1.-uv.x)*.074,min(uv.y,1.-uv.y));
            #ifdef GLASS_CASE
              vec3 ink=encoded(label.rgb);
              float type=smoothstep(.58,.93,ink.r)*smoothstep(-.001,.001,mask);
              color=mix(vec3(.037,.047,.072)+ink*.21,vec3(.338,.425,.565),highlight);
              color=mix(color,mix(vec3(.39,.475,.585),vec3(.874,.932,1.),highlight),type);
              color+=vec3(.047,.078,.123)*smoothstep(.4,.97,y);
              color+=vec3(.078,.115,.169)*lineAt(inset-.002,.0013);
            #else
              color=mix(color,encoded(label.rgb),label.a*smoothstep(-.001,.001,mask)*.92);
              color-=lineAt(mask+.001,.0008)*.14;
            #endif
            #ifdef LABEL_ATLAS
              color=mix(unmarked,color,spineInfo.z);
            #endif
          }
        #elif defined(OVERVIEW)
          if(P.x<-.673){
            vec2 uv=vec2(spine.x,(1.-spine.y)*12.);
            float code=fract(sin(floor(screen.x*18.-screen.y*7.))*273.);
            vec3 sticker=mix(vec3(.13,.19,.24),vec3(.45,.23,.13),code);
            float strokes=smoothstep(.42,.65,sin(uv.y*24.+uv.x*6.))*step(.22,uv.x)*step(uv.x,.78);
            if(uv.x>.095 && uv.x<.905 && uv.y>.74 && uv.y<11.)color=sticker+strokes*.38;
          }
        #endif
      }else if(layer<11.5){
        // In the background row the neighboring sleeve casts a narrow
        // occlusion gradient. Leave the top lip fully lit.
        float occlusion=1.-smoothstep(.866,.996,y);
        #ifdef GLASS_CASE
          color+=vec3(.05,.066,.095)*smoothstep(.89,1.,y);
          color-=.025*occlusion;
        #else
          color+=vec3(.069,.036,.006)*smoothstep(.88,1.,y);
          color-=vec3(.076,.082,.092)*occlusion;
          color+=vec3(.045,.032,.018)*(1.-smoothstep(.0,.048,.668-abs(P.x)));
        #endif
        color+=lineAt(y-.996,.001)*.046;
        vec2 catchUV=abs(P.xy-vec2(-.606,.474))-vec2(.032,.025);
        float latch=max(catchUV.x,catchUV.y);
        color+=.086*lineAt(latch,.0017)-.043*lineAt(latch+.003,.0011);
        float socket=length(P.xy-vec2(.651,.471));
        color=mix(color,top,1.-smoothstep(.015,.018,socket));
        color+=lineAt(socket-.019,.0013)*.089;
      }else if(layer<12.5){
        // Satin hinge, with a small highlight on the machined radius.
        float lip=pow(max(0.,dot(n,normalize(vec3(-.46,.63,.61)))),12.);
        #ifdef GLASS_CASE
          color=vec3(.11,.166,.24)+vec3(.195,.255,.315)*light;
        #else
          color=vec3(.68,.636,.57)+vec3(.25,.24,.245)*light;
        #endif
        color+=lip*.3+.12*rim;
        color-=lineAt(abs(P.x+.603)-.033,.0011)*.088;
      }else if(layer<13.5){
        float inner=(1.-smoothstep(.015,.022,abs(P.x+.603)))*(1.-smoothstep(.002,.006,abs(P.z-.001)));
        #ifdef GLASS_CASE
          color=mix(vec3(.044,.061,.082),vec3(.43,.74,.98),inner*(.57+.4*highlight));
        #else
          color=mix(vec3(.51,.441,.372),vec3(1.,.906,.642),inner*(.73+.26*highlight));
        #endif
      }else{
        float streak=pow(max(0.,dot(n,normalize(vec3(-.36,.57,.74)))),12.);
        #ifdef GLASS_CASE
          color=mix(vec3(.092,.134,.19),vec3(.51,.632,.757),light)+.43*streak;
        #else
          color=mix(vec3(.29,.243,.216),vec3(.893,.856,.806),light)+.43*streak;
        #endif
        if(layer>14.5)color=mix(color,vec3(.907,.594,.248),.71);
      }
      #ifdef STOCK
        // Aperture falls off across the rack. Underneath each rim the
        // closest neighbour blocks the light, giving a soft contact shadow.
        float upper=smoothstep(.55,.99,y);
        float falloff=1.-smoothstep(.04,.65,abs(screen.x+.49+.37*screen.y));
        float slotShade=smoothstep(.50,.985,1.-y);
        #ifdef LABEL_ATLAS
          // The high sleeve shades the shoulder of its neighbour.
          float blocker=smoothstep(.02,.20,-lamp);
          color*=1.-.12*blocker*smoothstep(.61,.99,y)*(1.-smoothstep(.08,.88,st.x));
          float shade=occlusion();
          #ifdef GLASS_CASE
            color*=1.-shade*vec3(.38,.3,.225);
          #else
            color*=1.-shade*vec3(.19,.223,.25);
            float indirect=1.-smoothstep(.04,.8,abs(screen.x+.53*screen.y+.28));
            color*=.88+.096*indirect;
            color+=.028*indirect*upper;
          #endif
        #endif
        float travelling=1.-smoothstep(.0,.28,abs(st.x-keyLight.x));
        color+=vec3(.092,.10,.128)*travelling*keyLight.y*upper*max(lamp,0.);
        #if defined(WITH_ART) && !defined(LABEL_ATLAS)
          float led=lineAt(y-.974,.004)*smoothstep(-.029,-.023,P.z)*(1.-smoothstep(.022,.029,P.z));
          if(P.x<-.673)color=mix(color,vec3(.99,.682,.215),led*(.51+.42*keyLight.z));
        #endif
        #ifdef GLASS_CASE
          color+=vec3(.11,.16,.24)*max(lamp,0.)*upper;
          color+=vec3(.016,.034,.064)*falloff;
          color*=1.-.32*slotShade;
        #else
          float contact=1.-smoothstep(.0,.095,.674-abs(P.x));
          color*=.93+.057*falloff+.024*upper-.12*slotShade;
          color-=vec3(.066,.074,.085)*contact*(1.-upper);
          color+=max(lamp,0.)*vec3(.127,.106,.082)*upper;
          // Object-space grain stays attached to the paper when moving.
          vec2 fibre=floor(vec2(P.x+P.z*.3,y+P.z)*vec2(385.,685.));
          float paper=fract(52.982*fract(dot(fibre,vec2(.06711,.00584))));
          color+=(paper-.5)*.014;
        #endif
        #ifndef GLASS_CASE
          color=mix(color,vec3(.889,.817,.705),.064);
        #endif
      #endif
      #if defined(LABEL_ATLAS) && defined(GLASS_CASE)
        if(layer>11.5)color*=1.-.47*smoothstep(.05,1.,abs(shelfDepth));
        float behind=smoothstep(.04,1.28,shelfDepth);
        float farFog=smoothstep(.7,3.8,shelfDepth);
        color=mix(color,vec3(.038,.066,.114),.19*behind+.62*farFog);
        color+=vec3(.145,.213,.285)*lamp*smoothstep(.87,.99,y);
        color+=vec3(.30,.49,.65)*lineAt(y-.975,.0028)*(.23+.70*lamp);
      #endif
      #ifdef ARRAY_LOD
        float haze=smoothstep(.23,1.15,screen.y);
        #ifdef GLASS_CASE
          color=mix(color,vec3(.038,.071,.123),.61*haze);
        #else
          color=mix(color,vec3(.874,.86,.846),.53*haze);
        #endif
      #endif
    #endif
    gl_FragColor=sRGBTransferEOTF(vec4(clamp(color,0.,1.),alpha));
    #include <colorspace_fragment>
  }
`

function casePrint(back=false) {
  const canvas=document.createElement('canvas')
  canvas.width=1536; canvas.height=1136
  const ctx=canvas.getContext('2d')!
  ctx.fillStyle='#cfcec8'
  if(back) {
    ctx.fillStyle='rgba(0,0,0,.76)'
    ctx.strokeStyle='rgba(0,0,0,.44)'
    ctx.lineWidth=1.8
    ctx.strokeRect(60,60,1416,1016)
    const line=(x:number,y:number,w:number,h:number)=>{
      ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+w,y+h);ctx.stroke()
    }
    line(60,216,1416,0);line(60,910,1416,0);line(1042,216,0,694)
    ctx.font='bold 55px Arial'
    ctx.fillText('KOITOYUU',100,148)
    ctx.font='21px monospace'
    ctx.fillText('EMBEDDED SYSTEMS     /     RESEARCH ARCHIVE',103,184)
    ctx.fillText('OPTICAL RECORD  —  SERIES 01',1070,181)
    ctx.font='bold 26px monospace'
    ctx.fillText('01   SUBSTRATE',1088,322)
    ctx.fillText('02   CARRIER',1088,478)
    ctx.fillText('03   COVER',1088,634)
    ctx.font='20px monospace'
    ctx.fillText('OPTICAL GRADE FILM',1088,355)
    ctx.fillText('MACHINED COMPOSITE',1088,511)
    ctx.fillText('LOW GLARE SURFACE',1088,667)
    for(let i=0; i<3; i++){
      const x=437+110*i
      ctx.beginPath();ctx.ellipse(x,563,115,243,.08,0,2*Math.PI);ctx.stroke()
      ctx.beginPath();ctx.ellipse(x,563,15,31,.08,0,2*Math.PI);ctx.stroke()
      line(x+12,309,18,-36)
      ctx.fillText('0'+(i+1),x+41,277)
    }
    ctx.setLineDash([15,8]);line(204,563,686,0);ctx.setLineDash([])
    ctx.fillText('FIG. 01    /    OPTICAL ASSEMBLY',336,855)
    ctx.fillText('HANDLE BY EDGES ONLY   ·   KEEP AWAY FROM DIRECT SUNLIGHT',100,992)
    for(let i=0;i<79;i++) ctx.fillRect(1092+i*4,966,1+(i*17%3),50)
  }else{
    ctx.fillRect(112,118,246,78)
    ctx.fillStyle='#161d1d'
    ctx.fillRect(112,118,246,2)
    ctx.font='bold 29px Arial'; ctx.fillText('KOITOYUU',123,150)
    ctx.font='bold 13px monospace'; ctx.fillText('TECHNICAL ARCHIVE',125,170)
    ctx.font='10px monospace'; ctx.fillText('KOI   /   OPTICAL SERIES',125,187)
    ctx.save()
    ctx.translate(84,409); ctx.rotate(Math.PI/2)
    ctx.fillStyle='rgba(96,104,111,0.44)'
    ctx.font='bold 39px Arial'
    ctx.fillText('K O I T O Y U U   /   L A B',0,0)
    ctx.restore()
    ctx.strokeStyle='rgba(54,47,37,.7)';ctx.lineWidth=1.5
    for(const [x,y] of [[104,99],[1436,115],[1428,1048]]){
      ctx.beginPath();ctx.moveTo(x-13,y);ctx.lineTo(x+13,y)
      ctx.moveTo(x,y-13);ctx.lineTo(x,y+13);ctx.stroke()
    }
    ctx.translate(1407,927)
    for(let i=0; i<3; i++){
      ctx.beginPath()
      ctx.ellipse(0,0,i===1?14:39,i===2?2:39,0,0,Math.PI*2)
      ctx.stroke()
    }
  }
  const map=new T.CanvasTexture(canvas)
  map.colorSpace=T.SRGBColorSpace; map.anisotropy=4
  return map
}

export function createOptics(capacity:number) {
  const keyLight={value:new T.Vector3()}
  const resources = new Set<{ dispose():void }>()
  const keep = <A extends { dispose():void }>(object:A) => {resources.add(object); return object}
  const sun=keep(makeRackLight(capacity))
  let printMap:T.Texture|undefined,backMap:T.Texture|undefined,etched:T.Texture|undefined
  const plate=keep(makeDiscPlate())
  const packed=decodeParts()
  const themes=packed.map(({body,cover},i)=>{
    const glass=!!i
    const low=empty()
    buildCarrier(low,glass)
    if(!glass){
      block(low,11,1.336,.995,.084)

    }
    block(low,10,.012,.994,.092,-.669,-.003,0)
    // The glass spine has a return along the front edge and a fine hinge.
    if(glass){
      block(low,11,.028,.985,.009,-.656,-.003,.041)
      block(low,12,.008,.977,.005,-.629,0,.04)
    }
    const overview=empty()
    block(overview,11,1.336,.995,.084)
    block(overview,9,1.35,.006,.092,0,.497,0)
    block(overview,10,.012,.994,.092,-.669,-.003,0)
    // Back plate, side label and top rail close the detached assembly.
    block(body,2,1.335,.988,.006,0,0,-.0435)
    block(body,10,.016,.994,.092,-.668,-.002,0)
    block(body,9,1.346,.004,.092,0,.498,0)
    if(glass) block(body,10,.11,.996,.078,-.619,0,.004)
    discRetainer(body,glass)
    const lid=keep(geometry(cover))
    const study=glass?keep(glassLid(body)):lid
    return {low:keep(geometry(low)),overview:keep(geometry(overview)),body:keep(geometry(body)),cover:lid,study}
  })
  // Keep transmissive rails in a second pass behind the selected lid.
  const rail=keep(makeRail())
  // Project one broad skylight across neighbouring rails. Narrow Fresnel
  // glints follow the rim without sampling a second scene or a blur buffer.
  const railMaterial=keep(new T.ShaderMaterial({
    transparent:true,depthWrite:false,uniforms:{keyLight},
    vertexShader:`
      varying vec2 st,screen;
      varying vec2 bank;
      void main(){
        st=uv;
        bank=vec2(0.);
        #ifdef USE_INSTANCING_COLOR
          bank=vec2(instanceMatrix[3].x/1.39,instanceColor.y);
        #endif
        vec4 p=vec4(position,1.);
        #ifdef USE_INSTANCING
          p=instanceMatrix*p;
        #endif
        gl_Position=projectionMatrix*modelViewMatrix*p;
        screen=gl_Position.xy;
      }`,
    fragmentShader:`
      varying vec2 st,screen;
      varying vec2 bank;
      uniform vec3 keyLight;
      void main(){
        float edge=min(st.y,1.-st.y);
        float bevel=1.-smoothstep(0.,.048,edge);
        float sky=1.-smoothstep(.04,.76,abs(screen.x+.49+.58*screen.y));
        float band=1.-smoothstep(.0,.115,abs(screen.x+.63+.58*screen.y));
        float fade=smoothstep(-1.1,-.52,screen.y);
        vec3 tone=mix(vec3(.205,.296,.44),vec3(.40,.566,.775),.24+.38*sky+.085*band);
        tone+=bevel*vec3(.09,.12,.14)+vec3(.076,.09,.12)*band;
        float hairline=1.-smoothstep(.0,.018,abs(edge-.047));
        float box=1.-smoothstep(.018,.046,abs(screen.x+.54*screen.y+.41));
        float secondary=1.-smoothstep(.0,.017,abs(screen.x+.54*screen.y+.49));
        tone+=vec3(.28,.38,.44)*(hairline+.56*box+.33*secondary)*(.34+.66*sky);
        tone-=vec3(.103,.12,.146)*(1.-smoothstep(.0,.065,abs(edge-.098)));
        float sweep=keyLight.y*(1.-smoothstep(.0,.17,abs(st.x-.09*st.y-keyLight.x)));
        float thread=1.-smoothstep(.0,.012,min(st.x,1.-st.x));
        tone+=vec3(.145,.22,.32)*(sweep+.43*thread);
        float lamp=max(0.,bank.y);
        float depth=smoothstep(.0,3.6,bank.x);
        float glint=pow(max(0.,1.-abs(st.x-.15-.039*bank.x)),8.);
        tone+=vec3(.14,.23,.27)*glint*(.29+.74*lamp);
        tone=mix(tone,vec3(.088,.16,.25),depth*.8);
        tone+=vec3(.56,.63,.68)*lamp*(.42+.46*bevel);
        gl_FragColor=vec4(tone,(.26+.097*sky+.19*bevel+.16*lamp+.21*hairline)*(.51+.49*fade));
      }`
  }))
  const unprinted=keep(new T.CircleGeometry(.462,80).translate(.051,0,.002))
  const blankDisc=keep(new T.ShaderMaterial({
    vertexShader:discVertex,fragmentShader:`
      varying vec2 st;
      void main(){
        vec2 p=2.*st-1.;
        float rr=dot(p,p);
        vec3 c=mix(vec3(.031,.05,.093),vec3(.097,.145,.215),smoothstep(.09,.99,st.y));
        c+=vec3(.122,.163,.212)*smoothstep(.924,.956,rr);
        gl_FragColor=sRGBTransferEOTF(vec4(c,1.));
        #include <colorspace_fragment>
      }`
  }))
  function material(glass:boolean, cover:boolean, array:boolean, spine:T.Texture|null=null,stock=false) {
    if(cover&&!glass)printMap??=keep(casePrint())
    if(cover&&glass&&!stock)etched??=keep(glassEtching())
    if(!stock&&!cover)backMap??=keep(casePrint(true))
    return keep(new T.ShaderMaterial({
      defines:{...(stock?{STOCK:1}:{}),...(glass?{GLASS_CASE:1}:{}), ...(cover?{COVER:1}:{}), ...(array?{ARRAY_LOD:1}:{WITH_ART:1})},
      uniforms:{keyLight,highlight:{value:1},lamp:{value:0},clarity:{value:1},printMap:{value:(glass?etched:printMap)??null},backMap:{value:backMap??null},sideMap:{value:spine},hasSpine:{value:spine?1:0}},
      vertexShader,fragmentShader,transparent:cover,depthWrite:!cover
    }))
  }
  function makeCase(glass:boolean, spine:T.Texture|null=null, face:T.Texture|null=null, detail=false) {
    const group=new T.Group()
    const geo=themes[+glass]
    const casing=new T.Mesh(detail?geo.body:geo.low,material(glass,false,false,spine,!detail))
    casing.name='carrier'
    group.add(casing)
    const record=new T.Mesh(plate,keep(new T.ShaderMaterial({
      vertexShader:discVertex, fragmentShader:discFragment,
      defines:glass?{GLASS_CASE:1}:{}, uniforms:{clarity:{value:1},imageMap:{value:face},hasFace:{value:face?1:0}}
    })))
    record.name='disc'
    record.position.set(glass?.051:.002,0,glass&&!detail?.002:.043)
    if (!glass) record.scale.setScalar(.934)
    record.visible=!!face
    group.add(record)
    const lid=new T.Mesh(detail?geo.study:geo.cover,material(glass,true,false,null,!detail))
    lid.name='cover'
    group.add(lid)
    if(glass&&!detail)group.add(new T.Mesh(rail,railMaterial))
    group.userData.light=(h:number,lamp:number)=>{
      casing.material.uniforms.highlight.value=h
      casing.material.uniforms.lamp.value=lamp
      record.visible=glass||h>.01
      record.material.uniforms.hasFace.value=glass?.28+.72*h:h
      lid.visible=h>.01
    }
    group.userData.reveal=(clarity:number)=>{
      lid.material.uniforms.clarity.value=clarity
      record.material.uniforms.clarity.value=clarity
    }
    group.userData.setArtwork=(side:T.Texture|null, art:T.Texture|null)=>{
      casing.material.uniforms.sideMap.value=side
      casing.material.uniforms.hasSpine.value=side?1:0
      record.visible=!!art
      record.material.uniforms.imageMap.value=art
      record.material.uniforms.hasFace.value=art?1:0
    }
    return group
  }
  function makeRack(glass:boolean, transforms:T.Matrix4[],overview=false) {
    const group=new T.Group()
    function batch(geo:T.BufferGeometry,mat:T.Material){
      const mesh=keep(new T.InstancedMesh(geo,mat,transforms.length))
      transforms.forEach((matrix,i)=>mesh.setMatrixAt(i,matrix))
      mesh.instanceMatrix.needsUpdate=true
      mesh.computeBoundingSphere()
      group.add(mesh)
    }
    const housing=material(glass,false,true,null,true)
    if(overview)housing.defines.OVERVIEW=1
    batch(overview?themes[+glass].overview:themes[+glass].low,housing)
    if(glass){
      batch(rail,railMaterial)
      batch(unprinted,blankDisc)
    }
    return group
  }
  // One thumbnail sheet shared by all unselected discs. Light pulses are
  // carried on the same per-instance channels as the spine and top rail.
  function sleeveMaterial(prints:T.Texture){
    return keep(new T.ShaderMaterial({
      uniforms:{prints:{value:prints}},
      vertexShader:`
        varying vec2 st,tile;
        varying vec3 bank;
        void main(){
          float n=floor(instanceColor.x*32.);
          tile=vec2(mod(n,8.),floor(n/8.));
          bank=vec3(instanceMatrix[3].x/1.39,instanceColor.y,instanceColor.z);
          st=uv;
          gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);
        }`,
      fragmentShader:`
        varying vec2 st,tile;
        varying vec3 bank;
        uniform sampler2D prints;
        void main(){
          vec2 p=2.*st-1.;
          float radius=length(p);
          float lamp=max(0.,bank.y);
          float behind=smoothstep(.0,3.65,bank.x);
          float fresnel=1.-smoothstep(.0,.34,abs(p.x+.36*p.y+.23));
          float rim=smoothstep(.956,.977,radius);
          vec3 ink=sRGBTransferOETF(texture2D(prints,(tile+st*.97+.015)/vec2(8.,4.))).rgb;
          float mask=smoothstep(.0,.09,bank.z);
          vec3 base=mix(vec3(.027,.046,.085),vec3(.085,.132,.202),st.y);
          vec3 c=base+ink*mask*(.29+.25*lamp)*(.60+.4*st.y);
          c+=vec3(.027,.063,.098)*fresnel*st.y;
          float window=1.-smoothstep(.02,.18,abs(p.x+.39*p.y-.58));
          c+=vec3(.059,.092,.126)*window*st.y;
          c*=.70+.30*smoothstep(.38,.98,st.y);
          c*=1.-.5*smoothstep(.83,.962,radius);
          vec3 silver=vec3(.23,.342,.463)+vec3(.31,.39,.46)*fresnel;
          c=mix(c,silver,rim);
          c=mix(c,vec3(.041,.071,.121),.71*behind);
          c+=lamp*vec3(.29,.43,.54)*(.36+.64*rim);
          c*=.62+.38*smoothstep(-1.6,-.06,bank.x);
          gl_FragColor=vec4(c,1.);
        }`
    }))
  }
  function makeShelf(glass:boolean,capacity:number,atlas:T.Texture,prints:T.Texture){
    const group=new T.Group()
    const housing=material(glass,false,false,atlas,true)
    Object.assign(housing.uniforms,sun.uniforms)
    housing.defines.LABEL_ATLAS=1
    housing.uniforms.highlight.value=0
    const body=keep(new T.InstancedMesh(themes[+glass].low,housing,capacity))
    const batches:T.InstancedMesh[]=[body]
    if(glass){
      batches.push(keep(new T.InstancedMesh(unprinted,sleeveMaterial(prints),capacity)))
      batches.push(keep(new T.InstancedMesh(rail,railMaterial,capacity)))
    }
    const data=new T.Color()
    body.setColorAt(0,data)
    body.instanceColor!.setUsage(T.DynamicDrawUsage)
    for(const batch of batches){
      batch.instanceColor=body.instanceColor
      batch.instanceMatrix=body.instanceMatrix
      batch.instanceMatrix.setUsage(T.DynamicDrawUsage)
      batch.frustumCulled=false
      group.add(batch)
    }
    let count=0
    return {group,begin(){count=0},add(matrix:T.Matrix4,tile:number,lamp:number,ink=1){
      sun.add(matrix)
      body.setMatrixAt(count,matrix)
      body.setColorAt(count,data.setRGB(tile,lamp,ink))
      count++
    },end(){
      group.visible=count>0
      if(!count)return
      for(const batch of batches){
        batch.count=count
        batch.boundingSphere=null
      }
      body.instanceMatrix.needsUpdate=true
      body.instanceColor!.needsUpdate=true
    }}
  }
  // Soft projected contact shadow. The single quad is limited to the
  // footprint of the case, and shares its pose even when turned by hand.
  function makeShadow(){
    const mat=keep(new T.ShaderMaterial({
      transparent:true,depthWrite:false,side:T.DoubleSide,forceSinglePass:true,
      uniforms:{opacity:{value:0}},
      vertexShader:`
        varying vec2 panel;
        void main(){
          panel=position.xy;
          gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        }`,
      fragmentShader:`
        varying vec2 panel;
        uniform float opacity;
        void main(){
          vec2 d=abs(panel)-vec2(.62,.45);
          float outer=length(max(d,0.));
          float core=1.-smoothstep(.018,.12,outer);
          float penumbra=1.-smoothstep(.0,.26,outer);
          gl_FragColor=vec4(.062,.05,.043,opacity*(.5*core+.5*penumbra));
        }`
    }))
    return new T.Mesh(keep(new T.PlaneGeometry(1.77,1.43)),mat)
  }
  return {sun,makeCase,makeRack,makeShelf,makeShadow,keyLight:keyLight.value,dispose(){
    resources.forEach(item=>item.dispose())
    resources.clear()
  }}
}
