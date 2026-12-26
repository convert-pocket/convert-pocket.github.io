/* 変換ポケット「サーバー保存（1時間）」
   - Googleログイン（Firebase Auth）したユーザーが、変換ファイルをサーバー（Cloudflare Worker経由でFilebase）に1時間保存できる
   - キー類はサイトに置かない。保存前にはTurnstile認証（トークンはWorkerがサーバー検証）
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
  var authPromise=null,currentUser=null;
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
        auth.onAuthStateChanged(function(u){currentUser=u;renderAuth();if(u)refreshList();});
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

  /* ===== Turnstile（保存ごとに新しいトークンを取得し、Workerが検証） ===== */
  var tsPromise=null;
  function loadTurnstile(){
    if(window.turnstile&&window.turnstile.render)return Promise.resolve();
    if(!tsPromise){
      tsPromise=new Promise(function(resolve,reject){
        var s=document.createElement('script');
        s.src='https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
        s.async=true;s.defer=true;
        var timer=setTimeout(function(){tsPromise=null;reject(new Error('timeout'));},15000);
        s.onload=function(){clearTimeout(timer);resolve();};
        s.onerror=function(){clearTimeout(timer);tsPromise=null;reject(new Error('load'));};
        document.head.appendChild(s);
      });
    }
    return tsPromise;
  }
  function turnstileToken(){
    return loadTurnstile().then(function(){
      return new Promise(function(resolve,reject){
        var overlay=document.createElement('div');
        overlay.style.cssText='position:fixed;inset:0;z-index:10000;background:rgba(15,23,42,.55);display:grid;place-items:center;padding:18px';
        overlay.innerHTML='<div role="dialog" aria-modal="true" aria-label="ロボットでないことの確認" style="background:var(--card,#fff);color:var(--ink,#0f172a);border-radius:16px;padding:22px;max-width:380px;width:100%;text-align:center;box-shadow:0 18px 44px rgba(15,23,42,.3)">'+
          '<svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="var(--blue,#2563eb)" stroke-width="1.8" aria-hidden="true"><path d="M12 3l7 3v5c0 4.5-3 8.5-7 10-4-1.5-7-5.5-7-10V6z"/><path d="M9 12l2 2 4-4"/></svg>'+
          '<p style="font-weight:800;margin:10px 0 4px">ロボットでないことの確認</p>'+
          '<p style="color:var(--sub,#64748b);font-size:13.5px;line-height:1.7;margin:0 0 14px">サーバー保存の前に確認をお願いします。<br>認証にはCloudflare Turnstileを使用しています。</p>'+
          '<div class="cpSrvTs" style="display:flex;justify-content:center;min-height:65px"></div>'+
          '<p class="cpSrvTsErr" style="color:#dc2626;font-size:13px;min-height:18px;margin:8px 0"></p>'+
          '<button type="button" class="cpSrvCancel" style="border:1px solid var(--line,#e2e8f0);background:transparent;color:inherit;border-radius:999px;padding:8px 18px;cursor:pointer;font-weight:700">キャンセル</button></div>';
        document.body.appendChild(overlay);
        var widgetId=null,done=false;
        function finish(fn,val){
          if(done)return;done=true;
          if(widgetId!==null&&window.turnstile&&window.turnstile.remove){try{window.turnstile.remove(widgetId);}catch(e){}}
          overlay.remove();fn(val);
        }
        overlay.querySelector('.cpSrvCancel').addEventListener('click',function(){
          ga('server_save_turnstile_cancel');
          finish(reject,new Error('cancelled'));
        });
        overlay.addEventListener('click',function(e){if(e.target===overlay)finish(reject,new Error('cancelled'));});
        var dark=document.documentElement.getAttribute('data-theme')==='dark'||
          (window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches);
        widgetId=window.turnstile.render(overlay.querySelector('.cpSrvTs'),{
          sitekey:cfg.turnstileSiteKey,
          theme:dark?'dark':'light',
          callback:function(token){ga('server_save_turnstile_pass');finish(resolve,token);},
          'error-callback':function(){
            overlay.querySelector('.cpSrvTsErr').textContent='認証でエラーが発生しました。もう一度お試しください。';
            ga('server_save_turnstile_error');
          },
          'expired-callback':function(){
            overlay.querySelector('.cpSrvTsErr').textContent='認証の有効期限が切れました。もう一度確認してください。';
          }
        });
      });
    });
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
  function saveToServer(blob,name){
    if(!workerUrl){toast('サーバー保存は準備中です');return Promise.resolve(false);}
    if(!currentUser){toast('サーバー保存にはGoogleログインが必要です');login();return Promise.resolve(false);}
    if(blob.size>MAX){toast('25MBを超えるファイルはサーバー保存できません');ga('server_save_skip_large');return Promise.resolve(false);}
    return turnstileToken().then(function(ts){
      return api('/upload',{
        method:'POST',
        headers:{'Content-Type':blob.type||'application/octet-stream','X-File-Name':name,'X-Turnstile-Token':ts},
        body:blob
      });
    }).then(function(res){return res.json();}).then(function(){
      ga('server_save_upload');
      toast('「'+name+'」をサーバーに1時間保存しました');
      refreshList();
      return true;
    }).catch(function(e){
      if(e&&e.message==='cancelled'){toast('保存をキャンセルしました');return false;}
      toast((e&&e.message)||'サーバー保存に失敗しました');
      ga('server_save_error');
      return false;
    });
  }
  window.cpServerSave=function(blob,name){return saveToServer(blob,name);};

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
  var DL='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 3v12M6 11l6 6 6-6M4 21h16"/></svg>';
  var TRASH='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>';
  var FILE='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/></svg>';
  var CLOUD='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M17.5 19a4.5 4.5 0 0 0 .4-8.98A6 6 0 0 0 6.2 11.6 4 4 0 0 0 7 19z"/><path d="M12 12v7M8.5 15.5L12 12l3.5 3.5"/></svg>';

  function injectStyle(){
    if(document.getElementById('cpSrvStyle'))return;
    var st=document.createElement('style');st.id='cpSrvStyle';
    st.textContent=
      '.cpSrv{max-width:1100px;margin:auto;padding:44px 20px 0}'+
      '.cpSrv h2{font-size:25px;text-align:center}'+
      '.cpSrv .lead{text-align:center;color:var(--sub,#64748b);margin:8px auto 20px;max-width:680px;line-height:1.7}'+
      '.cpSrvBox{background:var(--card,#fff);border:1px solid var(--line,#e2e8f0);border-radius:16px;padding:18px;box-shadow:0 1px 3px rgba(15,23,42,.05),0 4px 14px rgba(15,23,42,.04)}'+
      '.cpSrvAuth{display:flex;align-items:center;gap:12px;flex-wrap:wrap;justify-content:center;margin-bottom:14px}'+
      '.cpSrvWho{color:var(--sub,#64748b);font-size:13.5px}'+
      '.cpSrvRow{display:flex;align-items:center;gap:12px;padding:13px 2px;border-top:1px solid var(--line,#e2e8f0)}'+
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
      '@media(max-width:640px){.cpSrvRow{flex-wrap:wrap}.cpSrvMeta{flex-basis:calc(100% - 48px)}}';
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
      '<p class="lead">Googleログインすると、変換ファイルをサーバーに1時間だけ保存して、別の端末からもダウンロードできます（1ファイル25MBまで・20件・合計100MBまで）。1時間を過ぎると自動で削除されます。</p>'+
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
  function renderAuth(){
    if(!isTop())return;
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
  function renderLast(){
    if(!isTop())return;
    var box=document.getElementById('cpServerSave');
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
        'サーバーに保存済みのファイルはありません。<br>変換結果をダウンロードすると、ここから1時間保存できます。':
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
    if(!isTop())return;
    ensureSection();
    renderAuth();
    renderList([]);
    if(workerUrl){
      // ログイン状態を復元して一覧を出す（未ログインでもエラーにはしない）
      ensureAuth().catch(function(){});
      setInterval(function(){if(currentUser)refreshList();},60000);
    }
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);
  else init();
})();
