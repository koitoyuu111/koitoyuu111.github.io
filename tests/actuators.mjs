import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
const root=process.env.ARCHIVE_URL||'http://127.0.0.1:4321'
const b=await chromium.launch({channel:'msedge',headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--mute-audio']})
try{
 const p=await b.newPage({viewport:{width:1120,height:720}})
 const errors=[]
 p.on('pageerror',e=>errors.push(e.message))
 p.setDefaultTimeout(12000)
 await p.addInitScript(()=>{
   sessionStorage.setItem('rhine_boot_seen','1')
   localStorage.setItem('rhine-standby','0')
   window.impulses=[]
   const start=AudioBufferSourceNode.prototype.start
   AudioBufferSourceNode.prototype.start=function(...args){
     if(this.buffer)window.impulses.push(Math.round(this.buffer.duration*1000))
     return start.apply(this,args)
   }
 })
 await p.goto(root)
 await p.waitForSelector('#stage canvas')
 await p.keyboard.press('ArrowRight')
 await p.waitForTimeout(650)
 assert.deepEqual(await p.evaluate(()=>window.impulses),[])
 await p.click('#drawer-open')
 const toggle=p.getByRole('button',{name:/机械卡槽音效/})
 await toggle.click()
 await p.keyboard.press('Escape')
 await p.keyboard.press('ArrowDown')
 await p.waitForTimeout(1050)
 await p.click('#inspect')
 await p.waitForSelector('.reader article')
 await p.waitForFunction(()=>window.impulses.includes(240))
 await p.waitForTimeout(850)
 await p.keyboard.press('Escape')
 await p.waitForSelector('#inspect')
 await p.waitForFunction(()=>window.impulses.includes(85))
 const log=await p.evaluate(()=>window.impulses)
 for(const ms of [42,230,43,240,85])assert.ok(log.includes(ms),'Missing impulse '+ms+'ms')
 await p.click('#drawer-open')
 await toggle.click()
 await p.keyboard.press('Escape')
 await p.keyboard.press('ArrowRight')
 assert.deepEqual(await p.evaluate(()=>window.impulses),log)
 assert.deepEqual(errors,[])
 console.log('Five mechanical cues, disabled by default, extraction, re-lock and mute OK')
}finally{await b.close()}