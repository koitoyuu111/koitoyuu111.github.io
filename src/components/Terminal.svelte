<script lang="ts">
 import {preferences as localStorage,session as sessionStorage,grade,grades} from '../lib/preferences'
 import { onMount,tick } from 'svelte'
 import { navigate } from 'astro:transitions/client'
 import type {RecordInfo} from '../lib/library'
 export let items:RecordInfo[]
 let modal:HTMLDialogElement, input:HTMLInputElement, searching=false, glass=false, fx=false, query='', telemetry='', busy=false
 let matches:{title:string,href:string,excerpt?:string}[]=[]
 let index:any, serial=0
 let graphics=''
 let quality=0,standby=true
 function toggleStandby(){
   standby=!standby
   localStorage.setItem('rhine-standby',standby?'1':'0')
   window.dispatchEvent(new Event('rhine:standby'))
 }
 function nextQuality(){
   quality=(quality+1)%grades.length
   localStorage.setItem('rhine-quality',String(quality))
   window.dispatchEvent(new Event('rhine:quality'))
 }
 let playing=false, audioFailed=false
 const music=()=>document.getElementById('ambient') as HTMLAudioElement
 async function sound(){
   const audio=music()
   audioFailed=false
   if(!audio.paused){audio.pause();return}
   if(!audio.hasAttribute('src'))audio.src='/music/灰澈 - 星茶会.mp3'
   audio.volume=.32
   try{await audio.play()}catch{audioFailed=true}
 }
 const links=[['/foc/?tab=principles','控制原理 · FOC 交互实验'],['/foc/?tab=motor','电机检视'],['/foc/?tab=scope','Koitoyuu Scope 上位机'],['/foc/?tab=serial','实时串口 · 简易版'],['/foc/?tab=sync','电机同步回放'],['/atlas/','技术图谱与对比'],['/atlas/#favorites','收藏夹'],['/','光盘阵列'],['/collections/','专栏俯视'],['/works/','作品集'],['/archive/','归档与标签'],['/foc/','电机驱动与控制实验室'],['/gallery/','影像库'],['/friends/','友情链接'],['/about-privacy/','关于与隐私']]
 function sync(){glass=document.documentElement.dataset.theme==='glass'}
 async function open(search:boolean){
   searching=search;sync();query='';playing=!music().paused;await tick()
   modal.showModal()
   updateStats()
   if(search) {input?.focus();find('')}
 }
 function dismiss(){
   // Restore the rack before the browser queues the dialog's close event.
   serial++
   beam('',true)
   modal.close()
 }
 function beam(href='',clear=false){
   if(!searching||!modal?.open)return
   const hrefs=clear||!query.trim()&&!href?[]:matches.map(m=>m.href.split('#')[0])
   window.dispatchEvent(new CustomEvent('rhine:seek',{detail:{hrefs,target:href.split('#')[0]||hrefs[0]||''}}))
 }
 async function find(value:string){
   const term=value.trim(),ticket=++serial
   if(term.startsWith('>')){
     matches=links.filter(([,name])=>name.toLowerCase().includes(term.slice(1).trim().toLowerCase())).map(([href,title])=>({href,title}))
     beam();return
   }
   matches=items.filter(i=>[i.title,i.tech,i.description,...i.tags].join().toLowerCase().includes(term.toLowerCase()))
   beam()
   if(!term||import.meta.env.DEV)return
   try{
    index??=await import(/* @vite-ignore */ new URL('/pagefind/pagefind.js',location.href).href)
    const {results}=await index.search(term)
    const docs=await Promise.all(results.slice(0,16).map((r:any)=>r.data()))
    if(ticket!==serial)return
    // Keep snippets as plain text. Only navigate to paths in this archive.
    const found=new Map(matches.map(m=>[m.href,m]))
    function snippet(html:string){
      return new DOMParser().parseFromString(html||'','text/html').body.textContent?.trim().slice(0,118)
    }
    for(const d of docs){
      const u=new URL(d.url,location.href)
      if(u.origin!==location.origin||!u.pathname.startsWith('/posts/'))continue
      const label=found.get(u.pathname)?.title||d.meta.title||u.pathname
      found.set(u.pathname,{title:label,href:u.pathname,excerpt:snippet(d.excerpt)})
      for(const sub of (d.sub_results||[]).slice(0,4)){
        const section=new URL(sub.url,u)
        if(section.hash&&section.pathname===u.pathname){
          const href=u.pathname+section.hash
          found.set(href,{title:sub.title||label,href,excerpt:snippet(sub.excerpt)})
        }
      }
    }
    matches=Array.from(found.values())
    beam()
   }catch{/* Static metadata search remains available offline. */}
 }
 async function locate(){
   busy=true
   try{
    const r=await fetch('https://ipwho.is/',{signal:AbortSignal.timeout(5500),referrerPolicy:'no-referrer'});const d=await r.json()
    if(!d.success)throw Error()
    const rad=Math.PI/180
    const km=12742*Math.asin(Math.sqrt(Math.sin((d.latitude-30.5728)*rad/2)**2+Math.cos(d.latitude*rad)*Math.cos(30.5728*rad)*Math.sin((d.longitude-114.2792)*rad/2)**2))
    telemetry=[d.ip.replace(/[.:][^.:]+$/,'.***'),d.city,d.connection?.isp,'距武汉约 '+Math.round(km)+' km'].join('  /  ')
   }catch{telemetry='查询未完成，可稍后重试。'}finally{busy=false}
 }
 function updateStats(){
   if(!modal?.open)return
   const subject=document.querySelector<HTMLElement>('#instrument:not([hidden])')||
     (['rack','axis','detail'].includes(document.body.dataset.view||'')?document.getElementById('stage'):null)
   graphics=subject?.dataset.renderStats||''
 }
 onMount(()=>{
   window.addEventListener('rhine:graphics',updateStats)
   const audio=music(),change=()=>playing=!audio.paused
   change()
   audio.addEventListener('play',change);audio.addEventListener('pause',change)
   sync();quality=grade();standby=localStorage.getItem('rhine-standby')!=='0';fx=localStorage.getItem('rhine-fx')==='1'
   const search=()=>open(true),drawer=()=>open(false)
   window.addEventListener('rhine:search',search)
   window.addEventListener('rhine:drawer',drawer)
   return ()=>{window.removeEventListener('rhine:graphics',updateStats);audio.removeEventListener('play',change);audio.removeEventListener('pause',change);window.removeEventListener('rhine:search',search);window.removeEventListener('rhine:drawer',drawer)}
 })
