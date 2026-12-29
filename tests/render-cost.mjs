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
    // Isolate quiescent cost from the optional low-frequency light sequence.
    localStorage.setItem('rhine-standby','0')
    const stats=window.renderStats={frames:0,draws:0,triangles:0,discMaps:0,shadowDraws:0,shadows:0,crop:0,instances:0}
    let offscreen=false,shadowDraws=0,shadowTriangles=0
    const proto=WebGL2RenderingContext.prototype
    for(const name of ['drawElements','drawElementsInstanced','drawArrays','drawArraysInstanced','copyTexSubImage2D','texImage2D','texSubImage2D','clear']){
      const original=proto[name]
      proto[name]=function(...args){
        if(this.canvas.closest?.('#stage')){
          if(name==='copyTexSubImage2D')stats.crop=args[6]*args[7]
          if(name==='clear'){
            offscreen=this.getParameter(this.DRAW_FRAMEBUFFER_BINDING)!==null
            if(!offscreen){
              stats.frames++;stats.instances=0
              stats.draws=stats.shadowDraws=shadowDraws
              stats.triangles=shadowTriangles
              shadowDraws=shadowTriangles=0
            }
          }
          if(name.startsWith('draw')){
            const tris=(name.includes('Elements')?args[1]:args[2])*(name.includes('Instanced')?args.at(-1):1)/3
            if(!offscreen&&name.includes('Instanced'))stats.instances=Math.max(stats.instances,args.at(-1))
            if(offscreen){stats.shadows++;shadowDraws++;shadowTriangles+=tris}
            else{stats.draws++;stats.triangles+=tris}
          }
          if(name.startsWith('tex')&&args.at(-1)?.width===1024&&args.at(-1).height===1024)stats.discMaps++
        }
        return original.apply(this,args)
      }
    }
  })
  async function settled(label,limit){
    await page.waitForTimeout(label==='reader'||label==='hover'?1850:1350)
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
  assert.ok(paper.shadows>0&&glass.shadows>paper.shadows)
  assert.ok(glass.crop>0&&glass.crop<1280*800/2,'Full-screen copy on shelf')
  await page.mouse.move(1200,65)
  await page.mouse.move(1180,75)
  const pan=await settled('parallax',16)
  assert.ok(pan.frames>glass.frames)
  assert.equal(pan.shadows,glass.shadows,'Pointer parallax invalidated the shadow map')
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
  const clip={x:55,y:218,width:530,height:340}
  const closed=await page.screenshot({clip})
  await page.click('#explode-disc')
  const open=await settled('exploded',10)
  assert.equal(open.triangles,idle.triangles)
  assert.ok(!(await page.screenshot({clip})).equals(closed),'No visible separation')
  await page.click('#rotate-disc')
  await page.waitForFunction(n=>renderStats.frames>n+1,open.frames)
  await page.click('#rotate-disc')
  await settled('paused',10)
  await page.goto(root+'/collections/')
  await page.waitForSelector('#stage canvas')
  const axis=await settled('overview',6)
  assert.ok(axis.instances>450&&axis.instances<700,'Unexpected overview cull')
  assert.deepEqual(errors,[])
}finally{await browser.close()}
