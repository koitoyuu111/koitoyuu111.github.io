import {preferences} from './preferences'
import type {RecordInfo} from './library'
type Resume={slug:string,anchor:string,offset:number,ratio:number,paragraph?:string}
type Note={text:string,body:string,from:number,group?:string,before?:string,after?:string,heading?:string}
function read<T>(key:string,fallback:T):T{
 try{return JSON.parse(preferences.getItem(key)||'null')??fallback}catch{return fallback}
}
function save(key:string,value:unknown){preferences.setItem(key,JSON.stringify(value))}
function codeTools(article:HTMLElement){
 for(const pre of article.querySelectorAll<HTMLPreElement>('pre[data-language]')){
   const frame=pre.closest<HTMLElement>('figure')||pre
   const lines=Array.from(pre.querySelectorAll<HTMLElement>('.ec-line .code'))
   if(!lines.length||frame.dataset.ranges)continue
   frame.dataset.ranges='1'
   const bar=document.createElement('div')
   bar.className='line-tools'
   bar.innerHTML='<button aria-expanded="true">折叠</button><label>行<input aria-label="起止行号" inputmode="text" maxlength="16" placeholder="2-5"></label><button>复制选行</button><span role="status"></span>'
   const [fold,copy]=bar.querySelectorAll('button')
   const input=bar.querySelector('input')!,status=bar.querySelector('span')!
   input.value='1-'+lines.length
   fold.onclick=()=>{
     frame.hidden=!frame.hidden
     fold.ariaExpanded=String(!frame.hidden)
     fold.textContent=frame.hidden?'展开 '+lines.length+' 行':'折叠'
   }
   input.onkeydown=e=>{if(e.key==='Enter')copy.click()}
   copy.onclick=async()=>{
     const m=/^(\d+)(?:\s*[-–至]\s*(\d+))?$/.exec(input.value.trim())
     const a=Number(m?.[1]),b=Number(m?.[2]??a)
     if(!m||a<1||a>b||b>lines.length){status.textContent='有效行号 1–'+lines.length;return}
     for(const row of pre.querySelectorAll('.copy-range'))row.classList.remove('copy-range')
     lines.slice(a-1,b).forEach((line,i)=>{
       const row=line.closest<HTMLElement>('.ec-line')!
       row.style.setProperty('--delay',Math.min(12,i)*18+'ms')
       row.classList.add('copy-range')
     })
     const text=lines.slice(a-1,b).map(line=>line.textContent).join('\n')
     try{await navigator.clipboard.writeText(text);status.textContent='已复制 '+(b-a+1)+' 行'}
     catch{prompt('复制代码',text)}
   }
   frame.before(bar)
 }
}

// Toolbars, equation annotations and lazy diagram labels must not shift saved text offsets.
function textIndex(article:HTMLElement){
 const walk=document.createTreeWalker(article,NodeFilter.SHOW_TEXT,{
   acceptNode:node=>node.parentElement?.closest('script,style,.line-tools,.lab-diagram,.gutter,.copy,.katex-mathml')
     ?NodeFilter.FILTER_REJECT:NodeFilter.FILTER_ACCEPT
 })
 const spans:{node:Text,start:number,end:number}[]=[]
 let text='',n
 while((n=walk.nextNode())){
   const start=text.length
   text+=n.textContent
   if(text.length>start)spans.push({node:n as Text,start,end:text.length})
 }
 function offset(node:Node,i:number){
   const range=new Range()
   range.setStart(node,i);range.collapse(true)
   for(const s of spans){
     if(node===s.node)return s.start+i
     if(range.comparePoint(s.node,0)===1)return s.start
   }
   return text.length
 }
 function locate(note:Note){
   const {text:quote,from,before,after}=note
   if(!quote)return
   let start=-1,score=-1
   for(let i=text.indexOf(quote);i>=0;i=text.indexOf(quote,i+1)){
     const left=before&&text.slice(Math.max(0,i-before.length),i)===before
     const right=after&&text.slice(i+quote.length,i+quote.length+after.length)===after
     const rank=(left?4:0)+(right?4:0)+(i===from?1:0)
     if(rank>score){start=i;score=rank}
     else if(rank===score)start=-1
   }
   if(start<0)return
   const end=start+quote.length
   const a=spans.find(s=>s.end>start),b=spans.find(s=>s.end>=end)
   if(!a||!b)return
   const range=new Range()
   range.setStart(a.node,start-a.start);range.setEnd(b.node,end-b.start)
   return range
 }
 return {text,offset,locate}
}

