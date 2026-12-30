import * as T from 'three'

// Bake a linear HDR studio once. Long overhead diffusers, a cool key and
// warm kicker share a common reflection space across the three materials.
export function studioMap(){
 const w=256,h=128,pixels=new Uint16Array(w*h*4)
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
   const u=(x+.5)/w,v=(y+.5)/h
   const panel=(cx:number,cy:number,a:number,b:number)=>
     Math.exp(-Math.pow((u-cx)/a,6)-Math.pow((v-cy)/b,6))
   const sky=.035+.18*v*v+.16*panel(.73,.18,.22,.068)
   const key=5*panel(.66,.69,.095,.036)+2.4*panel(.66,.63,.095,.008)
   const rim=4.6*panel(.082,.49,.009,.18)+1.42*panel(.335,.59,.046,.024)
   const fill=rim+3*panel(.88,.54,.023,.23)+1.35*panel(.23,.7,.084,.08)
   const warm=2.8*panel(.55,.38,.014,.147)
   const i=4*(x+w*y)
   pixels[i]=T.DataUtils.toHalfFloat(sky+key+.55*fill+warm)
   pixels[i+1]=T.DataUtils.toHalfFloat(sky*1.16+key+.78*fill+.67*warm)
   pixels[i+2]=T.DataUtils.toHalfFloat(sky*1.57+key+fill+.34*warm)
   pixels[i+3]=T.DataUtils.toHalfFloat(1)
 }
 const t=new T.DataTexture(pixels,w,h,T.RGBAFormat,T.HalfFloatType)
 t.wrapS=T.RepeatWrapping;t.magFilter=T.LinearFilter
 t.minFilter=T.LinearMipmapLinearFilter;t.generateMipmaps=true;t.needsUpdate=true
 return t
}

// Apply one compression ratio to the entire triplet so reflected blue
// and cyan keep their hue even where the moving lights overlap.
export const studioRollOff=`
 vec3 studioShoulder(vec3 c){
   float peak=max(c.r,max(c.g,c.b));
   float hot=max(0.,peak-.81);
   return c*(1.-hot*hot/(max(peak,.81)*(.19+hot)));
 }
`

export const studioShader=`
 ${studioRollOff}
 uniform sampler2D studio;
 vec3 softbox(vec3 ray,float blur){
   vec2 uv=vec2(.5+atan(ray.z,ray.x)*.15915494,.5+asin(clamp(ray.y,-1.,1.))*.31830989);
   vec3 radiance=textureLod(studio,uv,blur).rgb;
   return radiance/(1.+radiance);
 }
 // A pair of finite diffusers on the moving carriage. Offset the
 // reflected ray in screen space so even flat faces catch a travelling edge.
 vec3 carriage(vec3 ray,vec2 screenPt,vec3 key,vec4 probe){
   vec2 fromLamp=screenPt-probe.xy;
   float u=ray.x-.31*ray.y+.81*fromLamp.x-.26*fromLamp.y;
   float pointer=probe.z*(1.-smoothstep(.04,.84,dot(fromLamp,fromLamp)));
   float v=ray.x+.38*ray.y+.65*screenPt.x+.22*screenPt.y-1.64*(key.x-.5);
   float strip=1.-smoothstep(.016,.19,abs(v));
   float slit=1.-smoothstep(.003,.031,abs(v+.148));
   return vec3(.74,.89,1.)*key.y*(strip+.5*slit)
         +vec3(.5,.84,1.)*pointer*(1.-smoothstep(.014,.138,abs(u)));
 }
`

// A single quantized crop for both refraction and nearby reflected objects.
// Copy before the lid draw, without stalling for a pixel readback.
export function glassCapture(){
 const glassBuffer={value:null as T.FramebufferTexture|null}
 const captureRect={value:new T.Vector4()}
 const liveGlass={value:0}
 const matrix=new T.Matrix4(),bounds=new T.Box3(),origin=new T.Vector2()
 const box=new T.Box3(new T.Vector3(-.676,-.501,-.055),new T.Vector3(.676,.501,.058))
 // Retain the few recurring crop sizes seen while rotating. A 12 MiB
 // ceiling also bounds the cost on large or high-DPI canvases.
 const pool=new Map<string,T.FramebufferTexture>()
 let pixels=0
 function release(){
   for(const target of pool.values())target.dispose()
   pool.clear();pixels=0
   glassBuffer.value=null
 }
 function enable(on:boolean){
   liveGlass.value=Number(on)
   if(!on&&glassBuffer.value)release()
 }
 function capture(this:T.Object3D,renderer:T.WebGLRenderer,_scene:T.Scene,camera:T.Camera){
   if(!liveGlass.value)return
   matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse).multiply(this.matrixWorld)
   bounds.copy(box).applyMatrix4(matrix)
   const {width:w,height:h}=renderer.domElement
   const extent=(span:number,max:number)=>Math.min(max,128*Math.ceil((span*.5*max+56)/128))
   const width=extent(bounds.max.x-bounds.min.x,w),height=extent(bounds.max.y-bounds.min.y,h)
   const center=(sum:number,size:number,max:number)=>T.MathUtils.clamp(Math.floor((.5+.25*sum)*max-size*.5),0,max-size)
   origin.set(center(bounds.min.x+bounds.max.x,width,w),center(bounds.min.y+bounds.max.y,height,h))
   captureRect.value.set(origin.x,origin.y,width,height)
   const key=width+'x'+height
   let target=pool.get(key)
   if(target)pool.delete(key)
   else{
     while(pool.size&&(pool.size>=5||pixels+width*height>3145728)){
       const [old,map]=pool.entries().next().value!
       pixels-=map.image.width*map.image.height
       pool.delete(old);map.dispose()
     }
     target=new T.FramebufferTexture(width,height)
     target.minFilter=target.magFilter=T.LinearFilter
     pixels+=width*height
   }
   pool.set(key,target)
   glassBuffer.value=target
   renderer.copyFramebufferToTexture(target,origin)
 }
 return {uniforms:{glassBuffer,captureRect,liveGlass},enable,capture,release}
}
