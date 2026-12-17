import * as T from 'three'

// Revolve the bore, pressing, print and outer lip together. The ink stays
// on the original z=0 plane and the substrate extends back into the tray.
export function makeDiscPlate():T.BufferGeometry {
  const radius=.462, sectors=192
  // Normalized radius and axial depth. Leave clearance under both lids.
  const profile=[
    [.065,-.008], [.065,-.0018], [.070,-.0003],
    [.080,-.0003], [.084,-.0013], [.126,-.0013],
    [.132,.0008], [.139,.0008], [.147,0],
    [.975,0], [.979,-.0006], [.991,-.0006],
    [1,-.0025], [1,-.0068], [.994,-.008]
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
  varying vec2 st;
  varying vec3 axisVS,normalVS,radialVS;
  void main(){
    st=uv;
    axisVS=normalize(normalMatrix[2]);
    normalVS=normalize(normalMatrix*normal);
    radialVS=mat3(modelViewMatrix)*vec3(position.xy,0.);
    vec4 pt=vec4(position,1.);
    #ifdef USE_INSTANCING
      pt=instanceMatrix*pt;
    #endif
    gl_Position=projectionMatrix*modelViewMatrix*pt;
  }
`

export const discFragment = `
  varying vec2 st;
  varying vec3 axisVS,normalVS,radialVS;
  uniform sampler2D imageMap;
  uniform float hasFace;
  uniform float clarity;
  void main(){
    vec2 p=st*2.-1.;
    float radius=length(p);
    float aa=max(.0001,fwidth(radius)*.68);
    vec3 spoke=normalize(radialVS);
    vec3 n=normalize(normalVS);
    vec3 key=normalize(vec3(-.55,.76,.54));
    vec3 halfVec=normalize(key+vec3(0.,0.,1.));
    vec3 tangent=cross(axisVS,spoke);
    // The reflection fans stay in camera space while the print spins.
    // The tangent component separates the two sides of each spectral fan.
    float phase=dot(halfVec,tangent);
    float fan=1.-smoothstep(.012,.155,abs(phase));
    float streak=1.-smoothstep(.0,.034,abs(phase-.047));
    float grazing=1.-abs(axisVS.z);
    vec3 spectrum=.5+.5*cos(vec3(.12,2.21,4.31)+phase*30.+radius*5.+grazing*4.);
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
    c+=guard*hasFace*(fan*(.034+.111*spectrum)+.038*streak+.009*tracks);
    c+=hasFace*(.05+.09*spectrum)*(1.-smoothstep(.001,.016,abs(radius-.964)));
    vec3 metal=mix(low,high,clamp(.14+shine+.32*bevel,0.,1.));
    metal+=.17*spectrum*fan+.041*tracks;
    metal*=.70+.30*hasFace;
    c=mix(c,metal,smoothstep(.976-aa,.976+aa,radius));
    c*=1.-.33*smoothstep(.993,1.,radius);
    // A dark recessed channel and a bright retaining ridge surround the
    // open hole. Both inner and outer walls use the actual bevel normals.
    float groove=smoothstep(.079,.087,radius)*(1.-smoothstep(.122,.132,radius));
    float ridge=1.-smoothstep(.002,.006+aa,abs(radius-.136));
    float socket=1.-smoothstep(.065,.072,radius);
    vec3 hub=mix(low,high,clamp(.09+.67*shine+.31*bevel+.21*ridge,0.,1.));
    hub*=1.-.39*groove-.32*socket;
    hub+=vec3(.14)*(1.-smoothstep(.0,.002+aa,abs(radius-.074)));
    c=mix(c,hub,1.-smoothstep(.147-aa,.147+aa,radius));
    c=mix(c,fog,.42*frost);
    gl_FragColor=sRGBTransferEOTF(vec4(clamp(c,0.,1.),1.));
    #include <colorspace_fragment>
  }
`
