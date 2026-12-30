/**
 * Optical archive cases. The original, unbranded GLB hardware has been
 * quantized by tools/optics-pack.py. See /rhine/LICENSE.txt.
 * Coordinates: +Y up, +Z cover, -X spine, centered on the closed case.
 */
import * as T from 'three'
import {pivotX,pivotZ,type AssemblyPose} from './assembly'
import {glassCapture,studioMap,studioRollOff,studioShader} from './studio'
import paperURL from '../../tools/optics-parts-paper.bin?url'
import glassURL from '../../tools/optics-parts-glass.bin?url'

import {cartridgeParts,machinedMetal,shelfParts,fetchBinary} from './cartridge'
import type {RecordInfo} from './library'
import {blueprint} from './backplate'
import {fittings,glassEtching} from './engraving'
import {labMark,transfer} from './opticalInk'
import {discVertex,discFragment,makeDiscPlate} from './discPlate'
import {buildCarrier,makeRail,type Part} from './carrier'
import {makeRackLight,shadowVertex,shadowProject,shadowFragment} from './rackLight'
const empty = (): Part => ({p:[], n:[], tag:[], idx:[]})

function decodeShell(bytes:Uint8Array,glass:boolean) {
  const source=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
  const count=source.getUint32(0,true),indices=source.getUint32(4,true)
  if(!count||!indices||indices%3||8+count*10+indices*2!==bytes.length)throw Error('Invalid shell')
  const body=empty()
  let offset=8
  for(let i=0;i<count;i++,offset+=10){
    body.tag.push(source.getUint8(offset+9))
    for(let d=0;d<3;d++){
      const pos=source.getInt16(offset+2*d,true)/(11900*3.7)
      body.p.push(pos+(glass&&d===2?.0057:0))
      body.n.push(source.getInt8(offset+6+d)/127)
    }
  }
  for(let i=0;i<indices;i++,offset+=2){
    const idx=source.getUint16(offset,true)
    if(idx>=count)throw Error('Invalid shell index')
    body.idx.push(idx)
  }
  return body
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
  uniform float pinRetraction;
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
    if(layerId==16.)pt.y-=sign(position.y)*pinRetraction;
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
  ${studioShader}
  varying vec3 P,N,V;
  varying float layer;
  varying vec2 screen;
  uniform sampler2D printMap;
  uniform sampler2D backMap;
  uniform sampler2D sideMap;
  uniform float hasSpine;
  // xyz = travelling strip position, sweep strength, pointer emphasis.
  uniform vec3 keyLight;
  uniform float highlight,inspect,ghost;
  uniform vec4 probeLight,instrument;
  uniform vec2 probeSlip;
  uniform float signal;
  uniform float open;
  #if defined(GLASS_CASE) && defined(COVER)
    uniform sampler2D glassBuffer;
    uniform vec4 captureRect;
    uniform float liveGlass;
  #endif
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
  #ifndef GLASS_CASE
    // Microfibres follow the local grain of the stock. Fade each octave
    // before it falls below pixel size, especially on the distant rows.
    float vellum(vec2 point){
      vec2 grain=vec2(point.x+.056*point.y,point.y)*vec2(133.,362.);
      vec2 footprint=fwidth(grain);
      vec2 cell=floor(grain);
      float fibres=fract(52.982*fract(dot(cell,vec2(.06711,.00584))))-.5;
      float fleck=fract(73.07*fract(dot(floor(grain*2.),vec2(.0781,.0167))))-.5;
      float size=max(footprint.x,footprint.y);
      return .039*fibres*(1.-smoothstep(.48,1.4,size))
            +.023*fleck*(1.-smoothstep(.28,.7,size));
    }
  #endif
  void main(){
    vec3 n=normalize(N);
    vec3 eye=normalize(V);
    vec3 r=reflect(-eye,n);
    float rim=pow(1.-clamp(dot(n,eye),0.,1.),3.);
    float panel=exp(-pow(abs((r.x+r.y*.42+.53)*3.),2.));
    float light=clamp(dot(n,normalize(vec3(-.48,.69,.59))),0.,1.);
    vec2 deltaLight=(screen-probeLight.xy)*vec2(1.36,1.);
    vec2 slip=probeSlip*vec2(1.36,1.);
    float travel=dot(slip,slip);
    vec2 head=deltaLight-slip*clamp(dot(slip,deltaLight)/(.001+travel),0.,1.);
    float spot=probeLight.z*exp(-4.9*dot(head,head));
    float traceX=deltaLight.x-.39*deltaLight.y+.065*r.x;
    float reflector=spot*(1.-smoothstep(.003,.068+travel*.39,abs(traceX)));
    #ifdef GLASS_CASE
      vec3 lampTint=vec3(.49,.8,1.);
    #else
      vec3 lampTint=vec3(.62,.49,.32);
    #endif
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
      // The printed face, inner glazing and return have distinct finishes.
      float band=st.x-.42*st.y+.31*r.x-.12*r.y;
      float pass=st.x-.28*st.y-keyLight.x;
      float glint=keyLight.y*(1.-smoothstep(.006,.125,abs(pass)));
      float filament=keyLight.y*lineAt(pass+.076,.0023);
      float strip=1.-smoothstep(.025,.18,abs(band-.12));
      float stripEdge=1.-smoothstep(.0,.026,abs(band-.245));
      float edgeDist=min(.6757-abs(P.x),.5-abs(P.y));
      #ifdef GLASS_CASE
        vec2 q=abs(P.xy-vec2(.073,0.))-vec2(.5875,.485);
        edgeDist=.015-length(max(q,0.))-min(max(q.x,q.y),0.);
      #endif
      float polished=lineAt(edgeDist-.005,.0011);
      polished=max(polished,lineAt(edgeDist-.011,.00043)*.42);
      #ifdef GLASS_CASE
        color=mix(vec3(.31,.53,.78),vec3(.86,.957,1.),strip*.76+stripEdge*.21);
        alpha=.028+.037*panel+.29*rim+.32*polished+.119*strip+.046*stripEdge;
        alpha+=.17*(1.-smoothstep(0.,.024,edgeDist));
        float frosted=0.;
        #ifdef STOCK
          // The raised case uses a single low-resolution transfer shared
          // by the rack. No extra decals are drawn for the background rows.
          if(layer<.5&&P.z>.052){
            frosted=texture2D(printMap,st).a;
            color=mix(color,vec3(.76,.87,.97),frosted);
            alpha=mix(alpha,.42+.29*glint+.23*spot,frosted);
          }
        #else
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
          // The logo is acid-frosted, while the registration lines use ink.
          // Read the inner print from the other side when the hinge unfolds.
          bool inside=P.z<.051;
          if(layer<.5&&(P.z>.052||(inside&&open>.02))){
            vec2 uv=inside?vec2(1.094-st.x,st.y):st;
            vec4 marks=texture2D(printMap,uv);
            float density=marks.a*(inside?open*.81:1.);
            float logo=step(.79,uv.x)*step(uv.x,.93)*step(.796,uv.y)*step(uv.y,.92);
            frosted=logo*density;
            float glancing=clamp(.16+.33*sky+.45*glint+.41*reflector+.3*rim+.21*spot,0.,1.);
            vec3 glaze=mix(vec3(.57,.73,.87),vec3(.93,.99,1.),glancing);
            color=mix(color,mix(encoded(marks.rgb),glaze,logo),density);
            alpha=mix(alpha,1.,density*(1.-logo*(.69-.59*glancing)));
          }
        #endif
      #else
        #ifdef STOCK
          if(layer>.5&&layer<2.5)discard;
        #endif
        color=vec3(.975,.959,.935);
        alpha=.246+.081*panel+.21*rim+.17*polished+.082*strip+.029*stripEdge;
        #ifdef STOCK
          color=mix(vec3(.77,.619,.461),vec3(.998,.911,.775),.76*y-.14*P.x);
          alpha=.596+.106*strip-.094*keyLight.z;
          color+=vec3(.071,.058,.029)*smoothstep(.91,.998,y);
        #endif
        vec4 ink=texture2D(printMap,st);
        float fibres=vellum(P.xy);
        color+=fibres*(1.+.44*spot);
        alpha+=.65*fibres;
        #ifndef STOCK
          if(layer<.5&&P.z<=.051&&open>.02){
            float ring=length((st-vec2(.49,.5))*vec2(1.35,1.));
            float score=lineAt(ring-.39,.00095)+lineAt(ring-.404,.0014);
            float tick=lineAt(ring-.373,.004)*step(.46,cos(atan(st.y-.5,(st.x-.49)*1.35)*72.));
            float printWeight=open*clamp(score+.8*tick,0.,1.);
            alpha+=.36*printWeight;
            color=mix(color,vec3(.64,.47,.28),printWeight*.79);
            vec2 rev=vec2(1.065-st.x,st.y);
            if(rev.x>.715&&rev.y>.773){
              float foil=texture2D(printMap,rev).a*open;
              color=mix(color,vec3(.27,.215,.16),foil*.72);
              alpha=mix(alpha,1.,foil*.78);
            }
          }
        #endif
        if(ink.a>.001 && layer<.5&&P.z>.052){
          float seal=step(.715,st.x)*step(.773,st.y);
          vec3 pigment=mix(encoded(ink.rgb),vec3(.16,.131,.109)+vec3(.43,.33,.21)*(strip+.6*glint+spot*.34),seal);
          color=mix(color,pigment+fibres*(.53+.89*seal),ink.a);
          alpha=mix(alpha,1.,ink.a);
        }
      #endif
      vec3 sourceLight=vec3(.956,.979,1.);
      float gleam=glint*.19+.25*filament;
      color=mix(color,sourceLight,gleam);
      alpha=min(1.,alpha+gleam*.55);
      #ifndef STOCK
        alpha+=.07*(1.-clarity);
        // A second, displaced reflection at the cut edge of the lid.
        float bevel=1.-smoothstep(.0,.026,edgeDist);
        float reflection=st.x-.41*st.y+.23*r.x-.11*r.y;
        float returnLight=1.-smoothstep(.012,.16,abs(reflection-.59));
        float trace=lineAt(reflection-.488,.004)+.52*lineAt(reflection-.47,.0015);
        color+=.018*strip+vec3(.26,.37,.42)*(trace+.47*returnLight)*open;
        alpha+=open*(.20*bevel+.12*returnLight+.29*trace+.36*polished);
        #ifndef GLASS_CASE
          float seal=lineAt(edgeDist-.023,.0013)+.54*lineAt(edgeDist-.028,.0006);
          float shade=clamp(.33+.57*bevel+.46*seal-.38*returnLight,0.,1.);
          color=mix(color,vec3(.53,.43,.325),open*shade);
          alpha+=open*(.14*bevel+.25*seal);
        #endif
        alpha=min(1.,alpha);
      #endif
      #ifdef GLASS_CASE
        // Travel along the actual perimeter in order: spine, top rail,
        // outer edge, lower return. Distances are in cassette heights.
        vec2 edgeUV=clamp(vec2(P.x+.53,y),vec2(0.),vec2(1.206,1.));
        vec2 gap=min(edgeUV,vec2(1.206,1.)-edgeUV);
        float arc=gap.x<gap.y?(edgeUV.x<.6?edgeUV.y:3.206-edgeUV.y):
          (y>.5?1.+edgeUV.x:4.412-edgeUV.x);
        float lead=probeLight.w*5.55-.25-arc;
        float pulse=smoothstep(-.15,.0,lead)*(1.-smoothstep(.04,.86,lead));
        float fiber=exp(-96.*abs(edgeDist-.006));
        color+=lampTint*(fiber*(1.32*pulse+.42*spot)+.23*reflector);
        alpha+=fiber*(.68*pulse+.14*spot)+.075*reflector;
        float wall=step(1.5,layer);
        float inner=step(.5,layer)-wall;
        float incidence=clamp(abs(dot(eye,n)),0.,1.);
        float fresnel=(1.-incidence)*(1.-incidence);
        float rolled=1.-smoothstep(.001,.017,abs(edgeDist));
        // Refraction bounds the path through the flat face, whereas a
        // ray travelling along the lip passes through the full side wall.
        float cosInside=sqrt(1.-(1.-incidence*incidence)/(1.49*1.49));
        float pathLength=.019/cosInside+(.14*wall+.092*rolled)/max(.28,incidence);
        vec3 absorption=exp(-vec3(2.42,.91,.39)*pathLength);
        // Internal wall viewed through the face, critical angle for a clear resin.
        float trapped=smoothstep(.69,.79,1.-incidence*incidence)*max(wall,rolled);
        vec3 innerRay=reflect(r,normalize(vec3(.18,.06,1.)));
        color+=softbox(innerRay,1.2)*vec3(.19,.35,.48)*trapped;
        alpha+=.22*trapped;
        vec3 skyLight=softbox(r,1.55+2.35*frosted);
        vec3 moving=carriage(r,screen,keyLight,probeLight);
        skyLight+=moving*(.53+.43*rolled);
        float textureGrain=sin(P.y*1320.+34.*sin(7.*P.x))*sin(P.x*149.);
        float scuff=pow(abs(textureGrain),10.)*(1.-smoothstep(.001,.004,fwidth(P.y)));
        float scratch=P.y+.14*P.x+.00015*sin(482.*P.x);
        float polish=lineAt(scratch-.26,.00022)*(1.-smoothstep(.015,.082,abs(P.x+.29)));
        float mould=(.5+.5*sin(343.*P.x+sin(347.*P.y)*2.))*(1.-smoothstep(.004,.011,fwidth(P.x)));
        float hair=lineAt(P.y-.18*P.x+.33,.00033)*(1.-smoothstep(.02,.16,abs(P.x-.23)));
        color+=skyLight*(polish*.32+.19*hair+wall*.041*mould);
        #ifndef STOCK
          // Short polishing marks in lid coordinates. Fade before their
          // pitch becomes subpixel so the back rows remain quiet.
          vec2 brushUV=vec2(P.x,P.y+.11*P.x)*vec2(8.,64.);
          vec2 grainCell=floor(brushUV);
          vec2 grainUV=fract(brushUV)-.5;
          float seed=fract(52.982*fract(dot(grainCell,vec2(.06711,.00584))));
          float width=max(.02,fwidth(brushUV.y));
          float marks=1.-smoothstep(.0,width,abs(grainUV.y+grainUV.x*(seed-.5)*.84));
          marks*=smoothstep(.69,.96,seed)*(1.-smoothstep(.08,.48,abs(grainUV.x)));
          marks*=1.-smoothstep(.06,.28,width);
          color+=skyLight*marks*.17;
          color+=frosted*(.036*textureGrain*(1.-smoothstep(.001,.003,fwidth(P.y)))+.08*moving);
        #endif
        alpha+=polish*.064;
        // Secondary return from the inside wall sits behind the bright
        // outer glint. Both are projected from the same moving softbox.
        float backTrace=1.-smoothstep(.004,.042,abs(traceX+.024+.045*r.y+.016*rolled));
        color=(color+lampTint*backTrace*spot*(.12+.28*rolled))*absorption+skyLight*(.13+.24*fresnel+.16*scuff)*(1.-.68*frosted);
        alpha+=.044*spot*backTrace;
        alpha+=.10*scuff*rim;
        float sealShade=exp(-78.*abs(edgeDist-.01));
        color*=1.-.28*sealShade*(1.-open);
        alpha+=max(0.,skyLight.b-.44)*(.085+.24*wall);
        float glow=exp(-52.*abs(edgeDist-.007))*(.32+.68*glint);
        color+=vec3(.20,.43,.62)*glow;
        alpha=clamp(alpha*(1.-.87*inner)+.08*wall+.14*glow,0.,1.);
        if(liveGlass>.5&&inner<.5){
          vec2 uv=(gl_FragCoord.xy-captureRect.xy)/captureRect.zw;
          vec2 pixels=1./vec2(textureSize(glassBuffer,0));
          // Snell offset through two clear skins, with separate dispersion
          // near the polished edge. Reflect the opposite side of the rack.
          vec3 ray=refract(-eye,faceforward(n,-eye,n),1./1.49);
          vec2 shift=ray.xy*pixels*(1.65+8.8*wall+5.*fresnel+3.*rolled)/cosInside;
          float spread=.026+.115*smoothstep(.04,.33,pathLength);
          vec4 through=texture2D(glassBuffer,uv+shift);
          through.r=texture2D(glassBuffer,uv+shift*(1.+spread)).r;
          through.b=texture2D(glassBuffer,uv+shift*(1.-spread)).b;
          vec2 reflected=clamp(uv+vec2(-.18,.115)*r.xy+vec2(.04,.07)+shift*.38,.01,.99);
          vec3 env=texture2D(glassBuffer,reflected).rgb;
          float reflection=(.082+.35*fresnel+.21*wall+.07*rolled)*(1.-alpha)*(1.-.79*frosted);
          vec3 tint=mix(color,env+vec3(.075,.145,.24),reflection);
          tint+=moving*absorption*(.12*trapped+.07*backTrace*spot)*(1.-frosted);
          through.rgb*=mix(vec3(1.),absorption,.55);
          float weight=(1.-alpha)*through.a*(.89+.09*wall);
          color=(tint*alpha+through.rgb*weight)/max(.001,alpha+weight);
          alpha+=weight;
        }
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
        float contactShadow=1.-smoothstep(.478,.513,footprint);
        color*=1.-mix(.38*contactShadow,.08*(1.-smoothstep(.38,.56,footprint)),open);
        color+=open*.16*lineAt(footprint-.485,.0016);
        color*=.89+.11*smoothstep(.0,.065,min(.50-abs(P.y),.67-abs(P.x)));
        vec2 latch=max(abs(P.xy-vec2(-.436,.498))-vec2(.082,.008),vec2(0.));
        color*=1.-.45*exp(-64.*length(latch));
        vec2 joint=max(abs(vec2(P.x+.55,abs(P.y)-.338))-vec2(.015,.085),0.);
        color*=1.-.37*exp(-62.*length(joint));
        float seatShadow=exp(-57.*abs(footprint-.469));
        color*=1.-seatShadow*.33*(1.-open);
        color*=1.-.18*exp(-70.*abs(footprint-.462+.009*dot(probeLight.xy,P.xy)))*spot*(1.-open);
        #ifdef GLASS_CASE
          // Focus the light passing through the curved lip onto the seat.
          float focus=footprint-.479+.016*dot(P.xy,head)+.006*(st.x-keyLight.x);
          float caustic=lineAt(focus,.0016)+.36*lineAt(focus-.006,.002);
          float stripLight=keyLight.y*(1.-smoothstep(.02,.25,abs(st.x-keyLight.x)));
          color+=lampTint*caustic*(.22*stripLight+.14*spot+.2*reflector)*(1.-open);
        #endif
        // In the exploded view the tooling diagram is visible through
        // the web of the tray. Fade it out as the tray returns to its seat.
        if(P.z>-.044 && open>0.){
          vec2 uv=(st-vec2(.53,.50))/vec2(.77,.72)+.5;
          float diagram=texture2D(backMap,clamp(uv,0.,1.)).a;
          float tick=1.-smoothstep(.41,.45,footprint);
          float register=lineAt(footprint-.423,.0018)+lineAt(footprint-.446,.001);
          float hatch=step(.38,footprint)*tick*pow(abs(cos(48.*atan(P.y,P.x-.03))),8.);
          #ifdef GLASS_CASE
            vec3 etch=vec3(.41,.72,.98);
          #else
            vec3 etch=vec3(.23,.138,.069);
          #endif
          color=mix(color,etch,open*(.63*diagram*tick+.31*register+.38*hatch));
        }
        if(P.z<-.044){
          vec4 ink=texture2D(backMap,vec2(1.-st.x,st.y));
          ink.a*=step(st.y,.956);
          float margin=min(.646-abs(P.x),.475-abs(P.y));
          float press=length(P.xy);
          float hatch=pow(.5+.5*cos(atan(P.y,P.x)*180.),4.)*lineAt(press-.429,.004);
          color*=1.-.39*exp(-68.*abs(margin));
          color+=vec3(.09,.13,.16)*(hatch+lineAt(press-.423,.0011));
          color+=softbox(r,3.)*(.17+.21*rim)+.0034*sin(P.y*505.+P.x*63.);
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
        vec2 socketAO=max(abs(P.xz-vec2(-.445,-.016))-vec2(.086,.027),vec2(0.));
        color*=1.-.55*exp(-107.*length(socketAO));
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
            // The short foil band follows the indexed tile, independent of
            // changes to the length of the neighbouring project title.
            float foil=step(.918,uv.y)*step(uv.y,1.)*smoothstep(.0,.005,mask);
            float shine=1.-smoothstep(.01,.18,abs(screen.x-.35*screen.y+.4*r.x+.16));
            color+=lampTint*foil*(.032+.147*shine+.092*spot);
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
        if(P.z<-.048&&abs(P.x-.499)<.074&&abs(P.y+.44)<.016){
          vec2 serial=vec2((.573-P.x)/.148,(P.y+.456)/.032);
          float ink=texture2D(backMap,vec2(.01+.196*serial.x,.958+.041*serial.y)).a;
          color=mix(color,vec3(1.,.754,.387),ink);
        }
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
        // Diffuse glow down the selected spine, with a sharp travelling
        // reflection and a dimmer parallel return across the shoulders.
        float reflection=st.x-.21*st.y+.17-keyLight.x;
        float catchLight=1.-smoothstep(.006,.071,abs(reflection));
        float second=1.-smoothstep(.003,.014,abs(reflection+.081));
        float bloom=exp(-18.*abs(y-.978))*max(lamp,0.);
        #ifdef GLASS_CASE
          vec3 beamColor=vec3(.38,.67,1.);
        #else
          vec3 beamColor=vec3(1.,.786,.452);
        #endif
        color+=beamColor*(.21*bloom+.16*travelling*keyLight.y*upper*max(lamp,0.));
        color+=vec3(.76,.89,1.)*(catchLight+.51*second)*keyLight.y*upper*(.064+.23*max(lamp,0.));
        #if defined(WITH_ART) && !defined(LABEL_ATLAS)
          float led=lineAt(y-.974,.004)*smoothstep(-.029,-.023,P.z)*(1.-smoothstep(.022,.029,P.z));
          if(P.x<-.673)color=mix(color,mix(vec3(.66,.89,1.),vec3(1.,.56,.095),signal),led*clamp(.58+.34*keyLight.z+.45*signal,0.,1.));
        #endif
        #ifdef GLASS_CASE
          color+=vec3(.11,.16,.24)*max(lamp,0.)*upper;
          float shaft=screen.x-.54*screen.y+.52;
          color+=vec3(.034,.066,.10)*(1.-smoothstep(.025,.235,abs(shaft)))*upper;
          color+=vec3(.016,.034,.064)*falloff;
          color*=1.-.32*slotShade;
        #else
          float contact=1.-smoothstep(.0,.095,.674-abs(P.x));
          float slat=screen.x-.52*screen.y+.5;
          float sunbeam=1.-smoothstep(.044,.18,abs(slat));
          float penumbra=1.-smoothstep(.01,.047,abs(slat-.223));
          color*=.891+.079*falloff+.024*upper-.12*slotShade;
          color+=vec3(.075,.065,.046)*upper*(sunbeam+.55*penumbra);
          color-=vec3(.066,.074,.085)*contact*(1.-upper);
          color+=max(lamp,0.)*vec3(.127,.106,.082)*upper;
          // Object-space grain stays attached to the paper when moving.
          color+=vellum(vec2(P.x+P.z*.3,y+P.z))*(.85+.58*upper);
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
    #ifdef COVER
      // Hinge cheeks and their rotating links are opaque, even on glass.
      if(layer>2.5){
        color=vec3(.16,.22,.30)+light*vec3(.37,.43,.48)+.46*softbox(r,2.);
        color+=vec3(.34,.19,.04)*lineAt(abs(P.y)-.338,.003);
        alpha=1.;
      }
    #endif
    #ifdef STOCK
      float skirt=smoothstep(.74,.99,y);
      float brushed=sin((P.y+P.z)*1480.+r.x*31.)*.008*(1.-smoothstep(.0008,.002,fwidth(P.y+P.z)));
      color+=lampTint*skirt*spot*(brushed+.075*exp(-62.*abs(traceX+.041)));
      color+=lampTint*((.058+.095*skirt)*spot+(.11+.19*skirt)*reflector);
      color*=1.-.063*spot*(1.-smoothstep(-.08,.14,deltaLight.x+.22*deltaLight.y));
      #ifdef LABEL_ATLAS
        float wake=exp(-12.*abs(screen.x-probeLight.x-.29*(screen.y-probeLight.y)));
        color+=lampTint*.21*wake*skirt*probeLight.z;
        #ifdef GLASS_CASE
          float rayLine=screen.y-.34*screen.x-.12*sin(screen.x*7.+probeLight.x*3.)-.21*probeLight.y;
          color+=lampTint*spot*(.26*exp(-155.*abs(rayLine))+.14*exp(-93.*abs(rayLine-.026)));
        #endif
      #else
        float beacon=lineAt(y-.973,.004)*step(abs(P.z),.031)*step(P.x,-.666);
        color+=mix(vec3(.36,.64,.95),vec3(1.,.47,.06),signal)*beacon*(instrument.x+.67*instrument.z+.9*signal);
      #endif
    #else
      color+=lampTint*(.043*spot+.16*reflector)*(.4+rim);
    #endif
    #ifdef GLASS_CASE
      color=studioShoulder(color);
    #endif
    color+=inspect*vec3(.14,.34,.56)*(.26+.72*rim);
    gl_FragColor=sRGBTransferEOTF(vec4(clamp(color,0.,1.),alpha*(1.-.9*ghost)));
    #include <colorspace_fragment>
  }
`

function casePrint(back?:RecordInfo) {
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
    blueprint(ctx,back)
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
  if(!back)transfer(map,labMark,1238,174,223,128,.86,true)
  map.colorSpace=T.SRGBColorSpace; map.anisotropy=4
  return map
}

import {stamp,scanMaterial} from './opticalStudy'
export function createOptics(capacity:number) {
  const keyLight={value:new T.Vector3()},signal={value:0},readHead={value:-1}
  const probeLight={value:new T.Vector4(0,0,0,-1)},instrument={value:new T.Vector4()}
  const probeSlip={value:new T.Vector2()}
  const resources = new Set<{ dispose():void }>()
  const keep = <A extends { dispose():void }>(object:A) => {resources.add(object); return object}
  const sun=keep(makeRackLight(capacity))
  const studio={value:keep(studioMap())}
  const focusDepth={value:0},section={value:new T.Vector3()}
  let printMap:T.Texture|undefined,rackMark:T.CanvasTexture|undefined,lastSlug=''
  const editions=new Map<string,{back:T.Texture,front?:T.Texture,data:T.Texture}>()
  function edition(r:RecordInfo,glass:boolean){
    let maps=editions.get(r.slug)
    if(!maps){
      if(editions.size>=2){
        const [key,old]=editions.entries().next().value!
        old.data.dispose();old.back.dispose();old.front?.dispose()
        editions.delete(key)
      }
      maps={back:casePrint(r),data:stamp(r)}
    }
    if(glass)maps.front??=glassEtching(r.code)
    if(lastSlug!==r.slug||!editions.has(r.slug)){
      editions.delete(r.slug);editions.set(r.slug,maps)
      lastSlug=r.slug
    }
    return maps
  }
  const plate=keep(makeDiscPlate())
  const hardware=shelfParts()
  keep(hardware.clasp);keep(hardware.cover);keep(hardware.guide);keep(hardware.lite);keep(hardware.joint);keep(hardware.core);keep(hardware.bank);keep(hardware.sled)
  const themes=[false,true].map(glass=>{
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
    // The raised carrier needs a solid seat even before detail is loaded.
    const featured:Part={p:low.p.slice(),n:low.n.slice(),idx:low.idx.slice(),tag:low.tag.slice()}
    if(glass)block(featured,9,1.344,.018,.07,0,.489,-.009)
    fittings(featured,hardware.joint,glass,true)
    const overview=empty()
    block(overview,11,1.336,.995,.084)
    block(overview,9,1.35,.006,.092,0,.497,0)
    block(overview,10,.012,.994,.092,-.669,-.003,0)
    const shell=(body:Part)=>{
      block(body,2,1.335,.988,.006,0,0,-.0435)
      block(body,10,.016,.994,.092,-.668,-.002,0)
      // Both rails bridge into the backplate. Keep the forward lip
      // behind the lid, including at its farthest open position.
      for(const sign of [-1,1])block(body,9,1.346,.012,.071,0,sign*.494,-.009)
      block(body,12,.016,.978,.073,.661,0,-.008)
      block(body,12,.050,.108,.068,.631,0,-.009)
      block(body,12,.147,.054,.067,.568,.418,-.009)
      if(glass) block(body,10,.11,.996,.048,-.619,0,-.02)
      return keep(geometry(body))
    }
    const cover=glass?hardware.cover:keep(hardware.cover.clone())
    if(!glass){
      const p=cover.getAttribute('position')
      for(let i=0;i<p.count;i++){
        const x=p.getX(i)
        p.setX(i,x-.059*Math.min(1,(.676-x)/1.176))
      }
    }
    return {cover,featured:keep(geometry(featured)),low:keep(geometry(low)),overview:keep(geometry(overview)),shell}
  })
  // Each source has its own cache. Retry only missing assets and retain
  // the working half of the assembly when the other file is unavailable.
  const light=themes.map(({shell},i)=>{
    const body=empty()
    fittings(body,hardware.joint,!!i,true)
    return {body:shell(body)}
  })
  const basic=light.map(({body})=>({body,tray:hardware.lite,hub:hardware.core,complete:false}))
  const current=basic.slice()
  const originals:Part[]=[]
  let precision:Awaited<ReturnType<typeof cartridgeParts>>|undefined
  let pending:Promise<void>|undefined
  async function loadDetail(i:number){
    if(current[i].complete)return current[i]
    const oldShell=originals[i]
    await Promise.allSettled([
      originals[i]||fetchBinary(i?glassURL:paperURL).then(raw=>{originals[i]=decodeShell(raw,!!i)}),
      precision||(pending??=cartridgeParts().then(data=>{
        precision=data;keep(data.hinge);keep(data.tray);keep(data.hub)
      }).finally(()=>{pending=undefined}))
    ])
    const rotor=precision?.tray??hardware.lite
    if(oldShell===originals[i]&&current[i].tray===rotor)return current[i]
    const base=originals[i]
    const part=base?{p:base.p.slice(),n:base.n.slice(),idx:base.idx.slice(),tag:base.tag.slice()}:empty()
    fittings(part,precision?.hinge??hardware.joint,!!i,!precision)
    const body=themes[i].shell(part)
    if(current[i]!==basic[i]){
      current[i].body.dispose();resources.delete(current[i].body)
    }
    current[i]={body,tray:rotor,hub:precision?.hub??hardware.core,complete:!!base&&!!precision}
    return current[i]
  }
  const glassPass=glassCapture()
  const setLiveGlass=glassPass.enable
  // Keep transmissive rails in a second pass behind the selected lid.
  const rail=keep(makeRail())
  // Project one broad skylight across neighbouring rails. Narrow Fresnel
  // glints follow the rim without sampling a second scene or a blur buffer.
  const railMaterial=keep(new T.ShaderMaterial({
    transparent:true,depthWrite:false,uniforms:{keyLight,probeLight,probeSlip},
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
      ${studioRollOff}
      varying vec2 st,screen;
      varying vec2 bank;
      uniform vec3 keyLight;
      uniform vec4 probeLight;
      uniform vec2 probeSlip;
      void main(){
        float edge=min(st.y,1.-st.y);
        float bevel=1.-smoothstep(0.,.048,edge);
        float sky=1.-smoothstep(.04,.76,abs(screen.x+.49+.58*screen.y));
        float band=1.-smoothstep(.0,.115,abs(screen.x+.63+.58*screen.y));
        float fade=smoothstep(-1.1,-.52,screen.y);
        vec3 tone=mix(vec3(.205,.296,.44),vec3(.40,.566,.775),.24+.38*sky+.085*band);
        tone+=bevel*vec3(.09,.12,.14)+vec3(.076,.09,.12)*band;
        float hairline=1.-smoothstep(.0,.018,abs(edge-.047));
        float halo=exp(-10.*edge)*exp(-9.*abs(st.x-keyLight.x));
        tone+=vec3(.35,.61,.94)*halo*keyLight.y;
        float box=1.-smoothstep(.018,.046,abs(screen.x+.54*screen.y+.41));
        float secondary=1.-smoothstep(.0,.017,abs(screen.x+.54*screen.y+.49));
        tone+=vec3(.28,.38,.44)*(hairline+.56*box+.33*secondary)*(.34+.66*sky);
        tone-=vec3(.103,.12,.146)*(1.-smoothstep(.0,.065,abs(edge-.098)));
        float sweep=keyLight.y*(1.-smoothstep(.0,.17,abs(st.x-.09*st.y-keyLight.x)));
        float thread=1.-smoothstep(.0,.012,min(st.x,1.-st.x));
        float caustic=st.x-.09*st.y-keyLight.x;
        vec3 prism=1.-smoothstep(vec3(.0),vec3(.024),abs(caustic+vec3(.014,0.,-.014)));
        tone+=vec3(.145,.22,.32)*(sweep+.43*thread)+prism*.41*keyLight.y;
        float lamp=max(0.,bank.y);
        float depth=smoothstep(.0,3.6,bank.x);
        float glint=pow(max(0.,1.-abs(st.x-.15-.039*bank.x)),8.);
        tone+=vec3(.14,.23,.27)*glint*(.29+.74*lamp);
        tone=mix(tone,vec3(.088,.16,.25),depth*.8);
        float slot=screen.x-.54*screen.y+.52;
        float key=1.-smoothstep(.025,.22,abs(slot));
        float caustics=1.-smoothstep(.008,.044,abs(slot-.221));
        tone+=vec3(.33,.54,.68)*(key+.64*caustics)*(.58+.42*bevel);
        tone+=vec3(.56,.63,.68)*lamp*(.42+.46*bevel);
        vec2 offset=(screen-probeLight.xy-.32*probeSlip)*vec2(1.45,1.);
        float runner=probeLight.z*exp(-10.*dot(offset,offset));
        float causticEdge=offset.x-.39*offset.y+.026*bank.x;
        tone+=vec3(.16,.32,.48)*runner*bevel*(1.-smoothstep(.005,.044,abs(causticEdge)));
        // The inner lip projects a second, narrower stripe onto the rail.
        float iris=causticEdge+.037+.012*st.y+.019*(st.x-.5);
        float slit=1.-smoothstep(.002,.011+fwidth(iris),abs(iris));
        tone+=vec3(.18,.32,.45)*runner*slit*(.55+.45*bevel)*(1.-.72*depth);
        tone+=vec3(.15,.28,.4)*runner*(.13+.63*bevel+.48*hairline)*(1.-.65*depth);
        gl_FragColor=sRGBTransferEOTF(vec4(studioShoulder(tone),(.26+.097*sky+.19*bevel+.16*lamp+.21*hairline)*(.51+.49*fade)));
        #include <colorspace_fragment>
      }`
  }))
  // At 1280px the projected chord error is below .15px for these
  // background discs. The selected record uses its own revolved mesh.
  const unprinted=keep(new T.CircleGeometry(.462,72).translate(.051,0,.002))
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
    if(cover&&glass&&stock&&!rackMark){
      const label=document.createElement('canvas')
      label.width=432;label.height=320
      rackMark=keep(new T.CanvasTexture(label))
      transfer(rackMark,labMark,371,44,52,30)
    }
    const ink=cover?(glass&&stock?rackMark:glass?null:printMap):null
    return keep(new T.ShaderMaterial({
      defines:{...(stock?{STOCK:1}:{}),...(glass?{GLASS_CASE:1}:{}), ...(cover?{COVER:1}:{}), ...(array?{ARRAY_LOD:1}:{WITH_ART:1})},
      uniforms:{signal,keyLight,studio,probeLight,probeSlip,instrument,...glassPass.uniforms,ghost:{value:0},pinRetraction:{value:0},inspect:{value:0},open:{value:0},highlight:{value:1},lamp:{value:0},clarity:{value:1},printMap:{value:ink??null},backMap:{value:null},sideMap:{value:spine},hasSpine:{value:spine?1:0}},
      vertexShader,fragmentShader,transparent:cover,depthWrite:!cover
    }))
  }
  function makeCase(glass:boolean, spine:T.Texture|null=null, face:T.Texture|null=null, detail=false) {
    const group=new T.Group()
    const geo=themes[+glass]
    const casing=new T.Mesh(detail?light[+glass].body:geo.featured,material(glass,false,false,spine,!detail))
    casing.name='carrier'
    group.add(casing)
    const metal=keep(machinedMetal(glass,keyLight,studio,probeLight,instrument))
    const clasp=new T.Mesh(hardware.clasp,metal)
    clasp.name='clasp'
    casing.add(clasp)
    const record=new T.Mesh(plate,keep(new T.ShaderMaterial({
      vertexShader:discVertex, fragmentShader:discFragment,alphaToCoverage:true,
      defines:glass?{GLASS_CASE:1}:{}, uniforms:{readHead,dataFace:{value:null},keyLight,studio,probeLight,instrument,ghost:{value:0},inspect:{value:0},clarity:{value:1},imageMap:{value:face},hasFace:{value:face?1:0}}
    })))
    record.name='disc'
    record.position.set(glass?.051:.002,0,glass&&!detail?.002:.043)
    if (!glass) record.scale.setScalar(.934)
    record.visible=detail||!!face
    group.add(record)
    const lid=new T.Mesh(geo.cover,material(glass,true,false,null,!detail))
    lid.name='cover'
    if(glass){lid.layers.set(1);lid.renderOrder=2;lid.onBeforeRender=glassPass.capture}
    group.userData.unlock=(amount:number)=>{
      metal.uniforms.latch.value=T.MathUtils.clamp(amount,0,1)
    }
    group.add(lid)
    if(detail){
      const tray=new T.Mesh(hardware.lite,keep(machinedMetal(glass,keyLight,studio,probeLight,instrument)))
      const hub=new T.Mesh(hardware.core,keep(machinedMetal(glass,keyLight,studio,probeLight,instrument)))
      group.userData.install=({body,tray:rotor,hub:core}:Awaited<ReturnType<typeof loadDetail>>)=>{
        casing.geometry=body
        tray.geometry=rotor
        hub.geometry=core
      }
      tray.name='turntable';hub.name='hub'
      for(const node of [tray,hub]){
        node.position.x=record.position.x
        node.scale.copy(record.scale)
        group.add(node)
      }
      const pin=new T.Vector3(pivotX(glass),0,pivotZ)
      const axis=new T.Vector3(0,1,0)
      const parts=[casing,tray,hub,record,lid]
      group.userData.parts=parts
      parts.forEach((part,i)=>scanMaterial(part.material,['N','n','n','normalVS','N'][i],section,i))
      scanMaterial(metal,'n',section,0)
      let prior=-1,alone=false,scanning=false
      group.userData.isolate=(selected:number,solo:boolean)=>{
        const scan=section.value.z>0
        if(prior===selected&&alone===solo&&scanning===scan)return
        scanning=scan
        prior=selected;alone=solo
        parts.forEach((part,i)=>{
          const muted=selected>=0&&selected!==i
          part.visible=!muted||!solo
          const fade=(mat:T.ShaderMaterial,transparent:boolean)=>{
            mat.uniforms.ghost.value=+muted
            mat.transparent=transparent||muted||scan
            mat.depthWrite=!mat.transparent
          }
          fade(part.material,part===lid)
          if(i===0)fade(metal,false)
          if(part===record)record.material.alphaToCoverage=!muted&&!scan
        })
      }
      group.userData.highlight=(index:number)=>{
        parts.forEach((part,i)=>part.material.uniforms.inspect.value=+(i===index))
        metal.uniforms.inspect.value=+(index===0)
      }
      group.userData.separate=(pose:AssemblyPose)=>{
        lid.position.copy(pin).applyAxisAngle(axis,pose.hinge).negate().add(pin)
        casing.position.z=pose.base
        casing.material.uniforms.pinRetraction.value=pose.pinRetraction
        tray.position.z=pose.tray
        hub.position.z=pose.hub
        record.position.z=pose.record
        lid.position.z+=pose.cover
        lid.rotation.y=pose.hinge+pose.tilt
        lid.material.uniforms.open.value=Math.max(pose.cap,pose.swing)
        casing.material.uniforms.open.value=Math.min(1,Math.abs(pose.base-pose.tray)/.455)
        tray.material.uniforms.open.value=Math.max(pose.disc,pose.lift)
        hub.material.uniforms.open.value=pose.unclamp
        return pose.base
      }
    }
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
    group.userData.setArtwork=(side:T.Texture|null, art:T.Texture|null,entry?:RecordInfo)=>{
      if(detail&&entry){
        const print=edition(entry,glass)
        record.material.uniforms.dataFace.value=print.data
        casing.material.uniforms.backMap.value=print.back
        if(glass)lid.material.uniforms.printMap.value=print.front
      }
      casing.material.uniforms.sideMap.value=side
      casing.material.uniforms.hasSpine.value=side?1:0
      if(!detail)record.visible=!!art
      record.material.uniforms.imageMap.value=art
      record.material.uniforms.hasFace.value=art?1:0
    }
    return group
  }
  function makeRack(glass:boolean, transforms:T.Matrix4[],overview=false) {
    const group=new T.Group()
    const batches:T.InstancedMesh[]=[]
    function batch(geo:T.BufferGeometry,mat:T.Material){
      const mesh=keep(new T.InstancedMesh(geo,mat,transforms.length))
      transforms.forEach((matrix,i)=>mesh.setMatrixAt(i,matrix))
      mesh.instanceMatrix.needsUpdate=true
      if(overview){batches.push(mesh);mesh.frustumCulled=false}
      else mesh.computeBoundingSphere()
      group.add(mesh)
    }
    const housing=material(glass,false,true,null,true)
    if(overview)housing.defines.OVERVIEW=1
    batch(overview?themes[+glass].overview:themes[+glass].low,housing)
    if(glass){
      batch(rail,railMaterial)
      batch(unprinted,blankDisc)
    }
    if(overview){
      const last=new T.Matrix4()
      let width=0,height=0
      group.userData.cull=(w:number,h:number)=>{
        group.updateMatrix()
        if(width===w&&height===h&&last.equals(group.matrix))return
        width=w;height=h
        const m=last.copy(group.matrix).elements
        const extent=(i:number)=>.677*Math.abs(m[i])+.502*Math.abs(m[i+4])+.055*transforms[0].elements[10]*Math.abs(m[i+8])
        const right=w/2+extent(0),top=h/2+extent(1)
        let count=0
        for(const transform of transforms){
          const p=transform.elements
          if(Math.abs(m[0]*p[12]+m[4]*p[13]+m[8]*p[14]+m[12])>right||
             Math.abs(m[1]*p[12]+m[5]*p[13]+m[9]*p[14]+m[13])>top)continue
          for(const mesh of batches)mesh.setMatrixAt(count,transform)
          count++
        }
        for(const mesh of batches){mesh.count=count;mesh.instanceMatrix.needsUpdate=true}
      }
    }
    return group
  }
  // One thumbnail sheet shared by all unselected discs. Light pulses are
  // carried on the same per-instance channels as the spine and top rail.
  function sleeveMaterial(prints:T.Texture){
    return keep(new T.ShaderMaterial({
      uniforms:{prints:{value:prints},focusDepth,keyLight,probeLight,probeSlip},
      vertexShader:`
        attribute float adjacentId;
        varying vec2 st,tile,neighbor,plateScreen;
        varying float shaft;
        varying vec3 bank;
        void main(){
          float n=floor(instanceColor.x*32.);
          neighbor=vec2(mod(adjacentId,8.),floor(adjacentId/8.));
          tile=vec2(mod(n,8.),floor(n/8.));
          bank=vec3(instanceMatrix[3].x/1.39,instanceColor.y,instanceColor.z);
          st=uv;
          gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);
          shaft=gl_Position.x-.54*gl_Position.y+.52;
          plateScreen=gl_Position.xy;
        }`,
      fragmentShader:`
        ${studioRollOff}
        varying vec2 st,tile,neighbor,plateScreen;
        varying vec3 bank;
        varying float shaft;
        uniform sampler2D prints;
        uniform float focusDepth;
        uniform vec3 keyLight;
        uniform vec4 probeLight;
        uniform vec2 probeSlip;
        void main(){
          vec2 p=2.*st-1.;
          float radius=length(p);
          float lamp=max(0.,bank.y);
          float behind=smoothstep(.0,3.65,bank.x);
          float fresnel=1.-smoothstep(.0,.34,abs(p.x+.36*p.y+.23));
          float rim=smoothstep(.956,.977,radius);
          // Orthographic depth is linear. Mip the distant artwork while
          // retaining crisp rims and the selected full-resolution disc.
          float coc=smoothstep(.25,2.35,abs(gl_FragCoord.z*99.95+.05-focusDepth));
          vec2 uv=(tile+st*.97+.015)/vec2(8.,4.);
          vec3 ink=sRGBTransferOETF(texture2D(prints,uv,2.4*coc)).rgb;
          float mask=smoothstep(.0,.09,bank.z);
          vec3 base=mix(vec3(.027,.046,.085),vec3(.085,.132,.202),st.y);
          vec3 c=base+ink*mask*(.29+.25*lamp)*(.60+.4*st.y);
          c+=vec3(.027,.063,.098)*fresnel*st.y;
          float window=1.-smoothstep(.02,.18,abs(p.x+.39*p.y-.58));
          c+=vec3(.059,.092,.126)*window*st.y;
          float occluded=1.-smoothstep(.48,.97,st.y);
          c*=1.-.32*occluded-.08*coc;
          // Keep the projected light continuous across the rail and the
          // neighboring prints. The atlas inset leaves room for parallax.
          vec2 offset=(plateScreen-probeLight.xy-.32*probeSlip)*vec2(1.45,1.);
          float runner=probeLight.z*max(0.,1.-4.*dot(offset,offset));
          float glint=offset.x-.39*offset.y+.026*bank.x;
          float sweep=1.-smoothstep(.012,.126,abs(glint));
          float adjacent=1.-smoothstep(.015,.22,abs(shaft-.12+.08*runner*glint));
          // Mirror a blurred copy of the facing sleeve, reusing the print atlas.
          vec2 reflectedUV=(neighbor+vec2(.88-.76*st.x,.12+.76*st.y)+.13*offset*runner)/vec2(8.,4.);
          vec3 reflection=sRGBTransferOETF(texture2D(prints,reflectedUV,2.)).rgb;
          c+=(vec3(.032,.073,.13)+reflection*.21)*adjacent*(1.-occluded)*(.6+.4*lamp);
          c*=1.-.5*smoothstep(.83,.962,radius);
          vec3 silver=vec3(.23,.342,.463)+vec3(.31,.39,.46)*fresnel;
          c=mix(c,silver,rim);
          c=mix(c,vec3(.041,.071,.121),.71*behind);
          float beam=1.-smoothstep(.028,.235,abs(shaft));
          float stripe=1.-smoothstep(.006,.043,abs(shaft-.22));
          c+=vec3(.15,.32,.49)*(beam+.48*stripe)*(.18+.57*rim)*(.98-.62*behind);
          c+=lamp*vec3(.29,.43,.54)*(.36+.64*rim);
          float key=keyLight.y*(1.-smoothstep(.012,.17,abs(st.x-.09*st.y-keyLight.x)));
          c+=vec3(.19,.34,.44)*(runner*sweep+.53*key)*(.16+.68*rim+.21*fresnel)*(1.-.74*coc);
          c*=.62+.38*smoothstep(-1.6,-.06,bank.x);
          gl_FragColor=sRGBTransferEOTF(vec4(studioShoulder(c),1.));
          #include <colorspace_fragment>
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
    const guides=keep(new T.InstancedMesh(hardware.guide,keep(machinedMetal(glass,keyLight,studio,probeLight,instrument)),32))
    guides.instanceMatrix.setUsage(T.DynamicDrawUsage)
    guides.frustumCulled=false
    const runners=keep(new T.InstancedMesh(hardware.sled,guides.material,3))
    runners.frustumCulled=false
    runners.instanceMatrix.setUsage(T.DynamicDrawUsage)
    group.add(guides,runners)
    const adjacentId=glass?new T.InstancedBufferAttribute(new Uint8Array(capacity),1):null
    if(adjacentId){
      adjacentId.setUsage(T.DynamicDrawUsage)
      unprinted.setAttribute('adjacentId',adjacentId)
      batches.push(keep(new T.InstancedMesh(unprinted,sleeveMaterial(prints),capacity)))
      batches.push(keep(new T.InstancedMesh(rail,railMaterial,capacity)))
    }
    // Adjacent carriers retain a profiled lip, distant carriers share the print.
    const nearby=keep(new T.InstancedMesh(hardware.bank, guides.material,4))
    nearby.frustumCulled=false
    nearby.instanceMatrix.setUsage(T.DynamicDrawUsage)
    const mount=new T.Matrix4().makeTranslation(glass?.051:.002,0,-.026)
    const seatMatrix=new T.Matrix4()
    group.add(nearby)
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
    // Keep a CPU snapshot of the active range. A pointer-only frame
    // changes shader uniforms but should never upload the static rack again.
    const snapshots=new Map<T.BufferAttribute,Float32Array>()
    function sync(a:T.BufferAttribute,n:number){
      const end=n*a.itemSize
      if(!end)return
      let copy=snapshots.get(a)
      if(!copy){copy=new Float32Array(a.array.length).fill(NaN);snapshots.set(a,copy)}
      let from=end,to=0
      for(let i=0;i<end;i++)if(copy[i]!==a.array[i]){
        copy[i]=a.array[i];from=Math.min(from,i);to=i+1
      }
      if(to){a.addUpdateRange(from,to-from);a.needsUpdate=true}
    }
    let count=0
    return {group,begin(){count=0;guides.count=nearby.count=runners.count=0},
    neighbor(matrix:T.Matrix4){if(nearby.count<4)nearby.setMatrixAt(nearby.count++,seatMatrix.multiplyMatrices(matrix,mount))},
    seat(matrix:T.Matrix4,near:boolean){
      guides.setMatrixAt(guides.count++,matrix)
      if(near&&runners.count<3)runners.setMatrixAt(runners.count++,matrix)
    },
    add(matrix:T.Matrix4,tile:number,lamp:number,ink:number,neighbor:number){
      adjacentId?.setX(count,neighbor)
      sun.add(matrix)
      body.setMatrixAt(count,matrix)
      body.setColorAt(count,data.setRGB(tile,lamp,ink))
      count++
    },end(){
      sync(nearby.instanceMatrix,nearby.count)
      sync(runners.instanceMatrix,runners.count)
      sync(guides.instanceMatrix,guides.count)
      group.visible=count>0
      if(!count)return
      for(const batch of batches){
        batch.count=count
        batch.boundingSphere=null
      }
      sync(body.instanceMatrix,count)
      if(adjacentId)sync(adjacentId,count)
      sync(body.instanceColor!,count)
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
          gl_FragColor=sRGBTransferEOTF(vec4(.062,.05,.043,opacity*(.5*core+.5*penumbra)));
          #include <colorspace_fragment>
        }`
    }))
    return new T.Mesh(keep(new T.PlaneGeometry(1.77,1.43)),mat)
  }
  return {section,signal,readHead,sun,basic,pointer:probeLight.value,probeSlip:probeSlip.value,instrument:instrument.value,focusDepth,makeCase,makeRack,makeShelf,makeShadow,loadDetail,setLiveGlass,keyLight:keyLight.value,dispose(){
    setLiveGlass(false)
    resources.forEach(item=>item.dispose())
    for(const maps of editions.values()){maps.data.dispose();maps.back.dispose();maps.front?.dispose()}
    editions.clear();resources.clear()
  }}
}
