/* 変換ポケット service worker（PWA）
   - 静的アセット（同一オリジンのJS/CSS/画像/manifest）は stale-while-revalidate
   - ページ遷移は network-first（更新をすぐ反映し、オフライン時はキャッシュのトップを表示）
   - CDN（ffmpeg.wasm等）のクロスオリジン取得はキャッシュしない
     そのためオフラインで使えるのはページ表示と、エンジン不要の軽い処理が中心 */
const CACHE='cp-cache-v55';
const PRECACHE=[
  './',
  './index.html',
  './manifest.json',
  './assets/icon.png',
  './assets/icon-192.png',
  './assets/icon-maskable-512.png',
  './favicon.ico?v=3',
  './favicon-192.png?v=3',
  './assets/cp-ui.js?v=20261231p',
  './assets/target-picker.js?v=20261231b',
  './assets/cloud-convert.js?v=20261231h',
  './assets/svg-trace.js?v=20261231a',
  './cloud/',
  './profile/',
  './assets/i18n.js',
  './assets/engine.js',
  './assets/cloud-save.js',
  './assets/cloud-save-config.js',
  './assets/server-save.js?v=20261231j',
  './assets/server-save-config.js?v=20261231a',
  './assets/ext-convert.js',
  './assets/cloud-open.js?v=20261231c',
  './assets/url-open.js?v=20261231c',
  './tools/',
];

self.addEventListener('install',event=>{
  event.waitUntil(
    caches.open(CACHE)
      .then(cache=>cache.addAll(PRECACHE))
      .then(()=>self.skipWaiting())
      .catch(()=>self.skipWaiting())
  );
});

self.addEventListener('activate',event=>{
  event.waitUntil(
    caches.keys()
      .then(keys=>Promise.all(keys.filter(k=>k!==CACHE).map(k=>caches.delete(k))))
      .then(()=>self.clients.claim())
  );
});

self.addEventListener('fetch',event=>{
  const req=event.request;
  if(req.method!=='GET')return;
  const url=new URL(req.url);
  if(url.origin!==self.location.origin)return; // CDN等は素通し

  if(req.mode==='navigate'){
    event.respondWith(
      fetch(req)
        .then(res=>{
          const copy=res.clone();
          caches.open(CACHE).then(cache=>cache.put(req,copy)).catch(()=>{});
          return res;
        })
        .catch(()=>caches.match(req).then(hit=>hit||caches.match('./index.html')))
    );
    return;
  }

  event.respondWith(
    caches.match(req).then(hit=>{
      const network=fetch(req)
        .then(res=>{
          if(res&&res.ok){
            const copy=res.clone();
            caches.open(CACHE).then(cache=>cache.put(req,copy)).catch(()=>{});
          }
          return res;
        })
        .catch(()=>hit);
      return hit||network;
    })
  );
});
