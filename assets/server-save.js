/* 変換ポケット「サーバー保存（1時間）」
   - Googleログイン（Firebase Auth）したユーザーが、ファイルをサーバー（Cloudflare Worker経由でFilebase）に1時間保存できる（変換結果・各ツールページの出力）
   - ログイン中は変換・作成完了時に自動で保存する（未ログイン時は自動保存もログイン誘導もしない）
   - ログイン状態は local 永続化（ブラウザを閉じても保持。ログアウトするまで維持）
   - キー類はサイトに置かない。ログイン前にCloudflare Turnstileでロボットでないことを確認する（静的サイトのためトークンのサーバー検証は未実施のクライアント側ゲート）
   - GAへは固定文字列のイベント名だけを送る（ファイル名・内容・メールアドレスは送らない）
   - 「サーバー保存（1時間）」の欄・セクションは表示しない。ヘッダー右上にログイン／ログアウトボタンを表示する */
(function(){
  'use strict';
  var cfg=window.CP_SERVER_SAVE_CONFIG||{};
  var workerUrl=(cfg.workerUrl||'').replace(/\/$/,'');
  var MAX=25*1024*1024;

  function ga(name){try{if(typeof window.gtag==='function')window.gtag('event',name);}catch(e){}}
  function toast(msg){
    var t=document.querySelector('.toast');
    if(t){t.textContent=msg;t.classList.add('show');
      clearTimeout(t._cpSrvTimer);t._cpSrvTimer=setTimeout(function(){t.classList.remove('show')},3800);return;}
    var el=document.getElementById('cpSrvToast');
    if(!el){
      el=document.createElement('div');el.id='cpSrvToast';el.setAttribute('role','status');el.setAttribute('aria-live','polite');
      el.style.cssText='position:fixed;left:50%;transform:translateX(-50%);bottom:22px;z-index:9999;max-width:min(92vw,460px);background:#0f172a;color:#fff;border-radius:12px;padding:12px 18px;font-size:14px;line-height:1.6;text-align:center;box-shadow:0 14px 36px rgba(15,23,42,.3);opacity:0;transition:opacity .2s;pointer-events:none';
      document.body.appendChild(el);
    }
    el.textContent=msg;el.style.opacity='1';
    clearTimeout(el._timer);el._timer=setTimeout(function(){el.style.opacity='0'},3800);
  }

  /* ===== Firebase Auth（遅延読み込み） ===== */
  var authPromise=null,currentUser=null,pendingSave=null,authResolved=false;
  /* ログイン状態の復元判定用ヒント。
     Firebase Auth の local 永続化は IndexedDB（firebaseLocalStorageDb）に保存されるため、
     localStorage の firebase:authUser: キーだけでは判定できない（別ページで未ログイン表示になる）。
     自前のフラグ cp-auth-hint（'1'=ログイン中 / '0'=未ログイン確定）を併用し、
     フラグが無い既存ユーザー向けに IndexedDB の有無も確認する */
  var AUTH_HINT_KEY='cp-auth-hint';
  function setAuthHint(loggedIn){
    try{localStorage.setItem(AUTH_HINT_KEY,loggedIn?'1':'0');}catch(e){}
  }
  function hasAuthHint(){
    try{
      if(localStorage.getItem(AUTH_HINT_KEY)==='1')return true;
      for(var i=0;i<localStorage.length;i++){
        if(/^firebase:authUser:/.test(localStorage.key(i)||''))return true;
      }
    }catch(e){}
    return false;
  }
  function checkIndexedDbHint(){
    try{
      if(localStorage.getItem(AUTH_HINT_KEY)!==null)return Promise.resolve(false);
    }catch(e){}
    if(!window.indexedDB||!indexedDB.databases)return Promise.resolve(false);
    return indexedDB.databases().then(function(dbs){
      return (dbs||[]).some(function(d){return d&&d.name==='firebaseLocalStorageDb';});
    }).catch(function(){return false;});
  }
  function waitAuthRestore(){
    return new Promise(function(resolve){
      var tries=0;
      (function check(){
        if(currentUser||authResolved||++tries>30){resolve(currentUser);return;}
        setTimeout(check,100);
      })();
    });
  }
  function loadScript(src){
    return new Promise(function(resolve,reject){
      var s=document.createElement('script');s.src=src;s.async=true;
      s.onload=resolve;s.onerror=reject;document.head.appendChild(s);
    });
  }
  function ensureAuth(){
    if(authPromise)return authPromise;
    var base='https://www.gstatic.com/firebasejs/10.14.1/';
    authPromise=loadScript(base+'firebase-app-compat.js')
      .then(function(){return loadScript(base+'firebase-auth-compat.js')})
      .then(function(){
        if(!window.firebase.apps.length)window.firebase.initializeApp(cfg.firebase);
        var auth=window.firebase.auth();
        /* ログイン永続化は local（ブラウザを閉じても保持）。
           既定値任せにせず、状態復元・ログインの前に明示的に設定する。
           設定に失敗する環境（プライベートモード等）でもログイン自体は続行する */
        var persistence=(window.firebase.auth.Auth&&window.firebase.auth.Auth.Persistence&&window.firebase.auth.Auth.Persistence.LOCAL)||'local';
        return Promise.resolve()
          .then(function(){return auth.setPersistence(persistence);})
          .catch(function(){})
          .then(function(){
            auth.onAuthStateChanged(function(u){
              currentUser=u;authResolved=true;setAuthHint(!!u);removeServerSaveSections();updateLoginButton();renderProfilePage();
              if(u&&pendingSave){var ps=pendingSave;pendingSave=null;saveToServer(ps.blob,ps.name);}
            });
            return auth;
          });
      });
    return authPromise;
  }
  /* ===== Turnstile認証（ログイン前） =====
     一度通れば同一セッション内30分は再認証なし（クラウド保存と共通）。
     認証が通ったらモーダル内の「Googleでログイン」ボタンを有効化し、
     そのクリック（ユーザー操作）でFirebaseのポップアップを開く（ポップアップブロック回避）。 */
  var TS_SITEKEY=cfg.turnstileSiteKey||'';
  var TS_SRC='https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
  var TS_OK_KEY='cp-turnstile-ok',TS_OK_TTL=30*60*1000;
  var tsPromise=null,tsModalOpen=false;
  function tsVerified(){
    try{var t=Number(sessionStorage.getItem(TS_OK_KEY)||0);return t>0&&Date.now()-t<TS_OK_TTL;}catch(e){return false;}
  }
  function tsMark(){try{sessionStorage.setItem(TS_OK_KEY,String(Date.now()));}catch(e){}}
  function loadTurnstile(){
    if(window.turnstile&&window.turnstile.render)return Promise.resolve();
    if(!tsPromise){
      tsPromise=new Promise(function(resolve,reject){
        var sc=document.createElement('script');sc.src=TS_SRC;sc.async=true;sc.defer=true;
        var timer=setTimeout(function(){tsPromise=null;reject(new Error('timeout'));},15000);
        sc.onload=function(){clearTimeout(timer);resolve();};
        sc.onerror=function(){clearTimeout(timer);tsPromise=null;reject(new Error('load'));};
        document.head.appendChild(sc);
      });
    }
    return tsPromise;
  }
  var SHIELD='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 3l7 3v5c0 4.5-3 8.5-7 10-4-1.5-7-5.5-7-10V6l7-3z"/><path d="M9 12l2 2 4-4"/></svg>';
  var GOOGLE_G='<svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.1H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.9 1.2 8 3l5.7-5.7C34.3 6.1 29.3 4 24 4 13 4 4 13 4 24s9 20 20 20 20-9 20-20c0-1.3-.1-2.6-.4-3.9z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.9 1.2 8 3l5.7-5.7C34.3 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16 44 24 44z"/><path fill="#1976D2" d="M43.6 20.1H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C36.9 39.2 44 34 44 24c0-1.3-.1-2.6-.4-3.9z"/></svg>';
  function injectLoginCss(){
    if(document.getElementById('cpLoginCss'))return;
    var st=document.createElement('style');st.id='cpLoginCss';
    st.textContent=
      '.cpLoginWrap{position:relative;flex:none;order:99;margin-left:auto}'+'header:has(>.cpLoginWrap){display:flex;align-items:center;gap:10px}'+
      '.cpLoginBtn{display:inline-flex;align-items:center;gap:7px;height:38px;padding:0 15px;border:1px solid var(--blue,#2563eb);background:var(--blue,#2563eb);color:#fff;border-radius:999px;cursor:pointer;font-weight:700;font-size:13.5px;white-space:nowrap}'+
      '.cpLoginBtn:hover{opacity:.9}.cpLoginBtn svg{width:17px;height:17px;flex:none}'+
      '.cpLoginBtn.cpLoggedIn{background:var(--card,#fff);color:var(--ink,#0f172a);border-color:var(--line,#e2e8f0);padding:0 12px 0 5px}'+
      '.cpLoginBtn img{width:28px;height:28px;border-radius:50%;flex:none}'+
      '.cpLoginBtn .cpLoginName{max-width:110px;overflow:hidden;text-overflow:ellipsis}'+
      '.cpLoginMenu{position:absolute;right:0;top:calc(100% + 8px);z-index:1200;min-width:190px;background:var(--card,#fff);color:var(--ink,#0f172a);border:1px solid var(--line,#e2e8f0);border-radius:12px;box-shadow:0 12px 32px rgba(0,0,0,.18);padding:6px;display:none}'+
      '.cpLoginMenu.open{display:block}'+
      '.cpLoginMenu .cpLoginWho{display:flex;align-items:center;gap:10px;padding:10px 12px;border-bottom:1px solid var(--line,#e2e8f0);margin-bottom:4px;overflow-wrap:anywhere}'+'.cpLoginMenu .cpLoginWho img{width:40px;height:40px;border-radius:50%;flex:none}.cpLoginMenu .cpLoginWho svg{width:34px;height:34px;flex:none;color:var(--sub,#64748b)}.cpLoginProfileName{font-weight:700;font-size:14px;line-height:1.35}.cpLoginProfileMail{font-size:12px;color:var(--sub,#64748b);line-height:1.4}'+
      '.cpLoginMenu button{display:flex;align-items:center;gap:9px;width:100%;text-align:left;background:none;border:0;padding:10px 12px;border-radius:8px;font-size:14px;cursor:pointer;color:inherit}'+
      '.cpLoginMenu button:hover{background:rgba(37,99,235,.08)}.cpLoginMenu button svg{width:17px;height:17px}'+
      '.cpTsOverlay{position:fixed;inset:0;z-index:2000;background:rgba(15,23,42,.55);display:flex;align-items:center;justify-content:center;padding:16px}'+
      '.cpTsCard{background:var(--card,#fff);color:var(--ink,#111);border:1px solid var(--line,#ddd);border-radius:16px;box-shadow:0 20px 50px rgba(0,0,0,.3);padding:22px;max-width:380px;width:100%;text-align:center}'+
      '.cpTsCard h2{font-size:17px;margin:10px 0 6px;display:flex;align-items:center;justify-content:center;gap:8px}'+
      '.cpTsCard h2 svg{width:22px;height:22px;color:var(--blue,#2563eb);flex:none}'+
      '.cpTsCard p{font-size:13px;color:var(--sub,#64748b);margin:0 0 14px;line-height:1.6}'+
      '.cpTsWidget{display:flex;justify-content:center;min-height:65px}'+
      '.cpTsMsg{font-size:13px;color:var(--err,#dc2626);min-height:18px;margin:10px 0 0}'+
      '.cpTsGo{display:inline-flex;align-items:center;gap:9px;margin-top:14px;padding:11px 22px;border:1px solid var(--line,#ddd);background:var(--card,#fff);color:var(--ink,#111);border-radius:999px;font-weight:700;font-size:14.5px;cursor:pointer}'+
      '.cpTsGo svg{width:19px;height:19px}.cpTsGo:disabled{opacity:.45;cursor:not-allowed}'+
      '.cpTsCancel{margin-top:10px;padding:8px 20px;font-size:13.5px;background:none;border:0;color:var(--sub,#64748b);cursor:pointer}'+
      '.cpLoginMenu button.cpDanger{color:var(--err,#dc2626)}'+
      '.cpAcctCard{text-align:left;max-width:420px}.cpAcctCard h2{justify-content:flex-start}'+
      '.cpAcctCard label{display:block;font-size:13px;font-weight:700;margin:12px 0 5px}'+
      '.cpAcctCard input{width:100%;box-sizing:border-box;padding:10px 12px;border:1px solid var(--line,#ddd);border-radius:10px;background:var(--card,#fff);color:var(--ink,#111);font-size:16px}'+
      '.cpAcctCard .cpAcctMail{font-size:13px;color:var(--sub,#64748b);overflow-wrap:anywhere}'+
      '.cpIconRow{display:flex;align-items:center;gap:14px;margin:14px 0 4px}'+
      '.cpIconPreview{width:72px;height:72px;border-radius:50%;flex:none;object-fit:cover;border:1px solid var(--line,#e2e8f0);background:var(--card,#fff)}'+
      '.cpIconFallback{width:72px;height:72px;border-radius:50%;flex:none;display:flex;align-items:center;justify-content:center;border:1px solid var(--line,#e2e8f0);color:var(--sub,#64748b)}'+
      '.cpIconFallback svg{width:38px;height:38px}'+
      '.cpIconBtns{display:flex;flex-direction:column;gap:7px;align-items:flex-start}'+
      '.cpAcctCard label.cpIconUpload{display:inline-flex;align-items:center;gap:8px;margin:0;padding:9px 16px;border:1px solid var(--blue,#2563eb);background:var(--blue,#2563eb);color:#fff;border-radius:999px;font-weight:700;font-size:13.5px;cursor:pointer}'+
      '.cpIconUpload svg{width:16px;height:16px}.cpIconUpload:hover{opacity:.9}'+
      '.cpIconRemove{padding:2px 4px;background:none;border:0;color:var(--err,#dc2626);font-size:12.5px;cursor:pointer}'+
      '.cpIconNote{font-size:12px;color:var(--sub,#64748b);line-height:1.55;margin:6px 0 0}'+
      '.cpAcctCard.cpProfileCard{max-width:560px;max-height:92vh;overflow-y:auto;padding:24px}'+
      '.cpProfileCard h2{font-size:20px;font-weight:600;margin:0 0 16px}'+
      '.cpFishSection{margin-top:26px}.cpFishSection>h3{font-size:17px;font-weight:600;margin:0 0 12px}'+
      '.cpFishCard{border:1px solid var(--line,#e5e7eb);border-radius:16px;background:var(--card,#fff);box-shadow:0 1px 3px rgba(15,23,42,.06);padding:20px}'+
      '.cpFishCard.flush{padding:0;overflow:hidden}'+
      '.cpFishGrid{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:20px;align-items:start}'+
      '.cpFishLabel{display:block;font-size:14px;font-weight:500;margin:0 0 6px}'+
      '.cpFishReq{color:var(--err,#dc2626)}'+
      '.cpAcctCard .cpFishInput{height:42px;border-radius:999px;padding:0 16px;font-size:14.5px}'+
      '.cpFishAvatarWrap{display:flex;flex-direction:column;align-items:center;gap:6px}'+
      '.cpAcctCard label.cpFishAvatar{position:relative;display:block;width:60px;height:60px;margin:0;border-radius:50%;cursor:pointer;flex:none}'+
      '.cpFishAvatar .cpIconPreview{width:60px;height:60px}'+
      '.cpFishAvatar .cpIconFallback{width:60px;height:60px}'+
      '.cpFishCam{position:absolute;right:-2px;bottom:-2px;width:22px;height:22px;border-radius:50%;background:var(--ink,#111);color:var(--card,#fff);display:flex;align-items:center;justify-content:center;border:2px solid var(--card,#fff)}'+
      '.cpFishCam svg{width:12px;height:12px}'+
      '.cpFishSaveRow{display:flex;justify-content:flex-end;align-items:center;gap:10px;margin-top:18px}'+
      '.cpFishSave{height:40px;padding:0 20px;border:0;border-radius:999px;background:var(--ink,#111);color:var(--card,#fff);font-weight:600;font-size:14px;cursor:pointer}'+
      '.cpFishSave:hover{opacity:.85}.cpFishSave:disabled{opacity:.45;cursor:not-allowed}'+
      '.cpFishRow{display:flex;align-items:center;gap:12px;min-height:64px;padding:8px 16px;border-bottom:1px solid var(--line,#e5e7eb)}'+
      '.cpFishRow:last-child{border-bottom:0}'+
      '.cpFishRowIcon{width:40px;height:40px;border-radius:50%;border:1px solid var(--line,#e5e7eb);display:flex;align-items:center;justify-content:center;flex:none;color:var(--sub,#64748b)}'+
      '.cpFishRowIcon svg{width:19px;height:19px}'+
      '.cpFishRowMain{flex:1;min-width:0}.cpFishRowTitle{font-size:14.5px;font-weight:500}'+
      '.cpFishRowSub{font-size:13px;color:var(--sub,#64748b);overflow-wrap:anywhere;line-height:1.5}'+
      '.cpFishPill{height:34px;padding:0 16px;border:0;border-radius:999px;background:rgba(100,116,139,.14);color:var(--ink,#111);font-weight:600;font-size:13.5px;cursor:pointer;flex:none}'+
      '.cpFishPill:hover{background:rgba(100,116,139,.24)}'+
      '.cpFishDanger{height:34px;padding:0 16px;border:0;border-radius:999px;background:rgba(220,38,38,.1);color:var(--err,#dc2626);font-weight:600;font-size:13.5px;cursor:pointer;flex:none}'+
      '.cpFishDanger:hover{background:rgba(220,38,38,.18)}'+
      '@media(max-width:520px){.cpFishGrid{grid-template-columns:minmax(0,1fr) auto;gap:14px}.cpAcctCard.cpProfileCard{padding:18px}}'+
      '.cpAcctCard ul{font-size:13px;color:var(--sub,#64748b);line-height:1.7;margin:0 0 6px;padding-left:18px}'+
      '.cpAcctBtns{display:flex;gap:10px;justify-content:flex-end;margin-top:18px;flex-wrap:wrap}'+
      '.cpAcctSave{padding:11px 22px;border:1px solid var(--blue,#2563eb);background:var(--blue,#2563eb);color:#fff;border-radius:999px;font-weight:700;font-size:14.5px;cursor:pointer}'+
      '.cpAcctSave:disabled{opacity:.45;cursor:not-allowed}'+
      '.cpAcctDelete{padding:11px 22px;border:1px solid var(--err,#dc2626);background:var(--err,#dc2626);color:#fff;border-radius:999px;font-weight:700;font-size:14.5px;cursor:pointer}'+
      '.cpAcctDelete:disabled{opacity:.45;cursor:not-allowed}'+
      '@media(max-width:1500px){.badge-free{display:none!important}.cpInstallBtn span{display:none}}'+
      '@media(max-width:1400px){.nav{gap:10px!important}.nav:has(.navTabs) nav{display:none!important}}'+
      '@media(max-width:1100px){.cpInstallBtn{display:none!important}}@media(max-width:950px){#langToggle{display:none!important}}@media(max-width:820px){.cpThemeBtn{display:none!important}.nav{gap:6px!important}#langToggle{padding:4px 7px!important}}'+'@media(max-width:760px){.cpInstallBtn,.nav .sp{display:none!important}.cpLoginWrap{order:4;margin-left:auto}.cpLoginBtn{height:34px;padding:0 11px;font-size:13px}.cpLoginBtn .cpLoginName{display:none}.cpLoginBtn.cpLoggedIn{padding:0 8px 0 4px}}';
    document.head.appendChild(st);
  }
  function doGoogleLogin(){
    return ensureAuth().then(function(auth){
      var provider=new window.firebase.auth.GoogleAuthProvider();
      return auth.signInWithPopup(provider);
    }).then(function(result){if(result&&result.user){currentUser=result.user;setAuthHint(true);}ga('server_save_login');toast('ログインしました');updateLoginButton();return true;})
      .catch(function(e){
        if(e&&/popup-closed|cancelled/.test(e.code||''))toast('ログインをキャンセルしました');
        else toast('ログインに失敗しました。もう一度お試しください');
        return false;
      });
  }
  function login(){
    if(currentUser)return Promise.resolve(true);
    /* 別ページで復元がまだ走っていない場合に備え、先にログイン状態の復元を待つ。
       復元できれば再ログイン（ポップアップ）は不要 */
    return ensureAuth().then(waitAuthRestore).then(function(u){
      if(u){updateLoginButton();return true;}
      return loginWithTurnstile();
    }).catch(function(){return loginWithTurnstile();});
  }
  function loginWithTurnstile(){
    if(currentUser)return Promise.resolve(true);
    if(!TS_SITEKEY||tsVerified())return doGoogleLogin();
    if(tsModalOpen)return Promise.resolve(false);
    tsModalOpen=true;injectLoginCss();
    return new Promise(function(resolve){
      var overlay=document.createElement('div');
      overlay.className='cpTsOverlay';overlay.setAttribute('role','dialog');
      overlay.setAttribute('aria-modal','true');overlay.setAttribute('aria-label','ログイン');
      overlay.innerHTML='<div class="cpTsCard"><h2>'+SHIELD+'ログイン</h2>'+
        '<p>ロボットでないことを確認してから、Googleアカウントでログインします。<br>認証にはCloudflare Turnstileを使用しています。</p>'+
        '<div class="cpTsWidget"></div><p class="cpTsMsg" role="status"></p>'+
        '<button type="button" class="cpTsGo" disabled>'+GOOGLE_G+'Googleでログイン</button><br>'+
        '<button type="button" class="cpTsCancel">キャンセル</button></div>';
      document.body.appendChild(overlay);
      var msg=overlay.querySelector('.cpTsMsg');
      var go=overlay.querySelector('.cpTsGo');
      var widgetId=null,done=false;
      function finish(ok){
        if(done)return;done=true;tsModalOpen=false;
        document.removeEventListener('keydown',onKey);
        if(widgetId!==null&&window.turnstile&&window.turnstile.remove){try{window.turnstile.remove(widgetId);}catch(e){}}
        if(overlay.parentElement)overlay.parentElement.removeChild(overlay);
        resolve(ok);
      }
      function cancel(){ga('login_turnstile_cancel');finish(false);}
      function onKey(ev){if(ev.key==='Escape')cancel();}
      document.addEventListener('keydown',onKey);
      overlay.querySelector('.cpTsCancel').onclick=cancel;
      overlay.addEventListener('click',function(ev){if(ev.target===overlay)cancel();});
      go.onclick=function(){
        go.disabled=true;msg.textContent='';
        doGoogleLogin().then(function(ok){finish(ok);});
      };
      loadTurnstile().then(function(){
        if(done)return;
        widgetId=window.turnstile.render(overlay.querySelector('.cpTsWidget'),{
          sitekey:TS_SITEKEY,
          theme:document.documentElement.dataset.theme==='dark'?'dark':'light',
          callback:function(){tsMark();ga('login_turnstile_pass');go.disabled=false;go.focus();},
          'error-callback':function(){ga('login_turnstile_error');msg.textContent='認証に失敗しました。もう一度お試しください。';},
          'expired-callback':function(){go.disabled=true;msg.textContent='認証の有効期限が切れました。もう一度確認してください。';},
          'timeout-callback':function(){msg.textContent='認証がタイムアウトしました。もう一度お試しください。';}
        });
      }).catch(function(){
        if(done)return;ga('login_turnstile_error');
        msg.textContent='認証を読み込めませんでした。通信環境を確認して、キャンセル後にもう一度お試しください。';
      });
    });
  }
  /* ===== ヘッダー右上ログインボタン ===== */
  var USER_ICON='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5"/></svg>';
  var OUT_ICON='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5M21 12H9"/></svg>';
  var GEAR_ICON='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="3.2"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06A1.7 1.7 0 0 0 15 19.4a1.7 1.7 0 0 0-1 1.55V21a2 2 0 1 1-4 0v-.09A1.7 1.7 0 0 0 9 19.4a1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-1.55-1H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.6 9a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 9 4.6a1.7 1.7 0 0 0 1-1.55V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1 1.51 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.7 1.7 0 0 0 19.4 9c.23.6.86 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.51 1z"/></svg>';
  var TRASH_ICON='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6M10 11v6M14 11v6"/></svg>';
  /* ===== プロフィール設定・アカウント削除 ===== */
  function acctModal(title,bodyHtml){
    injectLoginCss();
    var overlay=document.createElement('div');
    overlay.className='cpTsOverlay';overlay.setAttribute('role','dialog');
    overlay.setAttribute('aria-modal','true');overlay.setAttribute('aria-label',title);
    overlay.innerHTML='<div class="cpTsCard cpAcctCard"><h2>'+title+'</h2>'+bodyHtml+'</div>';
    document.body.appendChild(overlay);
    function close(){
      document.removeEventListener('keydown',onKey);
      if(overlay.parentElement)overlay.parentElement.removeChild(overlay);
    }
    function onKey(ev){if(ev.key==='Escape')close();}
    document.addEventListener('keydown',onKey);
    overlay.addEventListener('click',function(ev){if(ev.target===overlay)close();});
    overlay.querySelectorAll('[data-close]').forEach(function(b){b.onclick=close;});
    return {overlay:overlay,close:close};
  }
  var CAMERA_ICON='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>';
  var MAIL_ICON='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-10 6L2 7"/></svg>';
  var UPLOAD_ICON='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 16V4M6 10l6-6 6 6"/><path d="M4 20h16"/></svg>';
  /* 選んだ画像を正方形に切り抜いて256px PNGにする（サーバー上限512KBに収める） */
  function makeIconBlob(file){
    return new Promise(function(resolve,reject){
      var url=URL.createObjectURL(file);
      var img=new Image();
      img.onload=function(){
        URL.revokeObjectURL(url);
        try{
          var side=Math.min(img.naturalWidth,img.naturalHeight);
          if(!side)throw new Error('empty');
          var sx=(img.naturalWidth-side)/2,sy=(img.naturalHeight-side)/2;
          function render(px,cb){
            var c=document.createElement('canvas');c.width=px;c.height=px;
            c.getContext('2d').drawImage(img,sx,sy,side,side,0,0,px,px);
            c.toBlob(cb,'image/png');
          }
          render(256,function(blob){
            if(blob&&blob.size<=512*1024){resolve(blob);return;}
            render(128,function(small){
              if(small)resolve(small);else reject(new Error('encode'));
            });
          });
        }catch(e){reject(e);}
      };
      img.onerror=function(){URL.revokeObjectURL(url);reject(new Error('decode'));};
      img.src=url;
    });
  }
  function profilePageUrl(){
    var sc=document.querySelector('script[src*="server-save.js"]');
    var src=sc?sc.getAttribute('src')||'':'';
    var base=src.replace(/assets\/server-save\.js.*$/,'');
    return (base||'/')+'profile/';
  }
  function openProfileSettings(){
    if(/\/profile\/?$/.test(location.pathname)){renderProfilePage();return;}
    location.href=profilePageUrl();
  }
  function renderProfilePage(){
    var root=document.getElementById('cpProfilePage');
    if(!root)return;
    injectLoginCss();
    if(!authResolved&&!currentUser){
      root.innerHTML='<div class="cpProfileLoading" role="status">読み込んでいます…</div>';
      ensureAuth().catch(function(){
        root.innerHTML='<div class="cpProfileLogin"><h2>ログインが必要です</h2><p>プロフィールを表示するには、Googleアカウントでログインしてください。</p><button type="button" class="btn" id="cpProfileLoginBtn">ログイン</button></div>';
        var b=root.querySelector('#cpProfileLoginBtn');if(b)b.onclick=function(){login();};
      });
      return;
    }
    if(!currentUser){
      root.innerHTML='<div class="cpProfileLogin"><h2>ログインが必要です</h2><p>プロフィールを表示するには、Googleアカウントでログインしてください。</p><button type="button" class="btn" id="cpProfileLoginBtn">ログイン</button></div>';
      var btn=root.querySelector('#cpProfileLoginBtn');if(btn)btn.onclick=function(){login();};
      return;
    }
    root.innerHTML='<div class="cpTsCard cpAcctCard cpProfileCard">'+profileHtml()+'</div>';
    bindProfile(root);
  }
  function profileHtml(){
    var curPhoto=currentUser.photoURL||'';
    return '<div class="cpFishCard">'+
        '<div class="cpFishGrid">'+
          '<div><label class="cpFishLabel" for="cpProfileName"><span class="cpFishReq" aria-hidden="true">* </span>ニックネーム</label>'+
          '<input class="cpFishInput" id="cpProfileName" type="text" maxlength="50" autocomplete="name" placeholder="ニックネーム" value="'+escHtml(currentUser.displayName||'')+'"></div>'+
          '<div class="cpFishAvatarWrap"><p class="cpFishLabel">アイコン</p>'+
            '<label class="cpFishAvatar" for="cpProfileIconFile" title="アイコン画像を選ぶ" aria-label="アイコン画像を選ぶ">'+
              (curPhoto?'<img class="cpIconPreview" id="cpIconPreview" src="'+escHtml(curPhoto)+'" alt="現在のアイコン">'
                       :'<span class="cpIconPreview cpIconFallback" id="cpIconPreview">'+USER_ICON+'</span>')+
              '<span class="cpFishCam">'+CAMERA_ICON+'</span>'+
            '</label>'+
            '<input id="cpProfileIconFile" type="file" accept="image/*" hidden>'+
            (curPhoto?'<button type="button" class="cpIconRemove" id="cpIconRemove">削除</button>':'')+
          '</div>'+
        '</div>'+
        '<p class="cpIconNote">アイコンをクリックして画像を選ぶと、正方形に切り抜いて縮小し、保存時にアップロードします。</p>'+
        '<p class="cpTsMsg" role="status"></p>'+
        '<div class="cpFishSaveRow">'+
        '<button type="button" class="cpFishSave" id="cpProfileSave">変更を保存</button></div>'+
      '</div>'+
      '<div class="cpFishSection"><h3>ログインとセキュリティ</h3>'+
        '<div class="cpFishCard flush">'+
          '<div class="cpFishRow"><span class="cpFishRowIcon">'+MAIL_ICON+'</span>'+
            '<div class="cpFishRowMain"><div class="cpFishRowTitle">メールアドレス</div>'+
            '<div class="cpFishRowSub">'+escHtml(currentUser.email||'')+'</div></div></div>'+
          '<div class="cpFishRow"><span class="cpFishRowIcon">'+OUT_ICON+'</span>'+
            '<div class="cpFishRowMain"><div class="cpFishRowTitle">ログアウト</div>'+
            '<div class="cpFishRowSub">このデバイスからログアウトします</div></div>'+
            '<button type="button" class="cpFishPill" id="cpProfileLogout">ログアウト</button></div>'+
        '</div>'+
      '</div>'+
      '<div class="cpFishSection"><h3>アカウントを削除</h3>'+
        '<div class="cpFishCard flush"><div class="cpFishRow">'+
          '<div class="cpFishRowMain"><div class="cpFishRowSub">変換ポケットのアカウントとサーバー保存中のファイルを完全に削除します。Googleアカウント自体は削除されません。</div></div>'+
          '<button type="button" class="cpFishDanger" id="cpProfileDelete">アカウントを削除</button>'+
        '</div></div>'+
      '</div>';
  }
  function bindProfile(root){
    var nameEl=root.querySelector('#cpProfileName');
    var fileEl=root.querySelector('#cpProfileIconFile');
    var preview=root.querySelector('#cpIconPreview');
    var removeBtn=root.querySelector('#cpIconRemove');
    var msg=root.querySelector('.cpTsMsg');
    var save=root.querySelector('#cpProfileSave');
    var pendingIcon=null,removeIcon=false,previewUrl='';
    fileEl.onchange=function(){
      var file=fileEl.files&&fileEl.files[0];
      if(!file)return;
      if(file.type&&file.type.indexOf('image/')!==0){
        msg.textContent='画像ファイルを選んでください。';fileEl.value='';return;
      }
      if(file.size>20*1024*1024){
        msg.textContent='20MBを超える画像は選べません。';fileEl.value='';return;
      }
      msg.textContent='画像を読み込んでいます…';
      makeIconBlob(file).then(function(blob){
        pendingIcon=blob;removeIcon=false;msg.textContent='';
        if(previewUrl)URL.revokeObjectURL(previewUrl);
        previewUrl=URL.createObjectURL(blob);
        var img=document.createElement('img');
        img.className='cpIconPreview';img.id='cpIconPreview';img.alt='新しいアイコンのプレビュー';
        img.src=previewUrl;
        preview.replaceWith(img);preview=img;
      }).catch(function(){
        msg.textContent='この画像は読み込めませんでした。別の画像（PNG・JPGなど）を選んでください。';
        fileEl.value='';
      });
    };
    if(removeBtn)removeBtn.onclick=function(){
      pendingIcon=null;removeIcon=true;msg.textContent='';
      var div=document.createElement('div');
      div.className='cpIconPreview cpIconFallback';div.id='cpIconPreview';div.innerHTML=USER_ICON;
      preview.replaceWith(div);preview=div;
      removeBtn.remove();removeBtn=null;
    };
    root.querySelector('#cpProfileLogout').onclick=function(){logout();};
    root.querySelector('#cpProfileDelete').onclick=function(){openAccountDelete();};
    save.onclick=function(){
      var name=nameEl.value.trim();
      if(!name){msg.textContent='表示名を入力してください。';nameEl.focus();return;}
      save.disabled=true;msg.textContent=pendingIcon?'アイコンをアップロードしています…':'';
      var photoPromise;
      if(pendingIcon){
        if(!workerUrl){save.disabled=false;msg.textContent='アイコンのアップロードは準備中です。';return;}
        photoPromise=api('/profile-icon',{
            method:'POST',headers:{'Content-Type':'image/png'},body:pendingIcon
          }).then(function(res){return res.json();})
          .then(function(d){ga('profile_icon_upload');return d.url;});
      }else if(removeIcon){
        photoPromise=(workerUrl?api('/profile-icon',{method:'DELETE'}).catch(function(){return null;})
                               :Promise.resolve(null)).then(function(){return null;});
      }else{
        photoPromise=Promise.resolve(currentUser.photoURL||null);
      }
      photoPromise.then(function(photoUrl){
        return currentUser.updateProfile({displayName:name,photoURL:photoUrl});
      }).then(function(){
        ga('profile_update');toast('プロフィールを保存しました');updateLoginButton();renderProfilePage();
      }).catch(function(){
        save.disabled=false;
        msg.textContent='保存に失敗しました。もう一度お試しください。';
      });
    };
  }
  function openAccountDelete(){
    if(!currentUser)return;
    var m=acctModal('アカウント削除',
      '<p>次のものが削除され、元に戻せません。</p>'+
      '<ul><li>変換ポケットのアカウント（ログイン情報・プロフィール）</li>'+
      '<li>サーバー保存（1時間）中のファイル（残っても1時間で自動削除されます）</li></ul>'+
      '<p>Googleアカウント自体は削除されません。確認のため、Googleで再ログインしてから削除します。</p>'+
      '<label for="cpDeleteConfirm">続けるには「削除」と入力してください</label>'+
      '<input id="cpDeleteConfirm" type="text" autocomplete="off" placeholder="削除">'+
      '<p class="cpTsMsg" role="status"></p>'+
      '<div class="cpAcctBtns"><button type="button" class="cpTsCancel" data-close>キャンセル</button>'+
      '<button type="button" class="cpAcctDelete" id="cpDeleteGo" disabled>アカウントを削除する</button></div>');
    var input=m.overlay.querySelector('#cpDeleteConfirm');
    var msg=m.overlay.querySelector('.cpTsMsg');
    var go=m.overlay.querySelector('#cpDeleteGo');
    input.focus();
    input.oninput=function(){go.disabled=input.value.trim()!=='削除';};
    go.onclick=function(){
      if(!currentUser)return;
      go.disabled=true;input.disabled=true;msg.textContent='';
      var user=currentUser;
      var provider=new window.firebase.auth.GoogleAuthProvider();
      /* 本人確認（再ログイン）を先に行い、通ってからサーバー保存ファイルとアカウントを消す */
      user.reauthenticateWithPopup(provider)
        .then(function(){
          if(!workerUrl)return null;
          return api('/all',{method:'DELETE'}).catch(function(){return null;});
        })
        .then(function(){return user.delete();})
        .then(function(){
          currentUser=null;authResolved=true;setAuthHint(false);
          try{sessionStorage.removeItem(TS_OK_KEY);}catch(e){}
          ga('account_delete');toast('アカウントを削除しました');updateLoginButton();m.close();
        })
        .catch(function(e){
          go.disabled=false;input.disabled=false;
          msg.textContent=(e&&/popup-closed|cancelled/.test(e.code||''))
            ?'再ログインをキャンセルしました。アカウントは削除されていません。'
            :'削除に失敗しました。もう一度お試しください。';
        });
    };
  }
  window.cpProfileSettings=openProfileSettings;
  window.cpAccountDelete=openAccountDelete;
  function escHtml(s){return String(s||'').replace(/[&<>"']/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
  function updateLoginButton(){
    var btn=document.getElementById('cpLoginBtn');if(!btn)return;
    var menu=document.getElementById('cpLoginMenu');
    if(currentUser){
      var name=currentUser.displayName||currentUser.email||'ログイン中';
      btn.classList.add('cpLoggedIn');
      btn.innerHTML=(currentUser.photoURL?'<img src="'+escHtml(currentUser.photoURL)+'" alt="">':USER_ICON)+
        '<span class="cpLoginName">'+escHtml(name)+'</span>';
      btn.title=name;btn.setAttribute('aria-label','ログイン中: '+name);
      btn.setAttribute('aria-haspopup','true');
      if(menu)menu.querySelector('.cpLoginWho').innerHTML=(currentUser.photoURL?'<img src="'+escHtml(currentUser.photoURL)+'" alt="">':USER_ICON)+'<div><div class="cpLoginProfileName">'+escHtml(name)+'</div><div class="cpLoginProfileMail">'+escHtml(currentUser.email||'')+'</div></div>';
    }else{
      btn.classList.remove('cpLoggedIn');
      btn.innerHTML=USER_ICON+'<span>ログイン</span>';
      btn.title='Googleでログイン';btn.setAttribute('aria-label','Googleでログイン');
      btn.removeAttribute('aria-haspopup');btn.setAttribute('aria-expanded','false');
      if(menu){menu.classList.remove('open');menu.querySelector('.cpLoginWho').innerHTML='';}
    }
  }
  function initLoginButton(){
    if(document.getElementById('cpLoginBtn'))return;
    var nav=document.querySelector('.nav')||document.querySelector('header');
    if(!nav)return;
    injectLoginCss();
    var wrap=document.createElement('div');wrap.className='cpLoginWrap';
    var btn=document.createElement('button');
    btn.id='cpLoginBtn';btn.type='button';btn.className='cpLoginBtn';btn.setAttribute('aria-expanded','false');
    var menu=document.createElement('div');
    menu.id='cpLoginMenu';menu.className='cpLoginMenu';menu.setAttribute('role','menu');
    menu.innerHTML='<div class="cpLoginWho"></div>';
    var prof=document.createElement('button');
    prof.type='button';prof.setAttribute('role','menuitem');prof.innerHTML=GEAR_ICON+'プロフィール設定';
    prof.onclick=function(){menu.classList.remove('open');btn.setAttribute('aria-expanded','false');openProfileSettings();};
    menu.appendChild(prof);
    var del=document.createElement('button');
    del.type='button';del.setAttribute('role','menuitem');del.className='cpDanger';del.innerHTML=TRASH_ICON+'アカウント削除';
    del.onclick=function(){menu.classList.remove('open');btn.setAttribute('aria-expanded','false');openAccountDelete();};
    menu.appendChild(del);
    var out=document.createElement('button');
    out.type='button';out.setAttribute('role','menuitem');out.innerHTML=OUT_ICON+'ログアウト';
    out.onclick=function(){menu.classList.remove('open');logout();};
    menu.appendChild(out);
    btn.onclick=function(ev){
      ev.stopPropagation();
      if(currentUser){
        var open=menu.classList.toggle('open');
        btn.setAttribute('aria-expanded',open?'true':'false');
      }else login();
    };
    document.addEventListener('click',function(ev){
      if(!wrap.contains(ev.target)){menu.classList.remove('open');btn.setAttribute('aria-expanded','false');}
    });
    document.addEventListener('keydown',function(ev){
      if(ev.key==='Escape'){menu.classList.remove('open');btn.setAttribute('aria-expanded','false');}
    });
    wrap.appendChild(btn);wrap.appendChild(menu);
    nav.appendChild(wrap);
    updateLoginButton();
  }
  function logout(){
    ensureAuth().then(function(auth){return auth.signOut();})
      .then(function(){currentUser=null;setAuthHint(false);ga('server_save_logout');toast('ログアウトしました');updateLoginButton();})
      .catch(function(){});
  }
  function idToken(){
    if(!currentUser)return Promise.reject(new Error('not-logged-in'));
    return currentUser.getIdToken();
  }

  /* ===== Worker API ===== */
  function api(path,opts){
    opts=opts||{};
    return idToken().then(function(token){
      var headers=Object.assign({'Authorization':'Bearer '+token},opts.headers||{});
      return fetch(workerUrl+path,Object.assign({},opts,{headers:headers}));
    }).then(function(res){
      if(!res.ok){
        return res.json().catch(function(){return{};}).then(function(d){
          throw new Error(d.error||'サーバーエラーが発生しました');
        });
      }
      return res;
    });
  }
  /* 重複保存防止: 保存中・保存済みのBlobは二重に送らない */
  var savingBlobs=new WeakSet(),savedBlobs=new WeakSet();
  function saveToServer(blob,name,opts){
    var auto=!!(opts&&opts.auto);
    if(!workerUrl){if(!auto)toast('サーバー保存は準備中です');return Promise.resolve(false);}
    if(!blob)return Promise.resolve(false);
    if(savingBlobs.has(blob)||savedBlobs.has(blob)){
      if(!auto)toast('「'+name+'」はすでにサーバーに保存済みです');
      return Promise.resolve(false);
    }
    if(!currentUser){
      if(auto)return Promise.resolve(false); // 未ログイン時は自動保存もログイン誘導もしない
      pendingSave={blob:blob,name:name};
      toast('サーバー保存にはGoogleログインが必要です。ログイン後に自動で保存します');
      login();return Promise.resolve(false);
    }
    if(blob.size>MAX){
      if(!auto)toast('25MBを超えるファイルはサーバー保存できません');
      ga('server_save_skip_large');return Promise.resolve(false);
    }
    savingBlobs.add(blob);
    return api('/upload',{
        method:'POST',
        headers:{'Content-Type':blob.type||'application/octet-stream','X-File-Name':encodeURIComponent(name)},
        body:blob
      }).then(function(res){return res.json();}).then(function(){
      savingBlobs.delete(blob);savedBlobs.add(blob);
      ga(auto?'server_save_auto_upload':'server_save_upload');
      toast(auto?'自動でサーバーに1時間保存しました: 「'+name+'」':'「'+name+'」をサーバーに1時間保存しました');
      return true;
    }).catch(function(e){
      savingBlobs.delete(blob);
      toast(auto?'自動保存に失敗しました':((e&&e.message)||'サーバー保存に失敗しました'));
      ga(auto?'server_save_auto_error':'server_save_error');
      return false;
    });
  }
  window.cpServerSave=function(blob,name){return saveToServer(blob,name);};
  /* URL取り込み（url-open.js）用: ログイン中ならIDトークン、未ログインならnull。
     ログイン形跡がある場合は状態復元を待ってから判定する */
  window.cpServerIdToken=function(){
    if(currentUser)return currentUser.getIdToken().catch(function(){return null;});
    if(authResolved)return Promise.resolve(null);
    if(!hasAuthHint()&&!authPromise)return Promise.resolve(null);
    return ensureAuth().then(function(){
      return new Promise(function(resolve){
        var tries=0;
        (function check(){
          if(currentUser){currentUser.getIdToken().then(resolve,function(){resolve(null);});return;}
          if(authResolved||++tries>20){resolve(null);return;}
          setTimeout(check,150);
        })();
      });
    }).catch(function(){return null;});
  };
  window.cpServerLogin=function(){login();};
  window.cpServerLogout=function(){logout();};
  /* 変換・作成完了時の自動保存。ログイン中のみ。ログイン状態の復元待ちなら解決後に判定する */
  function autoSave(blob,name){
    if(!workerUrl||!blob)return;
    if(currentUser){saveToServer(blob,name,{auto:true});return;}
    if(authResolved)return; // 未ログイン確定: 何もしない
    if(!hasAuthHint()&&!authPromise)return; // ログイン形跡なし: SDKも読み込まない
    ensureAuth().then(function(){
      // onAuthStateChangedでcurrentUserが入るのを少し待つ
      var tries=0;
      (function check(){
        if(currentUser){saveToServer(blob,name,{auto:true});return;}
        if(authResolved||++tries>20)return;
        setTimeout(check,150);
      })();
    }).catch(function(){});
  }
  window.cpServerAutoSave=autoSave;
  /* 手動の「サーバーに保存」ボタンは廃止（変換したら自動保存）。
     旧ページ互換: cpServerSaveButton はボタンを作らず、自動保存だけ行って非表示要素を返す */
  function makeServerSaveButton(getter){
    setTimeout(function(){
      var item=null;
      try{item=typeof getter==='function'?getter():getter;}catch(e){}
      if(item&&item.blob&&typeof item.blob.size==='number')autoSave(item.blob,item.name||'converted');
    },0);
    var s=document.createElement('span');s.hidden=true;s.setAttribute('aria-hidden','true');
    return s;
  }
  window.cpServerSaveButton=makeServerSaveButton;
  /* 「サーバー保存（1時間）」の欄・セクションと、旧ページに残る手動保存ボタンを取り除く（自動保存は残す） */
  function removeServerSaveSections(){
    document.querySelectorAll('#cpServerSave,#cpServerSaveMini,.cpSrv,.cpSrvMini').forEach(function(el){el.remove();});
  }
  function removeManualSaveButtons(){
    removeServerSaveSections();
    document.querySelectorAll('#qrSrv,[data-srv],#cpSrvSaveLast').forEach(function(b){b.remove();});
    document.querySelectorAll('button').forEach(function(b){
      var t=(b.textContent||'').trim();
      if(t==='サーバーに保存（1時間）'||t==='サーバーに1時間保存')b.remove();
    });
  }
  /* DOM上の a[download]（blob:/data:）の横にも自動でボタンを出す */
  var anchorAutoSaved=new WeakMap(); // a -> 自動保存済みhref（QR再生成などhref変更で再保存）
  function decorateAnchors(rootEl){
    var scope=rootEl&&rootEl.querySelectorAll?rootEl:document;
    scope.querySelectorAll('a[download]').forEach(function(a){
      if(a.dataset.cpStoreSkip)return;
      var href=a.getAttribute('href')||'';
      if(!/^(blob:|data:)/.test(href))return;
      if(a.closest('#cpServerSave,#cpServerSaveMini'))return;
      /* 出力リンクが現れた／差し替わった＝作成完了。ログイン中なら自動保存する */
      if(anchorAutoSaved.get(a)!==href){
        anchorAutoSaved.set(a,href);
        (function(aa,hh){
          fetch(hh).then(function(r){return r.blob();})
            .then(function(blob){autoSave(blob,aa.getAttribute('download')||'converted');})
            .catch(function(){});
        })(a,href);
      }
    });
  }
  function watchAnchors(){
    removeManualSaveButtons();
    decorateAnchors(document);
    if(!window.MutationObserver)return;
    var pending=false;
    new MutationObserver(function(){
      if(pending)return;pending=true;
      setTimeout(function(){pending=false;removeManualSaveButtons();decorateAnchors(document);},300);
    }).observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['href','download']});
  }

  function init(){
    initLoginButton();
    renderProfilePage();
    removeManualSaveButtons();
    watchAnchors();
    if(workerUrl&&hasAuthHint()){
      // ログイン済みの場合だけ状態を復元して自動保存を有効にする（欄は出さない）
      ensureAuth().catch(function(){});
    }else if(workerUrl){
      // フラグ導入前にログインした既存ユーザー: IndexedDBに保持データがあれば復元する
      checkIndexedDbHint().then(function(has){
        if(has)ensureAuth().catch(function(){});
      });
    }
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);
  else init();
})();
