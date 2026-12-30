import {studioShader} from './studio'
import * as T from 'three'

// Revolve the bore, pressing, print and outer lip together. The ink stays
// on the original z=0 plane and the substrate extends back into the tray.
export function makeDiscPlate():T.BufferGeometry {
  const radius=.462, sectors=192
  // Normalized radius and axial depth. Leave clearance under both lids.
  const profile=[
    [.065,-.008], [.065,-.0018], [.070,-.0003],
    [.080,-.0003], [.084,-.0013], [.108,-.0013], [.111,-.0005], [.126,-.0013],
    [.132,.0008], [.139,.0008], [.147,0],
    [.975,0], [.979,-.0006], [.991,-.0006],
    [1,-.0025], [1,-.0068], [.994,-.008], [.065,-.008]
  ]
  const points:number[]=[], normals:number[]=[], uv:number[]=[], indices:number[]=[]
  // Separate vertices at machined corners keep highlights narrow at grazing
  // angles. UVs remain continuous over every ridge, including the seam.
  for(let j=1;j<profile.length;j++){
    const [r0,z0]=profile[j-1], [r1,z1]=profile[j]
    const dr=radius*(r1-r0), dz=z1-z0, len=Math.hypot(dr,dz)
    const start=points.length/3
    for(let i=0;i<sectors;i++){
      const angle=i*Math.PI*2/sectors
      const x=Math.cos(angle),y=Math.sin(angle)
      for(const [r,z] of [profile[j-1],profile[j]]){
        points.push(x*r*radius,y*r*radius,z)
        normals.push(-x*dz/len,-y*dz/len,dr/len)
        uv.push(.5+.5*x*r,.5+.5*y*r)
      }
      const a=start+2*i,b=start+2*((i+1)%sectors)
      indices.push(a,a+1,b,b,a+1,b+1)
    }
  }
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute(points,3))
  geo.setAttribute('normal',new T.Float32BufferAttribute(normals,3))
  geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
  geo.setIndex(indices)
  return geo
}

export const discVertex = `
  varying vec2 st,centerNDC,discScreen;
  varying vec3 axisVS,normalVS,radialVS;
  void main(){
    st=uv;
    centerNDC=(projectionMatrix*modelViewMatrix*vec4(0.,0.,0.,1.)).xy;
    axisVS=normalize(normalMatrix[2]);
    normalVS=normalize(normalMatrix*normal);
    radialVS=mat3(modelViewMatrix)*vec3(position.xy,0.);
    vec4 pt=vec4(position,1.);
    #ifdef USE_INSTANCING
      pt=instanceMatrix*pt;
    #endif
    gl_Position=projectionMatrix*modelViewMatrix*pt;
    discScreen=gl_Position.xy;
  }
`

