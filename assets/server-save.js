/* 変換ポケット「サーバー保存（1時間）」
   - Googleログイン（Firebase Auth）したユーザーが、ファイルをサーバー（Cloudflare Worker経由でFilebase）に1時間保存できる（変換結果・各ツールページの出力）
   - ログイン中は変換・作成完了時に自動で保存する（未ログイン時は自動保存もログイン誘導もしない）
   - キー類はサイトに置かない。Googleログイン必須のためロボット認証は行わない
   - GAへは固定文字列のイベント名だけを送る（ファイル名・内容・メールアドレスは送らない）
   - 「サーバー保存（1時間）」の欄・セクションは表示しない（自動保存のみ。ログイン済みの場合だけ動く） */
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
  function hasAuthHint(){
    try{
      for(var i=0;i<localStorage.length;i++){
        if(/^firebase:authUser:/.test(localStorage.key(i)||''))return true;
      }
    }catch(e){}
    return false;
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
        auth.onAuthStateChanged(function(u){
          currentUser=u;authResolved=true;removeServerSaveSections();
          if(u&&pendingSave){var ps=pendingSave;pendingSave=null;saveToServer(ps.blob,ps.name);}
        });
        return auth;
      });
    return authPromise;
  }
  function login(){
    ensureAuth().then(function(auth){
      var provider=new window.firebase.auth.GoogleAuthProvider();
      return auth.signInWithPopup(provider);
    }).then(function(){ga('server_save_login');toast('ログインしました');})
      .catch(function(){toast('ログインに失敗しました。もう一度お試しください');});
  }
  function logout(){
    ensureAuth().then(function(auth){return auth.signOut();})
      .then(function(){ga('server_save_logout');toast('ログアウトしました');})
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
    removeManualSaveButtons();
    watchAnchors();
    if(workerUrl&&hasAuthHint()){
      // ログイン済みの場合だけ状態を復元して自動保存を有効にする（欄は出さない）
      ensureAuth().catch(function(){});
    }
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);
  else init();
})();