</script>
<dialog on:cancel|preventDefault={dismiss} class:searching bind:this={modal} aria-label={searching?'检索档案':'终端抽屉'} on:click={e=>{if(e.target===modal)dismiss()}}>
 <div class="terminal-panel">
  <div class="pair"><small>KOITOYUU &nbsp; / &nbsp; {searching?'SEARCH':'TERMINAL'}</small><button on:click={dismiss}>关闭 &nbsp; ESC</button></div>
  {#if searching}
   <h2>检索档案</h2>
   <div class="pair" style="margin-bottom:12px"><a href="/foc/?tab=motor">电机检视 ↗</a><a href="/foc/?tab=scope">上位机 ↗</a><a href="/atlas/">技术图谱 ↗</a></div>
   <input bind:this={input} bind:value={query} placeholder="标题、技术、关键词，或输入 > 执行命令" aria-label="检索内容" on:input={e=>find(e.currentTarget.value)} on:keydown={e=>{if(e.key==='Enter'&&matches[0])navigate(matches[0].href)}}/>
   <div class="pair search-count"><small aria-live="polite">{query.trim()?'匹配档案':'全部档案'}　{String(matches.length).padStart(2,'0')}</small>{#if matches.length}<small>ENTER ↵ 打开首条</small>{/if}</div>
   {#each matches as m,i (m.href)}<a class="hit" on:pointerenter={()=>beam(m.href)} on:focus={()=>beam(m.href)} style={'--order:'+Math.min(i,9)} href={m.href}><small aria-hidden="true">{String(i+1).padStart(2,'0')}</small><span>{m.title}{#if m.excerpt}<small class="excerpt">{m.excerpt}</small>{/if}</span><span>↗</span></a>{:else}<p>暂时没有匹配项。试试芯片型号或更短的关键词。</p>{/each}
  {:else}
   <h2>终端抽屉</h2>
   <a class="profile" href="/posts/about-me/"><img src="/images/avatar.webp" width="48" height="48" alt=""/><div>こいとゆう<br/><small>KOITOYUU &nbsp;/&nbsp; {items.length} RECORDS</small></div></a>
   <div class="pair"><a href="https://github.com/koitoyuu111">GitHub ↗</a><a href="https://space.bilibili.com/455256147">Bilibili ↗</a><a href="/rss.xml">RSS ↗</a></div>
   <h3>01 &nbsp; / &nbsp; 档案导航</h3>
   <p>运行 {Math.max(1,Math.floor((Date.now()-Date.parse('2026-06-01T00:00:00+08:00'))/86400000)+1)} 天　/　文章约 {Math.round(items.reduce((n,i)=>n+i.size,0)/100)/10} 千字符</p>
   <div class="terminal-nav">{#each links as link}<a href={link[0]}>{link[1]} ↗</a>{/each}</div>
   <button class="hit" on:click={()=>{modal.close();document.querySelector<HTMLDialogElement>('#key-help')?.showModal()}}>快捷键说明<span>?</span></button>
   <h3>02 &nbsp; / &nbsp; 终端偏好</h3>
   <button class="hit" on:click={()=>{document.getElementById('skin')?.click();sync()}}>光盘材质<span>{glass?'孤星玻璃':'实体纸壳'} ⇄</span></button>
   <button class="hit" on:click={nextQuality}>渲染画质<span>{grades[quality]} ⇄</span></button>
   {#if graphics}<p title="最近一次渲染。仅估算主色彩与深度缓冲，不含纹理与驱动开销。">{graphics}</p>{/if}
   <button class="hit" on:click={toggleStandby} aria-pressed={standby}>阵列待机演出<span>{standby?'已开启':'已关闭'}</span></button>
   <button class="hit" on:click={sound} aria-pressed={playing}>环境音 · 星茶会<span>{audioFailed?'点击重试':playing?'播放中':'静音中'}</span></button>
   <button class="hit" on:click={()=>{fx=!fx;localStorage.setItem('rhine-fx',fx?'1':'0');if(fx)window.dispatchEvent(new Event('rhine:click'))}}>机械卡槽音效<span>{fx?'已开启':'已关闭'}</span></button>
   <button class="hit" on:click={()=>{sessionStorage.removeItem('rhine_boot_seen');navigate('/')}}>重播开机演出<span>↻</span></button>
   <h3>03 &nbsp; / &nbsp; 访客接入</h3>
   <p>{typeof navigator==='undefined'?'':navigator.platform}　/　{typeof navigator==='undefined'?'':navigator.userAgent.match(/Edg\/|Firefox\/|Chrome\/|Safari\//g)?.at(-1)?.replace('/','')}</p>
   <p>{telemetry||'仅在查询时连接 ipwho.is 获取网络与位置概况。'}</p>
   <button disabled={busy} on:click={locate}>{busy?'查询中…':'查询当前网络 ↗'}</button>
   <p class="license"><a href="/rhine/LICENSE.txt">Rhine Music Database &amp; RhineLabUI · MIT ↗</a></p>
  {/if}
 </div>
</dialog>
<style>
 dialog{position:fixed;margin:0 0 0 auto;width:min(430px,100vw);height:100dvh;max-height:100dvh;max-width:100vw;overflow:auto;color:var(--ink);background:var(--panel);border:none;border-left:2px solid var(--ink);padding:0}
 dialog[open]{animation:enter .25s ease-out}
 @media(min-width:920px){
   dialog.searching[open]{margin:9vh 4vw auto auto;width:min(48vw,650px);background:color-mix(in srgb,var(--panel) 94%,transparent);backdrop-filter:blur(20px)}
   dialog.searching::backdrop{backdrop-filter:none;background:linear-gradient(90deg,transparent,#111b2933)}
 }
 @media(prefers-reduced-motion:no-preference){dialog.searching[open]{animation:slide-in .34s cubic-bezier(.18,.71,.23,1)}}
 @media(prefers-reduced-motion:reduce){dialog[open]{animation:none}}
 @keyframes slide-in{from{opacity:0;clip-path:inset(0 0 97% 95%)}45%{clip-path:inset(0 0 97% 0)}to{clip-path:inset(0)}}
 @keyframes enter{from{opacity:0;transform:translateX(20px)}}
 dialog::backdrop{background:#171e234a;backdrop-filter:blur(4px)}
 dialog.searching{margin:8vh auto auto;height:auto;max-height:84dvh;width:min(92vw,650px);border:0;border-top:3px solid var(--ink)}
 button.hit[aria-pressed]:before{content:"";width:22px;height:10px;border:1px solid var(--line);background:linear-gradient(90deg,var(--ink) 0 32%,transparent 32%);transition:transform .17s}
 button.hit[aria-pressed=true]:before{transform:rotateY(180deg);background:linear-gradient(90deg,#dc902e 0 36%,transparent 36%);box-shadow:inset 0 0 0 1px #dd98394a}
 button.hit[aria-pressed] span{margin-left:auto}
 .searching a.hit{border-left:2px solid transparent;padding-inline:8px}
 .searching a.hit:is(:hover,:focus-visible){border-left-color:var(--accent);background:var(--secondary)}
 @media(prefers-reduced-motion:no-preference){.searching a.hit{animation:indexRow .25s calc(var(--order)*32ms) backwards}}
 @keyframes indexRow{from{opacity:0;translate:-10px 0}}
 .terminal-panel{padding:25px 28px;font-size:14px}
 .pair,.hit,.profile{display:flex;align-items:center;justify-content:space-between;gap:12px}
 .profile{justify-content:start;margin-bottom:18px;font-size:18px;font-weight:bold}
 .profile img{object-fit:cover}
 .terminal-nav{display:grid;grid-template-columns:1fr 1fr;gap:16px}
 h2{font-size:26px;margin:12px 0 24px}
 h3{margin:25px 0 16px;padding-top:14px;border-top:1px solid var(--ink);font-size:13px}
 .hit{padding:14px 0;width:100%;border-bottom:1px solid var(--line);text-align:left}
 small,p{font:12px/1.7 var(--mono);color:var(--muted)}
 input{padding:14px;border:none;border-bottom:2px solid var(--accent);background:var(--secondary);color:inherit;font:inherit;width:100%;margin-bottom:10px}
 .license{margin-top:35px;font-size:11px}
 a:hover,button:hover{color:var(--accent-text)}
 dialog{box-shadow:0 24px 95px #06142652}
 .terminal-panel{background:linear-gradient(134deg,color-mix(in srgb,var(--accent) 11%,transparent),transparent 280px)}
 .terminal-panel>.pair:first-child small::before,h3::after{content:"";display:inline-block;width:27px;height:9px;background:repeating-linear-gradient(110deg,var(--accent-text) 0 3px,transparent 3px 5px);margin-right:11px}
 h3::after{float:right;margin:5px 0 0;opacity:.47;width:43px;height:6px}
 .hit{transition:padding .2s,background .2s}
 .hit:is(:hover,:focus-visible){padding-inline:8px;background:var(--secondary);box-shadow:inset 2px 0 var(--accent)}
 .hit[aria-pressed=true] span,.hit:is(:hover,:focus-visible) small{color:var(--accent-text)}
 .searching .hit{display:grid;grid-template-columns:26px 1fr auto;line-height:1.6}
 .excerpt{display:block;margin:4px 0;color:var(--muted);font-size:12px;overflow-wrap:anywhere}
 .search-count{padding:6px 0;border-bottom:1px solid var(--ink)}
 .profile img{outline:1px solid var(--accent);outline-offset:3px}
 .profile{gap:18px}
 input{caret-color:var(--accent-text)}
 @media(max-width:480px){.terminal-panel{padding:20px 18px}.searching .hit{gap:6px;font-size:13px}}
</style>
