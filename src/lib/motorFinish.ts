import * as T from 'three'

// Keep one draw per joint. Packed Sculta vertex colours distinguish contacts,
// insulating formers, lamination faces and the two alternating magnet grades.
const finishes:Record<string,[number,number,number]>={
  winding:[1,.27,.57],rotor:[2,.35,.67],core:[3,.46,.53],
  bearing:[4,.19,.82],encoder:[5,.49,.11],leads:[6,.64,.035]
}
export function motorFinish(name:string,plane:T.Plane,uniforms:{
  electrical:{value:number},visual:{value:number},currents:{value:T.Vector3},
  diagnostic:{value:number},economy:{value:number}
}){
  const [partKind,roughness,metalness]=finishes[name]
  const material=new T.MeshStandardMaterial({
    clippingPlanes:[plane],vertexColors:true,roughness,metalness,side:T.DoubleSide
  })
  // All six surfaces share the same program and vary only by uniform.
  material.customProgramCacheKey=()=> 'motor-finish-v2'
  material.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,uniforms,{partKind:{value:partKind}})
    shader.vertexShader='varying vec3 part;\n'+shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n part=position;')
    shader.fragmentShader=`
      varying vec3 part;
      uniform float partKind, electrical, visual, diagnostic, economy;
      uniform vec3 currents;
    `+shader.fragmentShader.replace('#include <metalnessmap_fragment>',`
      #include <metalnessmap_fragment>
      float radius=length(part.xy);
      bool coil=partKind==1. && vColor.r>.32;
      bool magnet=partKind==2. && radius>.332 && radius<.367 && abs(part.z)<.074;
      bool contact=partKind>=5. && vColor.r>.58 && vColor.b<.2;
      if(contact||magnet){ roughnessFactor=.235;metalnessFactor=.74; }
      if(partKind==1. && !coil){roughnessFactor=.56;metalnessFactor=.08;}
      if(partKind==3. && vColor.r<.05)metalnessFactor=.2;
    `).replace('#include <opaque_fragment>',`
      float phi=atan(part.y,part.x);
      if(economy<.5){
        vec3 reflected=reflect(vec3(0.,0.,-1.),normal);
        float band=dot(reflected,normalize(vec3(.45,.85,-.18)));
        float edge=1.-abs(normal.z);
        float key=exp(-74.*pow(abs(band-.42),2.));
        float rim=exp(-202.*pow(abs(band+.53),2.));
        float softness=1.-roughnessFactor;
        vec3 spec=mix(vec3(.64,.77,.95),vColor.rgb,.47*metalnessFactor);
        // Studio sweep on turned faces and machined edges.
        float roll=.5+.5*cos(phi*4.+normal.x*1.3);
        float brushed=sin(radius*2600.)*(1.-smoothstep(.4,1.8,fwidth(radius)*2600.));
        float light=(.41*key+.25*rim+.13*edge*edge)*softness;
        if(partKind==2.||partKind==4.||partKind==3.){
          light+=(.014+.22*roll*roll+.025*brushed)*softness;
          if(partKind==3.){
            float stack=cos(part.z*441.);
            light*=1.+.24*stack*(1.-smoothstep(.004,.009,fwidth(part.z)));
          }
        }
        if(coil){
          vec2 radial=vec2(cos(phi),sin(phi));
          float streak=pow(max(0.,1.-abs(dot(reflected.xy,radial))),6.);
          spec=vec3(1.,.61,.29);
          light+=.36*streak+.05*roll;
          // Lacquered wire has a pale, narrow second highlight.
          outgoingLight+=vec3(.22,.17,.13)*pow(key,3.);
        }
        if(partKind==5. && vColor.g>.05 && vColor.b>.06)outgoingLight+=vec3(.005,.067,.057);
        if(contact)spec=vec3(1.,.78,.29);
        outgoingLight+=spec*light*(.26+.74*metalnessFactor);
        // Narrow contact shading on the boundaries of the wound teeth.
        float seam=exp(-200.*abs(radius-.186))+exp(-200.*abs(radius-.332));
        outgoingLight*=1.-.23*seam;
      }
      if(magnet && (visual==1.||diagnostic>.5)){
        float north=step(0.,cos(14.*phi));
        vec3 pole=mix(vec3(.02,.30,.93),vec3(1.,.32,.025),north);
        outgoingLight=mix(outgoingLight,pole,.82);
      }
      if(coil){
        if(visual==2.||diagnostic>.5){
          float slot=mod(floor(phi*3.81971863+.5),3.);
          vec3 c=slot<.5?vec3(.1,.58,1.):slot<1.5?vec3(1.,.38,.055):vec3(.05,.86,.54);
          float current=slot<.5?currents.x:slot<1.5?currents.y:currents.z;
          outgoingLight=mix(outgoingLight,c*(.13+.82*min(1.,abs(current)/5.)),.68);
        }
        if(visual==3.||diagnostic>.5){
          float field=cos(14.*phi-electrical);
          outgoingLight+=mix(vec3(.02,.23,.74),vec3(.86,.25,.03),step(0.,field))*pow(abs(field),3.)*min(1.,length(currents)/5.);
        }
      }
      outgoingLight*=diffuse.r;
      #include <opaque_fragment>
    `)
  }
  return material
}
