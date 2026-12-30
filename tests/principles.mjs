import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
const url=(process.env.ARCHIVE_URL||'http://127.0.0.1:4322')+'/foc/?tab=principles'
const browser=await chromium.launch({channel:'msedge',headless:true})
try{
 const page=await browser.newPage({viewport:{width:1280,height:800},reducedMotion:'reduce'})
 page.setDefaultTimeout(12000)
 const errors=[]
 page.on('pageerror',e=>errors.push(e.message))
 await page.goto(url)
 const panel=page.locator('#control-lab')
 const get=s=>panel.locator(s)
 await get('.cl-loop .cl-meter span').first().waitFor()
 const change=(key,value)=>get('[data-'+key+']').evaluate((e,v)=>{
   e.value=v;e.dispatchEvent(new Event('input',{bubbles:true}))
 },String(value))
 const bounds=async()=>{
   const sizes=await panel.evaluate(e=>[e.scrollWidth,e.clientWidth])
   assert.ok(sizes[0]<=sizes[1]+1,sizes.join(' > '))
 }
 await bounds()
 for(let i=0;i<8;i++){
   await get('[data-step="'+i+'"]').click()
   assert.equal(await get('[data-stage]').innerText(),'0'+(i+1)+' / 08')
   assert.ok((await get('.cl-code pre').innerText()).length>0)
   assert.equal(await get('.cl-loop .cl-meter span').count(),3)
 }
 await change('angle',60);await change('bus',12)
 assert.match(await get('.cl-loop [data-state]').innerText(),/电压限幅/)
 await get('[data-home]').click()
 assert.equal(await get('[data-angle]').inputValue(),'72')
 await get('[data-run]').click()
 await page.waitForFunction(()=>document.querySelector('#control-lab [data-angle]').value!=='72')
 await get('[data-run]').click()
 await get('[data-study=compare]').click()
 const ripple=()=>get('.cl-pair .cl-meter div:last-child span').allTextContents()
 assert.deepEqual(await ripple(),['14.03 %','0.00 %'])
 await get('[data-emf]').selectOption('trap')
 assert.deepEqual(await ripple(),['0.00 %','14.69 %'])
 await bounds()
 for(const width of [960,700,390,320]){
   await page.setViewportSize({width,height:780})
   for(const view of ['loop','compare']){
     await get('[data-study='+view+']').click()
     await bounds()
   }
 }
 assert.deepEqual(errors,[])
 console.log('Control lab interaction checks passed.')
}finally{await browser.close()}