function annotations(article:HTMLElement,reader:HTMLElement,slug:string,signal:AbortSignal){
 const key='rl-notes:'+slug,notes=read<Note[]>(key,[])
 const list=document.querySelector<HTMLOListElement>('[data-notes]')!
 const add=document.querySelector<HTMLButtonElement>('#ink-add')!
 const editor=document.querySelector<HTMLDialogElement>('#note-editor')!
 const group=editor.querySelector('input')!,memo=editor.querySelector('textarea')!
 const filter=document.querySelector<HTMLSelectElement>('[data-filter]')!
 const status=document.querySelector<HTMLElement>('[data-note-status]')!
 const download=document.querySelector<HTMLButtonElement>('[data-export]')!
 const {text,offset,locate}=textIndex(article)
 const category=(n:Note)=>n.group||'未分类'
 let pending:Note|undefined
 function edit(n:Note){
   pending=n;group.value=n.group||'';memo.value=n.body
   editor.returnValue=''
   editor.querySelector('blockquote')!.textContent=n.text
   editor.showModal()
 }
 function persist(){
   save(key,notes)
   try{status.textContent=localStorage.getItem(key)===JSON.stringify(notes)?'已保存到本机':'浏览器存储受限，请导出备份。'}
   catch{status.textContent='仅本次会话可用，请导出备份。'}
   draw()
 }
 editor.onclose=()=>{
   if(!pending||editor.returnValue!=='save')return
   pending.body=memo.value.trim();pending.group=group.value.trim()
   if(!notes.includes(pending))notes.push(pending)
   if(filter.value&&filter.value!==category(pending))filter.value=''
   persist();pending=undefined
 }
 function draw(){
   const groups=[...new Set(notes.map(category))]
   const current=filter.value
   filter.replaceChildren(new Option('全部分类',''),...groups.map(s=>new Option(s,s)))
   if(groups.includes(current))filter.value=current
   editor.querySelector('datalist')!.replaceChildren(...groups.map(s=>new Option(s,s)))
   document.querySelector('[data-count]')!.textContent=String(notes.length)
   list.replaceChildren()
   download.disabled=!notes.length
   const ranges:Range[]=[]
   for(const n of notes){
     if(filter.value&&category(n)!==filter.value)continue
     const li=document.createElement('li'),go=document.createElement('button'),modify=document.createElement('button'),del=document.createElement('button')
     const range=locate(n)
     if(range)ranges.push(range)
     go.textContent='['+category(n)+'] '+n.text.slice(0,55)+(n.body?'　/　'+n.body:'')+(range?'':'（原文已变更）')
     modify.textContent='编辑';del.textContent='删除';go.disabled=!range
     go.onclick=()=>{
       const frame=range!.startContainer.parentElement?.closest<HTMLElement>('figure[hidden]')
       if(frame)frame.previousElementSibling?.querySelector('button')?.click()
       reader.scrollTop+=range!.getBoundingClientRect().top-reader.getBoundingClientRect().top-110
     }
     modify.onclick=()=>edit(n)
     del.onclick=()=>{if(confirm('删除这条批注？')){notes.splice(notes.indexOf(n),1);persist()}}
     li.append(go,modify,del);list.append(li)
   }
   if('Highlight' in window)CSS.highlights.set('field-note',new Highlight(...ranges))
 }
 filter.onchange=draw
 draw()
 download.onclick=()=>{
   const url=new URL(location.pathname,location.origin)
   const selected=notes.filter(n=>!filter.value||category(n)===filter.value)
   const blocks=selected.map(n=>{
     url.hash=n.heading||''
     return '## ['+category(n)+']('+url.href+')\n\n> '+n.text.replaceAll('\n','\n> ')+'\n\n'+n.body
   })
   const blob=new Blob(['# '+document.querySelector('.record-head h1')!.textContent+'\n\n'+blocks.join('\n\n')+'\n'],{type:'text/markdown;charset=utf-8'})
   const a=document.createElement('a')
   a.href=URL.createObjectURL(blob);a.download=slug+'-notes.md';a.click()
   setTimeout(()=>URL.revokeObjectURL(a.href),1000)
 }
 let selection:Note|undefined
 document.addEventListener('selectionchange',()=>{
   const s=getSelection();add.hidden=true
   if(!s?.rangeCount||s.isCollapsed||!article.contains(s.getRangeAt(0).commonAncestorContainer))return
   const r=s.getRangeAt(0)
   const from=offset(r.startContainer,r.startOffset),end=Math.min(from+1000,offset(r.endContainer,r.endOffset))
   if(end<=from||!text.slice(from,end).trim())return
   const headings=[...article.querySelectorAll('h2[id],h3[id]')]
   const heading=headings.filter(h=>!!(h.compareDocumentPosition(r.startContainer)&Node.DOCUMENT_POSITION_FOLLOWING)).pop()?.id
   selection={text:text.slice(from,end),from,heading,body:'',before:text.slice(Math.max(0,from-40),from),after:text.slice(end,end+40)}
   const rect=r.getBoundingClientRect()
   add.hidden=false;add.style.left=Math.max(8,Math.min(innerWidth-96,rect.left))+'px'
   add.style.top=Math.max(8,Math.min(innerHeight-62,rect.top-38))+'px'
 },{signal})
 add.onpointerdown=e=>e.preventDefault()
 add.onclick=()=>{
   if(!selection)return
   edit(selection);add.hidden=true;getSelection()?.removeAllRanges()
 }
 reader.addEventListener('scroll',()=>add.hidden=true,{passive:true,signal})
 window.addEventListener('keydown',e=>{if(e.altKey&&e.code==='KeyN'&&!add.hidden){e.preventDefault();add.click()}},{signal})
}

