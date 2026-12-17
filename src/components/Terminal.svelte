<script lang="ts">
 import { onMount,tick } from 'svelte'
 import { navigate } from 'astro:transitions/client'
 import type {RecordInfo} from '../lib/library'
 export let items:RecordInfo[]
 let modal:HTMLDialogElement, input:HTMLInputElement, searching=false, glass=false, fx=false, query='', telemetry='', busy=false
 let matches:{title:string,href:string}[]=[]
 let index:any, serial=0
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
 const links=[['/','光盘阵列'],['/collections/','专栏俯视'],['/works/','作品集'],['/archive/','归档与标签'],['/foc/','FOC 学习站'],['/gallery/','影像库'],['/friends/','友情链接'],['/about-privacy/','关于与隐私']]
 function sync(){glass=document.documentElement.dataset.theme==='glass'}
 async function open(search:boolean){
   searching=search;sync();query='';playing=!music().paused;await tick()
   modal.showModal()
   if(search) {input?.focus();find('')}
 }
 async function find(value:string){
   const term=value.trim(),ticket=++serial
   matches=items.filter(i=>[i.title,i.tech,i.description,...i.tags].join().toLowerCase().includes(term.toLowerCase()))
   if(!term||import.meta.env.DEV)return
   try{
    index??=await import(/* @vite-ignore */ new URL('/pagefind/pagefind.js',location.href).href)
    const {results}=await index.search(term)
    const docs=await Promise.all(results.slice(0,16).map((r:any)=>r.data()))
    if(ticket!==serial)return
    for(const d of docs)if(!matches.some(m=>m.href===d.url))matches=[...matches,{title:d.meta.title||d.url,href:d.url}]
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
 onMount(()=>{
   const audio=music(),change=()=>playing=!audio.paused
   change()
   audio.addEventListener('play',change);audio.addEventListener('pause',change)
   sync();fx=localStorage.getItem('rhine-fx')==='1'
   const search=()=>open(true),drawer=()=>open(false)
   window.addEventListener('rhine:search',search)
   window.addEventListener('rhine:drawer',drawer)
   return ()=>{audio.removeEventListener('play',change);audio.removeEventListener('pause',change);window.removeEventListener('rhine:search',search);window.removeEventListener('rhine:drawer',drawer)}
 })
</script>
<dialog class:searching bind:this={modal} aria-label={searching?'检索档案':'终端抽屉'} on:click={e=>{if(e.target===modal)modal.close()}}>
 <div class="terminal-panel">
  <div class="pair"><small>KOITOYUU &nbsp; / &nbsp; {searching?'SEARCH':'TERMINAL'}</small><button on:click={()=>modal.close()}>关闭 &nbsp; ESC</button></div>
  {#if searching}
   <h2>检索档案</h2>
   <input bind:this={input} bind:value={query} placeholder="输入标题、技术或关键词" aria-label="检索内容" on:input={e=>find(e.currentTarget.value)} on:keydown={e=>{if(e.key==='Enter'&&matches[0])navigate(matches[0].href)}}/>
   {#each matches as m}<a class="hit" href={m.href}>{m.title}<span>↗</span></a>{:else}<p>没有匹配的档案</p>{/each}
  {:else}
   <h2>终端抽屉</h2>
   <a class="profile" href="/posts/about-me/"><img src="/images/avatar.webp" width="48" height="48" alt=""/><div>こいとゆう<br/><small>KOITOYUU &nbsp;/&nbsp; {items.length} RECORDS</small></div></a>
   <div class="pair"><a href="https://github.com/koitoyuu111">GitHub ↗</a><a href="https://space.bilibili.com/455256147">Bilibili ↗</a><a href="/rss.xml">RSS ↗</a></div>
   <h3>01 &nbsp; / &nbsp; 档案导航</h3>
   <p>运行 {Math.max(1,Math.floor((Date.now()-Date.parse('2026-06-01T00:00:00+08:00'))/86400000)+1)} 天　/　文章约 {Math.round(items.reduce((n,i)=>n+i.size,0)/100)/10} 千字符</p>
   <div class="terminal-nav">{#each links as link}<a href={link[0]}>{link[1]} ↗</a>{/each}</div>
   <h3>02 &nbsp; / &nbsp; 终端偏好</h3>
   <button class="hit" on:click={()=>{document.getElementById('skin')?.click();sync()}}>光盘材质<span>{glass?'孤星玻璃':'实体纸壳'} ⇄</span></button>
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
 @keyframes enter{from{opacity:0;transform:translateX(20px)}}
 dialog::backdrop{background:#171e234a;backdrop-filter:blur(4px)}
 dialog.searching{margin:8vh auto auto;height:auto;max-height:84dvh;width:min(92vw,650px);border:0;border-top:3px solid var(--ink)}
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
</style>
