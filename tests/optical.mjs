import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
import {mkdir} from 'node:fs/promises'
const root=process.env.ARCHIVE_URL||'http://127.0.0.1:4321'
const output=process.env.ARTIFACTS||'.tmp'
await mkdir(output,{recursive:true})
const browser=await chromium.launch({channel:'msedge',headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']})
try{
 const p=await browser.newPage({viewport:{width:1280,height:800}})
 p.setDefaultTimeout(15000)
 const errors=[]
 p.on('pageerror',e=>errors.push(e.message))
 p.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(-750))})
 await p.addInitScript(()=>{
   sessionStorage.setItem('rhine_boot_seen','1')
   localStorage.setItem('rhine-theme','glass')
   localStorage.setItem('rhine-standby','0')
   const proto=WebGL2RenderingContext.prototype,fn=proto.bufferSubData
   window.updates=0
   proto.bufferSubData=function(...args){
     if(this.canvas.closest?.('#stage'))window.updates++
     return fn.apply(this,args)
   }
 })
 const shot=async(name,t=1100)=>{
   await p.waitForTimeout(t)
   await p.screenshot({path:output+'/'+name+'.png'})
   assert.deepEqual(errors,[])
 }
 await p.goto(root)
 await p.waitForSelector('#stage canvas')
 await p.waitForTimeout(1800)
 await p.mouse.move(1190,70);await p.waitForTimeout(1200)
 await p.evaluate(()=>{window.updates=0})
 await p.mouse.move(1175,80);await p.waitForTimeout(1300)
 assert.equal(await p.evaluate(()=>window.updates),0,'Static parallax uploaded instance data')
 for(const [w,h,x,y] of [[1280,800,820,607],[800,450,549,357]]){
   await p.setViewportSize({width:w,height:h})
   await p.waitForTimeout(450)
   await p.mouse.move(x,y)
   await shot('avoid-'+w,1550)
   const blocked=await p.evaluate(()=>{
     const box=document.querySelector('.disc-marker>div').getBoundingClientRect()
     if(!box.width)return 'missing'
     const lead=document.querySelector('.disc-marker path'),matrix=lead.getScreenCTM()
     const button=document.querySelector('#inspect').getBoundingClientRect()
     for(let i=0;i<=30;i++){
       const point=lead.getPointAtLength(lead.getTotalLength()*i/30).matrixTransform(matrix)
       if(point.x>=button.left&&point.x<=button.right&&point.y>=button.top&&point.y<=button.bottom)return 'leader'
     }
     return ['#inspect','.rack-rows','.counter','#record-name'].filter(id=>{
       const r=document.querySelector(id).getBoundingClientRect()
       return r.left<box.right&&r.right>box.left&&r.top<box.bottom&&r.bottom>box.top
     })
   })
   assert.deepEqual(blocked,[])
 }
 console.log('Static buffers, full and compact marker OK')
 await p.setViewportSize({width:1280,height:800})
 await p.goto(root+'/posts/2026-foc-4310-bldc/')
 await p.waitForSelector('#stage[data-hardware=ready]')
 await p.waitForTimeout(1200)
 await p.keyboard.press('s')
 await p.waitForSelector('#scan[aria-pressed=true]')
 await p.waitForTimeout(1000)
 await p.mouse.move(762,420)
 await shot('optical-section')
 assert.match(await p.textContent('#readout'),/60%/)
 await p.keyboard.press('b')
 await shot('optical-reverse')
 assert.equal(await p.getAttribute('#solo','aria-pressed'),'true')
 assert.equal(await p.locator('#assembly-key path:not([hidden])').count(),1)
 await p.setViewportSize({width:390,height:844})
 await p.click('#scan')
 await shot('optical-compact')
 await p.click('#flip')
 await shot('optical-phone-back')
 await p.keyboard.press('Escape')
 await p.waitForSelector('.reader article')
 assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)
 console.log('Scan, pointer control, disc isolation and mobile return OK')
}finally{await browser.close()}