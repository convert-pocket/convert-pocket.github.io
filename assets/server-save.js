/* 変換ポケット「サーバー保存（1時間）」
   - Googleログイン（Firebase Auth）したユーザーが、ファイルをサーバー（Cloudflare Worker経由でFilebase）に1時間保存できる（変換結果・各ツールページの出力）
   - ログイン中は変換・作成完了時に自動で保存する（未ログイン時は自動保存もログイン誘導もしない）
   - キー類はサイトに置かない。Googleログイン必須のためロボット認証は行わない
   - GAへは固定文字列のイベント名だけを送る（ファイル名・内容・メールアドレスは送らない） */
(function(){
  'use strict';
  var cfg=window.CP_SERVER_SAVE_CONFIG||{};
  var workerUrl=(cfg.workerUrl||'').replace(/\/$/,'');
  var MAX=25*1024*1024;

  function ga(name){try{if(typeof window.gtag==='function')window.gtag('event',name);}catch(e){}}
  function esc(s){return String(s).replace(/[&<>\"']/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
  function fmtSize(n){
    if(n<1024)return n+' B';
    if(n<1024*1024)return (n/1024).toFixed(1)+' KB';
    return (n/1024/1024).toFixed(1)+' MB';
  }
  function fmtRemain(ms){
    if(ms<=0)return 'まもなく削除';
    var m=Math.floor(ms/60000);
    if(m>=1)return 'あと'+m+'分';
    return 'あと1分未満';
  }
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

  /* ===== 直近のダウンロード捕捉（保存候補） ===== */
  var lastFile=null; // {blob,name}
  var handled=new WeakMap();
  function captureAnchor(a){
    if(!a||!a.hasAttribute||!a.hasAttribute('download'))return;
    if(a.dataset&&a.dataset.cpStoreSkip)return;
    var href=a.getAttribute('href')||'';
    if(!/^(blob:|data:)/.test(href))return;
    if(handled.get(a)===href)return;
    handled.set(a,href);
    var name=a.getAttribute('download')||'converted';
    fetch(href).then(function(r){return r.blob()}).then(function(blob){
      lastFile={blob:blob,name:name};
      renderLast();
    }).catch(function(){});
  }
  var origClick=HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click=function(){
    captureAnchor(this);
    return origClick.apply(this,arguments);
  };
  document.addEventListener('click',function(e){
    var a=e.target&&e.target.closest?e.target.closest('a[download]'):null;
    if(a)captureAnchor(a);
  },true);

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
          currentUser=u;authResolved=true;renderAuth();if(u)refreshList();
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
      .then(function(){ga('server_save_logout');toast('ログアウトしました');renderList([]);})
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
      refreshList();
      return true;
    }).catch(function(e){
      savingBlobs.delete(blob);
      toast(auto?'自動保存に失敗しました（「サーバーに保存」ボタンから保存できます）':((e&&e.message)||'サーバー保存に失敗しました'));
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
  /* ダウンロードボタンの横に置く「サーバーに保存（1時間）」ボタン。
     ダウンロードしなくても保存できる。未ログインならその場でログインへ誘導する。 */
  function makeServerSaveButton(getter){
    injectStyle();
    var b=document.createElement('button');
    b.type='button';b.className='cpSrvBtn cpSrvInline';
    b.innerHTML=CLOUD+'サーバーに保存（1時間）';
    b.addEventListener('click',function(){
      var item=null;
      try{item=typeof getter==='function'?getter():getter;}catch(e){}
      if(!item||!item.blob){toast('保存できるファイルがまだありません');return;}
      saveToServer(item.blob,item.name||'converted');
    });
    /* 結果行にボタンが付いた＝変換・作成完了。ログイン中なら自動保存する */
    setTimeout(function(){
      var item=null;
      try{item=typeof getter==='function'?getter():getter;}catch(e){}
      if(item&&item.blob&&typeof item.blob.size==='number')autoSave(item.blob,item.name||'converted');
    },0);
    return b;
  }
  window.cpServerSaveButton=makeServerSaveButton;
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
      if(a.dataset.cpSrvDecorated)return;
      a.dataset.cpSrvDecorated='1';
      var btn=makeServerSaveButton(function(){
        return fetch(a.href).then(function(r){return r.blob();})
          .then(function(blob){return {blob:blob,name:a.getAttribute('download')||'converted'};});
      });
      // getterがPromiseの場合は解決してから保存する
      btn.onclick=function(){
        fetch(a.href).then(function(r){return r.blob();})
          .then(function(blob){saveToServer(blob,a.getAttribute('download')||'converted');})
          .catch(function(){toast('ファイルを読み取れませんでした');});
      };
      btn.style.marginLeft='8px';
      if(a.parentNode)a.parentNode.insertBefore(btn,a.nextSibling);
    });
  }
  function watchAnchors(){
    decorateAnchors(document);
    if(!window.MutationObserver)return;
    var pending=false;
    new MutationObserver(function(){
      if(pending)return;pending=true;
      setTimeout(function(){pending=false;decorateAnchors(document);},300);
    }).observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['href','download']});
  }

  function refreshList(){
    if(!workerUrl||!currentUser){renderList([]);return Promise.resolve();}
    return api('/list').then(function(r){return r.json();})
      .then(function(d){renderList(d.files||[]);})
      .catch(function(){renderList(null);});
  }

  /* ===== トップページUI ===== */
  function isTop(){
    var parts=location.pathname.split('/').filter(Boolean);
    if(!parts.length)return true;
    return parts.length===1&&/^index\.html?$/i.test(parts[0]);
  }
  var DL='<svg viewBox="0 0 512 512" width="18" height="18" aria-hidden="true"><path d="M389.777,250.615c-67.319,0-121.881,54.566-121.881,121.885s54.562,121.881,121.881,121.881 S511.658,439.819,511.658,372.5S457.096,250.615,389.777,250.615z M430.531,365.315l18.292-16.723v35.889l-59.046,54.477 l-59.13-54.477l0.085-36.031l26.8,24.754l18.296,17.054v-0.146l0.158,0.142v-84.211h27.496v50.154l-0.108,33.946l0.108-0.1v0.211 L430.531,365.315z" fill="currentColor"/><path d="M261.934,466.311H54.85c-4.804,0-8.823-3.938-8.823-8.819V54.427c0-4.804,4.019-8.742,8.823-8.742h228.669 c4.881,0,8.819,3.938,8.819,8.742v51.2c0,9.219,7.485,16.7,16.7,16.7h51.2c4.804,0,8.742,3.938,8.742,8.822v73.642l-0.023,10.327 c0.008,0,0.015,0,0.023-0.004v0.162c6.777-0.946,13.785-1.419,20.796-1.419c7.97,0,15.719,0.612,23.338,1.781 c0.458,0.081,0.938,0.104,1.397,0.189v-0.019c0.05,0.007,0.103,0.011,0.158,0.019v-99.485c0-4.493-1.735-8.666-4.885-11.815 L310.142,4.881C306.993,1.73,302.815,0,298.327,0H17.042c-9.215,0-16.7,7.481-16.7,16.619V495.3c0,9.215,7.485,16.7,16.7 h297.354C293.681,500.815,275.8,485.138,261.934,466.311z" fill="currentColor"/><path d="M121.138,183.796h108.115c7.693,0,13.946-6.254,13.946-13.938c0-7.692-6.254-13.946-13.946-13.946H121.138 c-7.692,0-13.946,6.254-13.946,13.946C107.193,177.542,113.446,183.796,121.138,183.796z" fill="currentColor"/><path d="M293.915,242.058H121.173c-7.719,0-13.942,6.223-13.942,13.942c0,7.638,6.222,13.942,13.942h147.693 c5.988-7.093,12.604-13.627,19.692-19.534c1.496-1.262,2.996-2.442,4.57-3.623c1.454-1.123,2.977-2.208,4.492-3.238 c0.27-0.15,0.531-0.346,0.8-0.477c-0.03-0.016-0.077-0.008-0.107-0.023c0.058-0.038,0.115-0.085,0.173-0.123 C297.066,242.292,295.493,242.058,293.915,242.058z" fill="currentColor"/><path d="M121.173,323.977c-7.719,0-13.942,6.223-13.942,13.942c0,7.638,6.222,13.942,13.942,13.942h111.304 c1.096-8.381,2.97-16.477,5.335-24.377c0.35-1.104,0.584-2.262,0.965-3.35h-0.042c0.016-0.05,0.023-0.107,0.042-0.158H121.173z" fill="currentColor"/></svg>';
  var TRASH='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>';
  var FILE='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/></svg>';
  var CLOUD='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M17.5 19a4.5 4.5 0 0 0 .4-8.98A6 6 0 0 0 6.2 11.6 4 4 0 0 0 7 19z"/><path d="M12 12v7M8.5 15.5L12 12l3.5 3.5"/></svg>';

  function injectStyle(){
    if(document.getElementById('cpSrvStyle'))return;
    var st=document.createElement('style');st.id='cpSrvStyle';
    st.textContent=
      '.cpSrv{display:block;width:100%;grid-column:1/-1;clear:both;box-sizing:border-box;max-width:1100px;margin:auto;padding:44px 20px 0}'+
      '.cpSrv h2{font-size:25px;text-align:center}'+
      '.cpSrv .lead{text-align:center;color:var(--sub,#64748b);margin:8px auto 20px;max-width:680px;line-height:1.7}'+
      '.cpSrvBox{background:var(--card,#fff);border:1px solid var(--line,#e2e8f0);border-radius:16px;padding:18px;box-shadow:0 1px 3px rgba(15,23,42,.05),0 4px 14px rgba(15,23,42,.04)}'+
      '.cpSrvAuth{display:flex;align-items:center;gap:12px;flex-wrap:wrap;justify-content:center;margin-bottom:14px}'+
      '.cpSrvWho{color:var(--sub,#64748b);font-size:13.5px}'+
      '.cpSrvRow{display:flex;width:100%;box-sizing:border-box;align-items:center;gap:12px;padding:13px 2px;border-top:1px solid var(--line,#e2e8f0)}'+'#cpSrvList,#cpSrvLast{display:block;width:100%}'+
      '.cpSrvRow .ic{flex:none;width:36px;height:36px;display:grid;place-items:center;border-radius:10px;background:rgba(37,99,235,.08);color:var(--blue,#2563eb)}'+
      '.cpSrvRow .ic svg{width:19px;height:19px}'+
      '.cpSrvMeta{flex:1;min-width:0}'+
      '.cpSrvName{font-weight:700;color:var(--ink,#0f172a);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'+
      '.cpSrvSub{font-size:12.5px;color:var(--sub,#64748b);margin-top:2px}'+
      '.cpSrvBtn{display:inline-flex;align-items:center;gap:6px;border:1px solid var(--line,#e2e8f0);background:var(--card,#fff);color:var(--ink,#0f172a);border-radius:999px;padding:8px 14px;cursor:pointer;font-weight:700;font-size:13px;flex:none}'+
      '.cpSrvBtn svg{width:15px;height:15px}'+
      '.cpSrvBtn:hover{border-color:var(--blue,#2563eb);color:var(--blue,#2563eb)}'+
      '.cpSrvBtn.primary{background:var(--blue,#2563eb);border-color:var(--blue,#2563eb);color:#fff}'+
      '.cpSrvBtn.primary:hover{color:#fff;opacity:.92}'+
      '.cpSrvBtn.danger:hover{border-color:#dc2626;color:#dc2626}'+
      '.cpSrvBtn[disabled]{opacity:.5;cursor:not-allowed}'+
      '.cpSrvEmpty{padding:18px 4px;text-align:center;color:var(--sub,#64748b);line-height:1.7;border-top:1px solid var(--line,#e2e8f0)}'+
      '.cpSrvFoot{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-top:14px}'+
      '.cpSrvUsage{font-size:13px;color:var(--sub,#64748b)}'+
      '.cpSrvMini{display:block;width:100%;grid-column:1/-1;clear:both;box-sizing:border-box;max-width:1100px;margin:26px auto 0;padding:0 20px}'+
      '.cpSrvMiniBox{background:var(--card,#fff);border:1px solid var(--line,#e2e8f0);border-radius:16px;padding:16px 18px;box-shadow:0 1px 3px rgba(15,23,42,.05),0 4px 14px rgba(15,23,42,.04)}'+
      '.cpSrvMiniHead{display:flex;align-items:center;gap:10px;flex-wrap:wrap}'+
      '.cpSrvMiniHead h2{font-size:17px;margin:0}'+
      '.cpSrvMiniHead .cpSrvWho{flex:1}'+
      '@media(max-width:640px){.cpSrv,.cpSrvMini{padding-left:14px;padding-right:14px}.cpSrvRow{flex-wrap:wrap}.cpSrvMeta{flex-basis:calc(100% - 48px)}.cpSrvRow .cpSrvBtn{flex:1;justify-content:center}}';
    document.head.appendChild(st);
  }
  function ensureSection(){
    var box=document.getElementById('cpServerSave');
    if(box)return box;
    injectStyle();
    box=document.createElement('section');
    box.id='cpServerSave';box.className='cpSrv';
    box.innerHTML=
      '<h2>サーバー保存（1時間）</h2>'+
      '<p class="lead">Googleログインすると、変換・作成したファイルが自動でサーバーに1時間だけ保存され、別の端末からもダウンロードできます（1ファイル25MBまで・20件・合計100MBまで）。1時間を過ぎると自動で削除されます。未ログイン時は自動保存されません。</p>'+
      '<div class="cpSrvBox">'+
        '<div class="cpSrvAuth" id="cpSrvAuth"></div>'+
        '<div id="cpSrvLast"></div>'+
        '<div id="cpSrvList"></div>'+
      '</div>'+
      '<div class="cpSrvFoot"><span class="cpSrvUsage" id="cpSrvUsage"></span>'+
      '<button type="button" class="cpSrvBtn danger" id="cpSrvClearAll" style="display:none">'+TRASH+'すべて削除</button></div>';
    var store=document.getElementById('cpStore');
    var anchor=document.getElementById('search')||document.getElementById('popular')||document.querySelector('footer');
    if(store&&store.parentNode)store.parentNode.insertBefore(box,store.nextSibling);
    else if(anchor&&anchor.parentNode)anchor.parentNode.insertBefore(box,anchor);
    else document.body.appendChild(box);
    box.querySelector('#cpSrvClearAll').addEventListener('click',function(){
      if(!confirm('サーバー保存したファイルをすべて削除しますか？'))return;
      api('/all',{method:'DELETE'}).then(function(){
        ga('server_save_clear');toast('すべて削除しました');refreshList();
      }).catch(function(e){toast(e.message||'削除に失敗しました');});
    });
    return box;
  }
  function isExcludedPage(){
    return /(^|\/)(privacy|terms|licenses)(\.html)?\/?$/.test(location.pathname)||
      /\/(contact|guide|formats|tools)(\/|$)/.test(location.pathname);
  }
  function ensureMini(){
    var box=document.getElementById('cpServerSaveMini');
    if(box)return box;
    injectStyle();
    box=document.createElement('section');
    box.id='cpServerSaveMini';box.className='cpSrvMini';
    box.innerHTML='<div class="cpSrvMiniBox">'+
      '<div class="cpSrvMiniHead"><h2>サーバーに保存（1時間）</h2><span class="cpSrvWho" id="cpSrvMiniWho"></span>'+
      '<span id="cpSrvMiniAuth"></span></div>'+
      '<p class="cpSrvWho" style="margin:8px 0 0">ログイン中は、このツールの出力が自動でサーバーに1時間保存され、別の端末からもダウンロードできます（1ファイル25MBまで）。未ログイン時は自動保存されません。</p>'+
      '<div id="cpSrvLast"></div></div>';
    var toolBox=document.querySelector('.toolBox,.qrBox,.framesBox,main');
    var footer=document.querySelector('footer');
    if(toolBox&&toolBox.parentNode&&toolBox.tagName!=='MAIN')toolBox.parentNode.insertBefore(box,toolBox.nextSibling);
    else if(footer&&footer.parentNode)footer.parentNode.insertBefore(box,footer);
    else document.body.appendChild(box);
    return box;
  }
  function renderAuth(){
    if(!isTop()){if(!isExcludedPage()){renderMiniAuth();renderLast();}return;}
    var box=ensureSection();
    var el=box.querySelector('#cpSrvAuth');
    if(!workerUrl){
      el.innerHTML='<span class="cpSrvWho">サーバー保存は準備中です</span>';
      return;
    }
    if(currentUser){
      el.innerHTML='<span class="cpSrvWho">'+esc(currentUser.displayName||currentUser.email||'ログイン中')+' でログイン中</span>'+
        '<button type="button" class="cpSrvBtn" id="cpSrvLogout">ログアウト</button>';
      el.querySelector('#cpSrvLogout').addEventListener('click',logout);
    }else{
      el.innerHTML='<button type="button" class="cpSrvBtn primary" id="cpSrvLogin">Googleでログイン</button>'+
        '<span class="cpSrvWho">ログインするとサーバー保存が使えます</span>';
      el.querySelector('#cpSrvLogin').addEventListener('click',login);
    }
    renderLast();
  }
  function renderMiniAuth(){
    var box=ensureMini();
    var who=box.querySelector('#cpSrvMiniWho'),auth=box.querySelector('#cpSrvMiniAuth');
    if(!workerUrl){who.textContent='サーバー保存は準備中です';auth.innerHTML='';return;}
    if(currentUser){
      who.textContent=(currentUser.displayName||currentUser.email||'ログイン中')+' でログイン中';
      auth.innerHTML='<button type="button" class="cpSrvBtn" id="cpSrvMiniLogout">ログアウト</button>';
      auth.querySelector('#cpSrvMiniLogout').addEventListener('click',logout);
    }else{
      who.textContent='Googleログインすると使えます';
      auth.innerHTML='<button type="button" class="cpSrvBtn primary" id="cpSrvMiniLogin">Googleでログイン</button>';
      auth.querySelector('#cpSrvMiniLogin').addEventListener('click',login);
    }
  }
  function renderLast(){
    var box=document.getElementById(isTop()?'cpServerSave':'cpServerSaveMini');
    if(!box)return;
    var el=box.querySelector('#cpSrvLast');
    if(!lastFile){el.innerHTML='';return;}
    el.innerHTML='<div class="cpSrvRow"><span class="ic">'+FILE+'</span>'+
      '<span class="cpSrvMeta"><span class="cpSrvName" title="'+esc(lastFile.name)+'">'+esc(lastFile.name)+'</span>'+
      '<span class="cpSrvSub" style="display:block">直近のダウンロード・'+fmtSize(lastFile.blob.size)+'</span></span>'+
      '<button type="button" class="cpSrvBtn primary" id="cpSrvSaveLast">'+CLOUD+'サーバーに1時間保存</button></div>';
    el.querySelector('#cpSrvSaveLast').addEventListener('click',function(){
      saveToServer(lastFile.blob,lastFile.name);
    });
  }
  function renderList(files){
    if(!isTop())return;
    var box=ensureSection();
    var list=box.querySelector('#cpSrvList');
    var usage=box.querySelector('#cpSrvUsage');
    var clearBtn=box.querySelector('#cpSrvClearAll');
    if(files===null){
      list.innerHTML='<div class="cpSrvEmpty">保存済みファイルの取得に失敗しました。</div>';
      usage.textContent='';clearBtn.style.display='none';return;
    }
    var total=files.reduce(function(s,x){return s+x.size;},0);
    usage.textContent=files.length?files.length+'件・合計 '+fmtSize(total)+' / 100 MB':'';
    clearBtn.style.display=files.length?'':'none';
    if(!files.length){
      list.innerHTML='<div class="cpSrvEmpty">'+(currentUser?
        'サーバーに保存済みのファイルはありません。<br>変換・作成すると自動でここに1時間保存されます。':
        'Googleログインすると、保存済みファイルがここに表示されます。')+'</div>';
      return;
    }
    var now=Date.now();
    list.innerHTML=files.map(function(x){
      return '<div class="cpSrvRow" data-id="'+esc(x.id)+'">'+
        '<span class="ic">'+FILE+'</span>'+
        '<span class="cpSrvMeta"><span class="cpSrvName" title="'+esc(x.name)+'">'+esc(x.name)+'</span>'+
        '<span class="cpSrvSub" style="display:block">'+fmtSize(x.size)+'・'+fmtRemain(x.expiresAt-now)+'で自動削除</span></span>'+
        '<button type="button" class="cpSrvBtn" data-act="dl">'+DL+'ダウンロード</button>'+
        '<button type="button" class="cpSrvBtn danger" data-act="del" aria-label="'+esc(x.name)+'を削除">'+TRASH+'削除</button>'+
        '</div>';
    }).join('');
    list.querySelectorAll('.cpSrvRow').forEach(function(row){
      var id=row.getAttribute('data-id');
      var item=files.filter(function(x){return x.id===id;})[0];
      row.querySelector('[data-act="dl"]').addEventListener('click',function(){
        api('/download?id='+encodeURIComponent(id)).then(function(r){return r.blob();})
          .then(function(blob){
            var a=document.createElement('a');
            a.href=URL.createObjectURL(blob);a.download=item.name;
            a.dataset.cpStoreSkip='1';
            document.body.appendChild(a);a.click();a.remove();
            setTimeout(function(){URL.revokeObjectURL(a.href);},4000);
            ga('server_save_download');
          }).catch(function(e){toast(e.message||'ダウンロードに失敗しました');refreshList();});
      });
      row.querySelector('[data-act="del"]').addEventListener('click',function(){
        api('/file?id='+encodeURIComponent(id),{method:'DELETE'}).then(function(){
          ga('server_save_delete');toast('削除しました');refreshList();
        }).catch(function(e){toast(e.message||'削除に失敗しました');});
      });
    });
  }

  function init(){
    if(isTop()){
      ensureSection();
      renderAuth();
      renderList([]);
    }else if(!isExcludedPage()){
      ensureMini();
      renderAuth();
    }
    watchAnchors();
    if(workerUrl){
      // ログイン状態を復元する（トップ・ツールページ共通。未ログインでもエラーにはしない）
      // 過去にログインした形跡がある場合のみFirebase SDKを読み込む（未使用ページを重くしない）
      if(isTop()||hasAuthHint())ensureAuth().catch(function(){});
      if(isTop())setInterval(function(){if(currentUser)refreshList();},60000);
    }
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);
  else init();
})();