type OfflineInfo={edition:string,bytes:number,failed:number,updated:number}
function offlineTools(article:HTMLElement){
 const offline=document.querySelector<HTMLButtonElement>('[data-offline]')!
 const remove=document.querySelector<HTMLButtonElement>('[data-evict]')!
 const status=document.querySelector<HTMLElement>('[data-offline-status]')!
 const page=location.pathname,cacheName='rhine-reader-v2:'+page
 const edition=document.querySelector<HTMLElement>('.field-notes')!.dataset.edition!
 function render(info:OfflineInfo|null){
   remove.hidden=!info
   offline.textContent=info?'更新离线副本':'保存本篇供离线阅读'
   status.textContent=info?'版本 '+info.edition+' · '+(info.bytes/1048576).toFixed(2)+' MB · 保存于 '+new Date(info.updated).toLocaleDateString()+
     (info.edition!==edition?' · 文章已更新':'')+(info.failed?' · '+info.failed+' 项资源未保存，可重试':''):''
 }
 if(!('serviceWorker' in navigator)||!('caches' in window)){
   status.textContent='此环境不支持离线保存。';offline.disabled=true;return
 }
 void caches.match(page+'?__offline_info=1',{cacheName}).then(async r=>{
   if(r)render(await r.json())
   else if(await caches.match(page,{cacheName:'rhine-articles-v1'})){
     remove.hidden=false;offline.textContent='更新离线副本';status.textContent='旧版离线副本，更新后可查看大小。'
   }
 }).catch(()=>status.textContent='本机缓存不可用。')
 remove.onclick=async()=>{
   if(!confirm('移除本篇离线副本？本机笔记会保留。'))return
   try{
     await caches.delete(cacheName)
     if(await caches.has('rhine-articles-v1'))await (await caches.open('rhine-articles-v1')).delete(page)
     render(null);status.textContent='已移除本篇离线副本。'
   }catch{status.textContent='未能移除离线副本。'}
 }
 offline.onclick=async()=>{
   offline.disabled=remove.disabled=true
   status.textContent='正在保存正文与站内资源…'
   try{
     await navigator.serviceWorker.register('/reading-worker.js')
     const registration=await navigator.serviceWorker.ready
     const urls=[...performance.getEntriesByType('resource').map(e=>e.name).filter(s=>!s.includes('/images/')),
       ...Array.from(document.querySelectorAll('img'),i=>i.src),
       ...Array.from(document.querySelectorAll<HTMLScriptElement>('script[src]'),s=>s.src),
       ...Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel=stylesheet]'),s=>s.href)]
     const channel=new MessageChannel()
     const done=new Promise<OfflineInfo>((resolve,reject)=>{
       const t=setTimeout(reject,60000)
       channel.port1.onmessage=e=>{clearTimeout(t);channel.port1.close();if(e.data?.updated)resolve(e.data);else reject()}
     })
     registration.active!.postMessage({page,urls,edition},[channel.port2])
     render(await done)
   }catch{status.textContent='保存失败，请检查网络和浏览器空间后重试。'}
   finally{remove.disabled=offline.disabled=false}
 }
}
let scope:AbortController|undefined
function init(){
 scope?.abort();scope=new AbortController()
 const {signal}=scope
 const all:RecordInfo[]=JSON.parse(document.getElementById('data')!.dataset.items!)
 const last=read<Resume[]>('rl-recent',[])
 const resume=document.querySelector<HTMLAnchorElement>('#resume-last')
 if(resume){
   const r=all.find(r=>r.slug===last[0]?.slug)
   if(r){
     resume.hidden=false;resume.href=r.href;resume.title=r.title
     resume.textContent='续读 '+Math.round(last[0].ratio*100)+'%'
   }
 }
 const reader=document.querySelector<HTMLElement>('.reader')
 const article=document.querySelector<HTMLElement>('.record-prose')
 if(!reader||!article)return
 codeTools(article)
 annotations(article,reader,document.body.dataset.slug!,signal)
 offlineTools(article)
 const blocks=[...article.querySelectorAll<HTMLElement>(':scope > :is(p,h2,h3,h4,ul,ol,table,blockquote,.expressive-code)')]
 const slug=document.body.dataset.slug!
 const previous=last.find(r=>r.slug===slug)
 const active=()=>document.querySelector<HTMLAnchorElement>('.article-toc a[data-current]')
 function persist(){
   const anchor=active()?.hash||''
   const heading=document.getElementById(decodeURIComponent(anchor.slice(1)))
   const top=reader!.getBoundingClientRect().top
   let lo=0,hi=blocks.length
   while(lo<hi){
     const mid=(lo+hi)>>>1
     if(blocks[mid].getBoundingClientRect().top<=top+94)lo=mid+1
     else hi=mid
   }
   const block=blocks[lo-1]
   const paragraph=block&&block.getBoundingClientRect().bottom>=top?block.textContent?.trim().slice(0,90):undefined
   const ref=paragraph?block:heading
   const offset=ref?ref.getBoundingClientRect().top-top:0
   const ratio=reader!.scrollTop/Math.max(1,reader!.scrollHeight-reader!.clientHeight)
   save('rl-recent',[{slug,anchor,offset,ratio,paragraph},...last.filter(r=>r.slug!==slug)].slice(0,12))
 }
 let timer=0
 if(previous&&previous.ratio>.005&&!location.hash){
   const match=previous.paragraph?blocks.filter(b=>b.textContent?.trim().slice(0,90)===previous.paragraph):[]
   const anchor=match.length===1?match[0]:previous.paragraph?null:document.getElementById(decodeURIComponent(previous.anchor.slice(1)))
   // Images and fonts above the saved heading may settle after navigation.
   const restore=()=>{
     const pane=reader!
     pane.scrollTop=anchor?pane.scrollTop+anchor.getBoundingClientRect().top-pane.getBoundingClientRect().top-previous!.offset:previous!.ratio*(pane.scrollHeight-pane.clientHeight)
   }
   restore()
   const reflow=new ResizeObserver(restore)
   reflow.observe(article)
   const timer=window.setTimeout(finish,3000)
   function finish(){clearTimeout(timer);reflow.disconnect()}
   for(const event of ['wheel','touchstart','pointerdown','keydown'])window.addEventListener(event,finish,{signal,once:true,capture:true})
   signal.addEventListener('abort',finish,{once:true})
 }
 reader.addEventListener('scroll',()=>{clearTimeout(timer);timer=window.setTimeout(persist,280)},{passive:true,signal})
 window.addEventListener('pagehide',persist,{signal})
 document.addEventListener('astro:before-swap',()=>{persist();scope?.abort()},{once:true,signal})
 signal.addEventListener('abort',()=>{clearTimeout(timer);CSS.highlights?.delete('field-note')})
 document.querySelector('[data-rewind]')!.addEventListener('click',()=>{reader.scrollTop=0;persist()},{signal})
}
document.addEventListener('astro:page-load',init)
