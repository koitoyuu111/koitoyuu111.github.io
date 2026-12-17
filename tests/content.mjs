import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
import {readdir, readFile, stat} from 'node:fs/promises'
import {join} from 'node:path'
const root=process.env.ARCHIVE_URL||'http://127.0.0.1:4321'
const pages=(await readdir('dist',{recursive:true})).filter(p=>p.endsWith('.html'))
const bad=new Set()
for(const file of pages){
 const html=await readFile(join('dist',file),'utf8')
 for(const match of html.matchAll(/ (?:href|src)="(\/[^"/][^"?#]*)/g)){
   const path=decodeURIComponent(match[1].split('?')[0])
   if(!await stat(join('dist',path,path.endsWith('/')?'index.html':'')).catch(()=>null))bad.add(path)
 }
}
console.log('Local links',pages.length,[...bad])
const browser=await chromium.launch({headless:true,channel:'msedge',args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']})
const errors=[]
try{
 const p=await browser.newPage({viewport:{width:1280,height:800},reducedMotion:'reduce'})
 p.setDefaultTimeout(9000)
 p.on('pageerror',err=>{errors.push(err.message);console.log('ERROR',err.message)})
 await p.route('**/*',r=>r.request().url().startsWith(root)||!r.request().url().startsWith('http')?r.continue():r.abort())
 let total=0,math=0,code=0
 for(const name of await readdir('dist/posts')){
  const address=root+'/posts/'+name+'/'
  await p.goto(address)
  await p.waitForSelector('.article-record[data-ready]')
  assert.equal(await p.locator('#boot').count(),0)
  await p.keyboard.press('f')
  assert.equal(await p.locator('body.wide').count(),1)
  assert.equal(await p.locator('h1').count(),1)
  await p.locator('article details').evaluateAll(elements=>elements.forEach(d=>d.open=true))
  const figures=await p.locator('.lab-diagram').all()
  for(const block of figures){
    await block.scrollIntoViewIfNeeded()
    await block.locator('svg').first().waitFor()
    total++
  }
  math+=await p.locator('.katex').count()
  code+=await p.locator('.expressive-code pre').count()
  await p.locator('.reader').evaluate(e=>e.scrollTop=e.scrollHeight)
  await p.waitForFunction(()=>document.querySelector('#percent').textContent==='100%',null,{timeout:2000}).catch(()=>{})
  console.log(name,'diagrams',figures.length,'reading progress',await p.locator('#percent').textContent())
  const broken=await p.locator('article img').evaluateAll(images=>images.filter(img=>img.complete&&!img.naturalWidth).map(img=>img.src))
  if(broken.length)console.log('Missing images',broken)
  await p.locator('.record-tabs a').first().click()
  await p.waitForTimeout(150)
  assert.ok(await p.locator('.reader').evaluate(e=>e.scrollTop<20))
 }
 console.log({total,math,code})
 assert.ok(total>=4 && math>0 && code>0)
 await p.goto(root+'/archive/')
 await p.locator('select').selectOption('2026')
 await p.getByRole('searchbox').fill('蓝牙手柄')
 assert.equal(await p.locator('[data-record]:visible').count(),1)
 await p.goto(root+'/gallery/')
 await p.locator('[data-fancybox]').first().click()
 await p.waitForSelector('.fancybox__container,.fancybox,.f-dialog,.f-carousel__slide')
 await p.keyboard.press('Escape')
 await p.goto(root+'/foc/')
 const frame=p.frameLocator('#foc-frame')
 await frame.locator('body').waitFor()
 await p.click('#skin')
 await frame.locator('html[data-rhine=glass]').waitFor({state:'attached'})
 assert.ok(!await p.locator('#stage canvas').count())
 console.log('FOC, gallery, archive passed')
 assert.deepEqual(errors,[])
 assert.equal(bad.size,0)
}finally{await browser.close()}
