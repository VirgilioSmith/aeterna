/* Öken · PWA shell cache. Database remains IndexedDB; no transactions cached. */
const CACHE='oken-shell-v11.10.0';
// Prior cache namespaces are cleaned up during activation; they contain no business records.
const OLD_CACHE_PREFIXES=['chora-shell-','aeterna-shell-','oken-shell-'];
const SHELL=['./index.html','./manifest.webmanifest','./icon.svg'];
self.addEventListener('install',event=>{event.waitUntil(caches.open(CACHE).then(c=>c.addAll(SHELL)).then(()=>self.skipWaiting()))});
self.addEventListener('activate',event=>{event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k!==CACHE&&OLD_CACHE_PREFIXES.some(prefix=>k.startsWith(prefix))).map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',event=>{
 if(event.request.method!=='GET'||new URL(event.request.url).origin!==self.location.origin)return;
 const url=new URL(event.request.url);
 if(!SHELL.some(p=>url.pathname.endsWith(p.substring(1))))return;
 event.respondWith(fetch(event.request).then(response=>{if(response.ok){const copy=response.clone();caches.open(CACHE).then(c=>c.put(event.request,copy)).catch(()=>{});}return response}).catch(()=>caches.match(event.request)));
});
