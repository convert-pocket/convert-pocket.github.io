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


  /* ===== 高品質化ポリッシュ（全ページ共通） ===== */
  var polish=document.createElement('style');
  polish.textContent=
    'html{scroll-behavior:smooth}body{overflow-x:clip;-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility}'+
    '::selection{background:rgba(37,99,235,.22)}'+
    'h1,h2,h3{text-wrap:balance}img{max-width:100%}'+
    /* フォーカスリング統一（キーボード操作時のみ） */
    ':focus{outline:none}:focus-visible{outline:3px solid rgba(37,99,235,.55);outline-offset:2px;border-radius:6px}'+
    'html[data-theme="dark"] :focus-visible{outline-color:rgba(147,197,253,.7)}'+
    /* ボタンの質感 */
    '.btn{box-shadow:0 4px 14px rgba(37,99,235,.28);transition:transform .15s,box-shadow .15s,background .15s}'+
    '.btn:hover:not(:disabled){transform:translateY(-1px);box-shadow:0 8px 20px rgba(37,99,235,.32)}'+
    '.btn:active:not(:disabled){transform:translateY(0);box-shadow:0 2px 8px rgba(37,99,235,.25)}'+
    '.btn.ghost{box-shadow:none}.btn.ghost:hover:not(:disabled){background:rgba(37,99,235,.07)}'+
    'button{transition:background .15s,border-color .15s,color .15s,transform .1s}button:active:not(:disabled){transform:scale(.98)}'+
    /* カードの影・ホバー統一 */
    '.cat,.step,.job,.pair,details,.qrBox,.framesBox{box-shadow:0 1px 3px rgba(15,23,42,.05),0 4px 14px rgba(15,23,42,.04)}'+
    'html[data-theme="dark"] .cat,html[data-theme="dark"] .step,html[data-theme="dark"] .job,html[data-theme="dark"] .pair,html[data-theme="dark"] details{box-shadow:0 2px 10px rgba(0,0,0,.35)}'+
    'a.catTool,.pair{transition:transform .15s,box-shadow .15s,border-color .15s}'+
    'details{transition:border-color .15s}details:hover{border-color:rgba(37,99,235,.45)}summary{padding:2px 0}summary::marker{color:var(--blue,#2563eb)}'+
    /* ドロップゾーン */
    '.drop,.framesDrop{transition:border-color .15s,background .15s,box-shadow .15s,transform .15s}'+
    '.drop:hover,.framesDrop:hover{border-color:var(--blue,#2563eb);box-shadow:0 10px 30px rgba(37,99,235,.12)}'+
    '.drop:focus-visible,.framesDrop:focus-visible{outline:3px solid rgba(37,99,235,.55);outline-offset:3px}'+
    /* 入力欄フォーカス統一 */
    'input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=color]):not([type=file]):focus,select:focus,textarea:focus{outline:none;border-color:var(--blue,#2563eb)!important;box-shadow:0 0 0 3px rgba(37,99,235,.18)}'+
    /* 状態表示（処理中/完了/エラー）をピル型に統一 */
    '.st{display:inline-flex;align-items:center;gap:6px;justify-content:flex-end}'+
    '.st.done{color:var(--ok,#16a34a)}.st.error{color:var(--err,#dc2626)}'+
    '.st.working{color:var(--blue,#2563eb)}'+
    '.st.working::before{content:"";width:13px;height:13px;flex:none;border-radius:50%;border:2px solid rgba(37,99,235,.25);border-top-color:var(--blue,#2563eb);animation:cpSpin .7s linear infinite}'+
    '@keyframes cpSpin{to{transform:rotate(360deg)}}'+
    '.bar i,.framesBar i{background:linear-gradient(90deg,var(--blue,#2563eb),#60a5fa)}'+
    '.toast{box-shadow:0 14px 36px rgba(15,23,42,.3);text-align:center}'+
    /* 人気変換カードの縦割れ防止 */
    '.pair{min-width:0}.pair .fmt{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}'+
    /* タップ領域 */
    '.iconbtn{min-width:38px;min-height:38px;display:inline-grid;place-items:center}'+
    '.nav nav a{padding:6px 2px}.footCol a{padding:2px 0}'+
    /* スキップリンク */
    '.cpSkip{position:absolute;left:-9999px;top:0;z-index:200;background:var(--blue,#2563eb);color:#fff;padding:10px 18px;border-radius:0 0 12px 0;font-weight:700}'+
    '.cpSkip:focus{left:0}'+
    /* スマホ: 入力欄16pxでiOS自動ズーム防止、余白微調整 */
    '@media(max-width:640px){input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=color]),select,textarea{font-size:16px!important}section{padding-top:40px}.hero{padding-top:40px}.pair{padding:11px 8px;font-size:13.5px;gap:5px}.pair .fmt{padding:3px 6px;font-size:12px}}'+
    /* 動きを減らす設定を尊重 */
    '@media(prefers-reduced-motion:reduce){html{scroll-behavior:auto}*,*::before,*::after{animation-duration:.01ms!important;transition-duration:.01ms!important}}';
  document.head.appendChild(polish);

  /* ヘッダードロップダウンはみ出し修正（2026-12-26）: cp-header-fixと同内容。再生成されないページ用 */
  var megaFix=document.createElement('style');
  megaFix.textContent='/* ドロップダウンはみ出し修正（2026-12-26）: ボタン基準だと左端の「変換する」が画面外に出るため、ヘッダー基準で中央配置し画面内に収める */'+
    '.navTabs .allTools{position:relative}'+
    '.navTabs .allTools::after{left:-420px;right:-160px;top:100%;height:30px;pointer-events:none}'+
    '.navTabs .allTools:hover::after,.navTabs .allTools.open::after{pointer-events:auto}'+
    '.navTabs .mega{position:fixed;left:50%;right:auto;top:67px;width:min(720px,calc(100vw - 24px));max-height:calc(100dvh - 84px);overflow-y:auto;grid-template-columns:repeat(3,minmax(0,1fr));transform:translate(-50%,8px)}'+
    '.navTabs .allTools:hover .mega,.navTabs .allTools:focus-within .mega,.navTabs .allTools.open .mega{transform:translate(-50%,0)}'+
    '.navTabs .mega a{overflow-wrap:anywhere}'+
    '@media(max-width:760px){.navTabs .allTools{position:static}.navTabs .allTools::after{display:none}.navTabs .mega{position:absolute;left:10px;right:10px;width:auto;top:calc(100% + 6px);max-height:calc(100dvh - 116px);grid-template-columns:repeat(2,minmax(0,1fr));transform:translateY(8px)}.navTabs .allTools:hover .mega,.navTabs .allTools:focus-within .mega,.navTabs .allTools.open .mega{transform:translateY(0)}}'+
    '';
  document.head.appendChild(megaFix);


  /* ===== アクセシビリティ・軽量化の補完 ===== */
  function polishDom(){
    // スキップリンク（本文へ）
    var main=document.querySelector('main')||document.querySelector('.wrap')||document.querySelector('section');
    if(main&&!document.querySelector('.cpSkip')){
      if(!main.id)main.id='cpMain';
      var skip=document.createElement('a');
      skip.className='cpSkip';skip.href='#'+main.id;skip.textContent='本文へスキップ';
      document.body.insertBefore(skip,document.body.firstChild);
    }
    // 画像: ヘッダー以外は遅延読み込み＋非同期デコード
    document.querySelectorAll('img').forEach(function(img){
      if(!img.closest('header')){if(!img.loading||img.loading==='auto')img.loading='lazy';}
      img.decoding='async';
    });
    // アイコンのみボタン/リンクにaria-label補完
    document.querySelectorAll('button,a').forEach(function(el){
      if(!el.textContent.trim()&&!el.getAttribute('aria-label')&&el.title)el.setAttribute('aria-label',el.title);
    });
    // 検索・入力欄にaria-label補完（placeholder流用）
    document.querySelectorAll('input,textarea,select').forEach(function(el){
      if(!el.getAttribute('aria-label')&&el.placeholder&&!el.closest('label')&&!(el.id&&document.querySelector('label[for="'+el.id+'"]')))el.setAttribute('aria-label',el.placeholder);
    });
    // ドロップゾーンをキーボード操作可能に
    document.querySelectorAll('.drop,.framesDrop').forEach(function(el){
      if(el.tagName==='BUTTON'||el.getAttribute('role'))return;
      el.setAttribute('role','button');el.tabIndex=0;
      if(!el.getAttribute('aria-label'))el.setAttribute('aria-label','ファイルを選択、またはここにドロップ');
      el.addEventListener('keydown',function(e){
        if(e.target!==el)return;if(e.key==='Enter'||e.key===' '){e.preventDefault();el.click();}
      });
    });
    // 状態表示をスクリーンリーダーへ通知
    document.querySelectorAll('.toast,.framesStatus').forEach(function(el){
      el.setAttribute('role','status');el.setAttribute('aria-live','polite');
    });
    // 外部リンクの安全属性
    document.querySelectorAll('a[target="_blank"]').forEach(function(a){
      if(!/noopener/.test(a.rel||''))a.rel=((a.rel||'')+' noopener').trim();
    });
  }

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

  function loadServerSave(){
    if(document.querySelector('script[src*="server-save.js"]'))return;
    var c=document.createElement('script');
    c.src=rootUrl+'assets/server-save-config.js';
    c.onload=function(){
      var s=document.createElement('script');
      s.src=rootUrl+'assets/server-save.js';
      document.body.appendChild(s);
    };
    document.body.appendChild(c);
  }

  function init(){
    loadServerSave();
    polishDom();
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
