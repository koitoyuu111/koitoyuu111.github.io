import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
import {mkdir} from 'node:fs/promises'
const root=process.env.ARCHIVE_URL||'http://127.0.0.1:4321'
const output=process.env.ARTIFACTS||'.tmp'
await mkdir(output,{recursive:true})
const browser=await chromium.launch({channel:'msedge',headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']})
const errors=[]
try{
 const page=await browser.newPage({viewport:{width:1440,height:900}})
 page.setDefaultTimeout(8000)
 page.on('pageerror',e=>{errors.push(e.message);console.log('ERROR',e.stack?.slice(0,500))})
 page.on('console',m=>{if(['error','warning'].includes(m.type()))console.log(m.type(),m.text().slice(0,600))})
 await page.route('**/*',route=>route.request().url().startsWith(root)||!route.request().url().startsWith('http')?route.continue():route.abort())
 page.on('response',r=>{if(r.status()>=400)console.log(r.status(),r.url())})
 const shot=async name=>{await page.waitForTimeout(['detail','axis','paper','drawer'].includes(name)?2250:1050);await page.screenshot({path:output+'/'+name+'.png',timeout:20000});console.log(name,page.url())}
 await page.goto(root)
 await page.locator('#skip').click({timeout:1700}).catch(()=>{})
 await page.waitForSelector('#boot[hidden]',{state:'attached',timeout:15000})
 // Wait for the shelf to settle before capturing the first still.
 await page.waitForTimeout(1700)
 await shot('rack')
 await page.waitForSelector('#stage canvas')
 await page.keyboard.press('ArrowRight');assert.equal(await page.locator('#number').innerText(),'02')
 await page.keyboard.press('ArrowLeft')
 await page.click('#skin');await shot('glass')
 await page.click('#inspect')
 await page.waitForSelector('.reader article')
 await shot('detail')
 await page.click('#skin');await shot('paper')
 await page.keyboard.press('f');await shot('wide')
 assert.ok(await page.locator('body.wide').count())
 await page.keyboard.press('Escape')
 await page.waitForSelector('#inspect')
 await page.click('#drawer-open');await shot('drawer')
 await page.keyboard.press('Escape')
 await page.click('#search-open')
 await page.getByRole('textbox').fill('PID')
 await shot('search')
 await page.keyboard.press('Escape')
 await page.click('#channel')
 await page.waitForSelector('.axis-list')
 await shot('axis')
 for(const path of ['works','archive','gallery','friends','about-privacy','foc']){
  await page.goto(root+'/'+path+'/');await shot(path)
 }
 await page.setViewportSize({width:390,height:844})
 await page.goto(root)
 await shot('mobile')
 await page.click('#inspect')
 await page.waitForSelector('.reader article')
 await shot('mobile-post')
 await page.click('#toc-btn');await shot('mobile-toc')
 assert.deepEqual(errors,[])
}finally{await browser.close()}
