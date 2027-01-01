/* 変換ポケット service worker（PWA）
   - 静的アセット（同一オリジンのJS/CSS/画像/manifest）は stale-while-revalidate
   - ページ遷移は network-first（更新をすぐ反映し、オフライン時はキャッシュのトップを表示）
   - CDNの変換エンジン（ffmpeg.wasm等）は初回だけ取得してキャッシュし、
     以降はキャッシュから読み込む（オフラインでも変換できる） */
const CACHE='cp-cache-v59';
const ENGINE_CACHE='cp-engine-v1'; // エンジン（CDN）専用。初回だけ取得し以降キャッシュ。バージョン更新でも消さない
const PRECACHE=[
  './',
  './index.html',
  './manifest.json',
  './assets/icon.png',
  './assets/icon-192.png',
  './assets/icon-maskable-512.png',
  './favicon.ico?v=3',
  './favicon-192.png?v=3',
  './assets/cp-ui.js?v=20270101a',
  './assets/target-picker.js?v=20270101a',
  './assets/cloud-convert.js?v=20270101c',
  './assets/svg-trace.js?v=20261231a',
  './cloud/',
  './profile/',
  './assets/i18n.js',
  './assets/engine.js',
  './assets/cloud-save.js',
  './assets/cloud-save-config.js',
  './assets/server-save.js?v=20270101a',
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
      .then(keys=>Promise.all(keys.filter(k=>k!==CACHE&&k!==ENGINE_CACHE).map(k=>caches.delete(k))))
      .then(()=>self.clients.claim())
  );
});

self.addEventListener('fetch',event=>{
  const req=event.request;
  if(req.method!=='GET')return;
  const url=new URL(req.url);
  if(url.origin!==self.location.origin){
    // 変換エンジン（ffmpeg.wasm等のCDNライブラリ・モデル）は初回だけ
    // ネットワークから読み込み、以降はキャッシュから返す（URLは
    // バージョン固定）。それ以外のクロスオリジンは素通し。
    if(url.hostname==='cdn.jsdelivr.net'||url.hostname==='storage.googleapis.com'){
      event.respondWith(
        caches.open(ENGINE_CACHE).then(cache=>
          cache.match(req).then(hit=>hit||fetch(req).then(res=>{
            if(res&&(res.ok||res.type==='opaque')){
              cache.put(req,res.clone()).catch(()=>{});
            }
            return res;
          }))
        )
      );
    }
    return;
  }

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
