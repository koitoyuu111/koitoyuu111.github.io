import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'

const root=process.env.ARCHIVE_URL||'http://127.0.0.1:4321'
const browser=await chromium.launch({channel:'msedge',headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']})
try{
 const p=await browser.newPage({viewport:{width:1280,height:800},reducedMotion:'reduce'})
 const errors=[]
 p.on('pageerror',e=>errors.push(e.message))
 await p.addInitScript(()=>{
   localStorage.setItem('rhine-theme','glass')
   const stats=window.cropStats={createTexture:0,deleteTexture:0,copyTexSubImage2D:0}
   const proto=WebGL2RenderingContext.prototype
   for(const key of Object.keys(stats)){
     const native=proto[key]
     proto[key]=function(...args){
       if(this.canvas.closest?.('#stage'))stats[key]++
       return native.apply(this,args)
     }
   }
 })
 const url=root+'/posts/2026-dianti-h/'
 await p.goto(url)
 await p.waitForSelector('#stage[data-hardware=ready] canvas')
 const frame=()=>p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))))
 await p.mouse.move(155,400);await p.mouse.down()
 await frame()
 const stats=()=>p.evaluate(()=>({...window.cropStats}))
 const before=await stats()
 for(let x=170;x<=515;x+=15){
   await p.mouse.move(x,400)
   await frame()
 }
 const after=await stats()
 const delta=Object.fromEntries(Object.keys(before).map(k=>[k,after[k]-before[k]]))
 console.log('24 pointer updates',delta)
 assert.ok(delta.copyTexSubImage2D>=24)
 assert.ok(delta.createTexture<=5&&delta.deleteTexture<=1,'Repeated allocation of the glass crop')
 await p.mouse.up()
 await p.setViewportSize({width:390,height:844})
 let resume
 const gate=new Promise(resolve=>resume=resolve)
 await p.route('**/_astro/cartridge.*.bin',async route=>{await gate;await route.continue()})
 await p.goto(url,{waitUntil:'domcontentloaded'})
 await p.waitForSelector('#stage[data-hardware=loading]')
 await p.click('#guide-mobile')
 const status=await p.locator('.model-status').boundingBox()
 for(const selector of ['#guide-mobile','#free-mobile','#explode-mobile']){
   const btn=await p.locator(selector).boundingBox()
   assert.ok(btn.y+btn.height<=status.y,'Status overlapping '+selector)
 }
 resume()
 await p.waitForSelector('#stage[data-hardware=ready]')
 await frame()
 const key=await p.locator('#assembly-key').boundingBox()
 await p.locator('.reader').evaluate(node=>node.scrollTop=5)
 await frame()
 await p.waitForFunction(y=>document.querySelector('#assembly-key').getBoundingClientRect().top===y,key.y-5,{timeout:1500})
 const moved=await p.locator('#assembly-key').boundingBox()
 assert.equal(key.y-moved.y,5)
 assert.deepEqual(errors,[])
 console.log('Loading controls and 5px scroll OK')
}finally{await browser.close()}