export const discFragment = `
  ${studioShader}
  varying vec2 st,centerNDC,discScreen;
  varying vec3 axisVS,normalVS,radialVS;
  uniform sampler2D imageMap,dataFace;
  uniform float readHead;
  uniform float hasFace;
  uniform float clarity,inspect,ghost;
  uniform vec3 keyLight;
  uniform vec4 probeLight,instrument;
  void main(){
    vec2 p=st*2.-1.;
    float radius=length(p);
    float aa=max(.0001,fwidth(radius)*.68);
    vec3 spoke=normalize(radialVS);
    vec3 n=normalize(normalVS);
    vec2 pointerRay=(probeLight.xy-centerNDC)*vec2(1.38,1.);
    float nearLight=probeLight.z*exp(-1.6*dot(pointerRay,pointerRay));
    vec3 baseKey=vec3(-.55+.68*keyLight.y*(keyLight.x-.21),.76,.54);
    vec3 key=normalize(mix(baseKey,normalize(vec3(pointerRay+.015,.36)),.89*nearLight));
    vec3 halfVec=normalize(key+vec3(0.,0.,1.));
    vec3 tangent=cross(axisVS,spoke);
    // The reflection fans stay in camera space while the print spins.
    // The tangent component separates the two sides of each spectral fan.
    float phase=dot(halfVec,tangent);
    float fan=1.-smoothstep(.012,.155-.077*nearLight,abs(phase));
    float streak=1.-smoothstep(.0,.034,abs(phase-.047));
    float grazing=1.-abs(axisVS.z);
    vec3 spectrum=.5+.5*cos(vec3(.12,2.21,4.31)+phase*(30.+21.*nearLight)+radius*5.+grazing*4.+nearLight*1.74);
    // Angle-dependent interference in the protective film. A second,
    // broader lobe follows the fill strip across the recording surface.
    float film=6.28*(1.32-.47*grazing+.08*radius);
    vec3 coating=.5+.5*cos(film*vec3(.85,1.,1.21));
    float returnFan=pow(max(0.,1.-abs(dot(tangent,normalize(vec3(.74,.24,.62))))),12.);
    float sky=.5+.5*dot(spoke,key);
    float spec=pow(clamp(dot(n,halfVec),0.,1.),42.);
    float bevel=1.-abs(dot(n,axisVS));
    float shine=clamp(.56*sky+.53*spec+.18*fan,0.,1.);
    float edge=1.-1.24*clarity;
    float frost=1.-smoothstep(edge,edge+.24,radialVS.y+.5);
    vec3 ink=sRGBTransferOETF(texture2D(imageMap,st,5.5*frost)).rgb;
    #ifdef GLASS_CASE
      vec3 c=mix(vec3(.071,.107,.164),ink,hasFace);
      vec3 low=vec3(.066,.11,.184),high=vec3(.81,.922,1.);
      vec3 fog=vec3(.32,.415,.52);
    #else
      vec3 c=mix(vec3(.178,.202,.218),ink,hasFace);
      vec3 low=vec3(.37,.35,.321),high=vec3(.999,.977,.928);
      vec3 fog=vec3(.81,.786,.732);
    #endif
    // Fade unresolved tracks before they can form moving moire patterns.
    float tracks=cos(750.*radius)*(1.-smoothstep(.002,.005,aa));
    float guard=1.-.64*smoothstep(.45,.62,-p.y);
    float secondary=1.-smoothstep(.008,.077,abs(phase+.123));
    c+=nearLight*guard*hasFace*(.055*secondary*spectrum.brg+fan*(.088+.24*spectrum));
    c+=instrument.y*hasFace*.066*returnFan*coating;
    c+=guard*hasFace*(fan*(.034+.111*spectrum)+.038*streak+.009*tracks);
    c+=hasFace*(.05+.09*spectrum)*(1.-smoothstep(.001,.016,abs(radius-.964)));
    vec3 metal=mix(low,high,clamp(.14+shine+.32*bevel,0.,1.));
    metal+=.17*spectrum*fan+.041*tracks;
    float coatingBand=smoothstep(.17,.31,radius)*(1.-smoothstep(.95,.982,radius));
    c+=coatingBand*returnFan*(.026+.074*coating)*guard*hasFace;
    vec3 ray=reflect(vec3(0.,0.,-1.),n);
    vec3 reflection=softbox(ray,1.3+abs(phase)*3.);
    reflection+=carriage(ray,discScreen,keyLight,probeLight)*(.47+.37*bevel);
    metal+=reflection*(.14+.41*bevel);
    c+=reflection*(.018+.056*fan)*guard;
    metal*=.70+.30*hasFace;
    c=mix(c,metal,smoothstep(.976-aa,.976+aa,radius));
    c*=1.-.33*smoothstep(.993,1.,radius);
    // A dark recessed channel and a bright retaining ridge surround the
    // open hole. Both inner and outer walls use the actual bevel normals.
    float groove=smoothstep(.079,.087,radius)*(1.-smoothstep(.122,.132,radius));
    float ridge=1.-smoothstep(.002,.006+aa,abs(radius-.136));
    float socket=1.-smoothstep(.065,.072,radius);
    vec3 hub=mix(low,high,clamp(.09+.67*shine+.31*bevel+.21*ridge,0.,1.));
    hub+=reflection*(.08+.31*bevel+.21*ridge);
    hub*=1.-.39*groove-.32*socket;
    hub+=vec3(.14)*(1.-smoothstep(.0,.002+aa,abs(radius-.074)));
    c=mix(c,hub,1.-smoothstep(.147-aa,.147+aa,radius));
    // The travelling key diffracts against the outer silver recording band.
    float flare=keyLight.y*(1.-smoothstep(.0,.19,abs(phase+.055)));
    c+=flare*guard*(.039+.19*spectrum)*smoothstep(.49,.98,radius);
    // The fine tool marks fade when their projected pitch is subpixel.
    float groovePhase=radius*1340.;
    float resolution=1.-smoothstep(.6,3.1,fwidth(groovePhase));
    float lathe=sin(groovePhase)*resolution;
    float etched=1.-smoothstep(.0004,.0016+aa,abs(radius-.951));
    float angle=atan(p.y,p.x);
    float angularPitch=120.*length(fwidth(p))/max(radius,.065);
    float cuts=smoothstep(.35,.65,cos(angle*120.))*(1.-smoothstep(1.2,3.1,angularPitch));
    float laser=etched*(.26+.74*cuts)*(.24+.65*fan);
    c+=laser*(.12+.38*spectrum)+lathe*(.014+.052*fan);
    c+=spectrum*.19*exp(-60.*abs(radius-.985))*pow(sky,3.);
    // Narrow first-order return from the concentric recording tracks.
    // Only a small sector meets the grating condition for each wavelength.
    float order=abs(dot(key+vec3(0.,0.,1.),spoke));
    vec3 split=1.-smoothstep(vec3(.014),vec3(.074+aa),abs(order-vec3(.405,.337,.286)));
    float alignment=1.-smoothstep(.018,.115,abs(phase));
    vec3 glint=split*alignment*coatingBand*(.48+.49*nearLight+.36*keyLight.y);
    c+=glint*guard*hasFace*(.063+.02*tracks);
    // The separated pressing can be viewed from behind. Its unprinted
    // silver face picks up broad diffraction fans instead of mirrored text.
    if(dot(n,axisVS)<-.995){
      float lobe=1.-smoothstep(.02,.42,abs(phase));
      vec3 foil=mix(low,high,.31+.33*sky+.21*lobe+.13*spec);
      foil+=(.11*lobe+.28*fan)*(spectrum-.24)+.019*tracks+.12*returnFan*coating;
      float stamp=texture2D(dataFace,vec2(1.-st.x,st.y)).a;
      float rings=cos(radius*322.)*(1.-smoothstep(1.2,3.1,473.53*aa));
      foil+=.024*lathe+.014*rings+.019*cuts*smoothstep(.62,.91,radius);
      foil+=glint*(.23+.045*tracks)+reflection*.064;
      foil+=.12*(1.-smoothstep(.235,.31,radius));
      foil=mix(foil,vec3(.025,.058,.083),stamp*.93);
      c=mix(hub,foil,smoothstep(.14,.155,radius));
    }
    if(readHead>0.){
      float beam=abs(radius-readHead);
      float pickup=exp(-68.*abs(p.x+.38*p.y))*step(0.,p.y);
      c+=vec3(.28,.78,1.)*(exp(-94.*beam)*(.35+pickup)+pickup*.24);
    }
    c=mix(c,fog,.42*frost)+vec3(.12,.35,.52)*inspect*(.22+.78*smoothstep(.92,.996,radius));
    // Alpha-to-coverage leaves the print opaque while the polycarbonate
    // rim and inner channel transmit the tray behind them on MSAA targets.
    float substrate=max(groove,smoothstep(.980,.991,radius));
    float coverage=1.-.38*substrate*(1.-.7*bevel);
    #ifdef GLASS_CASE
      c=studioShoulder(c);
    #endif
    gl_FragColor=sRGBTransferEOTF(vec4(clamp(c,0.,1.),coverage*(1.-.88*ghost)));
    #include <colorspace_fragment>
  }
`
