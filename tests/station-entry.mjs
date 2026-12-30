import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'
import {mkdir} from 'node:fs/promises'
const base=process.env.ARCHIVE_URL||'http://127.0.0.1:4322'
const out=process.env.ARTIFACTS||'.tmp'
await mkdir(out,{recursive:true})
const browser=await chromium.launch({channel:'msedge',headless:true})
try{
 const p=await browser.newPage({viewport:{width:1280,height:800}})
 const errors=[]
 p.on('pageerror',e=>errors.push(e.message))
 p.setDefaultTimeout(14000)
 await p.addInitScript(()=>{
   if(window!==top)return
   window.gates=0
   document.addEventListener('animationstart',e=>{
     if(!e.target.matches('.station-entry'))return
     gates++
     if(gates===1)for(const a of e.target.getAnimations({subtree:true})){
       a.pause();a.currentTime=810
     }
   })
 })
 const enter=async()=>{
   await p.goto(base+'/works/')
   await p.click('.record-nav a[href="/foc/"]')
   await p.waitForSelector('#foc-station')
 }
 const course=p.frameLocator('#foc-frame')
 await enter()
 await p.waitForFunction(()=>window.gates===1)
 assert.equal(await p.locator('.station-entry').evaluate(e=>getComputedStyle(e).animationDuration),'1.6s')
 await course.locator('#ch0 .mp-card').first().waitFor()
 assert.equal(await course.locator('script[src*="viz-core"]').count(),0)
 await p.screenshot({path:out+'/drive-entry.png'})
 await p.evaluate(()=>document.querySelector('.station-entry').getAnimations({subtree:true}).forEach(a=>a.play()))
 await p.waitForSelector('.station-entry',{state:'hidden'})
 await course.locator('#ch1 canvas').first().waitFor({state:'attached'})
 await p.waitForFunction(()=>document.querySelector('#foc-frame')?.contentWindow?.Viz)
 assert.equal(await course.locator('.chapter').count(),15)
 assert.equal(await course.locator('#ch0 .mp-card').count(),5)
 assert.match(await course.locator('#ch0 h1').innerText(),/磁场定向控制/)
 assert.match(await p.title(),/BLDC.*PMSM/)
 assert.doesNotMatch(await p.locator('.station-nav').innerText(),/4310/)
 await course.locator('.mp-card').first().click()
 await p.waitForFunction(()=>document.querySelector('#foc-frame').contentWindow.scrollY>100)
 await enter()
 await p.waitForSelector('.station-entry')
 await p.keyboard.press('Escape')
 await p.waitForSelector('.station-entry',{state:'hidden',timeout:950})
 await p.waitForFunction(()=>document.querySelector('#foc-frame')?.contentWindow?.Viz)
 await p.emulateMedia({reducedMotion:'reduce'})
 await enter()
 assert.equal(await p.isVisible('.station-entry'),false)
 await p.emulateMedia({reducedMotion:'no-preference'})
 await p.goto(base+'/foc/')
 await course.locator('#ch0 .mp-card').first().waitFor()
 assert.equal(await p.isVisible('.station-entry'),false)
 for(const [width,height] of [[1280,800],[1024,768],[851,600],[390,844],[320,640]]){
   await p.setViewportSize({width,height})
   await p.waitForTimeout(300)
   assert.ok(await p.evaluate(()=>document.querySelector('.station-nav').scrollWidth<=innerWidth+1),'nav overflow at '+width)
   if(width<=390){
     const toc=course.locator('#btn-toc-toggle')
     const [left,tools,right]=await Promise.all([toc,course.locator('#foc-tools'),course.locator('#btn-settings')].map(el=>el.boundingBox()))
     assert.ok(left.x+left.width<=tools.x&&tools.x+tools.width<=right.x, 'mobile tools overlap')
     await p.screenshot({path:out+'/drive-'+width+'.png'})
     await toc.click()
     await course.locator('body.nav-open').waitFor()
     await toc.click()
   }
 }
 assert.deepEqual(errors,[])
 console.log('Station transition, deferred simulation, chapter link, skip, reduced motion, direct load and responsive navigation passed.')
}finally{await browser.close()}
