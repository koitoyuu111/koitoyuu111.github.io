import * as T from 'three'

// High preset only. Resolve the opaque scene first so that the clear lid
// can refract the finished frame, including the depth-dependent blur.
export function lens(){
 const depth=new T.DepthTexture(1,1)
 const sceneColor=new T.WebGLRenderTarget(1,1,{depthTexture:depth,samples:4,colorSpace:T.SRGBColorSpace})
 const highlights=new T.WebGLRenderTarget(1,1,{depthBuffer:false})
 const uniforms={
   source:{value:sceneColor.texture},zMap:{value:depth},glow:{value:highlights.texture},
   focus:{value:24},aperture:{value:1},strength:{value:1}
 }
 const quad=new T.PlaneGeometry(2,2)
 const camera=new T.Camera()
 function pass(fragmentShader:string,writeDepth:boolean){
   const material=new T.ShaderMaterial({
     uniforms,depthWrite:writeDepth,depthFunc:T.AlwaysDepth,
     vertexShader:`varying vec2 st;
     void main(){st=uv;gl_Position=vec4(position.xy,0.,1.);}`,
     fragmentShader:`varying vec2 st;
       uniform sampler2D source;
       uniform highp sampler2D zMap;
       uniform float focus,aperture,strength;
       `+fragmentShader
   })
   const mesh=new T.Mesh(quad,material)
   mesh.frustumCulled=false
   return mesh
 }
 const extract=pass(`
   void main(){
     vec2 px=1./vec2(textureSize(source,0));
     vec3 total=vec3(0.);
     for(int i=0;i<4;i++){
       vec2 d=vec2(i%2,i/2)*2.-1.;
       vec3 c=texture2D(source,st+px*d).rgb;
       total+=max(c-vec3(.42),0.);
     }
     gl_FragColor=vec4(.25*total,1.);
   }`,false)
 const composite=pass(`
   uniform sampler2D glow;
   float readZ(vec2 p){return .05+texture2D(zMap,p).x*99.95;}
   void main(){
     vec2 px=1./vec2(textureSize(source,0));
     float z=readZ(st);
     gl_FragDepth=texture2D(zMap,st).x;
     float blur=aperture*smoothstep(.47,2.55,abs(z-focus));
     vec4 center=texture2D(source,st);
     vec4 color=center*2.;
     vec3 bloom=vec3(0.);
     float weight=2.,ao=0.;
     vec2 d=vec2(1.,0.);
     for(int i=0;i<8;i++){
       vec2 off=d*px;
       float delta=z-readZ(st+off*(i%2==0?3.:7.));
       ao+=smoothstep(.012,.08,delta)*(1.-smoothstep(.12,.58,delta));
       if(blur>.02){
         vec2 tap=st+off*blur*(i%2==0?1.2:2.65);
         float w=smoothstep(-.6,-.12,readZ(tap)-z);
         color+=texture2D(source,tap)*w;
         weight+=w;
       }
       bloom+=texture2D(glow,st+off*(i%2==0?3.:8.)).rgb;
       d=mat2(.707107,.707107,-.707107,.707107)*d;
     }
     color/=weight;
     color.rgb*=1.-.034*ao;
     color.rgb+=strength*bloom*.032;
     // Convert premultiplied render-target edges to the canvas transfer curve.
     gl_FragColor=sRGBTransferOETF(vec4(color.rgb/max(.001,color.a),color.a));
     gl_FragColor.rgb*=color.a;
   }`,true)
 return {
   render(renderer:T.WebGLRenderer,scene:T.Scene,cam:T.Camera,focus:number,aperture:number,glass:boolean){
     const {width,height}=renderer.domElement
     sceneColor.setSize(width,height)
     highlights.setSize(Math.ceil(width/4),Math.ceil(height/4))
     uniforms.focus.value=focus
     uniforms.aperture.value=aperture
     uniforms.strength.value=glass?1:.34
     const mask=cam.layers.mask,clear=renderer.autoClear
     try{
       cam.layers.set(0)
       renderer.setRenderTarget(sceneColor)
       renderer.render(scene,cam)
       renderer.setRenderTarget(highlights)
       renderer.render(extract,camera)
       renderer.setRenderTarget(null)
       renderer.render(composite,camera)
       renderer.autoClear=false
       cam.layers.set(1)
       renderer.render(scene,cam)
     }finally{
       renderer.setRenderTarget(null)
       renderer.autoClear=clear
       cam.layers.mask=mask
     }
   },
   dispose(){
     quad.dispose();extract.material.dispose();composite.material.dispose()
     sceneColor.dispose();highlights.dispose()
   }
 }
}
