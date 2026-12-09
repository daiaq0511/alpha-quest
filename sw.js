const CACHE='aq-pwa-v13-library-files';
const ASSETS=['./','./index.html','./manifest.webmanifest','./aq-mark-32.png','./aq-mark-180.png','./aq-mark-192.png','./aq-mark-512.png','./aq-mark.svg','./aq-journal.css','./aq-polish.css','./aq-config.js','./aq-journal.js','./aq-supabase-2.89.0.js'];
const allow=new Set(ASSETS.map(x=>new URL(x,self.registration.scope).pathname));
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(c=>c.addAll(ASSETS)).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('aq-pwa-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',event=>{
  const request=event.request,url=new URL(request.url);
  if(request.method!=='GET'||url.origin!==self.location.origin||!allow.has(url.pathname))return;
  if(request.mode==='navigate'&&url.search)return; // Do not store or replay sign-in callbacks.
  if(url.search&&[...url.searchParams.keys()].some(key=>key!=='v'))return;
  event.respondWith(fetch(request).catch(async()=>{const c=await caches.open(CACHE);return (await c.match(url.origin+url.pathname))||Response.error();}));
});
