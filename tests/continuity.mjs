import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'
import {RackBudget} from '../src/lib/rackBudget.ts'

const budget=new RackBudget()
let now=500
function advance(dt,n){
  for(let i=0;i<n;i++)budget.sample(now+=dt,true)
}
advance(16,110)
assert.ok(budget.enhanced)
advance(34,40)
assert.equal(budget.enhanced,false)
advance(16,125)
assert.equal(budget.enhanced,false,'Post-processing must respect the cooling interval')
budget.reset()
advance(42,80)
assert.ok(budget.scale<1)

const browser=await chromium.launch({channel:'msedge',headless:true})
try{
  const root=process.env.ARCHIVE_URL||'http://127.0.0.1:4322'
  const page=await browser.newPage({viewport:{width:1280,height:800}})
  page.setDefaultTimeout(15000)
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.addInitScript(()=>{
    sessionStorage.rhine_boot_seen='1'
    if(self===top)return
    const native=HTMLCanvasElement.prototype.getContext
    window.lessonIds=new Set()
    HTMLCanvasElement.prototype.getContext=function(...args){
      if(this.id.startsWith('cv-'))window.lessonIds.add(this.id)
      return native.apply(this,args)
    }
  })
  const visit=path=>page.goto(root+path,{waitUntil:'domcontentloaded'})
  await visit('/foc/')
  const frame=page.frameLocator('#foc-frame')
  const last=frame.locator('#cv-smo-pll')
  await last.waitFor({state:'attached'})
  await frame.locator('body').evaluate(async()=>{
    for(let i=0;i<200&&!window.deferLesson;i++)await new Promise(resolve=>setTimeout(resolve,25))
    if(!window.deferLesson)throw Error('Lesson scheduler missing')
  })
  assert.equal(await last.evaluate(c=>window.lessonIds.has(c.id)),false)
  for(const id of ['cv-wave','cv-park-plane','cv-block-diagram','cv-shunt','cv-tau','cv-obs-conv','cv-smo-pll']){
    const cv=frame.locator('#'+id)
    await cv.evaluate(c=>c.scrollIntoView({block:'center',behavior:'instant'}))
    const active=await cv.evaluate(async c=>{
      for(let i=0;i<40;i++){
        if(window.lessonIds.has(c.id)&&c.getContext('2d').getImageData(0,0,c.width,c.height).data.some(x=>x))return true
        await new Promise(resolve=>setTimeout(resolve,100))
      }
      return false
    })
    assert.ok(active,id)
  }
  assert.ok(await frame.locator('.katex').count())
  for(const key of ['files','principles','learn','principles']){
    await page.locator('[data-tab-key='+key+']').click()
  }
  await page.waitForSelector('#control-lab:not([hidden])')
  await page.waitForSelector('.station-wipe.active',{state:'detached'})
  for(const width of [1440,1281,970,854,768,390,320]){
    await page.setViewportSize({width,height:800})
    assert.ok(await page.locator('.station-nav').evaluate(n=>n.scrollWidth<=n.clientWidth+1))
  }
  await page.setViewportSize({width:1280,height:800})
  await visit('/works/')
  await page.locator('.record-work').first().hover()
  await page.waitForSelector('.project-monitor:not([hidden])')
  assert.equal(await page.locator('.record-side .record-cover:visible').count(),1)
  await visit('/posts/2026-foc-4310-bldc/')
  await page.waitForSelector('.chapter-tick')
  const math=page.locator('[aria-haspopup=dialog].katex,[aria-haspopup=dialog].katex-display').first()
  await math.focus()
  await page.keyboard.press('Enter')
  await page.waitForSelector('.formula-lens[open]')
  await page.keyboard.press('Escape')
  await page.locator('[data-like]').first().click()
  await page.waitForSelector('.archive-receipt')
  await visit('/atlas/')
  const graph=page.locator('.graph')
  const initial=(await graph.boundingBox()).width
  await page.click('[data-zoom="1"]')
  assert.ok((await graph.boundingBox()).width>initial)
  await page.click('[data-zoom="0"]')
  assert.equal((await graph.boundingBox()).width,initial)
  await visit('/gallery/')
  await page.waitForSelector('.film-meta:not(:empty)')
  assert.deepEqual(errors,[])
  console.log('Dynamic quality, lazy lessons, rapid tab changes, navigation, works, reader, atlas and gallery passed.')
}finally{await browser.close()}
