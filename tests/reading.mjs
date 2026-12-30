import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
const host=process.env.ARCHIVE_URL||'http://127.0.0.1:4322'
const article=host+'/posts/2026-foc-4310-bldc/'
const browser=await chromium.launch({channel:'msedge',headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']})
try {
 const p=await browser.newPage({viewport:{width:1280,height:800},reducedMotion:'reduce'})
 p.setDefaultTimeout(18000)
 const errors=[]
 p.on('pageerror',e=>{errors.push(e.message); console.error(e.message)})
 await p.addInitScript(()=>{
   sessionStorage.rhine_boot_seen='1'
   Object.defineProperty(navigator,'clipboard',{value:{writeText:async data=>{window.copied=data}}})
 })
 await p.goto(article)
 await p.waitForSelector('.line-tools')
 assert.equal(await p.locator('.study-links a[href="/foc/?tab=motor"]').count(),1)
 assert.equal(await p.locator('.study-links a[href="/foc/?tab=scope&t=1"]').count(),1)
 const bar=p.locator('.line-tools').first()
 await bar.locator('input').fill('2')
 await bar.getByText('复制选行').click()
 assert.match(await p.evaluate(()=>window.copied),/pwsh/)
 await bar.getByText('折叠').click()
 assert.equal(await p.locator('figure[hidden]').count(),1)
 await bar.getByText('展开',{exact:false}).click()
 await p.evaluate(()=>{
   const first=document.querySelector('.record-prose p')
   first.scrollIntoView({block:'center'})
 })
 await p.waitForTimeout(400)
 await p.evaluate(()=>{
   const first=document.querySelector('.record-prose p').firstChild
   getSelection().setBaseAndExtent(first,0,first,12)
 })
 await p.waitForSelector('#ink-add:not([hidden])')
 await p.keyboard.press('Alt+n')
 await p.fill('#note-editor input','电气')
 await p.fill('#note-editor textarea','记录 001')
 await p.click('#note-editor [value=save]')
 await p.click('.field-notes summary')
 await p.selectOption('[data-filter]','电气')
 await p.getByText('编辑',{exact:true}).click()
 await p.fill('#note-editor textarea','更改记录')
 await p.click('#note-editor [value=save]')
 const saved=p.waitForEvent('download')
 await p.click('[data-export]')
 const download=await saved
 assert.match(download.suggestedFilename(),/notes\.md$/)
 let exported=''
 for await(const bytes of await download.createReadStream())exported+=bytes.toString()
 assert.match(exported,/更改记录/)
 await p.setViewportSize({width:390,height:844})
 await p.reload()
 await p.click('.field-notes summary')
 assert.match(await p.textContent('[data-notes]'),/更改记录/)
 assert.equal(await p.evaluate(()=>document.querySelector('.reader').scrollWidth<=innerWidth),true)
 await p.click('[data-offline]')
 await p.waitForSelector('[data-evict]:not([hidden])',{timeout:70000})
 assert.match(await p.textContent('[data-offline-status]'),/MB/)
 await p.context().setOffline(true)
 await p.reload({waitUntil:'domcontentloaded'})
 await p.waitForSelector('.line-tools')
 await p.context().setOffline(false)
 await p.click('.field-notes summary')
 p.once('dialog',d=>d.accept())
 await p.click('[data-evict]')
 await p.waitForSelector('[data-evict][hidden]',{state:'attached'})
 assert.equal(await p.evaluate(()=>caches.has('rhine-reader-v2:'+location.pathname)),false)
 assert.match(await p.textContent('[data-notes]'),/更改记录/)
 assert.deepEqual(errors,[])
 console.log('Reading tools passed')
}finally{await browser.close()}
