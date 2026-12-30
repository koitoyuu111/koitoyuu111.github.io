import type {CanvasTexture} from 'three'
import {sealFor} from './insignia'
import type {RecordInfo} from './library'

export const labMark='/insignia/rhine.png'

// Visible ink bounds, in source pixels. Preserve the original aspect ratios,
// including the wide wordmark and the narrower logistics emblem.
const bounds:Record<string,number[]>={
 rhine:[30,129,451,259],rhodes:[27,56,458,387],blacksteel:[39,96,430,303],
 endfield:[0,0,430,372],penguin:[101,31,311,436]
}
const sources=new Map<string,{image:HTMLImageElement,ready:Promise<void>}>()
function source(url:string){
 let asset=sources.get(url)
 if(!asset){
   const image=new Image()
   image.src=url
   asset={image,ready:image.decode().catch(()=>{})}
   sources.set(url,asset)
 }
 return asset
}

// Loading the artwork never blocks mounting the WebGL stage. If an optional
// image is unavailable, the existing case, channel title and number survive.
export function prepareInk(entries:RecordInfo[]){
 const urls=new Set([labMark,...entries.map(r=>sealFor(r.slug))])
 return Promise.all(Array.from(urls,url=>source(url).ready))
}

// Burn the transfer into the existing print texture, not a floating quad.
export function transfer(map:CanvasTexture,url:string,cx:number,cy:number,width:number,height:number,opacity=1,dark=false){
 const {image,ready}=source(url)
 const draw=()=>{
   if(!image.naturalWidth)return
   const id=url.slice(url.lastIndexOf('/')+1,-4)
   const [x,y,w,h]=bounds[id]??[0,0,image.naturalWidth,image.naturalHeight]
   const scale=Math.min(width/w,height/h)
   const g=(map.image as HTMLCanvasElement).getContext('2d')!
   g.save()
   g.resetTransform()
   g.globalAlpha=opacity
   g.filter=dark?'brightness(0)':'brightness(0) invert(1)'
   g.drawImage(image,x,y,w,h,cx-w*scale/2,cy-h*scale/2,w*scale,h*scale)
   g.restore()
   map.needsUpdate=true
 }
 if(image.complete)draw()
 else void ready.then(draw)
}
