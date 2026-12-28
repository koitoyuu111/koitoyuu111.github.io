import * as T from 'three'

// Work in shelf coordinates. A camera move leaves the shadows anchored to
// the same latches. Only the outer profile of each carrier casts a shadow.
export function makeRackLight(capacity:number){
 const size=1280
 const depth=new T.DepthTexture(size,size)
 const target=new T.WebGLRenderTarget(size,size,{depthTexture:depth})
 const scene=new T.Scene()
 const camera=new T.OrthographicCamera(-5.6,5.6,5.6,-5.6,.5,23)
 camera.position.set(-5.4,6.8,-7.6)
 camera.lookAt(0,0,0)
 camera.updateMatrixWorld()
 const projection=new T.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse)
 const proxy=new T.InstancedMesh(new T.BoxGeometry(1.338,.986,.085),
   new T.MeshBasicMaterial({colorWrite:false}),capacity)
 proxy.frustumCulled=false
 proxy.instanceMatrix.setUsage(T.DynamicDrawUsage)
 scene.add(proxy)
 // Matrices are in rack space, independent of pointer-induced camera tilt.
 // Match the stored Float32 values so subpixel noise cannot dirty the map.
 let dirty=true,lastCount=-1
 return {
   invalidate(){dirty=true},
   uniforms:{lightSpace:{value:projection},sunMap:{value:depth}},
   begin(){proxy.count=0},
   add(matrix:T.Matrix4){
     const offset=proxy.count*16
     if(!dirty)for(const i of [0,5,10,12,13,14]){
       if(proxy.instanceMatrix.array[offset+i]!==Math.fround(matrix.elements[i])){dirty=true;break}
     }
     proxy.setMatrixAt(proxy.count++,matrix)
   },
   render(renderer:T.WebGLRenderer){
     if(!proxy.count||(!dirty&&lastCount===proxy.count))return
     dirty=false;lastCount=proxy.count
     proxy.instanceMatrix.needsUpdate=true
     const previous=renderer.getRenderTarget()
     renderer.setRenderTarget(target)
     renderer.render(scene,camera)
     renderer.setRenderTarget(previous)
   },
   dispose(){
     proxy.dispose();proxy.geometry.dispose();proxy.material.dispose()
     target.dispose()
   }
 }
}

export const shadowVertex=`
 uniform mat4 lightSpace;
 varying vec3 lightUV;
`
export const shadowProject=`
 lightUV=(lightSpace*pt).xyz*.5+.5;
`
export const shadowFragment=`
 uniform highp sampler2D sunMap;
 varying vec3 lightUV;
 float occlusion(){
   if(any(greaterThan(abs(lightUV.xy-.5),vec2(.495))))return 0.;
   // Project a small area source. Fade the contact as the caster lifts.
   vec2 texel=1./vec2(textureSize(sunMap,0));
   const vec2 kernel[5]=vec2[5](vec2(0.),vec2(.52,1.17),vec2(-1.17,.52),vec2(-.52,-1.17),vec2(1.17,-.52));
   float sum=0.;
   for(int i=0;i<5;i++){
     float d=lightUV.z-texture2D(sunMap,lightUV.xy+texel*kernel[i]).x;
     sum+=smoothstep(.00085,.0027,d)*(1.-.56*smoothstep(.004,.032,d));
   }
   return sum*.2;
 }
`
