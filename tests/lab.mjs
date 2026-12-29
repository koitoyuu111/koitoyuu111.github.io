import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'
import {mkdir} from 'node:fs/promises'

const root=process.env.ARCHIVE_URL||'http://127.0.0.1:4321'
const out=process.env.ARTIFACTS||'.tmp'
await mkdir(out,{recursive:true})
const browser=await chromium.launch({channel:'msedge',headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']})
try{
 const page=await browser.newPage({viewport:{width:1280,height:800}})
 page.setDefaultTimeout(11000)
 const errors=[],models=[]
 page.on('pageerror',e=>{console.log(e.message);errors.push(e.message)})
 page.on('console',m=>{if(m.type()==='error'){console.log(m.text().slice(0,260));errors.push(m.text())}})
 page.on('request',r=>{if(r.url().includes('/lab/'))models.push(r.url())})
 await page.addInitScript(()=>{sessionStorage.rhine_boot_seen='1';localStorage.setItem('rhine-theme','glass')})
 const snap=async name=>page.screenshot({path:out+'/lab-'+name+'.png'})
 async function open(unit){
   await page.click('button[data-unit="'+unit+'"]')
   await page.waitForFunction(()=>document.querySelector('#unit-label').textContent.length>0)
   await page.waitForTimeout(470)
   console.log(unit,await page.innerText('#unit-value'))
 }
 async function close(){
   await page.keyboard.press('Escape')
   await page.waitForSelector('#instrument',{state:'hidden'})
 }
 await page.goto(root)
 await page.waitForSelector('#stage canvas')
 await page.waitForTimeout(1300)
 await page.mouse.move(303,435)
 await page.waitForSelector('#stage[data-locked]')
 await page.waitForTimeout(1100)
 await snap('shuttle')
 assert.ok(models.length===1&&models[0].endsWith('shuttle.bin'))
 await page.click('#search-open')
 await page.fill('dialog input','4310')
 await page.waitForSelector('dialog.searching[open] a.hit[href*="2026-foc"]')
 await page.hover('dialog.searching[open] a.hit[href*="2026-foc"]')
 await page.waitForFunction(()=>document.querySelector('#inspect').href.includes('2026-foc'))
 await page.waitForTimeout(1100)
 await snap('search')
 await page.keyboard.press('Escape')
 await page.goto(root+'/posts/2026-foc-4310-bldc/')
 await page.waitForSelector('button[data-unit="motor"]')
 await page.waitForTimeout(1100)
 await snap('article')
 for(const id of ['motor','pcb','reader']){
   await open(id)
   await snap(id)
   if(id==='reader'){
     await page.evaluate(()=>document.querySelector('.reader').scrollTop=5400)
     await page.waitForFunction(()=>!document.querySelector('#unit-value').textContent.includes('　0.0 %'))
   }
   const total=models.length
   await page.click('[data-split]')
   await page.waitForTimeout(650)
   assert.equal(await page.getAttribute('[data-split]','aria-pressed'),'true')
   if(id==='motor')await snap('exploded')
   await page.focus('#instrument canvas')
   await page.keyboard.press('Enter')
   await page.click('[data-isolate]')
   assert.equal(await page.getAttribute('[data-isolate]','aria-pressed'),'true')
   await page.click('[data-reset]')
   assert.equal(await page.getAttribute('[data-split]','aria-pressed'),'false')
   assert.equal(models.length,total,'Panel clicks fetched a new model')
   await close()
 }
 await page.goto(root+'/works/')
 for(const id of ['rover','balance','gimbal','arm','pad']){
   await open(id)
   await snap(id)
   await close()
 }
 await page.setViewportSize({width:390,height:844})
 await page.goto(root+'/posts/2026-foc-4310-bldc/')
 await page.waitForSelector('[data-unit="motor"]')
 await snap('phone')
 await open('motor')
 await snap('mobile')
 await close()
 await open('reader')
 await page.focus('[data-track]')
 await page.keyboard.press('End')
 await page.waitForFunction(()=>document.querySelector('#unit-value').textContent.includes('100.0 %'))
 await close()
 await page.emulateMedia({reducedMotion:'reduce'})
 await page.goto(root+'/foc/')
 await open('motor')
 assert.equal(await page.textContent('[data-play]'),'运行')
 await close()
 assert.deepEqual(errors,[])
}finally{await browser.close()}
