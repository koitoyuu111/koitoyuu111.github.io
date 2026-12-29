// Keep the hotspot native on controls. Only the brackets move.
const brackets=document.createElement('i')
brackets.className='pointer-lock'
brackets.ariaHidden='true'
const fine=matchMedia('(pointer:fine) and (forced-colors:none)')
const release=()=>brackets.remove()
document.addEventListener('pointerover',e=>{
 if(e.pointerType!=='mouse'||!fine.matches||!(e.target instanceof Element))return
 const target=e.target.closest('button:enabled,a,summary')
 if(!target||target.closest('#boot')||target.closest('article')&&!target.matches('button'))return release()
 if(e.relatedTarget instanceof Node&&target.contains(e.relatedTarget))return
 const r=target.getBoundingClientRect()
 release()
 if(r.width>315||r.height>74||!r.width)return
 Object.assign(brackets.style,{left:r.left-6+'px',top:r.top-2+'px',width:r.width+12+'px',height:r.height+4+'px'})
 ;(target.closest('dialog')??document.body).append(brackets)
})
for(const event of ['astro:before-swap','scroll','pointerdown','close','pointercancel'])document.addEventListener(event,release,true)
window.addEventListener('blur',release)
window.addEventListener('resize',release)
document.addEventListener('pointerout',e=>{if(!e.relatedTarget)release()})
