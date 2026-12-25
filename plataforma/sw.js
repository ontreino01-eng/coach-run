// Root deployment: cache only the public app shell, never user data.
const ROOT=new URL(self.registration.scope).pathname==='/';
const PREFIX=ROOT?'base-do-corre-studio-shell-':'base-do-corre-studio-stage-';
const CACHE=PREFIX+'20261225-v5-medidas';
const STATIC=['./','./index.html','./professor.html','./aluno.html','./assets/theme.css','./assets/icon.svg','./assets/studio.css','./config.public.mjs','./src/hub.mjs','./src/access-core.mjs','./src/client.mjs','./src/assessment.mjs','./src/engine.mjs','./src/catalog.mjs','./src/evidence.mjs','./src/studio-app.mjs','./src/studio-client.mjs','./src/studio-core.mjs'];
const allowed=()=>new Set(STATIC.map(p=>new URL(p,self.registration.scope).href));
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(STATIC)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil((async()=>{const keys=await caches.keys();await Promise.all(keys.filter(k=>k!==CACHE&&(k.startsWith(PREFIX)||(ROOT&&(k==='base-do-corre-partner-20261020-v1'||k.startsWith('base-treino-shell-')||k.startsWith('base-do-corre-studio-stage-'))))).map(k=>caches.delete(k)));await self.clients.claim();})()));
self.addEventListener('fetch',e=>{
 const r=e.request,u=new URL(r.url),full=u.origin+u.pathname;
 if(r.method!=='GET'||u.origin!==self.location.origin||r.headers.has('authorization')||!allowed().has(full))return;
 e.respondWith((async()=>{const c=await caches.open(CACHE);try{const response=await fetch(r,{cache:'no-cache'});if(response.ok&&!u.search)await c.put(full,response.clone());return response;}catch(err){const fallback=await c.match(full);if(fallback)return fallback;throw err;}})());
});
