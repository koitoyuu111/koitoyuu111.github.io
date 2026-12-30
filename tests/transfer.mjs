// Real browser, simulated 4310 stream. This test never opens a hardware port.
import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'

const root=process.env.ARCHIVE_URL||'http://127.0.0.1:4322'
const browser=await chromium.launch({channel:'msedge',headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']})
try{
  const page=await browser.newPage({viewport:{width:1280,height:800}})
  page.setDefaultTimeout(25000)
  const errors=[],demo=[]
  page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)})
  page.on('request',r=>{if(r.url().endsWith('/demo.csv'))demo.push(r.url())})
  await page.addInitScript(()=>{
    if(parent!==window)return
    sessionStorage.rhine_boot_seen='1'
    window.io={closed:0,writes:0,opens:0}
    Object.defineProperty(navigator,'serial',{value:{
      async requestPort(){
        const port=new EventTarget()
        port.open=async()=>{
          io.opens++
          port.readable=new ReadableStream({start(c){io.feed=c}})
          port.writable=new WritableStream({write(){io.writes++}})
        }
        port.close=async()=>{io.closed++}
        return port
      }
    }})
    window.addEventListener('message',e=>{
      if(e.data?.type==='scope:sample')io.latest=e.data
    })
  })
  await page.goto(root+'/foc/?tab=serial')
  await page.selectOption('#serial-group','3')
  await page.click('#serial-connect')
  await page.waitForSelector('#serial-state[data-online=true]')
  assert.equal(await page.inputValue('#serial-group'),'3')
  await page.evaluate(()=>{
    const bytes=new Uint8Array(50000*52),view=new DataView(bytes.buffer)
    for(let i=0;i<50000;i++){
      view.setFloat32(52*i,600,true)
      view.setFloat32(52*i+4,560,true)
      view.setFloat32(52*i+16,1.25,true)
      view.setFloat32(52*i+48,Infinity,true)
    }
    for(let i=0;i<bytes.length;i+=65536)io.feed.enqueue(bytes.slice(i,i+65536))
  })
  await page.waitForSelector('#serial-replay:enabled')
  await page.click('#serial-replay')
  await page.waitForSelector('#foc-station[data-tab=sync]')
  await page.waitForFunction(()=>io.closed===1&&io.latest?.source.includes('串口录波')&&io.latest.max===9.9998)
  await page.waitForFunction(()=>document.querySelector('#unit-value').textContent.includes('560.0'))
  assert.equal(await page.evaluate(()=>io.latest.iq),1.25)
  assert.deepEqual(demo,[],'Cold replay must not download example data')
  const frame=await (await page.$('#scope-frame')).contentFrame()
  const status=()=>frame.evaluate(()=>window.__TAURI__.core.invoke('check_data_seq'))
  await frame.click('#koReplayBtn')
  await frame.selectOption('#selReplaySpeed','10')
  await frame.check('#webReplayLoop')
  await frame.click('#btnRestartReplay')
  await page.waitForTimeout(1300)
  assert.ok((await status()).is_streaming,'10× loop must still run after one full pass')
  await page.locator('[data-scrub]').evaluate(el=>{el.value='1';el.dispatchEvent(new Event('input'))})
  await page.waitForFunction(()=>io.latest?.t===1&&!io.latest.playing)
  const angle=await page.evaluate(()=>io.latest.angle)
  assert.ok(Math.abs(angle-560*Math.PI/30)<.001)
  await page.click('[data-open-serial]')
  assert.ok(await page.isEnabled('#serial-export'),'Original recording must remain available')
  // Exercise the already loaded frame, including minimum-sized captures and a
  // rejected file. Neither data nor fallback sample should silently replace it.
  const transfer=csv=>page.evaluate(csv=>{
    document.querySelector('#serial-console').dispatchEvent(new CustomEvent('serial:replay',{detail:{csv,rate:2500}}))
  },csv)
  await transfer('time_s,CH0,CH1,CH2,CH3,CH4\n0,900,875,0,0,2\n0.0004,900,875,0,0,2')
  await page.waitForFunction(()=>io.latest?.rpm===875&&io.latest.max===.0004)
  assert.equal((await status()).sample_rate_hz,2500)
  await page.click('[data-open-serial]')
  await transfer('invalid CSV')
  await page.waitForFunction(()=>document.querySelector('#transfer-note').innerText.includes('导入失败'))
  assert.equal((await status()).sample_rate_hz,2500)
  assert.deepEqual(await page.evaluate(()=>[io.opens,io.closed,io.writes]),[1,1,0])
  assert.deepEqual(demo,[])
  assert.deepEqual(errors,[])
  console.log('Serial to Scope bridge passed: 50k frames, speed, loop, seek, motor, saved cache, 2 frames and rejection.')
}finally{await browser.close()}
