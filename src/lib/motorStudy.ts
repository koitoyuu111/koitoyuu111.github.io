import * as T from 'three'

// The section follows the Sculta mesh. Stencil winding counts nested surfaces
// before the hatched cap is composited on the world-space clipping plane.
export function sectionPass(scene:T.Scene,parts:Record<string,T.Mesh<T.BufferGeometry,T.MeshStandardMaterial>>,plane:T.Plane){
 const layers:T.Mesh<T.BufferGeometry,T.MeshBasicMaterial>[]=[]
 for(const mesh of Object.values(parts)){
   for(const side of [T.BackSide,T.FrontSide]){
     const operation=side===T.BackSide?T.IncrementWrapStencilOp:T.DecrementWrapStencilOp
     const material=new T.MeshBasicMaterial({side,clippingPlanes:[plane],colorWrite:false,
       depthWrite:false,depthTest:false,stencilWrite:true,stencilFunc:T.AlwaysStencilFunc,
       stencilFail:operation,stencilZFail:operation,stencilZPass:operation})
     const layer=new T.Mesh(mesh.geometry,material)
     layer.renderOrder=-2;mesh.add(layer);layers.push(layer)
   }
 }
 const cap=new T.Mesh(new T.PlaneGeometry(4,4),new T.ShaderMaterial({
   side:T.DoubleSide,stencilWrite:true,stencilFunc:T.NotEqualStencilFunc,stencilRef:0,
   vertexShader:'void main(){ gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
   fragmentShader:`void main(){
     float line=abs(fract((gl_FragCoord.x+gl_FragCoord.y)/10.)-.5);
     float hatch=1.-smoothstep(.035,.18,line);
     gl_FragColor=vec4(mix(vec3(.33,.24,.12),vec3(.95,.74,.4),hatch),1.);
   }`
 }))
 cap.quaternion.setFromUnitVectors(new T.Vector3(0,0,1),plane.normal)
 cap.renderOrder=1
 scene.add(cap)
 return {
   update(enabled:boolean){
     cap.visible=enabled
     plane.coplanarPoint(cap.position)
     for(const layer of layers)layer.visible=cap.visible&&(layer.parent as T.Mesh<T.BufferGeometry,T.MeshStandardMaterial>).material.visible
   },
   dispose(){
     for(const layer of layers)layer.material.dispose()
     cap.material.dispose();cap.geometry.dispose()
   }
 }
}

// Id = 0 teaching model. A missing U channel is a signal illustration,
// not an electrical transient simulation.
export function vectors(theta:number,iq:number,fault:number){
 const u=fault===1?0:-iq*Math.sin(theta)
 const v=-iq*Math.sin(theta-2*Math.PI/3),w=-iq*Math.sin(theta+2*Math.PI/3)
 const a=(2*u-v-w)/3,b=(v-w)/Math.sqrt(3)
 const angle=theta+(fault===2?Math.PI/6:0)
 return {u,v,w,a,b,angle,d:a*Math.cos(angle)+b*Math.sin(angle),q:-a*Math.sin(angle)+b*Math.cos(angle)}
}
