import {preferences as localStorage,session as sessionStorage} from './preferences'
import {rowSeal} from './insignia'
import {navigate} from 'astro:transitions/client'
import type { RecordInfo } from './library'
import {bindWorkbench} from './workbench'
import {prepareInk} from './opticalInk'
import type { mountStage } from './stage'

let stage:ReturnType<typeof mountStage>|undefined
let cleanup:AbortController
let boundBody:HTMLElement|undefined
const phone=matchMedia('(max-width:767px),(orientation:portrait)')
const el=(id:string)=>document.getElementById(id)!
const send=(type:string)=>window.dispatchEvent(new CustomEvent('rhine:'+type))
const pad=(n:number)=>String(n).padStart(2,'0')
import {effect} from './mechanicalFx'
function click(){effect('select')}
window.addEventListener('rhine:click',click)
function init(){
 if(boundBody===document.body)return
 if(location.pathname==='/posts/2026-foc-4310-bldc/'&&new URLSearchParams(location.search).get('unit')==='motor'){
   const url=new URL('/foc/',location.href)
   url.search=location.search;url.searchParams.delete('unit');url.searchParams.set('tab','motor')
   location.replace(url.href);return
 }
 boundBody=document.body
 cleanup?.abort();cleanup=new AbortController()
 const {signal}=cleanup
 const on=(id:string,fn:()=>void)=>el(id)?.addEventListener('click',fn,{signal})
 const body=document.body,view=body.dataset.view!,host=el('stage')
 const all:RecordInfo[]=JSON.parse(el('data').dataset.items!)
 const channels:{name:string;ids:string[]}[]=JSON.parse(el('data').dataset.channels!)
 const rack=view==='rack',detail=view==='detail',axis=view==='axis'
 const category=new URLSearchParams(location.search).get('collection')
 const racks=[{name:'全部档案',id:'all',items:all},...channels.map((c,i)=>({
   name:c.name,id:String(i),items:all.filter(r=>c.ids.includes(r.slug))
 })).filter(r=>r.items.length)]
 const liked=all.filter(r=>localStorage.getItem('rhine-like:'+r.slug)==='1')
 if(liked.length){
   racks.push({name:'我的收藏',id:'liked',items:liked})
   if(rack){
     const b=document.createElement('button')
     b.dataset.rackRow=String(racks.length-1);b.title='我的收藏';b.ariaLabel=b.title
     document.querySelector('.row-ticks')?.append(b)
     el('row-number').nextSibling!.textContent=' / '+pad(racks.length)
   }
 }
 let row=rack?Math.max(0,racks.findIndex(r=>r.id===category)):0
 let pool=racks[row].items
 const wrap=(i:number,length=pool.length)=>(i%length+length)%length
 const remembered=()=>sessionStorage.getItem('rhine-rack-'+racks[row].id)
 const locate=(slug:string|null)=>Math.max(0,pool.findIndex(r=>r.slug===slug))
 let index=locate(body.dataset.slug||remembered()||sessionStorage.getItem('rhine-selection'))
 let lane=0
 const rowControls=Array.from(document.querySelectorAll<HTMLButtonElement>('[data-rack-row]'))
 const ui=document.querySelector<HTMLElement>('.rack-ui')
 const marker=document.querySelector<HTMLElement>('.disc-marker')
 const lastRow=sessionStorage.getItem('rhine-active-row')
 const backRow=axis?racks.find(r=>r.id===lastRow):detail?racks.find(r=>r.id===lastRow&&r.items.some(item=>item.slug===body.dataset.slug)):null
 const backHref=backRow&&backRow.id!=='all'?'/?collection='+backRow.id:'/'
 if(axis)document.querySelector<HTMLAnchorElement>('.axis-back')!.href=backHref
 if(detail){
   document.querySelector<HTMLAnchorElement>('.strip a')!.href=backHref
   if(backRow)sessionStorage.setItem('rhine-rack-'+backRow.id,body.dataset.slug!)
 }
 let previewOrigin:number|undefined
 if(rack)window.addEventListener('rhine:seek',e=>{
   const {hrefs,target}=(e as CustomEvent<{hrefs:string[],target:string}>).detail
   const item=pool.findIndex(r=>r.href===target)
   if(item>=0){
     previewOrigin??=index
     if(item!==index)select(item-index)
   }else if(previewOrigin!==undefined){
     if(index!==previewOrigin)select(previewOrigin-index)
     previewOrigin=undefined
   }
   stage?.search(hrefs,item>=0?target:'')
 },{signal})
 const summary=document.createElement('p')
 marker?.querySelector('div')?.append(summary)
 let summaryTimer=0
 let markerTimer=0
 function retract(){
   clearTimeout(summaryTimer)
   if(!marker||marker.hidden)return
   marker.classList.add('retract')
   clearTimeout(markerTimer)
   markerTimer=window.setTimeout(()=>{marker.hidden=true},180)
 }
 let hoverTimer=0,hoverFrame=0,hoverSlot:number|undefined,blockedUntil=0
 function resetHover(ms=0){
   if(ms)blockedUntil=performance.now()+ms
   cancelAnimationFrame(hoverFrame);hoverFrame=0
   clearTimeout(hoverTimer);hoverSlot=undefined
   delete host.dataset.hit
   delete host.dataset.locked
   retract()
   stage?.mark(null);stage?.preview(null)
 }
 signal.addEventListener('abort',()=>{resetHover();clearTimeout(markerTimer)},{once:true})
 if(detail){sessionStorage.setItem('rhine_boot_seen','1')}
 const isGlass=()=>document.documentElement.dataset.theme==='glass'
 function sync(){el('skin').querySelector('span')!.textContent=isGlass()?'实体纸壳':'孤星玻璃'}
 function theme(){
   resetHover(510)
   const skin=isGlass()?'paper':'glass'
   document.documentElement.dataset.theme=skin
   localStorage.setItem('rhine-theme',skin);sync();stage?.theme()
   window.dispatchEvent(new CustomEvent('rhine:theme',{detail:skin}))
 }
 sync()
 on('skin',theme);on('drawer-open',()=>send('drawer'));on('search-open',()=>send('search'))
 const rows=[...document.querySelectorAll<HTMLAnchorElement>('[data-item]')]
 const lanes=[...document.querySelectorAll<HTMLAnchorElement>('[data-axis]')]
 const reader=document.querySelector<HTMLElement>('.reader')
 let hiddenDisc=false
 function syncVisibility(){
   if(!reader)return
   const scroll=phone.matches&&!body.classList.contains('inspecting')?Math.max(0,reader.scrollTop):0
   const hidden=body.classList.contains('wide')||(phone.matches&&scroll>=host.clientHeight)
   if(!hidden&&phone.matches)body.style.setProperty('--model-scroll',scroll+'px')
   if(hiddenDisc!==hidden){
     hiddenDisc=hidden;stage?.sleep(hidden)
     body.classList.toggle('model-hidden',hidden)
   }
 }
 function progress(){
   if(!reader)return
   syncVisibility()
   const max=reader.scrollHeight-reader.clientHeight
   const ratio=max>0?Math.min(1,Math.max(0,reader.scrollTop/max)):0
   el('progress').style.width=ratio*100+'%';el('percent').textContent=Math.round(ratio*100)+'%'
   body.style.setProperty('--reading',ratio*100+'%')
 }
 function wide(){
   if(!reader||phone.matches)return
   const line=reader.getBoundingClientRect().top+70
   const anchor=[...reader.querySelectorAll('article h2,article h3,article p,article pre')].find(node=>node.getBoundingClientRect().bottom>line)
   const y=anchor?.getBoundingClientRect().top||0
   const full=body.classList.toggle('wide')
   syncVisibility()
   el('wide-btn').textContent=full?'检视光盘 [F]':'全宽阅读 [F]'
   if(anchor)reader.scrollTop+=anchor.getBoundingClientRect().top-y
   progress()
 }
 function animate(step:number,vertical=false){
   if(!ui)return
   ui.style.setProperty('--file-x',vertical?'0px':Math.sign(step)*14+'px')
   ui.style.setProperty('--file-y',vertical?Math.sign(step)*14+'px':'0px')
   ui.classList.remove('swap','row-swap')
   void ui.offsetWidth
   ui.classList.add('swap')
   if(vertical)ui.classList.add('row-swap')
 }
 function changeRow(delta:number){
   if(!rack||!delta||racks.length<2)return
   resetHover(matchMedia('(prefers-reduced-motion:reduce)').matches?0:800)
   const seal=el('row-emblem')
   const old=seal.style.getPropertyValue('--seal')
   const container=seal.parentElement!
   container.style.setProperty('--prior-seal',old)
   row=wrap(row+delta,racks.length)
   pool=racks[row].items
   index=locate(remembered())
   const url=new URL(location.href)
   if(row)url.searchParams.set('collection',racks[row].id)
   else url.searchParams.delete('collection')
   history.replaceState(history.state,'',url)
   select()
   stage?.changeRow(pool,index,delta)
   animate(delta,true)
   if(phone.matches)rows[all.indexOf(pool[index])].scrollIntoView({block:'nearest'})
   effect('rail')
 }
 function select(step=0,hover=false){
   if(axis){
     lane=wrap(lane+step,lanes.length)
     lanes.forEach((link,i)=>link.classList.toggle('active',i===lane))
   }else if(rack){
     if(step&&!hover){
       if(pool.length===1)return
       resetHover(380)
     }
     index=wrap(index+step)
     const r=pool[index]
     if(previewOrigin===undefined){
       sessionStorage.setItem('rhine-selection',r.slug)
       sessionStorage.setItem('rhine-rack-'+racks[row].id,r.slug)
       sessionStorage.setItem('rhine-active-row',racks[row].id)
     }
     if(!step){
       el('row-number').textContent=pad(row+1)
       el('row-name').textContent=racks[row].name
       el('row-emblem').style.setProperty('--seal','url('+rowSeal(racks[row].id)+')')
       rowControls.forEach((control,i)=>control.setAttribute('aria-pressed',String(row===i)))
     }
     const channel=row?racks[row]:null
     const number=el('number')
     number.dataset.previous=number.textContent??''
     const shade:Record<string,string>={foc:'#9773c9',orbit:'#649bc7',pcb:'#c06250',reticle:'#4c92b2',hex:'#c49747',signal:'#55aa97'}
     body.style.setProperty('--edition',shade[r.motif]??'#95a5ae')
     el('register-id').textContent='R'+pad(row+1)+'   /   '+pad(index+1)+'–'+pad(pool.length)
     number.textContent=pad(index+1);el('total').textContent=pad(pool.length)
     el('channel').textContent=(row?'COLLECTIONS':'TECHNICAL ARCHIVE')+'  /  '+(channel?.name||r.sub)+'  ↗'
     el('record-name').textContent=r.name;el('record-code').textContent=r.code;el('record-tech').replaceChildren(...r.tech.split(/\s*\/\s*/).map((value,i)=>{
       const tag=document.createElement('span')
       tag.textContent=(i?'  /  ':'')+value
       tag.style.setProperty('--i',String(i))
       return tag
     }))
     if(r.slug==='2026-dianti-h'&&!channel)el('channel').textContent='TECHNICAL ARCHIVE  /  2026 电赛 H 题 · 满分省一  ↗'
     const cover=document.querySelector<HTMLElement>('.backup-art span')
     if(cover)cover.textContent=r.label
     const link=el('inspect') as HTMLAnchorElement
     link.href=r.href; link.children[0].textContent=r.slug==='foc'?'进入实验室':'抽出光盘阅读'
     const positions=new Map(pool.map((item,i)=>[item,i]))
     rows.forEach((a,i)=>{
       const position=positions.get(all[i])??-1
       a.hidden=position===-1
       if(position!==-1)a.querySelector('small')!.textContent=pad(position+1)
       a.classList.toggle('active',all[i]===r)
     })
     for(const id of ['prev','next'])(el(id) as HTMLButtonElement).disabled=pool.length<2
     if(phone.matches&&step)rows[all.indexOf(r)].scrollIntoView({block:'nearest'})
     if(step){
       animate(step)
       stage?.select(index,step,hover)
     }
   }
   if(step)click()
 }
 function pure(value:boolean){
   resetHover()
   body.classList.toggle('pure',value)
   el('pure').setAttribute('aria-pressed',String(value))
   for(const node of [ui,body.querySelector<HTMLElement>('.mast')])if(node)node.inert=value
   if(!value)el('pure').focus({preventScroll:true})
 }
 if(host.classList.contains('no-webgl'))body.classList.add('flat')
 if(rack||detail||axis){
   select()
   if(detail)sessionStorage.setItem('rhine-selection',pool[index].slug)
   on('row-prev',()=>changeRow(-1));on('row-next',()=>changeRow(1))
   document.querySelector('.rack-rows')?.addEventListener('click',e=>{
     if((e as MouseEvent).detail>0)(e.target as HTMLElement).closest('button')?.blur()
   },{signal})
   rowControls.forEach((control,i)=>control.addEventListener('click',()=>changeRow(i-row),{signal}))
   if(reader){
     const size=new ResizeObserver(progress)
     size.observe(reader.querySelector('article')!)
     signal.addEventListener('abort',()=>size.disconnect(),{once:true})
   }
   phone.addEventListener('change',()=>{
     resetHover()
     if(rack&&body.classList.contains('pure'))pure(false)
     body.classList.remove('wide','toc-open')
     if(detail)el('wide-btn').textContent='全宽阅读 [F]'
     syncVisibility()
   },{signal})
   let spin=stage?.spinning()??false,layers=false,lidOpen=true,annotated=false
   const reduced=matchMedia('(prefers-reduced-motion:reduce)')
   function updateSpin(){
     if(!detail)return
     el('rotate-disc').textContent=spin?'暂停微旋':'开启微旋'
     el('rotate-disc').setAttribute('aria-pressed',String(spin))
     stage?.spinTo(spin)
   }
   reduced.addEventListener('change',()=>{spin=false;updateSpin()},{signal})
   function status(){
     const label=document.querySelector<HTMLElement>('.model-status')
     if(!label)return
     const state=host.dataset.hardware
     label.hidden=state==='ready'||body.classList.contains('flat')
     if(!label.hidden){
       el('model-message').textContent=state==='fallback'?'已使用简化零件':layers?'正在准备分层检视…':'正在载入盘盒…'
       el('retry-model').hidden=state!=='fallback'
     }
   }
   host.addEventListener('hardware',status,{signal})
   on('retry-model',()=>stage?.retry())
   window.addEventListener('online',()=>stage?.retry(),{signal})
   function ready(){
     if(signal.aborted)return
     stage?.activate(view,pool,index,racks.map(r=>({
       items:r.items,base:Math.max(0,r.items.findIndex(item=>item.slug===sessionStorage.getItem('rhine-rack-'+r.id)))
     })),row)
     if(detail){
       for(const id of ['free-disc','free-mobile'])el(id).removeAttribute('disabled')
       updateSpin();stage?.expand(layers,lidOpen);if(annotated)stage?.guide(el('assembly-key'));status()
       if(hiddenDisc)stage?.sleep(true)
     }
   }
   if(stage)ready()
   // Start decoding seals while Three loads. Bound the wait for missing ink.
   else Promise.all([import('./stage'),Promise.race([
     prepareInk(all),new Promise(resolve=>setTimeout(resolve,120))
   ])]).then(([{mountStage}])=>{
     if(signal.aborted)return
     stage=mountStage(host,all);ready()
   }).catch(error=>{console.warn('3D disabled',error);body.classList.add('flat');host.classList.add('no-webgl');status()})
   on('next',()=>select(1));on('prev',()=>select(-1))
   on('rotate-disc',()=>{spin=!spin;updateSpin()})
   function showGuide(value:boolean){
     annotated=value
     body.classList.toggle('annotated',value)
     const key=el('assembly-key')
     key.hidden=!value
     if(!value){
       if(key.contains(document.activeElement))el(phone.matches?'guide-mobile':'guide-disc').focus({preventScroll:true})
       key.querySelectorAll('.selected').forEach(node=>node.classList.remove('selected'))
     }
     for(const id of ['guide-disc','guide-mobile'])el(id).setAttribute('aria-pressed',String(value))
     stage?.guide(value?key:null)
   }
   function separate(value:boolean){
     if(!value&&annotated)showGuide(false)
     layers=value;stage?.expand(value,lidOpen);status()
     el('hinge-disc').setAttribute('aria-pressed',String(lidOpen&&!layers))
     el('hinge-disc').textContent=(lidOpen&&!layers?'合上盒盖':'打开盒盖')+' [O]'
     for(const id of ['explode-disc','explode-mobile']){
       el(id).setAttribute('aria-pressed',String(value))
       el(id).textContent=(value?'合拢盘盒':'分层检视')+(id==='explode-disc'?' [E]':'')
     }
   }
   const toggleLayers=()=>{click();separate(!layers)}
   const toggleGuide=()=>{
     click();showGuide(!annotated)
     if(annotated&&!layers)separate(true)
   }
   on('guide-disc',toggleGuide);on('guide-mobile',toggleGuide)
   let saved={annotated,layers,lidOpen,spin}
   const bench=detail?bindWorkbench(signal,()=>stage,enabled=>{
     if(enabled){
       saved={annotated,layers,lidOpen,spin}
       spin=false;updateSpin();showGuide(true)
     }else{
       lidOpen=saved.lidOpen;spin=saved.spin;updateSpin()
       showGuide(saved.annotated);separate(saved.layers)
     }
     syncVisibility()
   }):undefined
   for(const button of body.querySelectorAll<HTMLElement>('#assembly-key button')){
     const point=()=>stage?.pointAt(Number(button.dataset.part))
     const clear=()=>stage?.pointAt(-1)
     button.addEventListener('pointerenter',point,{signal})
     button.addEventListener('focus',point,{signal})
     button.addEventListener('click',()=>bench?.open(Number(button.dataset.part)),{signal})
     button.addEventListener('pointerleave',clear,{signal})
     button.addEventListener('blur',clear,{signal})
   }
   host.addEventListener('pointerleave',()=>stage?.pointAt(-1),{signal})
   on('explode-disc',toggleLayers);on('explode-mobile',toggleLayers)
   on('hinge-disc',()=>{effect(lidOpen?'lock':'hinge');lidOpen=layers||!lidOpen;separate(false)})
   on('reset-disc',()=>{stage?.reset();lidOpen=true;separate(false)})
   on('pure',()=>pure(!body.classList.contains('pure')))
   on('wide-btn',wide);on('toc-btn',()=>body.classList.toggle('toc-open'))
   reader?.addEventListener('scroll',progress,{signal,passive:true})
   window.addEventListener('resize',progress,{signal})
   progress()
   let x=0,y=0,px=0,py=0,moved=false
   // Pick the stable slot under the mouse once per display frame. A short
   // dwell avoids loading textures for every spine crossed in a fast sweep.
   let mx=-1,my=-1
   function hoverPick(){
     hoverFrame=0
     if(!stage||signal.aborted||document.querySelector('dialog[open],#boot:not([hidden])'))return
     const wait=blockedUntil-performance.now()
     if(wait>0){
       clearTimeout(hoverTimer)
       hoverTimer=window.setTimeout(hoverPick,Math.ceil(wait))
       return
     }
     const hit=stage.pick(mx,my)
     if(hit===undefined){resetHover();return}
     host.dataset.hit=''
     if(hit===hoverSlot)return
     clearTimeout(hoverTimer)
     hoverSlot=hit
     delete host.dataset.locked
     stage.preview(hit)
     const choose=()=>{
       if(!marker||signal.aborted||hoverSlot!==hit||host.matches(':active')||
         document.querySelector('dialog[open]'))return
       if(hit!==0)select(hit,true)
       clearTimeout(markerTimer)
       clearTimeout(summaryTimer)
       summary.textContent=''
       const item=pool[index]
       summaryTimer=window.setTimeout(()=>{
         if(signal.aborted||hoverSlot!==0||host.clientWidth<960||host.clientHeight<560)return
         summary.textContent=item.description||item.date+' · '+item.sub
         stage?.mark(marker)
       },1550)
       marker.classList.remove('retract','deployed')
       marker.hidden=false
       host.dataset.locked=''
       void marker.offsetWidth
       marker.classList.add('deployed')
       hoverSlot=0
       marker.querySelector('span')!.textContent=pad(index+1)+'  /  '+pool[index].code
       marker.querySelector('small')!.textContent=pool[index].label
       marker.querySelector('em')!.textContent=pool[index].tech.split('/').slice(0,2).join(' / ').trim()
       stage?.mark(marker)
     }
     if(hit===0)choose()
     else hoverTimer=window.setTimeout(choose,85)
   }
   host.addEventListener('pointerleave',()=>{
     mx=my=-1;stage?.aim(0,0,false);resetHover()
   },{signal})
   host.onpointerdown=e=>{
     if(e.button!==0)return
     if(!detail&&host.dataset.locked===undefined)resetHover()
     else if(rack)stage?.press(true)
     host.setPointerCapture(e.pointerId);px=x=e.clientX;py=y=e.clientY;moved=false
   }
   host.onpointermove=e=>{
     if(!host.hasPointerCapture(e.pointerId)){
       if(e.pointerType==='mouse'&&!phone.matches&&!axis&&!e.buttons){
         if(annotated)stage?.pointAt(-1,e.clientX,e.clientY)
         stage?.aim(e.clientX/host.clientWidth*2-1,1-e.clientY/host.clientHeight*2)
       }
       if(rack&&e.pointerType==='mouse'&&!phone.matches&&!e.buttons&&!body.classList.contains('pure')&&
         Math.hypot(e.clientX-mx,e.clientY-my)>=3){
         mx=e.clientX;my=e.clientY
         if(!hoverFrame)hoverFrame=requestAnimationFrame(hoverPick)
       }
       return
     }
     if(rack&&e.pointerType==='touch')stage?.tiltTouch((e.clientX-x)/92)
     moved ||= Math.hypot(e.clientX-x,e.clientY-y)>6
     if(moved&&rack&&e.pointerType==='mouse'&&hoverSlot!==undefined)stage?.grip(e.clientX-x,e.clientY-y)
     else if(moved&&rack&&hoverSlot!==undefined)resetHover()
     if(detail&&moved){
       stage?.turn(e.clientX-px,e.clientY-py)
       if(body.classList.contains('inspecting')&&el('orbit').getAttribute('aria-pressed')==='true')bench?.sync()
     }
     px=e.clientX;py=e.clientY
   }
   // The transparent reader sits above the mobile canvas. Forward only
   // horizontal drags in its header, leaving vertical reading gestures native.
   if(detail&&reader){
     let touch:number|undefined,startX=0,lastX=0
     reader.addEventListener('pointerdown',e=>{
       if(!phone.matches||e.button!==0||!(e.target as Element).classList.contains('mobile-model'))return
       touch=e.pointerId;lastX=startX=e.clientX
     },{signal})
     reader.addEventListener('pointermove',e=>{
       if(e.pointerId!==touch||Math.abs(e.clientX-startX)<5)return
       stage?.turn(e.clientX-lastX,0);lastX=e.clientX
     },{signal})
     const end=(e:PointerEvent)=>{
       if(touch!==e.pointerId)return
       touch=undefined;stage?.reset()
     }
     reader.addEventListener('pointerup',end,{signal})
     reader.addEventListener('pointercancel',end,{signal})
     reader.addEventListener('pointerleave',end,{signal})
   }
   host.onpointercancel=()=>{stage?.press(false);stage?.tiltTouch(0);resetHover();stage?.reset()}
   host.onpointerup=e=>{
    if(rack){stage?.press(false);stage?.tiltTouch(0);if(moved)resetHover()}
    if(!host.hasPointerCapture(e.pointerId))return
    if(detail){if(!moved)bench?.pick(e.clientX,e.clientY);stage?.reset();return}
    if(body.classList.contains('pure')){pure(false);return}
    if(moved){
      const dx=e.clientX-x,dy=e.clientY-y
      if(rack&&Math.abs(dy)>Math.abs(dx)&&Math.abs(dy)>35)changeRow(dy<0?1:-1)
      else if(Math.abs(dx)>35)select(dx<0?1:-1)
      return
    }
    if(!rack)return
    const hit=stage?.pick(e.clientX,e.clientY)
    if(hit===0)el('inspect').click()
    else if(hit!==undefined)select(hit)
   }
   let last=0
   window.addEventListener('wheel',e=>{
    if(detail||e.ctrlKey||phone.matches||document.querySelector('dialog[open],#boot:not([hidden])'))return
    const distance=Math.abs(e.deltaY)>Math.abs(e.deltaX)?e.deltaY:e.deltaX
    if(Math.abs(distance)<2||Date.now()-last<220)return
    last=Date.now()
    if(rack&&(e.shiftKey||(e.target as Element).closest('.rack-rows')))changeRow(Math.sign(distance))
    else select(Math.sign(distance))
   },{signal,passive:true})
 }else stage?.sleep(true)
 if(rack)on('inspect',()=>effect('release'))
 if(axis)for(const [i,link] of lanes.entries()){
   link.style.setProperty('--lag',(150+62*i)+'ms')
   const highlight=()=>{if(i!==lane)select(i-lane)}
   link.addEventListener('pointerenter',highlight,{signal})
   link.addEventListener('focus',highlight,{signal})
 }
 document.addEventListener('keydown',e=>{
   if(document.querySelector('dialog[open],.fancybox__container,.f-html.has-html')||e.defaultPrevented)return
   if(detail&&!e.repeat&&!e.ctrlKey&&!e.altKey&&!e.metaKey&&!body.classList.contains('wide')&&!body.classList.contains('flat')&&
      !(e.target instanceof HTMLTextAreaElement)&&!(e.target instanceof HTMLInputElement&&e.target.type!=='range')&&['s','b'].includes(e.key.toLowerCase())){
      e.preventDefault()
      el('free-disc').matches(':disabled')||document.getElementById(e.key.toLowerCase()==='s'?'scan':'flip')?.click()
      return
   }
   if(body.classList.contains('inspecting')){
     if(!e.repeat&&(e.key==='Escape'||e.key.toLowerCase()==='v'))el('leave-bench').click()
     return
   }
   if(e.target instanceof HTMLInputElement||e.target instanceof HTMLSelectElement||e.target instanceof HTMLTextAreaElement)return
   if(document.querySelector('#boot:not([hidden])')){if(['Escape','Enter',' '].includes(e.key)){e.preventDefault();el('skip')?.click()}return}
   if(e.key==='?'){e.preventDefault();el('shortcut-help')?.closest('dialog')?.showModal();return}
   if(e.key==='/'||((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k')){e.preventDefault();send('search');return}
   if(e.ctrlKey||e.metaKey||e.altKey)return
   if(e.key==='Escape'){
    if(body.classList.contains('toc-open'))body.classList.remove('toc-open')
    else if(body.classList.contains('pure'))pure(false)
    else if(detail||axis)navigate(backHref)
   }else if(e.key.toLowerCase()==='f'&&detail)wide()
   else if(e.key.toLowerCase()==='v'&&detail&&!e.repeat&&!body.classList.contains('wide')&&!body.classList.contains('flat'))el('free-disc').click()
   else if(e.key.toLowerCase()==='i'&&detail&&!e.repeat&&!body.classList.contains('wide')&&!body.classList.contains('flat'))el('guide-disc').click()
   else if(e.key.toLowerCase()==='o'&&detail&&!e.repeat&&!body.classList.contains('wide'))el('hinge-disc').click()
   else if(e.key.toLowerCase()==='e'&&detail&&!e.repeat&&!body.classList.contains('wide'))el('explode-disc').click()
   else if(rack&&e.key.toLowerCase()==='p'&&!e.repeat) pure(!body.classList.contains('pure'))
   else if(rack&&e.key==='Tab'&&body.classList.contains('pure'))pure(false)
   else if(rack||axis){
    if(rack&&(e.key==='ArrowUp'||e.key==='ArrowDown')){
      e.preventDefault()
      if(!e.repeat)changeRow(e.key==='ArrowUp'?-1:1)
      return
    }
    if(e.key==='ArrowLeft'||e.key==='ArrowRight'||(axis&&['ArrowUp','ArrowDown'].includes(e.key))){
      e.preventDefault();select(['ArrowLeft','ArrowUp'].includes(e.key)?-1:1)
      if(axis&&document.activeElement?.closest('[data-axis]'))lanes[lane].focus()
    }
    if(e.key==='Enter'&&!e.repeat&&!((e.target as HTMLElement)?.closest('a,button')))(axis?lanes[lane]:el('inspect')).click()
   }
 },{signal})
}
// A swapped article is already interactive while Astro is still loading its
// scripts. Bind the return link and Esc before the first visible frame.
document.addEventListener('astro:after-swap',()=>{
 if(document.body.dataset.view==='detail')init()
 if(document.body.classList.contains('enter-lab')){
   const incoming=document.body
   const entry=incoming.querySelector<HTMLElement>('.station-entry')!
   const finish=()=>{
     incoming.classList.remove('enter-lab')
     incoming.dispatchEvent(new Event('lab:revealed'))
   }
   const gate=entry.getAnimations().find(a=>a instanceof CSSAnimation&&a.animationName==='gate')
   if(!gate){finish();return}
   entry.addEventListener('pointerdown',()=>gate.cancel(),{once:true})
   const skip=(e:KeyboardEvent)=>{if(e.key==='Escape'||e.key==='Tab')gate.cancel()}
   window.addEventListener('keydown',skip)
   void gate.finished.catch(()=>{}).then(()=>{
     window.removeEventListener('keydown',skip)
     finish()
   })
 }
})
document.addEventListener('astro:page-load',init)
document.addEventListener('astro:before-swap',event=>{
 if(document.body.dataset.view!=='foc'&&event.newDocument.body.dataset.view==='foc'){
   stage?.sleep(true)
   if(!matchMedia('(prefers-reduced-motion:reduce)').matches)
     event.newDocument.body.classList.add('enter-lab')
 }
 cleanup?.abort()
 boundBody=undefined
})
