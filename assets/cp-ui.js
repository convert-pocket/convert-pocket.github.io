/* 変換ポケット 共通UI
   - ダークモード切替（ヘッダートグル、localStorage 'cp-theme'、初期値は prefers-color-scheme。
     初期適用は各ページheadのインラインスクリプトで行い、ここではトグルだけ担当）
   - 「最近使った変換」（localStorage 'cp-recent'、最大5件。ツールページ訪問とトップでの変換完了で記録）
   - 変換完了のブラウザ通知（Notification API。許可確認は変換開始時のみ cpAskNotify() から）
   - PWA: service worker 登録（相対パス、GitHub Pages対応） */
(function(){
  'use strict';
  var script=document.currentScript;
  var rootUrl=script&&script.src?script.src.replace(/assets\/cp-ui\.js.*$/,''):'./';

  /* ===== スタイル（トグル・最近使った変換） ===== */
  var style=document.createElement('style');
  style.textContent=
    '.cpThemeBtn{display:inline-flex;align-items:center;justify-content:center;width:38px;height:38px;border:1px solid var(--line,#e2e8f0);background:var(--card,#fff);border-radius:999px;cursor:pointer;color:var(--ink,#0f172a);flex:none;padding:0}'+
    '.cpThemeBtn svg{width:19px;height:19px}'+
    '.cpThemeBtn:hover{border-color:var(--blue,#2563eb);color:var(--blue,#2563eb)}'+
    '.cpRecent{max-width:1100px;margin:auto;padding:44px 20px 0}'+
    '.cpRecent h2{font-size:25px;text-align:center}'+
    '.cpRecent .lead{text-align:center;color:var(--sub,#64748b);margin:8px auto 24px;max-width:620px}'+
    '.cpRecentGrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:12px}'+
    '.cpRecentGrid a{background:var(--card,#fff);border:1px solid var(--line,#e2e8f0);border-radius:14px;padding:15px 17px;font-weight:700;color:var(--ink,#0f172a);display:flex;align-items:center;gap:9px;transition:.15s;text-decoration:none}'+
    '.cpRecentGrid a:hover{border-color:var(--blue,#2563eb);box-shadow:0 6px 20px rgba(37,99,235,.12);transform:translateY(-2px)}'+
    '.cpRecentGrid a svg{width:16px;height:16px;color:var(--sub,#64748b);flex:none}'+
    '.cpInstallBtn{display:inline-flex;align-items:center;gap:6px;height:38px;padding:0 14px;border:1px solid var(--blue,#2563eb);background:var(--blue,#2563eb);color:#fff;border-radius:999px;cursor:pointer;font-weight:700;font-size:13px;flex:none;white-space:nowrap}'+
    '.cpInstallBtn svg{width:16px;height:16px}'+
    '.cpInstallBtn:hover{opacity:.9}'+'@media(max-width:640px){.cpInstallBtn{padding:0 9px;height:34px}.cpInstallBtn span{display:none}.cpThemeBtn{width:34px;height:34px}.nav{gap:5px!important;padding:10px 8px!important}.nav .logo{font-size:13.5px;gap:5px}.nav .logo svg{width:23px;height:23px}.nav .allTools>button{font-size:12.5px;padding:8px 2px}#langToggle{padding:4px 7px!important}}'+
    '.cpInstallHint{position:fixed;left:50%;transform:translateX(-50%);bottom:18px;z-index:9999;max-width:min(92vw,420px);background:var(--card,#fff);color:var(--ink,#0f172a);border:1px solid var(--line,#e2e8f0);border-radius:14px;box-shadow:0 12px 36px rgba(15,23,42,.22);padding:14px 16px;font-size:14px;line-height:1.6}'+
    '.cpInstallHint button{margin-top:8px;border:1px solid var(--line,#e2e8f0);background:var(--card,#fff);color:var(--ink,#0f172a);border-radius:999px;padding:5px 14px;cursor:pointer;font-weight:700}';
  document.head.appendChild(style);

  /* ===== ダークモード ===== */
  var SUN='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
  var MOON='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>';
  function currentTheme(){return document.documentElement.dataset.theme==='dark'?'dark':'light'}
  function syncToggle(){
    var b=document.getElementById('cpThemeToggle');
    if(!b)return;
    var dark=currentTheme()==='dark';
    b.innerHTML=dark?SUN:MOON;
    b.setAttribute('aria-label',dark?'ライトモードに切り替え':'ダークモードに切り替え');
    b.title=dark?'ライトモード':'ダークモード';
  }
  function initThemeToggle(){
    var nav=document.querySelector('.nav')||document.querySelector('header');
    if(!nav||document.getElementById('cpThemeToggle'))return;
    var btn=document.createElement('button');
    btn.id='cpThemeToggle';btn.type='button';btn.className='cpThemeBtn';
    btn.onclick=function(){
      var next=currentTheme()==='dark'?'light':'dark';
      document.documentElement.dataset.theme=next;
      try{localStorage.setItem('cp-theme',next)}catch(e){}
      syncToggle();
    };
    nav.appendChild(btn);
    syncToggle();
  }

  /* ===== 最近使った変換 ===== */
  var RECENT_KEY='cp-recent',RECENT_MAX=5;
  function loadRecent(){
    try{
      var v=JSON.parse(localStorage.getItem(RECENT_KEY)||'[]');
      return Array.isArray(v)?v.filter(function(x){return x&&x.slug&&x.title}):[];
    }catch(e){return[]}
  }
  function saveRecent(list){
    try{localStorage.setItem(RECENT_KEY,JSON.stringify(list.slice(0,RECENT_MAX)))}catch(e){}
  }
  window.cpRecordRecent=function(slug,title){
    if(!slug||!title)return;
    var list=loadRecent().filter(function(x){return x.slug!==slug});
    list.unshift({slug:slug,title:title,ts:Date.now()});
    saveRecent(list);
    renderRecent();
  };
  function currentSlug(){
    var parts=location.pathname.split('/').filter(Boolean);
    if(!parts.length)return '';
    var last=parts[parts.length-1];
    if(/\.html?$/i.test(last))return '';
    return last;
  }
  var ARROW='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 12h14M13 6l6 6-6 6"/></svg>';
  function esc(s){return String(s).replace(/[&<>"']/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
  function renderRecent(){
    var cur=currentSlug();
    var list=loadRecent().filter(function(x){return x.slug!==cur}).slice(0,RECENT_MAX);
    var box=document.getElementById('cpRecent');
    if(!list.length){if(box)box.remove();return;}
    if(!box){
      box=document.createElement('section');
      box.id='cpRecent';box.className='cpRecent';
      var popular=document.getElementById('popular');
      var footer=document.querySelector('footer');
      if(popular&&popular.parentNode)popular.parentNode.insertBefore(box,popular);
      else if(footer&&footer.parentNode)footer.parentNode.insertBefore(box,footer);
      else document.body.appendChild(box);
    }
    box.innerHTML='<h2>最近使った変換</h2><p class="lead">この端末で最近使った変換・ツールです。クリックすると専用ページへ移動します。</p>'+
      '<div class="cpRecentGrid">'+list.map(function(x){
        return '<a href="'+esc(rootUrl+x.slug+'/')+'">'+ARROW+esc(x.title)+'</a>';
      }).join('')+'</div>';
  }
  function recordCurrentPage(){
    var slug=currentSlug();
    if(!slug)return; // トップ・規約系ページは記録しない
    var h1=document.querySelector('.hero h1')||document.querySelector('h1');
    var title=h1?h1.textContent.trim():'';
    if(!title)title=document.title.split(' - ')[0].trim();
    if(title)window.cpRecordRecent(slug,title);
  }

  /* ===== 変換完了のブラウザ通知 ===== */
  var askedNotify=false,lastNotify=0;
  window.cpAskNotify=function(){
    // 許可確認は変換開始時にだけ行う（ページ表示時には聞かない）
    if(askedNotify)return;
    askedNotify=true;
    try{
      if('Notification' in window&&Notification.permission==='default'){
        Notification.requestPermission().catch(function(){});
      }
    }catch(e){}
  };
  window.cpNotifyDone=function(msg){
    try{
      if(!('Notification' in window)||Notification.permission!=='granted')return;
      var now=Date.now();
      if(now-lastNotify<2500)return; // 複数ファイル変換時の連投防止
      lastNotify=now;
      new Notification('変換ポケット',{body:msg||'変換が完了しました',icon:rootUrl+'assets/icon.png'});
    }catch(e){}
  };

  /* ===== PWA: インストール促進 ===== */
  var deferredInstall=null;
  function isStandalone(){
    try{
      return window.matchMedia('(display-mode: standalone)').matches||window.navigator.standalone===true;
    }catch(e){return false}
  }
  function isIOS(){
    return /iphone|ipad|ipod/i.test(navigator.userAgent)||
      (navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
  }
  var DOWNLOAD='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3v12M6 11l6 6 6-6M4 21h16"/></svg>';
  function showInstallBtn(){
    if(isStandalone()||document.getElementById('cpInstallBtn'))return;
    var nav=document.querySelector('.nav')||document.querySelector('header');
    if(!nav)return;
    var btn=document.createElement('button');
    btn.id='cpInstallBtn';btn.type='button';btn.className='cpInstallBtn';
    btn.innerHTML=DOWNLOAD+'<span>インストール</span>';btn.title='アプリとしてインストール';btn.setAttribute('aria-label','アプリとしてインストール');
    btn.onclick=function(){
      if(deferredInstall){
        deferredInstall.prompt();
        deferredInstall.userChoice.then(function(choice){
          if(choice&&choice.outcome==='accepted'){btn.remove();}
          deferredInstall=null;
        }).catch(function(){deferredInstall=null;});
      }else if(isIOS()){
        showIOSHint();
      }
    };
    nav.appendChild(btn);
  }
  function showIOSHint(){
    if(document.getElementById('cpInstallHint'))return;
    var box=document.createElement('div');
    box.id='cpInstallHint';box.className='cpInstallHint';
    box.innerHTML='iPhone / iPad では、Safari の共有ボタンから「ホーム画面に追加」を選ぶと、アプリとしてインストールできます。<br>';
    var close=document.createElement('button');
    close.type='button';close.textContent='閉じる';
    close.onclick=function(){box.remove();};
    box.appendChild(close);
    document.body.appendChild(box);
  }
  window.addEventListener('beforeinstallprompt',function(e){
    e.preventDefault();
    deferredInstall=e;
    if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',showInstallBtn);
    else showInstallBtn();
  });
  window.addEventListener('appinstalled',function(){
    deferredInstall=null;
    var b=document.getElementById('cpInstallBtn');
    if(b)b.remove();
  });

  /* ===== PWA: service worker 登録 ===== */
  function registerSW(){
    try{
      if(!('serviceWorker' in navigator))return;
      if(location.protocol!=='https:'&&location.hostname!=='localhost'&&location.hostname!=='127.0.0.1')return;
      navigator.serviceWorker.register(rootUrl+'sw.js',{scope:rootUrl}).catch(function(){});
    }catch(e){}
  }

  function init(){
    initThemeToggle();
    recordCurrentPage();
    renderRecent();
    registerSW();
    // iOS Safari は beforeinstallprompt が無いので、手順ヒント付きボタンを出す
    if(isIOS()&&!isStandalone())showInstallBtn();
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);
  else init();
})();
