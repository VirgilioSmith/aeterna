/* Öken 11.11.0 — scope-aware, network-first app shell; business data remains in IndexedDB. */
const CACHE='oken-shell-v11.11.0';
const PREFIXES=['chora-shell-','aeterna-shell-','oken-shell-'];
const INDEX=new URL('./index.html',self.registration.scope);
const HOME=new URL('./',self.registration.scope);
const ASSETS=['./manifest.webmanifest','./icon.svg'].map(p=>new URL(p,self.registration.scope));
self.addEventListener('install',event=>{
 event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll([INDEX,...ASSETS].map(url=>new Request(url.href,{cache:'reload'})))).then(()=>self.skipWaiting()));
});
self.addEventListener('activate',event=>{
 event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k!==CACHE&&PREFIXES.some(p=>k.startsWith(p))).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));
});
self.addEventListener('fetch',event=>{
 if(event.request.method!=='GET')return;
 const url=new URL(event.request.url);
 if(url.origin!==INDEX.origin)return;
 const home=event.request.mode==='navigate'&&(url.pathname===HOME.pathname||url.pathname===INDEX.pathname);
 const asset=ASSETS.find(a=>a.pathname===url.pathname);
 if(!home&&!asset)return;
 const key=home?INDEX.href:asset.href;
 event.respondWith((async()=>{
  try{
   const response=await fetch(event.request,{cache:'no-store'});
   if(response.ok){const cache=await caches.open(CACHE);await cache.put(key,response.clone()).catch(()=>{});return response;}
   return response;
  }catch(error){
   const saved=await caches.match(key,{cacheName:CACHE});
   return saved||new Response('Öken no está disponible sin conexión. Conéctate e inténtalo nuevamente.',{status:503,headers:{'Content-Type':'text/plain; charset=utf-8'}});
  }
 })());
});
