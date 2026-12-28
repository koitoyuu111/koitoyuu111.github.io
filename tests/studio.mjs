import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'
const root=process.env.ARCHIVE_URL||'http://127.0.0.1:4321'
const browser=await chromium.launch({channel:'msedge',headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']})
const errors=[]
async function page(phone=false){
 const p=await browser.newPage({viewport:phone?{width:390,height:844}:{width:1100,height:720},reducedMotion:'reduce'})
 p.on('pageerror',e=>errors.push(e.message))
 p.on('console',m=>{if(/Shader Error|INVALID_OPERATION/.test(m.text()))errors.push(m.text())})
 await p.addInitScript(phone=>{
   localStorage.setItem('rhine-theme','glass')
   sessionStorage.setItem('rhine_boot_seen','1')
   if(phone)localStorage.setItem('rhine-quality','3')
 },phone)
 return p
}
try{
 const p=await page()
 const hits={cartridge:0,shell:0}
 await p.route(/(cartridge|optics-parts).*\.bin$/,r=>{
   const name=r.request().url().includes('cartridge')?'cartridge':'shell'
   hits[name]++
   if(name==='cartridge'&&hits[name]<=2)return r.abort()
   return r.continue()
 })
 await p.goto(root)
 await p.waitForSelector('#stage canvas')
 await p.keyboard.press('Tab')
 assert.equal(await p.evaluate(()=>document.activeElement.tagName),'A')
 assert.ok(!await p.locator('body.pure').count())
 await p.keyboard.press('p')
 assert.ok(await p.locator('.pure .mast[inert]').count())
 await p.keyboard.press('Escape')
 assert.equal(await p.evaluate(()=>document.activeElement.id),'pure')
 await p.click('#inspect')
 await p.waitForSelector('#stage[data-hardware=fallback]')
 assert.deepEqual(hits,{cartridge:2,shell:1})
 await p.click('#retry-model')
 await p.waitForSelector('#stage[data-hardware=ready]')
 assert.deepEqual(hits,{cartridge:3,shell:1})
 const clip={x:40,y:160,width:480,height:290}
 const shot=async()=>{await p.waitForTimeout(350);return p.screenshot({clip})}
 const open=await shot()
 await p.keyboard.press('o')
 assert.equal(await p.getAttribute('#hinge-disc','aria-pressed'),'false')
 const closed=await shot()
 assert.ok(!closed.equals(open))
 await p.keyboard.press('o')
 assert.ok(open.equals(await shot()),'Hinge pivot drifted')
 await p.emulateMedia({reducedMotion:'no-preference'})
 for(const k of ['e','e','o','o','e']){
   await p.keyboard.press(k)
   await p.waitForTimeout(135)
 }
 await p.keyboard.press('Escape')
 await p.waitForSelector('#inspect')
 await p.waitForTimeout(1450)
 assert.ok(await p.isVisible('#stage canvas'))
 await p.close()
 console.log('Keyboard focus, partial geometry retry, hinge and interrupted return OK')
 const q=await page(true)
 const files=[]
 q.on('request',r=>{if(/(cartridge|optics-parts).*\.bin$/.test(r.url()))files.push(r.url())})
 await q.goto(root)
 await q.waitForSelector('#stage[data-quality="3"] canvas')
 await q.click('#inspect')
 await q.waitForSelector('#stage[data-hardware=ready]')
 await q.click('#explode-mobile')
 await q.waitForTimeout(500)
 assert.equal(await q.getAttribute('#explode-mobile','aria-pressed'),'true')
 assert.deepEqual(files,[])
 await q.click('#drawer-open')
 await q.locator('dialog button.hit').filter({hasText:'渲染画质'}).click()
 await q.waitForSelector('#stage[data-quality="2"][data-hardware=ready]')
 assert.equal(files.length,2)
 assert.deepEqual(errors,[])
 console.log('Mobile energy saver, light inspection and quality promotion OK')
}finally{await browser.close()}
