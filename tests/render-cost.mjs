import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'

const root=process.env.ARCHIVE_URL||'http://127.0.0.1:4321'
const browser=await chromium.launch({channel:'msedge',headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']})
try{
  const page=await browser.newPage({viewport:{width:1280,height:800}})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  page.on('request',r=>{if(/\.glb$|visit-(lighting|rotors|daylight)|\/fonts\/misans/.test(r.url()))errors.push(r.url())})
  // Instrument the browser, keeping instrumentation out of the shipped app.
  await page.addInitScript(()=>{
    sessionStorage.setItem('rhine_boot_seen','1')
    const stats=window.renderStats={frames:0,draws:0,triangles:0,discMaps:0,shadowDraws:0}
    let offscreen=false,shadowDraws=0,shadowTriangles=0
    const proto=WebGL2RenderingContext.prototype
    for(const name of ['drawElements','drawElementsInstanced','drawArrays','drawArraysInstanced','texImage2D','texSubImage2D','clear']){
      const original=proto[name]
      proto[name]=function(...args){
        if(this.canvas.closest?.('#stage')){
          if(name==='clear'){
            offscreen=this.getParameter(this.DRAW_FRAMEBUFFER_BINDING)!==null
            if(!offscreen){
              stats.frames++
              stats.draws=stats.shadowDraws=shadowDraws
              stats.triangles=shadowTriangles
              shadowDraws=shadowTriangles=0
            }
          }
          if(name.startsWith('draw')){
            const tris=(name.includes('Elements')?args[1]:args[2])*(name.includes('Instanced')?args.at(-1):1)/3
            if(offscreen){shadowDraws++;shadowTriangles+=tris}
            else{stats.draws++;stats.triangles+=tris}
          }
          if(name.startsWith('tex')&&args.at(-1)?.width===1024&&args.at(-1).height===1024)stats.discMaps++
        }
        return original.apply(this,args)
      }
    }
  })
  async function settled(label,limit){
    await page.waitForTimeout(1150)
    // Drain submissions already queued behind cold shader compilation on
    // SwiftShader. Still require no new draws over the full idle window.
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))))
    const before=await page.evaluate(()=>({...renderStats}))
    await page.waitForTimeout(550)
    const after=await page.evaluate(()=>({...renderStats}))
    assert.equal(after.frames,before.frames,label+' keeps rendering at rest')
    assert.ok(after.draws>0&&after.draws<=limit,label+' draw count '+after.draws)
    console.log(label,after)
    return after
  }
  await page.goto(root)
  await page.waitForFunction(()=>window.renderStats.draws>0)
  const paper=await settled('paper',12)
  await page.click('#skin')
  const glass=await settled('glass',16)
  assert.ok(glass.frames>paper.frames)
  assert.equal(paper.shadowDraws,1)
  assert.equal(glass.shadowDraws,1)
  assert.ok(paper.triangles<40000&&glass.triangles<60000)
  assert.equal(glass.discMaps,1)
  await page.mouse.move(303,435)
  await page.waitForSelector('.disc-marker')
  const hovering=await settled('hover',16)
  assert.equal(hovering.discMaps,2)
  await page.keyboard.press('ArrowDown')
  await page.waitForFunction(()=>document.querySelector('#row-number').textContent==='02')
  await settled('row',16)
  await page.click('#inspect')
  await page.waitForSelector('.reader article')
  const idle=await settled('reader',10)
  await page.click('#rotate-disc')
  await page.waitForFunction(n=>renderStats.frames>n+1,idle.frames)
  await page.click('#rotate-disc')
  await settled('paused',10)
  assert.deepEqual(errors,[])
}finally{await browser.close()}
