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
    '.cpCloudLink{display:inline-flex;align-items:center;gap:5px;font-size:14px;font-weight:700;color:var(--ink,#0f172a);text-decoration:none;padding:8px 4px;white-space:nowrap;flex:none}'+
    '.cpCloudLink:hover{color:var(--blue,#2563eb)}'+
    '.cpCloudLink svg{width:17px;height:17px;color:var(--blue,#2563eb)}'+
    '@media(max-width:760px){.cpCloudLink{font-size:13px;padding:8px 2px}}'+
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
    '.navTabs .mega{position:fixed;left:var(--cpMegaLeft,50%);right:auto;top:var(--cpMegaTop,67px);width:min(720px,calc(100vw - 24px));max-height:calc(100dvh - var(--cpMegaTop,67px) - 16px);overflow-y:auto;align-content:start;padding:20px 22px;grid-template-columns:repeat(3,minmax(0,1fr));transform:translateY(8px)}'+
    '.navTabs .allTools:hover .mega,.navTabs .allTools:focus-within .mega,.navTabs .allTools.open .mega{transform:translateY(0)}'+
    '.navTabs .mega a{overflow-wrap:anywhere;padding:5px 8px}'+
    '.navTabs .mega h4{margin-bottom:6px}'+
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
  /* 変換・ツールの個別ページだけを記録する許可リスト（tools/pages.json の guide 以外＋dev-tools）。
     プライバシーポリシー・利用規約（/privacy・/terms の拡張子なしURL）やガイド・一覧・お問い合わせ等を
     記録すると、リンク先が slug+'/' になって404になるため、ここに無いものは記録も表示もしない。
     新しいツールを追加したら tools/pages.json と合わせてここにも slug を追加すること。 */
  var RECENT_SLUGS={};
  ('audio-8d audio-bpm audio-channel audio-eq audio-fade audio-info audio-loop audio-merge audio-metronome audio-normalize audio-pitch audio-reverb audio-reverse audio-silence audio-silence-split audio-spectrogram audio-speed-pitch audio-split audio-to-video audio-tone-generator audio-trimmer audio-waveform avi-to-mp4 background-removal barcode-batch barcode-maker calendar-maker chart-maker color-palette csv-column csv-filter csv-merge csv-sort csv-transpose dev-tools dice-roller exif-remover face-mosaic favicon-maker file-hash flac-to-mp3 gif-compressor gif-speed gif-to-mp4 heic-to-jpg html-to-pdf id-photo image-adjust image-annotate image-ascii image-blur image-blur-face image-border image-collage image-color-picker image-compare image-compressor image-crop image-crop-batch image-duotone image-exif-viewer image-filter image-flip image-flip-batch image-format-batch image-glitch image-grayscale-batch image-grayscale-part image-join image-mosaic image-oil image-padding-batch image-pixel image-rename-zip image-resize image-resize-batch image-rotate-batch image-rotate-free image-round image-round-batch image-sepia-batch image-sharpen image-sns-size image-split image-text image-to-pdf image-tone image-upscale image-vignette image-watermark image-watermark-batch images-to-gif invoice-maker jpg-to-png jpg-to-svg jpg-to-webp lottery m4a-to-mp3 markdown-editor markdown-table mov-to-mp3 mov-to-mp4 mp3-to-m4a mp3-to-wav mp4-to-gif mp4-to-mp3 mp4-to-webm name-card noise-removal ocr password-strength pdf-attach pdf-blank pdf-booklet pdf-compare pdf-compress pdf-crop pdf-extract pdf-images pdf-merge pdf-metadata pdf-pagenum pdf-pages pdf-pages-zip pdf-redact pdf-rotate pdf-sign pdf-split pdf-to-jpg pdf-to-png pdf-to-text pdf-watermark png-to-jpg png-to-webp qr-batch qr-code qr-reader resume-maker subtitle-merge subtitle-shift subtitle-to-text svg-to-jpg svg-to-png text-to-speech text-tools thumbnail-maker timer-tools transcribe video-aspect-blur video-audio-subtitle video-boomerang video-compressor video-contact-sheet video-crop video-fade video-gif-quality video-info video-loop video-reverse video-rotate video-rotate-meta video-snapshot video-speed video-subtitle video-thumbnails video-to-frames video-trimmer video-volume wav-to-mp3 webm-to-mp4 webp-to-jpg webp-to-png wordcloud zip-creator zip-info').split(' ').forEach(function(s){RECENT_SLUGS[s]=1;});
  function normalizeRecentSlug(slug){
    slug=String(slug||'').trim().replace(/^\/+|\/+$/g,'').replace(/\.html?$/i,'');
    return RECENT_SLUGS[slug]?slug:'';
  }
  function loadRecent(){
    try{
      var v=JSON.parse(localStorage.getItem(RECENT_KEY)||'[]');
      if(!Array.isArray(v))return[];
      var seen={},clean=[];
      v.forEach(function(x){
        if(!x||!x.title)return;
        var slug=normalizeRecentSlug(x.slug); // 既存の悪い記録（privacy/terms/guide等）はここで除外
        if(!slug||seen[slug])return;
        seen[slug]=1;
        clean.push({slug:slug,title:String(x.title),ts:x.ts||0});
      });
      clean=clean.slice(0,RECENT_MAX);
      if(clean.length!==v.length||clean.some(function(x,i){return !v[i]||x.slug!==v[i].slug;})){
        try{localStorage.setItem(RECENT_KEY,JSON.stringify(clean));}catch(e){}
      }
      return clean;
    }catch(e){return[]}
  }
  function saveRecent(list){
    try{localStorage.setItem(RECENT_KEY,JSON.stringify(list.slice(0,RECENT_MAX)))}catch(e){}
  }
  window.cpRecordRecent=function(slug,title){
    slug=normalizeRecentSlug(slug);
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
    // ガイド記事（/guide/xxx/）など2階層目も含め、許可リストにあるツールだけ返す
    return normalizeRecentSlug(last);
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
    if(!slug)return; // トップ・規約系・ガイド・一覧ページは記録しない
    var h1=document.querySelector('.hero h1')||document.querySelector('h1');
    var title=h1?h1.textContent.trim():'';
    if(!title)title=document.title.split(' - ')[0].trim();
    if(title)window.cpRecordRecent(slug,title);
  }

  /* ===== 処理完了のブラウザ通知 ===== */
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
      new Notification('変換ポケット',{body:msg||'処理が完了しました',icon:rootUrl+'assets/icon.png'});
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
    c.src=rootUrl+'assets/server-save-config.js?v=20261231a';
    c.onload=function(){
      var s=document.createElement('script');
      s.src=rootUrl+'assets/server-save.js?v=20270101a';
      document.body.appendChild(s);
    };
    c.onerror=c.onload;
    document.body.appendChild(c);
  }


  /* ===== ダウンロードアイコン統一（変換結果ボタン） =====
     生成済み個別ページに埋め込まれた旧ダウンロードSVGを、
     変換が終わった後のファイル用アイコン（書類＋下向き矢印）に差し替える */
  var CP_DL_SVG='<svg viewBox="0 0 512 512" width="18" height="18" aria-hidden="true"><path d="M389.777,250.615c-67.319,0-121.881,54.566-121.881,121.885s54.562,121.881,121.881,121.881 S511.658,439.819,511.658,372.5S457.096,250.615,389.777,250.615z M430.531,365.315l18.292-16.723v35.889l-59.046,54.477 l-59.13-54.477l0.085-36.031l26.8,24.754l18.296,17.054v-0.146l0.158,0.142v-84.211h27.496v50.154l-0.108,33.946l0.108-0.1v0.211 L430.531,365.315z" fill="currentColor"/><path d="M261.934,466.311H54.85c-4.804,0-8.823-3.938-8.823-8.819V54.427c0-4.804,4.019-8.742,8.823-8.742h228.669 c4.881,0,8.819,3.938,8.819,8.742v51.2c0,9.219,7.485,16.7,16.7,16.7h51.2c4.804,0,8.742,3.938,8.742,8.822v73.642l-0.023,10.327 c0.008,0,0.015,0,0.023-0.004v0.162c6.777-0.946,13.785-1.419,20.796-1.419c7.97,0,15.719,0.612,23.338,1.781 c0.458,0.081,0.938,0.104,1.397,0.189v-0.019c0.05,0.007,0.103,0.011,0.158,0.019v-99.485c0-4.493-1.735-8.666-4.885-11.815 L310.142,4.881C306.993,1.73,302.815,0,298.327,0H17.042c-9.215,0-16.7,7.481-16.7,16.619V495.3c0,9.215,7.485,16.7,16.7 h297.354C293.681,500.815,275.8,485.138,261.934,466.311z" fill="currentColor"/><path d="M121.138,183.796h108.115c7.693,0,13.946-6.254,13.946-13.938c0-7.692-6.254-13.946-13.946-13.946H121.138 c-7.692,0-13.946,6.254-13.946,13.946C107.193,177.542,113.446,183.796,121.138,183.796z" fill="currentColor"/><path d="M293.915,242.058H121.173c-7.719,0-13.942,6.223-13.942,13.942c0,7.638,6.222,13.942,13.942h147.693 c5.988-7.093,12.604-13.627,19.692-19.534c1.496-1.262,2.996-2.442,4.57-3.623c1.454-1.123,2.977-2.208,4.492-3.238 c0.27-0.15,0.531-0.346,0.8-0.477c-0.03-0.016-0.077-0.008-0.107-0.023c0.058-0.038,0.115-0.085,0.173-0.123 C297.066,242.292,295.493,242.058,293.915,242.058z" fill="currentColor"/><path d="M121.173,323.977c-7.719,0-13.942,6.223-13.942,13.942c0,7.638,6.222,13.942,13.942,13.942h111.304 c1.096-8.381,2.97-16.477,5.335-24.377c0.35-1.104,0.584-2.262,0.965-3.35h-0.042c0.016-0.05,0.023-0.107,0.042-0.158H121.173z" fill="currentColor"/></svg>';
  function cpDlIconSwap(scope){
    var svgs=(scope&&scope.querySelectorAll)?scope.querySelectorAll('svg'):[];
    for(var i=0;i<svgs.length;i++){
      var h=svgs[i].innerHTML;
      if(h.indexOf('M7 10l5 5 5-5')>=0||h.indexOf('M6 11l6 6 6-6')>=0){
        var t=document.createElement('template');t.innerHTML=CP_DL_SVG;
        if(t.content.firstChild)svgs[i].replaceWith(t.content.firstChild);
      }
    }
  }
  function initDlIconSwap(){
    cpDlIconSwap(document);
    if(window.MutationObserver){
      new MutationObserver(function(muts){
        for(var i=0;i<muts.length;i++)for(var j=0;j<muts[i].addedNodes.length;j++){
          var n=muts[i].addedNodes[j];
          if(n.nodeType===1){if(n.tagName==='svg'||n.tagName==='SVG')cpDlIconSwap(n.parentNode||document);else cpDlIconSwap(n);}
        }
      }).observe(document.body,{childList:true,subtree:true});
    }
  }

  /* ===== まとめてダウンロード（ZIP以外: 1つずつ全部） =====
     ZIPボタン（#zipAll / [data-zip-job]）の横に「1つずつ全部ダウンロード」を足し、
     個別ダウンロードボタンを少し間隔をあけて順に押す。
     Chromeでは複数ダウンロードの許可確認が出るので、許可すれば全部そのまま保存される。 */
  function cpCollectIndividual(jobId){
    var out=[],seen=[];
    function add(el){
      if(!el||seen.indexOf(el)>=0)return;
      if(el.disabled)return;
      if(el.classList&&el.classList.contains('cpDlEach'))return;
      seen.push(el);out.push(el);
    }
    if(jobId){
      document.querySelectorAll('[data-dl]').forEach(function(el){
        if(String(el.getAttribute('data-dl')).split(':')[0]===String(jobId))add(el);
      });
      return out;
    }
    document.querySelectorAll('[data-dl]').forEach(add);
    document.querySelectorAll('button,a[download]').forEach(function(el){
      if(el.id==='zipAll'||el.hasAttribute('data-zip-job'))return;
      var t=(el.textContent||'').replace(/\s+/g,' ').trim();
      if(/ZIP|まとめて|すべて|1つずつ/.test(t))return;
      if(t==='ダウンロード'||/ダウンロード$/.test(t))add(el);
    });
    return out;
  }
  function cpDownloadEach(btn,jobId){
    var items=cpCollectIndividual(jobId);
    if(!items.length)return;
    var orig=btn.innerHTML;
    btn.disabled=true;
    var i=0;
    function step(){
      if(i>=items.length){
        btn.innerHTML=orig;btn.disabled=false;
        return;
      }
      btn.textContent='ダウンロード中 '+(i+1)+' / '+items.length+'件';
      try{items[i].click();}catch(e){}
      i++;
      setTimeout(step,400);
    }
    step();
  }
  function cpAddEachButton(zipBtn,jobId){
    if(!zipBtn||!zipBtn.parentNode)return;
    var next=zipBtn.nextElementSibling;
    if(next&&next.classList&&next.classList.contains('cpDlEach')){
      next.disabled=!!zipBtn.disabled;
      return;
    }
    var b=document.createElement('button');
    b.type='button';
    b.className=(zipBtn.className||'btn ghost')+' cpDlEach';
    if(zipBtn.getAttribute('style'))b.setAttribute('style',zipBtn.getAttribute('style'));
    b.innerHTML=CP_DL_SVG+'1つずつ全部ダウンロード';
    b.title='ZIPにせず、ファイルを1つずつ全部ダウンロードします。Chromeで複数ダウンロードの許可が出たら「許可」を選んでください';
    b.disabled=!!zipBtn.disabled;
    b.onclick=function(){cpDownloadEach(b,jobId);};
    zipBtn.parentNode.insertBefore(b,zipBtn.nextSibling);
    if(window.MutationObserver){
      new MutationObserver(function(){if(!b.disabled||zipBtn.disabled)b.disabled=!!zipBtn.disabled;})
        .observe(zipBtn,{attributes:true,attributeFilter:['disabled']});
    }
  }
  function cpScanEachButtons(){
    var z=document.getElementById('zipAll');
    if(z)cpAddEachButton(z,null);
    document.querySelectorAll('[data-zip-job]').forEach(function(el){
      cpAddEachButton(el,el.getAttribute('data-zip-job'));
    });
  }
  function initDlEach(){
    cpScanEachButtons();
    if(window.MutationObserver){
      var queued=false;
      new MutationObserver(function(){
        if(queued)return;queued=true;
        setTimeout(function(){queued=false;cpScanEachButtons();},120);
      }).observe(document.body,{childList:true,subtree:true});
    }
  }


  /* ===== 詳細設定（歯車）: 個別ページの「変換する」の横 =====
     設定は localStorage 'cp-adv-settings' に保存し、engine.js の convertFile が読む */
  function initAdvGear(){
    var go=document.getElementById('go');
    if(!go||document.querySelector('.cpGearBtn'))return;
    var slug=(location.pathname.replace(/\/+$/,'').split('/').pop()||'');
    var m=slug.match(/-to-(jpg|jpeg|png|webp|bmp|mp3|m4a|ogg|aac|opus|mp4|webm|mov|gif)$/);
    if(!m)return;
    var out=m[1]==='jpeg'?'jpg':m[1];
    var kind=['jpg','png','webp','bmp'].includes(out)?'image'
      :['mp3','m4a','ogg','aac','opus'].includes(out)?'audio'
      :out==='gif'?'gif':'video';
    var DEF={imgQuality:92,maxWidth:0,bgColor:'#ffffff',stripMeta:true,maxHeight:0,crf:23,bitrate:192,advGifFps:12,advGifWidth:640};
    var adv={};try{adv=JSON.parse(localStorage.getItem('cp-adv-settings')||'{}')}catch(e){}
    for(var k in DEF)if(adv[k]===undefined)adv[k]=DEF[k];
    function save(){try{localStorage.setItem('cp-adv-settings',JSON.stringify(adv))}catch(e){}}
    var st=document.createElement('style');
    st.textContent='.cpGearBtn{display:inline-grid;place-items:center;width:42px;height:42px;vertical-align:middle;margin-left:8px;border:1.5px solid #bfdbfe;background:#f8fbff;border-radius:12px;cursor:pointer;color:var(--sub,#64748b);padding:0}'
      +'.cpGearBtn svg{width:20px;height:20px;display:block}.cpGearBtn:hover{color:var(--blue,#2563eb);border-color:var(--blue,#2563eb)}'
      +'.cpGearBtn[aria-expanded="true"]{color:#fff;background:var(--blue,#2563eb);border-color:var(--blue,#2563eb)}'
      +'.cpAdvPanel{display:flex;align-items:center;gap:9px;flex-wrap:wrap;background:#f8fbff;border:1.5px solid #bfdbfe;border-radius:12px;padding:11px 14px;margin-top:12px;text-align:left}'
      +'.cpAdvPanel label{font-size:12.5px;font-weight:700;color:var(--sub,#64748b)}'
      +'.cpAdvPanel select{padding:8px 10px;border:1.5px solid #bfdbfe;border-radius:10px;font-size:14px;font-weight:700;font-family:inherit;background:#fff}'
      +'.cpAdvPanel input[type=range]{width:120px}.cpAdvPanel input[type=color]{width:48px;height:36px;padding:2px;border:1.5px solid #bfdbfe;border-radius:10px;background:#fff}'
      +'.cpAdvPanel .cpAdvNote{font-size:12px;color:var(--sub,#64748b)}'
      +'.cpAdvPanel .cpAdvBtn{border:1.5px solid var(--blue,#2563eb);background:#fff;color:var(--blue,#2563eb);border-radius:10px;padding:8px 13px;font-weight:700;cursor:pointer;font-family:inherit;font-size:13px}'
      +'html[data-theme="dark"] .cpGearBtn,html[data-theme="dark"] .cpAdvPanel,html[data-theme="dark"] .cpAdvPanel select{background:#1e293b}';
    document.head.appendChild(st);
    var btn=document.createElement('button');
    btn.type='button';btn.className='cpGearBtn';btn.title='詳細設定（品質・サイズなど）';
    btn.setAttribute('aria-label','詳細設定');btn.setAttribute('aria-expanded','false');
    btn.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>';
    go.parentNode.insertBefore(btn,go.nextSibling);
    var panel=document.createElement('div');
    panel.className='cpAdvPanel';panel.setAttribute('role','group');panel.setAttribute('aria-label','詳細設定');
    panel.style.display='none';
    function sel(field,opts){
      return '<select data-cpadv="'+field+'">'+opts.map(function(o){
        return '<option value="'+o[0]+'"'+(String(adv[field])===String(o[0])?' selected':'')+'>'+o[1]+'</option>';
      }).join('')+'</select>';
    }
    function build(){
      var h='';
      if(kind==='image'){
        h+='<label>品質</label><input type="range" min="10" max="100" step="1" value="'+adv.imgQuality+'" data-cpadv="imgQuality" aria-label="品質"><span data-cpadvval>'+adv.imgQuality+'</span>';
        h+='<label>サイズ変更（最大幅）</label>'+sel('maxWidth',[[0,'元のサイズ'],[1920,'1920px'],[1280,'1280px'],[800,'800px'],[480,'480px']]);
        h+='<label>背景色（透過部分）</label><input type="color" value="'+adv.bgColor+'" data-cpadv="bgColor" aria-label="背景色">';
        h+='<span class="cpAdvNote">メタデータ（EXIF・位置情報）は再変換で自動削除されます</span>';
      }else if(kind==='video'){
        h+='<label>画質</label>'+sel('crf',[[18,'高画質'],[23,'標準'],[28,'軽量'],[35,'最軽量']]);
        h+='<label>サイズ変更（最大の高さ）</label>'+sel('maxHeight',[[0,'元のサイズ'],[1080,'1080p'],[720,'720p'],[480,'480p']]);
        h+='<label>メタデータ削除</label><input type="checkbox" data-cpadv="stripMeta"'+(adv.stripMeta?' checked':'')+' aria-label="メタデータ削除">';
      }else if(kind==='audio'){
        if(!document.getElementById('bitrate'))h+='<label>ビットレート</label>'+sel('bitrate',[[128,'128kbps（軽量）'],[192,'192kbps（標準）'],[320,'320kbps（高音質）']]);
        h+='<label>メタデータ削除</label><input type="checkbox" data-cpadv="stripMeta"'+(adv.stripMeta?' checked':'')+' aria-label="メタデータ削除">';
      }else{
        h+='<label>fps</label>'+sel('advGifFps',[[8,'8fps'],[12,'12fps'],[15,'15fps'],[24,'24fps']]);
        h+='<label>幅</label>'+sel('advGifWidth',[[320,'320px'],[480,'480px'],[640,'640px'],[800,'800px']]);
        h+='<label>メタデータ削除</label><input type="checkbox" data-cpadv="stripMeta"'+(adv.stripMeta?' checked':'')+' aria-label="メタデータ削除">';
      }
      h+='<button type="button" class="cpAdvBtn" data-cpadvreset>設定をリセット</button>';
      panel.innerHTML=h;
      panel.querySelectorAll('[data-cpadv]').forEach(function(inp){
        var field=inp.getAttribute('data-cpadv');
        var apply=function(){
          adv[field]=inp.type==='checkbox'?inp.checked:(inp.type==='color'?inp.value:(parseInt(inp.value,10)||0));
          if(field==='imgQuality'){var v=panel.querySelector('[data-cpadvval]');if(v)v.textContent=inp.value;}
          save();
        };
        inp.addEventListener('input',apply);inp.addEventListener('change',apply);
      });
      var rb=panel.querySelector('[data-cpadvreset]');
      if(rb)rb.onclick=function(){for(var k in DEF)adv[k]=DEF[k];save();build();};
    }
    build();
    var ctl=go.closest('.ctl')||go.parentNode;
    ctl.parentNode.insertBefore(panel,ctl.nextSibling);
    btn.onclick=function(){
      var open=panel.style.display==='none';
      panel.style.display=open?'flex':'none';
      btn.setAttribute('aria-expanded',open?'true':'false');
    };
  }



  /* ===== ヘッダードロップダウン整理: 重複除去・表記統一・列の空白埋め・位置 ===== */
  function initDropdownFix(){
    var labels={'PDF→テキスト':'PDF → テキスト','OCR（文字起こし）':'OCR（画像の文字起こし）','画像圧縮（可逆/不可逆）':'画像圧縮（可逆・不可逆）'};
    /* 列ごとの件数をそろえる追加リンク（メニュー名→列番号→[slug,表示名]） */
    var fill={
      '変換する':{1:[['jpg-to-webp/','JPG → WebP']],2:[['video-compressor/','動画圧縮'],['image-compressor/','画像圧縮'],['cloud/','クラウド変換']]},
      '圧縮':{0:[['audio-speed-pitch/','音声の速度変更']],1:[['gif-speed/','GIF速度変更'],['thumbnail-maker/','サムネイル作成']],2:[['zip-info/','ZIP情報'],['file-hash/','ハッシュ計算'],['cloud/','クラウド変換']]},
      'ツール':{0:[['barcode-batch/','バーコード一括作成']],1:[['name-card/','名刺メーカー'],['calendar-maker/','カレンダー作成']],2:[['dice-roller/','サイコロ'],['audio-tone-generator/','音程ジェネレーター']]}
    };
    document.querySelectorAll('.navTabs .allTools').forEach(function(box){
      var btn=box.querySelector('button'),mega=box.querySelector('.mega');
      if(!btn||!mega)return;
      var name=btn.textContent.trim();
      /* 表記統一＋同一メニュー内の重複リンク除去（先に出た方を残す） */
      var seen={};
      mega.querySelectorAll('a').forEach(function(a){
        var t=a.textContent.trim();
        if(labels[t])a.textContent=labels[t];
        var key=a.getAttribute('href');
        if(seen[key])a.remove();else seen[key]=1;
      });
      /* 空白の多い列に実在ツールを足して件数をそろえる */
      var cols=[].filter.call(mega.children,function(c){return !c.classList.contains('megaFoot')});
      var add=(fill[name]||{});
      Object.keys(add).forEach(function(i){
        var col=cols[+i];if(!col)return;
        add[i].forEach(function(it){
          if(mega.querySelector('a[href$="'+it[0]+'"]'))return;
          var a=document.createElement('a');a.href=rootUrl+it[0];a.textContent=it[1];col.appendChild(a);
        });
      });
      /* 位置: ボタンの真下寄せ（画面外に出ない範囲）＋ヘッダー下端に合わせる */
      function place(){
        if(innerWidth<=760){mega.style.removeProperty('--cpMegaLeft');mega.style.removeProperty('--cpMegaTop');return;}
        var header=document.querySelector('header');
        var top=(header?header.getBoundingClientRect().bottom:59)+8;
        var w=Math.min(720,innerWidth-24);
        var left=Math.max(12,Math.min(btn.getBoundingClientRect().left-16,innerWidth-w-12));
        mega.style.setProperty('--cpMegaTop',top+'px');
        mega.style.setProperty('--cpMegaLeft',left+'px');
      }
      box.addEventListener('mouseenter',place);
      box.addEventListener('focusin',place);
      btn.addEventListener('click',place);
      addEventListener('resize',place);
      place();
    });
  }


  /* ===== ヘッダータブ（変換する／圧縮／ツール）を全ページに =====
     トップ・生成ページにはHTMLで入っているが、クラウド変換・プロフィール・
     お問い合わせ・ガイド・規約等の簡易ヘッダーページには無く、さらに
     server-save.jsの幅1400px以下でnavを隠すCSSで簡易ナビごと消えていた。
     タブが無いページにはトップと同じタブをここで出す。 */
  function initHeaderTabs(){
    if(document.querySelector('.navTabs'))return;
    var header=document.querySelector('header');if(!header)return;
    var bar=header.querySelector('.nav');
    if(!bar){bar=document.createElement('div');bar.className='nav';
      while(header.firstChild)bar.appendChild(header.firstChild);
      header.appendChild(bar);}
    var st=document.createElement('style');
    st.textContent=
      '.nav{max-width:1100px;margin:auto;display:flex;align-items:center;gap:24px;padding:12px 20px;flex-wrap:wrap}'+
      '.navTabs{display:flex;gap:14px;flex:none;align-items:center}'+
      '.navTabs .allTools{position:relative;flex:none}'+
      '.navTabs .allTools>button{display:inline-flex;align-items:center;gap:5px;background:none;border:0;cursor:pointer;font-family:inherit;font-size:14px;font-weight:700;color:var(--ink,#0f172a);padding:8px 4px}'+
      '.navTabs .allTools>button svg{width:15px;height:15px;color:var(--sub,#64748b);transition:.2s}'+
      '.navTabs .allTools:hover>button,.navTabs .allTools.open>button{color:var(--blue,#2563eb)}'+
      '.navTabs .allTools:hover>button svg,.navTabs .allTools.open>button svg{transform:rotate(180deg);color:var(--blue,#2563eb)}'+
      '.navTabs .mega{position:absolute;top:calc(100% + 12px);left:50%;transform:translate(-50%,8px);width:min(720px,94vw);background:var(--card,#fff);border:1px solid var(--line,#e2e8f0);border-radius:18px;box-shadow:0 24px 60px rgba(15,23,42,.16);padding:24px 26px;display:grid;grid-template-columns:repeat(3,1fr);gap:8px 22px;opacity:0;visibility:hidden;pointer-events:none;transition:.18s;z-index:60;text-align:left;max-height:calc(100vh - 96px);overflow-y:auto}'+
      '.navTabs .allTools:hover .mega,.navTabs .allTools:focus-within .mega,.navTabs .allTools.open .mega{opacity:1;visibility:visible;pointer-events:auto;transform:translate(-50%,0)}'+
      '.navTabs .allTools.suppressed .mega{opacity:0!important;visibility:hidden!important;pointer-events:none!important}'+
      '.navTabs .mega h4{font-size:12px;font-weight:800;color:var(--sub,#64748b);letter-spacing:.08em;margin:2px 0 8px;padding:0 8px}'+
      '.navTabs .mega a{display:block;padding:6px 8px;border-radius:8px;color:var(--ink,#0f172a);font-size:13.5px;font-weight:600;line-height:1.45;text-decoration:none}'+
      '.navTabs .mega a:hover{background:#eff6ff;color:var(--blue2,#1d4ed8)}'+
      'html[data-theme="dark"] .navTabs .mega a:hover{background:#16263f}'+
      '.navTabs .megaFoot{grid-column:1/-1;border-top:1px solid var(--line,#e2e8f0);padding-top:10px;margin-top:4px;display:flex;gap:8px;flex-wrap:wrap}'+
      '.navTabs .megaFoot a{color:var(--blue2,#1d4ed8);font-weight:800}'+
      '@media(max-width:760px){.nav{gap:8px;padding:10px 12px}.navTabs{order:5;width:100%;gap:4px}.navTabs .allTools{position:static}.navTabs .allTools>button{font-size:13px;padding:8px 2px}.navTabs .mega{position:absolute;left:10px;right:10px;width:auto;top:calc(100% + 6px);transform:translateY(8px);grid-template-columns:repeat(2,1fr)}.navTabs .allTools:hover .mega,.navTabs .allTools:focus-within .mega,.navTabs .allTools.open .mega{transform:translateY(0)}}';
    document.head.appendChild(st);
    var MENUS=[["変換する", [["動画・音声", [["mp4-to-mp3/", "MP4 → MP3"], ["mov-to-mp4/", "MOV → MP4"], ["webm-to-mp4/", "WebM → MP4"], ["mp4-to-webm/", "MP4 → WebM"], ["mp4-to-gif/", "MP4 → GIF"], ["gif-to-mp4/", "GIF → MP4"], ["wav-to-mp3/", "WAV → MP3"], ["m4a-to-mp3/", "M4A → MP3"], ["mp3-to-wav/", "MP3 → WAV"], ["noise-removal/", "音声ノイズ除去"]]], ["画像", [["heic-to-jpg/", "HEIC → JPG"], ["png-to-jpg/", "PNG → JPG"], ["jpg-to-png/", "JPG → PNG"], ["webp-to-png/", "WebP → PNG"], ["webp-to-jpg/", "WebP → JPG"], ["svg-to-png/", "SVG → PNG"], ["image-to-pdf/", "画像 → PDF"], ["background-removal/", "背景透過"], ["ocr/", "OCR（画像の文字起こし）"]]], ["PDF・文書・その他", [["pdf-to-jpg/", "PDF → JPG"], ["pdf-to-png/", "PDF → PNG"], ["pdf-to-text/", "PDF → テキスト"], ["pdf-merge/", "PDF結合"], ["pdf-split/", "PDF分割"], ["zip-creator/", "ZIP作成"], ["formats/", "対応形式一覧"], ["tools/", "すべてのツール一覧"]]]], [["tools/", "すべてのツール一覧"]]], ["圧縮", [["動画・音声", [["video-compressor/", "動画圧縮"], ["gif-compressor/", "GIF圧縮"], ["audio-trimmer/", "音声トリミング"], ["audio-silence/", "無音カット"]]], ["画像・PDF", [["image-compressor/", "画像圧縮（可逆・不可逆）"], ["pdf-compress/", "PDF圧縮"], ["image-resize/", "画像リサイズ"]]], ["アーカイブ", [["zip-creator/", "ZIP作成"], ["formats/", "対応形式一覧"], ["tools/", "すべてのツール一覧"]]]], [["tools/", "すべてのツール一覧"]]], ["ツール", [["便利ツール", [["qr-code/", "QRコード作成"], ["qr-reader/", "QR・バーコード読み取り"], ["transcribe/", "文字起こし（音声・動画）"], ["id-photo/", "証明写真メーカー"], ["face-mosaic/", "自動顔モザイク"], ["exif-remover/", "EXIF・位置情報削除"]]], ["作成", [["invoice-maker/", "請求書メーカー"], ["resume-maker/", "履歴書メーカー"], ["favicon-maker/", "ファビコン生成"], ["barcode-maker/", "バーコード作成"], ["text-tools/", "テキスト整形"]]], ["その他", [["dev-tools/", "開発者向けツール"], ["guide/", "使い方ガイド"], ["formats/", "対応形式一覧"], ["password-strength/", "パスワード強度チェック"], ["tools/", "すべてのツール一覧"]]]], [["tools/", "すべてのツール一覧"]]]];
    var tabs=document.createElement('div');tabs.className='navTabs';
    MENUS.forEach(function(menu){
      var box=document.createElement('div');box.className='allTools';
      box.addEventListener('mouseleave',function(){box.classList.remove('suppressed');});
      var btn=document.createElement('button');btn.type='button';
      btn.setAttribute('aria-haspopup','true');btn.setAttribute('aria-expanded','false');
      btn.textContent=menu[0];
      btn.insertAdjacentHTML('beforeend','<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M6 9l6 6 6-6"/></svg>');
      btn.addEventListener('click',function(){
        var o=box.classList.toggle('open');box.classList.toggle('suppressed',!o);
        btn.setAttribute('aria-expanded',o?'true':'false');
      });
      var mega=document.createElement('div');mega.className='mega';mega.setAttribute('role','menu');
      menu[1].forEach(function(col){
        var c=document.createElement('div');
        var h=document.createElement('h4');h.textContent=col[0];c.appendChild(h);
        col[1].forEach(function(it){
          var a=document.createElement('a');a.href=rootUrl+it[0];a.textContent=it[1];c.appendChild(a);
        });
        mega.appendChild(c);
      });
      if(menu[2]&&menu[2].length){
        var foot=document.createElement('div');foot.className='megaFoot';
        menu[2].forEach(function(it){
          var a=document.createElement('a');a.href=rootUrl+it[0];a.textContent=it[1];foot.appendChild(a);
        });
        mega.appendChild(foot);
      }
      box.appendChild(btn);box.appendChild(mega);tabs.appendChild(box);
    });
    /* 簡易ナビ（変換する／ツール等の素リンク）はタブと重複するので消す */
    var oldNav=bar.querySelector('nav');if(oldNav)oldNav.remove();
    var logo=bar.querySelector('.logo');
    if(logo&&logo.nextSibling)bar.insertBefore(tabs,logo.nextSibling);
    else bar.appendChild(tabs);
  }

  /* ===== ヘッダー「クラウド変換」リンク（全ページ共通） ===== */
  function initCloudLink(){
    if(document.querySelector('.cpCloudLink')||document.querySelector('.navTabs>a[href$="cloud/"],.nav nav>a[href$="cloud/"]'))return;
    var tabs=document.querySelector('.navTabs');
    var nav=document.querySelector('.nav nav');
    var a=document.createElement('a');
    a.className='cpCloudLink';a.href=rootUrl+'cloud/';
    a.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17.5 19a4.5 4.5 0 0 0 .42-8.98 6 6 0 0 0-11.7 1.62A4 4 0 0 0 7 19z"/></svg>クラウド変換';
    if(/\/cloud\/?$/.test(location.pathname))a.setAttribute('aria-current','page');
    if(tabs)tabs.appendChild(a);
    else if(nav)nav.appendChild(a);
    else{var bar=document.querySelector('.nav');if(bar)bar.appendChild(a);}
  }

  /* ===== フッター「サーバーの状態」リンク（全ページ共通・UptimeRobot公開ステータス） ===== */
  function initStatusLink(){
    var footer=document.querySelector('footer');if(!footer)return;
    if(footer.querySelector('a[href^="https://stats.uptimerobot.com/"]'))return;
    var a=document.createElement('a');
    a.className='cpStatusLink';
    a.href='https://stats.uptimerobot.com/kKnigHS8A6';
    a.target='_blank';a.rel='noopener';
    a.innerHTML='<svg width="9" height="9" viewBox="0 0 10 10" aria-hidden="true"><circle cx="5" cy="5" r="5" fill="#22c55e"/></svg>サーバーの状態';
    var bottom=footer.querySelector('.footBottom');
    if(bottom){
      a.style.cssText='color:#cbd5e1;display:inline-flex;align-items:center;gap:6px;text-decoration:none';
      var ver=bottom.querySelector('span:last-child');
      if(ver)bottom.insertBefore(a,ver);else bottom.appendChild(a);
      return;
    }
    var nav=footer.querySelector('nav');
    if(nav){a.style.cssText='display:inline-flex;align-items:center;gap:6px';nav.appendChild(a);return;}
    a.style.cssText='display:inline-flex;align-items:center;gap:6px;margin-left:10px';
    footer.appendChild(a);
  }

  function init(){
    loadServerSave();
    initHeaderTabs();
    initDropdownFix();
    initCloudLink();
    initStatusLink();
    initAdvGear();
    initDlIconSwap();
    initDlEach();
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
