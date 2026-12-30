// Anchor in viewport pixels. Prefer the same side until it collides with
// a control. Keep the hit area on the physical carrier, never on its label.
export function positionMarker(node:HTMLElement,x:number,y:number,w:number,h:number){
 const panel=node.querySelector('div')!
 const path=node.querySelector('path')!
 // Reserve space before the delayed abstract appears, even at low frame rates.
 const width=174,height=w<960||h<560?76:132
 if(x<0||x>w||y<0||y>h){node.hidden=true;return}
 const zones=Array.from(document.querySelectorAll<HTMLElement>('.record,.file-register,.rack-rows,.counter,#pure,.mast>*,.archive-link'))
   .map(el=>el.getBoundingClientRect()).filter(r=>r.width&&r.height)
 const button=document.getElementById('inspect')!.getBoundingClientRect()
 // Move the datum down the same spine if its top is behind the action.
 const below=x>=button.left-8&&x<=button.right+8&&y>=button.top-35&&y<=button.bottom+12
 if(below)y=button.bottom+14
 const west=node.dataset.side?node.dataset.side==='left':x>244
 const fits=(a:number,b:number)=>a>=10&&b>=10&&a+width<=w-10&&b+height<=h-10&&
   !zones.some(r=>a<r.right+9&&a+width>r.left-9&&b<r.bottom+9&&b+height>r.top-9)
 const shifts=[11,-height-11,68,-height-60,90,-height-106,106]
 for(const zone of zones)shifts.push(Math.ceil(zone.bottom+11-y),Math.floor(zone.top-height-11-y))
 for(const gap of [49,116,176,240,310,390]){
   for(const shift of shifts){
   for(const left of [west,!west]){
     const dx=left?-width-gap:gap
     if(!fits(x+dx,y+shift))continue
     const toward=left?-1:1
     const turn=below&&shift<0?(left?x-button.left:button.right-x)+16:0
     if(turn+12>gap)continue
     node.hidden=false
     node.dataset.side=left?'left':'right'
     node.style.transform='translate3d('+Math.round(x)+'px,'+Math.round(y)+'px,0)'
     panel.style.left=dx+'px';panel.style.top=shift+'px'
     panel.style.borderWidth=left?'0 2px 0 0':'0 0 0 2px'
     const end=shift+(shift<0?height-16:16)
     const elbow=turn?Math.min(gap,turn+24):27
     path.setAttribute('d','M0 0H'+(turn*toward)+'L'+(elbow*toward)+' '+end+'H'+(gap*toward))
     return
   }
  }
 }
 node.hidden=true
}
