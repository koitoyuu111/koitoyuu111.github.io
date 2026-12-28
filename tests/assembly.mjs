import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
import {mkdir} from 'node:fs/promises'
const output=process.env.ARTIFACTS||'.tmp'
const root=process.env.ARCHIVE_URL||'http://127.0.0.1:4321'
await mkdir(output,{recursive:true})
const b=await chromium.launch({channel:'msedge',headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']})
try{
 const p=await b.newPage({viewport:{width:1280,height:800},reducedMotion:'reduce'})
 const errors=[]
 await p.addInitScript(()=>localStorage.setItem('rhine-theme','glass'))
 p.on('pageerror',e=>errors.push(e.message))
 p.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(-800))})
 await p.goto(root+'/posts/2026-dianti-h/')
 await p.waitForSelector('#stage[data-hardware=ready] canvas')
 const capture=async(name,clip)=>{
   await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))))
   if(name==='assembly-phone'||name==='assembly-landscape')await p.waitForTimeout(800)
   const png=await p.screenshot({clip,path:output+'/'+name+'.png'})
   console.log(name)
   assert.deepEqual(errors,[])
   return png
 }
 const rear={x:132,y:174,width:560,height:430}
 await p.mouse.move(135,400);await p.mouse.down()
 await p.mouse.move(504,381)
 const back=await capture('rear-after',rear)
 // At this pose the rail starts on scanline 72. The old spring floated
 // above it with three rows of unobstructed background underneath.
 const rows=await p.evaluate(async encoded=>{
   const bytes=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0))
   const img=await createImageBitmap(new Blob([bytes],{type:'image/png'}))
   const ctx=new OffscreenCanvas(img.width,img.height).getContext('2d')
   ctx.drawImage(img,0,0);img.close()
   const data=ctx.getImageData(401,60,45,13).data
   return Array.from({length:13},(_,y)=>{
     let metal=0
     for(let x=0;x<45;x++)if(data[4*(y*45+x)]>55)metal++
     return metal
   })
 },back.toString('base64'))
 const first=rows.findIndex(n=>n>=6)
 assert.ok(first>=6&&first<=10&&rows.slice(first).every(n=>n>=5),'Clasp disconnected '+rows)
 await p.mouse.up()
 await capture('hinge-open')
 await p.keyboard.press('i')
 await p.waitForSelector('#assembly-key:not([hidden])')
 const parts=p.locator('#assembly-key button')
 assert.equal(await parts.count(),5)
 await parts.nth(2).hover()
 await capture('assembly-guide')
 assert.ok(await parts.nth(2).evaluate(e=>e.classList.contains('selected')))
 const positions=await parts.locator('small').allTextContents()
 assert.deepEqual(positions,['-0.850 H','-0.395 H','-0.109 H','+0.203 H','+0.785 H'])
 await p.keyboard.press('i')
 await capture('assembly-layers')
 await p.keyboard.press('e')
 await p.keyboard.press('o')
 await capture('assembly-closed')
 // Rotate the actual model via pointer capture. These directions are
 // relative to the resting pitch and yaw of the closed cassette.
 await p.mouse.move(245,400)
 await p.mouse.down()
 for(const [tag,yaw,pitch] of [['front',0,0],['45',45,0],['right',90,0],['135',135,0],['rear',180,0],['left',-90,0],['top',0,90],['bottom',0,-90]]){
   await p.mouse.move(Math.round(245+(yaw*Math.PI/180-.277)/.009),Math.round(400+(pitch*Math.PI/180-.225)/.009))
   await capture('assembly-'+tag,{x:32,y:144,width:656,height:490})
 }
 await p.mouse.up()
 await p.click('#skin')
 await p.keyboard.press('o')
 await capture('assembly-paper')
 await p.setViewportSize({width:390,height:844})
 await p.click('#guide-mobile')
 const noOverlap=async id=>{
   const a=await p.locator('#assembly-key button').first().boundingBox()
   const b=await p.locator(id).boundingBox()
   assert.ok(a.y+a.height<=b.y||b.y+b.height<=a.y,'Controls overlap on '+id)
 }
 await capture('assembly-phone')
 await noOverlap('#guide-mobile')
 await p.setViewportSize({width:844,height:390})
 await capture('assembly-landscape')
 await noOverlap('.detail-id')
 await p.keyboard.press('Escape')
 await p.waitForSelector('#inspect')
 assert.deepEqual(errors,[])
}finally{await b.close()}
