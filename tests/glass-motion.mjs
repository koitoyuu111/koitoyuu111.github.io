import assert from 'node:assert/strict'
import {mkdir} from 'node:fs/promises'
import {chromium} from 'playwright-core'

const output=process.env.ARTIFACTS||'.tmp'
await mkdir(output,{recursive:true})
const browser=await chromium.launch({channel:'msedge',headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']})
try{
 const page=await browser.newPage({viewport:{width:1280,height:800}})
 const errors=[]
 page.on('pageerror',e=>errors.push(e.message))
 page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,450))})
 await page.addInitScript(()=>{
   sessionStorage.setItem('rhine_boot_seen','1')
   localStorage.setItem('rhine-theme','glass')
 })
 await page.goto(process.env.ARCHIVE_URL||'http://127.0.0.1:4321')
 await page.waitForSelector('#stage canvas')
 await page.waitForTimeout(900)
 // Sample the same poses on hardware and on a software WebGL implementation.
 await page.evaluate(()=>{
   let now=performance.now(),id=0
   const callbacks=new Map()
   performance.now=()=>now
   window.requestAnimationFrame=fn=>{callbacks.set(++id,fn);return id}
   window.cancelAnimationFrame=key=>callbacks.delete(key)
   window.advance=dt=>{
     now+=dt
     const batch=Array.from(callbacks.values())
     callbacks.clear()
     batch.forEach(fn=>fn(now))
   }
 })
 async function frame(dt,name){
   await page.evaluate(d=>window.advance(d),dt)
   // Three parts of the former void below the nav and above the article.
   // Count local blue-channel edges, ignoring smooth lighting gradients.
   const clip=await page.screenshot({clip:{x:660,y:152,width:570,height:88}})
   const edges=await page.evaluate(async data=>{
     const png=Uint8Array.from(atob(data),c=>c.charCodeAt(0))
     const bitmap=await createImageBitmap(new Blob([png],{type:'image/png'}))
     const ctx=new OffscreenCanvas(570,88).getContext('2d')
     ctx.drawImage(bitmap,0,0)
     bitmap.close()
     const px=ctx.getImageData(0,0,570,88).data
     return [0,190,380].map(left=>{
       let found=0
       for(let y=0;y<88;y++)for(let x=left;x<left+184;x++){
         const pos=4*(y*570+x)+2
         if(Math.abs(px[pos]-px[pos+24])>=15)found++
       }
       return found
     })
   },clip.toString('base64'))
   if(name||Math.min(...edges)<600)await page.screenshot({path:output+'/'+(name||'gap-failure')+'.png'})
   assert.ok(Math.min(...edges)>=600,'Empty upper rack at '+name+' '+edges)
   return clip
 }
 const start=await frame(0,'glass-start')
 await page.keyboard.press('ArrowDown')
 await frame(170)
 const sweep=await frame(215,'glass-wave')
 assert.ok(!sweep.equals(start),'The rack never moved')
 await frame(222)
 await frame(253,'glass-land')
 assert.equal(await page.textContent('#row-number'),'02')
 await page.keyboard.press('ArrowUp')
 await frame(373,'glass-return')
 await frame(500)
 assert.equal(await page.textContent('#row-number'),'01')
 // Cross the seam and reverse before the camera settles.
 await page.keyboard.press('ArrowUp')
 await frame(330)
 await page.keyboard.press('ArrowDown')
 await frame(215)
 await frame(660)
 assert.equal(await page.textContent('#row-number'),'01')
 assert.deepEqual(errors,[])
 console.log('Glass rack passed forward, reverse and interrupted wraparound checks.')
}finally{await browser.close()}
