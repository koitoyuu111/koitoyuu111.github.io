import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'
import {mkdir} from 'node:fs/promises'

const root=process.env.ARCHIVE_URL||'http://127.0.0.1:4321'
const output=process.env.ARTIFACTS||'.tmp'
await mkdir(output,{recursive:true})
const browser=await chromium.launch({channel:'msedge',headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']})
try{
 const page=await browser.newPage({viewport:{width:1280,height:800}})
 const errors=[]
 page.on('pageerror',e=>errors.push(e.message))
 page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,320))})
 await page.addInitScript(()=>{
   sessionStorage.setItem('rhine_boot_seen','1')
   localStorage.setItem('rhine-theme','glass')
   window.drawCount=0
   const gl=WebGL2RenderingContext.prototype,clear=gl.clear
   gl.clear=function(...args){
     if(this.canvas.closest?.('#stage')&&this.getParameter(this.DRAW_FRAMEBUFFER_BINDING)===null)window.drawCount++
     return clear.apply(this,args)
   }
 })
 const frames=()=>page.evaluate(()=>window.drawCount)
 const still=async label=>{
   await page.waitForTimeout(3450)
   const count=await frames()
   await page.waitForTimeout(950)
   assert.equal(await frames(),count,label+' kept drawing')
 }
 await page.goto(root)
 await page.waitForFunction(()=>window.drawCount>0)
 await page.waitForTimeout(1000)
 await page.mouse.move(303,435)
 await page.waitForSelector('#stage[data-locked]+#probe')
 await page.waitForFunction(()=>document.querySelector('#number').textContent==='02')
 await page.waitForTimeout(1600)
 await page.screenshot({path:output+'/magnetic-selection.png'})
 await page.waitForTimeout(2000)
 const start=await frames()
 await page.waitForFunction(n=>window.drawCount>=n+2,start,{timeout:2400})
 assert.equal(await page.textContent('#number'),'02')
 await page.mouse.move(404,469)
 await page.mouse.move(302,455)
 await page.mouse.move(404,469)
 await page.waitForFunction(()=>document.querySelector('#number').textContent==='04')
 await page.click('#drawer-open')
 const toggle=page.getByRole('button',{name:/阵列待机演出/})
 assert.equal(await toggle.getAttribute('aria-pressed'),'true')
 await toggle.click()
 await page.keyboard.press('Escape')
 assert.equal(await page.evaluate(()=>localStorage.getItem('rhine-standby')),'0')
 await still('disabled standby')
 await page.click('#drawer-open')
 await toggle.click()
 await page.keyboard.press('Escape')
 await page.emulateMedia({reducedMotion:'reduce'})
 await still('reduced motion')
 await page.emulateMedia({reducedMotion:'no-preference'})
 await page.evaluate(()=>{
   localStorage.setItem('rhine-quality','3')
   window.dispatchEvent(new Event('rhine:quality'))
 })
 await page.waitForSelector('#stage[data-quality="3"]')
 await still('energy saver')
 assert.deepEqual(errors,[])
 console.log('Glass lock, reverse sweep, idle wake-up, standby switch, reduced motion and energy saver OK')
}finally{await browser.close()}
