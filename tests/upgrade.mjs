import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'

const root=process.env.ARCHIVE_URL||'http://127.0.0.1:4321'
const browser=await chromium.launch({channel:'msedge',headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']})
const errors=[]
async function openPage(){
 const p=await browser.newPage({viewport:{width:900,height:600},reducedMotion:'reduce'})
 p.setDefaultTimeout(20000)
 p.on('pageerror',e=>errors.push(e.message))
 p.on('console',m=>{if(m.type()==='error'||m.text().includes('INVALID_OPERATION'))errors.push(m.text().slice(0,450))})
 await p.addInitScript(()=>{
   const stats=window.renderStats={frames:0,uploads:0}
   const proto=WebGL2RenderingContext.prototype
   for(const key of ['texSubImage2D','texImage2D','clear']){
     const native=proto[key]
     proto[key]=function(...args){
       if(this.canvas.closest?.('#stage')){
         if(key==='clear'&&!this.getParameter(this.DRAW_FRAMEBUFFER_BINDING))stats.frames++
         if(key!=='clear'&&args.at(-1)?.width===1024&&args.at(-1)?.height===1024)stats.uploads++
       }
       return native.apply(this,args)
     }
   }
 })
 return p
}
try{
 const p=await openPage()
 const models=[]
 p.on('request',r=>{if(/(cartridge|optics-parts).*\.bin/.test(r.url()))models.push(r.url())})
 await p.addInitScript(()=>{
   for(const store of ['sessionStorage','localStorage']){
     Object.defineProperty(window,store,{get(){throw new DOMException('Blocked','SecurityError')}})
   }
 })
 await p.goto(root)
 await p.waitForFunction(()=>renderStats.frames>0)
 for(const key of ['Right','Right','Left','Left','Left','Right']){
   const before=await p.evaluate(()=>renderStats.frames)
   await p.keyboard.press('Arrow'+key)
   await p.waitForFunction(n=>renderStats.frames>n,before)
 }
 assert.equal(await p.textContent('#number'),'01')
 assert.equal(await p.evaluate(()=>renderStats.uploads),4,'Returning to 01 should hit the cache')
 await p.click('#skin')
 await p.waitForSelector('html[data-theme=glass]')
 await p.click('#drawer-open')
 for(const mode of [1,2,3,1]){
   await p.getByText('渲染画质',{exact:false}).click()
   await p.waitForSelector('#stage[data-quality="'+mode+'"]')
 }
 await p.keyboard.press('Escape')
 assert.deepEqual(models,[],'Desktop shelf loaded close-up hardware')
 await p.click('#inspect')
 await p.waitForSelector('#stage[data-hardware=ready]')
 assert.equal(models.length,2)
 assert.equal(await p.getAttribute('html','data-theme'),'glass')
 await p.close()
 console.log('Blocked storage, LRU, quality switch and deferred geometry OK')

 const q=await openPage()
 let release,releaseParts
 const gate=new Promise(resolve=>release=resolve)
 const parts=new Promise(resolve=>releaseParts=resolve)
 await q.route('**/_astro/stage.*.js',async r=>{await gate;await r.continue()})
 await q.route('**/_astro/cartridge.*.bin',async r=>{await parts;await r.continue()})
 const request=q.waitForRequest('**/_astro/stage.*.js')
 await q.goto(root+'/posts/2026-dianti-h/',{waitUntil:'domcontentloaded'})
 await request
 await q.click('#explode-disc')
 assert.equal(await q.getAttribute('#explode-disc','aria-pressed'),'true')
 release()
 await q.waitForSelector('#stage[data-hardware=loading]')
 await q.waitForSelector('.model-status')
 releaseParts()
 await q.waitForSelector('#stage[data-hardware=ready]')
 await q.waitForSelector('.model-status',{state:'hidden'})
 const clip={x:45,y:126,width:412,height:292}
 const separated=await q.screenshot({clip})
 await q.click('#reset-disc')
 await q.waitForTimeout(400)
 assert.ok(!separated.equals(await q.screenshot({clip})))
 await q.emulateMedia({reducedMotion:'no-preference'})
 await q.click('#rotate-disc')
 await q.emulateMedia({reducedMotion:'reduce'})
 await q.waitForSelector('#rotate-disc[aria-pressed=false]')
 assert.equal(await q.textContent('#rotate-disc'),'开启微旋')
 await q.emulateMedia({reducedMotion:'no-preference'})
 await q.click('#rotate-disc')
 await q.setViewportSize({width:390,height:844})
 await q.waitForSelector('#stage[data-quality="2"]')
 await q.locator('.reader').evaluate(el=>el.scrollTop=1800)
 await q.waitForTimeout(500)
 const frames=await q.evaluate(()=>renderStats.frames)
 await q.waitForTimeout(650)
 assert.equal(await q.evaluate(()=>renderStats.frames),frames,'Covered disc still spinning')
 await q.locator('.reader').evaluate(el=>el.scrollTop=0)
 await q.waitForFunction(before=>renderStats.frames>before+1,frames)
 assert.deepEqual(errors,[])
 console.log('Queued inspection, reduced motion, mobile sleep and resume OK')
}finally{await browser.close()}
