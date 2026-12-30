// Run against a local build. navigator.serial is always stubbed, no hardware I/O.
import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'
import {mkdir,readFile} from 'node:fs/promises'

const root=process.env.ARCHIVE_URL||'http://127.0.0.1:4322'
const dir=process.env.ARTIFACTS||'.tmp'
await mkdir(dir,{recursive:true})
const b=await chromium.launch({channel:'msedge',headless:true})
try{
 const p=await b.newPage({viewport:{width:1280,height:800}})
 const errors=[]
 p.on('pageerror',e=>{errors.push(e.message);console.error(e.message)})
 p.on('console',m=>{if(m.type()==='error')console.log(m.text().slice(0,120))})
 p.setDefaultTimeout(9500)
 await p.addInitScript(()=>{
   window.io={requested:0,opens:[],closes:0,writes:[],locks:[],cancel:false}
   Object.defineProperty(navigator,'serial',{configurable:true,value:{
     async requestPort(){
       io.requested++
       if(io.cancel)throw new DOMException('cancel','NotFoundError')
       const port=io.port=new EventTarget()
       port.open=async opts=>{
         io.opens.push(opts)
         port.readable=new ReadableStream({start(c){io.c=c}})
         port.writable=new WritableStream({write(data){io.writes.push([...data])}})
       }
       port.close=async()=>{io.closes++;io.locks.push(port.readable.locked||port.writable.locked)}
       return port
     }
   }})
   window.inject=(bytes,sizes=[1,2,48,1,97])=>{
     let pos=0
     for(const n of sizes){
       if(pos>=bytes.length)break
       io.c.enqueue(bytes.slice(pos,pos+n));pos+=n
     }
     if(pos<bytes.length)io.c.enqueue(bytes.slice(pos))
   }
   window.feed=(count,start=0)=>{
     const arr=new Uint8Array(count*52),view=new DataView(arr.buffer)
     for(let i=0;i<count;i++){
       const theta=(i+start)*Math.PI/500
       const values=[750,750+60*Math.sin(theta),750,2,2+Math.cos(theta),1,.2,.03,6,1,1,500,Infinity]
       values.forEach((v,k)=>view.setFloat32(i*52+4*k,v,true))
     }
     inject(arr)
   }
 })
 const click=id=>p.click('#serial-'+id)
 const snap=async name=>{await p.waitForTimeout(300);await p.screenshot({path:dir+'/serial-'+name+'.png'})}
 await p.goto(root+'/foc/?tab=scope')
 await p.click('[data-open-serial]')
 await p.waitForSelector('#serial-group option[value="3"]',{state:'attached'})
 assert.equal(await p.evaluate(()=>io.requested),0)
 assert.match(await p.innerText('.serial-head'),/功能不全/)
 await p.selectOption('#serial-group','3')
 await p.evaluate(()=>{io.cancel=true});await click('connect')
 await p.waitForFunction(()=>document.querySelector('#serial-hint').textContent.includes('取消'))
 await p.evaluate(()=>{io.cancel=false});await click('connect')
 await p.waitForFunction(()=>io.c&&io.port.readable.locked)
 assert.equal(await p.evaluate(()=>io.opens[0].baudRate),2000000)
 assert.deepEqual(await p.evaluate(()=>io.writes),[])
 assert.equal(await p.inputValue('#serial-group'),'3')
 await p.evaluate(()=>{inject(Uint8Array.from([11,22,33]));feed(5000)})
 await p.waitForFunction(()=>document.querySelector('#serial-stats').textContent.includes('5,000'))
 await click('query')
 await p.waitForFunction(()=>io.writes.length===1)
 assert.deepEqual(await p.evaluate(()=>io.writes[0]),[255,254,111,0,0,128,63])
 await p.evaluate(()=>{
   inject(new TextEncoder().encode('\n@4310,999,3,0,0,0,0,0,0,0,4,100,200,24000\n'),[3,1,7])
   inject(new TextEncoder().encode('\n@4310,1,3,0,0,0,0,0,0,0,3,100,200,24000\n'),[1,2,4,6,9])
 })
 await p.waitForFunction(()=>document.querySelector('#serial-group').value==='3')
 assert.match(await p.innerText('#serial-values'),/实测转速/)
 await snap('connected')
 assert.ok(await p.evaluate(()=>{
   const [a,b]=Array.from(document.querySelectorAll('.serial-plot canvas'),c=>c.getBoundingClientRect())
   const footer=document.querySelector('#serial-console footer').getBoundingClientRect()
   return a.height>100&&b.height>100&&a.bottom<b.top&&b.bottom<=footer.top&&footer.bottom<=innerHeight+1
 }),'Both charts must fit above the statistics bar')
 await click('hold')
 const previous=await p.innerText('#serial-values')
 await p.evaluate(()=>feed(10,250))
 await p.waitForTimeout(180)
 assert.equal(await p.innerText('#serial-values'),previous)
 await click('hold')
 await p.waitForFunction(v=>document.querySelector('#serial-values').innerText!==v,previous)
 const event=p.waitForEvent('download')
 await click('export')
 const csv=await readFile(await (await event).path(),'utf8')
 assert.equal(csv.split('\n').length,5011)
 assert.ok(csv.startsWith('time_s,CH0,CH1'))
 // The frozen data is independent from the continuing stream.
 await p.click('#wave-measure')
 await p.waitForSelector('#wave-panel')
 await p.selectOption('#wave-channel','1')
 await p.waitForFunction(()=>document.querySelector('#wave-panel dl div:last-child dd').textContent==='120')
 await snap('measure')
 await p.click('#wave-in')
 await p.click('.wave-toggle')
 await p.waitForSelector('.wave-toggle[aria-pressed=false]')
 const photo=p.waitForEvent('download')
 await p.click('#wave-image')
 assert.match((await photo).suggestedFilename(),/\.png$/)
 await p.click('.wave-toggle')
 await click('hold')
 await click('trigger')
 await p.selectOption('#serial-watch','1')
 await p.selectOption('#serial-window','50')
 await p.fill('#serial-threshold','760')
 await p.click('#serial-trigger-form [type=submit]')
 await p.evaluate(()=>feed(2000))
 await p.waitForFunction(()=>document.querySelector('#serial-hint').textContent.includes('触发已冻结'))
 await p.evaluate(()=>feed(50001))
 const capture=p.waitForEvent('download')
 await click('export')
 const lines=(await readFile(await (await capture).path(),'utf8')).split('\n')
 assert.equal(lines.length,502)
 assert.ok(+lines[250].split(',')[2]<760&&+lines[251].split(',')[2]>=760)
 assert.equal(await p.evaluate(()=>io.writes.length),1)
 await click('hold')
 await p.click('[data-tab-key=files]')
 await p.waitForFunction(()=>io.closes===1)
 await p.click('[data-tab-key=scope]')
 await p.click('[data-open-serial]')
 assert.equal(await p.isEnabled('#serial-export'),true)
 assert.equal(await p.evaluate(()=>io.requested),2)
 assert.match(await p.innerText('#serial-values'),/实测转速/)
 await p.setViewportSize({width:390,height:844});await snap('mobile')
 assert.ok(await p.evaluate(()=>document.querySelector('#serial-console').scrollWidth<=innerWidth))
 await click('connect')
 await p.waitForFunction(()=>io.opens.length===2&&io.port.readable.locked)
 await p.evaluate(()=>io.port.dispatchEvent(new Event('disconnect')))
 await p.waitForFunction(()=>io.closes===2)
 await p.selectOption('#serial-mode','terminal')
 await click('connect')
 await p.waitForFunction(()=>io.opens.length===3)
 await p.evaluate(()=>inject(new TextEncoder().encode('串口 OK')))
 await p.waitForFunction(()=>document.querySelector('#serial-log').textContent==='串口 OK')
 await p.fill('#serial-tx','ping');await p.selectOption('#serial-eol','crlf');await click('send')
 assert.deepEqual(await p.evaluate(()=>io.writes.at(-1)),[112,105,110,103,13,10])
 await p.selectOption('#serial-tx-format','hex');await p.fill('#serial-tx','ab c');await click('send')
 assert.equal(await p.evaluate(()=>io.writes.length),2)
 await p.fill('#serial-tx','ab cd');await click('send')
 assert.deepEqual(await p.evaluate(()=>io.writes.at(-1)),[171,205])
 await click('connect');await p.waitForFunction(()=>io.closes===3)
 await click('connect');await p.waitForFunction(()=>io.opens.length===4)
 await p.click('[data-tab-key=files]');await p.waitForFunction(()=>io.closes===4)
 assert.deepEqual(await p.evaluate(()=>io.locks),[false,false,false,false])
 await p.goto(root+'/foc/?tab=files')
 await p.evaluate(()=>Object.defineProperty(navigator,'serial',{configurable:true,value:undefined}))
 await p.click('[data-tab-key=scope]')
 await p.click('[data-open-serial]')
 await p.waitForFunction(()=>document.querySelector('#serial-hint').textContent.includes('Web Serial'))
 await p.waitForFunction(()=>document.querySelector('#serial-group').value==='3')
 assert.equal(await p.isDisabled('#serial-connect'),true)
 assert.deepEqual(errors,[])
 console.log('Mock serial passed: permission, stream, status, CSV, freeze, mobile, UTF-8, HEX, unplug, cleanup, unsupported.')
}finally{await b.close()}
