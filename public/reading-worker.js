// Keep a separate copy per article so clearing one never breaks the others.
const prefix='rhine-reader-v2:'
const key=page=>prefix+page
const meta=page=>page+'?__offline_info=1'
self.addEventListener('install',e=>e.waitUntil(self.skipWaiting()))
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()))
async function store({page,urls,edition}){
 const name=key(page)
 const cache=await caches.open(name)
 const main=await fetch(page,{cache:'reload'})
 if(!main.ok)throw Error('page')
 const files=[...new Set(urls.filter(s=>{
   const u=new URL(s,location.href)
   return u.origin===location.origin&&/\.(js|css|woff2?|webp|png|svg|avif|gif|jpeg|jpg|bin)$/i.test(u.pathname)
 }))]
 let bytes=(await main.clone().blob()).size,failed=0
 const keep=new Set([new URL(page,location.href).href,new URL(meta(page),location.href).href])
 for(let i=0;i<files.length;i+=5)await Promise.all(files.slice(i,i+5).map(async url=>{
   try{
     const res=await fetch(url)
     if(!res.ok)throw Error('asset')
     bytes+=(await res.clone().blob()).size
     await cache.put(url,res)
     keep.add(new URL(url,location.href).href)
   }catch{failed++}
 }))
 await cache.put(page,main)
 if(!failed){
   for(const req of await cache.keys())if(!keep.has(req.url))await cache.delete(req)
 }
 const info={edition,bytes,failed,updated:Date.now()}
 await cache.put(meta(page),new Response(JSON.stringify(info)))
 return info
}
self.addEventListener('message',event=>{
 const {page,urls}=event.data||{}
 if(!/^\/posts\/[\w-]+\/$/.test(page)||!Array.isArray(urls)||!event.ports[0])return
 event.waitUntil(store(event.data).then(info=>event.ports[0].postMessage(info),()=>event.ports[0].postMessage(null)))
})
self.addEventListener('fetch',event=>{
 const request=event.request,url=new URL(request.url)
 if(request.method!=='GET'||url.origin!==location.origin)return
 event.respondWith(fetch(request).catch(async()=>{
   const isPage=/^\/posts\/[\w-]+\/$/.test(url.pathname)
   for(const name of await caches.keys()){
     if(isPage?name!==key(url.pathname):!name.startsWith(prefix))continue
     const saved=await caches.match(request,{cacheName:name,ignoreSearch:isPage,ignoreVary:true})
     if(saved)return saved
   }
   return await caches.match(request,{cacheName:'rhine-articles-v1',ignoreSearch:isPage,ignoreVary:true})||Response.error()
 }))
})
