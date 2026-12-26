/* 変換ポケット「保存済みファイル（24時間）」
   - ダウンロードされた変換結果を、このブラウザ内の IndexedDB にだけ保存する（サーバー送信なし）
   - 保存から24時間で自動削除。合計200MBを超えたら古いものから削除して通知する
   - トップページに一覧（名前・サイズ・残り時間・再ダウンロード・削除・全削除）を表示
   - 個別ページでも共通で保存対象になる（a[download] の blob:/data: ダウンロードを捕捉）
   - GA へは固定文字列のイベント名だけを送る（ファイル名・内容は送らない） */
(function(){
  'use strict';
  if(!('indexedDB' in window))return;
  var DB_NAME='cp-store',STORE='files';
  var TTL=24*60*60*1000;                 // 24時間
  var LIMIT=200*1024*1024;               // 合計200MB
  var script=document.currentScript;
  var rootUrl=script&&script.src?script.src.replace(/assets\/cp-store\.js.*$/,''):'./';

  function ga(name){
    try{if(typeof window.gtag==='function')window.gtag('event',name);}catch(e){}
  }
  function esc(s){return String(s).replace(/[&<>"']/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
  function fmtSize(n){
    if(n<1024)return n+' B';
    if(n<1024*1024)return (n/1024).toFixed(1)+' KB';
    if(n<1024*1024*1024)return (n/1024/1024).toFixed(1)+' MB';
    return (n/1024/1024/1024).toFixed(2)+' GB';
  }
  function fmtRemain(ms){
    if(ms<=0)return 'まもなく削除';
    var m=Math.floor(ms/60000),h=Math.floor(m/60);
    if(h>=1)return 'あと'+h+'時間'+(m%60?String(m%60).padStart(2,'0')+'分':'');
    if(m>=1)return 'あと'+m+'分';
    return 'あと1分未満';
  }
  function toast(msg){
    var t=document.querySelector('.toast');
    if(t){t.textContent=msg;t.classList.add('show');
      clearTimeout(t._cpStoreTimer);t._cpStoreTimer=setTimeout(function(){t.classList.remove('show')},3600);return;}
    var el=document.getElementById('cpStoreToast');
    if(!el){
      el=document.createElement('div');el.id='cpStoreToast';el.setAttribute('role','status');el.setAttribute('aria-live','polite');
      el.style.cssText='position:fixed;left:50%;transform:translateX(-50%);bottom:22px;z-index:9999;max-width:min(92vw,460px);background:#0f172a;color:#fff;border-radius:12px;padding:12px 18px;font-size:14px;line-height:1.6;text-align:center;box-shadow:0 14px 36px rgba(15,23,42,.3);opacity:0;transition:opacity .2s;pointer-events:none';
      document.body.appendChild(el);
    }
    el.textContent=msg;el.style.opacity='1';
    clearTimeout(el._timer);el._timer=setTimeout(function(){el.style.opacity='0'},3600);
  }

  /* ===== IndexedDB ===== */
  var dbPromise=null;
  function openDb(){
    if(dbPromise)return dbPromise;
    dbPromise=new Promise(function(resolve,reject){
      var req=indexedDB.open(DB_NAME,1);
      req.onupgradeneeded=function(){
        var db=req.result;
        if(!db.objectStoreNames.contains(STORE)){
          var os=db.createObjectStore(STORE,{keyPath:'id'});
          os.createIndex('savedAt','savedAt');
        }
      };
      req.onsuccess=function(){resolve(req.result)};
      req.onerror=function(){reject(req.error)};
    });
    return dbPromise;
  }
  function tx(mode,fn){
    return openDb().then(function(db){
      return new Promise(function(resolve,reject){
        var t=db.transaction(STORE,mode);
        var out=fn(t.objectStore(STORE));
        t.oncomplete=function(){resolve(out&&out._value)};
        t.onerror=function(){reject(t.error)};
        t.onabort=function(){reject(t.error)};
      });
    });
  }
  function reqValue(req){
    var holder={_value:undefined};
    req.onsuccess=function(){holder._value=req.result};
    return holder;
  }
  function listAll(){
    return tx('readonly',function(os){return reqValue(os.getAll())})
      .then(function(v){return (v||[]).sort(function(a,b){return b.savedAt-a.savedAt})});
  }
  function put(rec){return tx('readwrite',function(os){os.put(rec);return null})}
  function remove(id){return tx('readwrite',function(os){os.delete(id);return null})}
  function clearAll(){return tx('readwrite',function(os){os.clear();return null})}

  /* 期限切れを削除して、残りを返す */
  function prune(){
    var now=Date.now();
    return listAll().then(function(items){
      var expired=items.filter(function(x){return now-x.savedAt>=TTL});
      return Promise.all(expired.map(function(x){return remove(x.id)})).then(function(){
        return items.filter(function(x){return now-x.savedAt<TTL});
      });
    });
  }

  /* ===== 保存 ===== */
  var saving=Promise.resolve();
  function saveBlob(blob,name){
    if(!blob||!name)return Promise.resolve(false);
    if(blob.size>LIMIT){
      toast('このファイルは200MBを超えるため、24時間保存の対象外です');
      ga('cp_store_skip_large');
      return Promise.resolve(false);
    }
    // 同時ダウンロードでも容量計算がずれないよう直列化
    saving=saving.then(function(){return doSave(blob,name)}).catch(function(){});
    return saving;
  }
  function doSave(blob,name){
    return prune().then(function(items){
      // 同じ名前・サイズの再ダウンロードは重複させず、新しい保存として置き換える
      var dup=items.filter(function(x){return x.name===name&&x.size===blob.size});
      var rest=items.filter(function(x){return dup.indexOf(x)<0});
      var total=rest.reduce(function(s,x){return s+x.size},0);
      var evicted=[];
      // 古いものから削除して上限内に収める
      var oldestFirst=rest.slice().sort(function(a,b){return a.savedAt-b.savedAt});
      while(total+blob.size>LIMIT&&oldestFirst.length){
        var old=oldestFirst.shift();
        evicted.push(old);total-=old.size;
      }
      var rec={
        id:Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,10),
        name:name,size:blob.size,type:blob.type||'application/octet-stream',
        savedAt:Date.now(),blob:blob
      };
      var ops=dup.concat(evicted).map(function(x){return remove(x.id)});
      return Promise.all(ops).then(function(){return put(rec)}).then(function(){
        ga('cp_store_save');
        if(evicted.length){
          toast('保存容量（200MB）の上限のため、古い保存ファイル'+evicted.length+'件を削除して保存しました');
          ga('cp_store_evict');
        }else{
          toast('「'+name+'」を24時間保存しました（トップページで再ダウンロードできます）');
        }
        renderList();
        return true;
      });
    }).catch(function(){
      toast('24時間保存に失敗しました（ブラウザの保存容量を確認してください）');
      ga('cp_store_error');
      return false;
    });
  }

  /* ダウンロード捕捉: 変換結果のダウンロード（blob:/data:）を保存対象にする。
     既存コードはDOM未接続のアンカーを click() するため document のイベントでは拾えない。
     そのため HTMLAnchorElement.prototype.click も包み、画面上のリンクの直接クリックは
     document 側で拾う（二重保存は WeakSet で防ぐ）。 */
  var handled=new WeakMap(); // アンカー -> 最後に保存した href（同じ要素の再利用にも対応）
  function captureAnchor(a){
    if(!a||!a.hasAttribute||!a.hasAttribute('download'))return;
    if(a.dataset&&a.dataset.cpStoreSkip)return;
    var href=a.getAttribute('href')||'';
    if(!/^(blob:|data:)/.test(href))return;
    if(handled.get(a)===href)return;
    handled.set(a,href);
    var name=a.getAttribute('download')||'converted';
    // revoke される前に取得する（既存コードは4秒後に revoke）
    fetch(href).then(function(r){return r.blob()}).then(function(blob){
      return saveBlob(blob,name);
    }).catch(function(){});
  }
  var origAnchorClick=HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click=function(){
    captureAnchor(this);
    return origAnchorClick.apply(this,arguments);
  };
  document.addEventListener('click',function(e){
    var a=e.target&&e.target.closest?e.target.closest('a[download]'):null;
    if(a)captureAnchor(a);
  },true);

  /* 公開API（将来、変換完了時点で直接保存したいツール用） */
  window.cpStoreSave=function(blob,name){return saveBlob(blob,name)};
  window.cpStoreList=function(){return prune()};
  window.cpStoreClear=function(){return clearAll().then(renderList)};

  /* ===== トップページの一覧 ===== */
  function isTop(){
    var parts=location.pathname.split('/').filter(Boolean);
    if(!parts.length)return true;
    return parts.length===1&&/^index\.html?$/i.test(parts[0]);
  }
  var DL='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 3v12M6 11l6 6 6-6M4 21h16"/></svg>';
  var TRASH='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>';
  var FILE='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/></svg>';

  function injectStyle(){
    if(document.getElementById('cpStoreStyle'))return;
    var st=document.createElement('style');st.id='cpStoreStyle';
    st.textContent=
      '.cpStore{max-width:1100px;margin:auto;padding:44px 20px 0}'+
      '.cpStore h2{font-size:25px;text-align:center}'+
      '.cpStore .lead{text-align:center;color:var(--sub,#64748b);margin:8px auto 20px;max-width:680px;line-height:1.7}'+
      '.cpStoreBox{background:var(--card,#fff);border:1px solid var(--line,#e2e8f0);border-radius:16px;padding:8px 18px;box-shadow:0 1px 3px rgba(15,23,42,.05),0 4px 14px rgba(15,23,42,.04)}'+
      '.cpStoreRow{display:flex;align-items:center;gap:12px;padding:13px 2px;border-bottom:1px solid var(--line,#e2e8f0)}'+
      '.cpStoreRow:last-child{border-bottom:none}'+
      '.cpStoreRow .ic{flex:none;width:36px;height:36px;display:grid;place-items:center;border-radius:10px;background:rgba(37,99,235,.08);color:var(--blue,#2563eb)}'+
      '.cpStoreRow .ic svg{width:19px;height:19px}'+
      '.cpStoreMeta{flex:1;min-width:0}'+
      '.cpStoreName{font-weight:700;color:var(--ink,#0f172a);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'+
      '.cpStoreSub{font-size:12.5px;color:var(--sub,#64748b);margin-top:2px}'+
      '.cpStoreBtn{display:inline-flex;align-items:center;gap:6px;border:1px solid var(--line,#e2e8f0);background:var(--card,#fff);color:var(--ink,#0f172a);border-radius:999px;padding:8px 14px;cursor:pointer;font-weight:700;font-size:13px;flex:none}'+
      '.cpStoreBtn svg{width:15px;height:15px}'+
      '.cpStoreBtn:hover{border-color:var(--blue,#2563eb);color:var(--blue,#2563eb)}'+
      '.cpStoreBtn.danger:hover{border-color:#dc2626;color:#dc2626}'+
      '.cpStoreEmpty{padding:22px 4px;text-align:center;color:var(--sub,#64748b);line-height:1.7}'+
      '.cpStoreFoot{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-top:14px}'+
      '.cpStoreUsage{font-size:13px;color:var(--sub,#64748b)}'+
      '@media(max-width:640px){.cpStoreRow{flex-wrap:wrap}.cpStoreMeta{flex-basis:calc(100% - 48px)}}';
    document.head.appendChild(st);
  }

  function ensureSection(){
    var box=document.getElementById('cpStore');
    if(box)return box;
    injectStyle();
    box=document.createElement('section');
    box.id='cpStore';box.className='cpStore';
    box.innerHTML=
      '<h2>保存済みファイル（24時間）</h2>'+
      '<p class="lead">ダウンロードした変換結果を、このブラウザの中だけに24時間保存します。サーバーには送信されません。24時間を過ぎると自動で削除されます（合計200MBまで）。</p>'+
      '<div class="cpStoreBox" id="cpStoreList"></div>'+
      '<div class="cpStoreFoot"><span class="cpStoreUsage" id="cpStoreUsage"></span>'+
      '<button type="button" class="cpStoreBtn danger" id="cpStoreClearAll">'+TRASH+'すべて削除</button></div>';
    var anchor=document.getElementById('search')||document.getElementById('popular')||document.querySelector('footer');
    if(anchor&&anchor.parentNode)anchor.parentNode.insertBefore(box,anchor);
    else document.body.appendChild(box);
    box.querySelector('#cpStoreClearAll').addEventListener('click',function(){
      prune().then(function(items){
        if(!items.length){toast('保存済みファイルはありません');return;}
        if(!confirm('保存済みファイル'+items.length+'件をすべて削除しますか？'))return;
        clearAll().then(function(){ga('cp_store_clear');toast('保存済みファイルをすべて削除しました');renderList();});
      });
    });
    return box;
  }

  function renderList(){
    if(!isTop())return Promise.resolve();
    var box=ensureSection();
    return prune().then(function(items){
      var list=box.querySelector('#cpStoreList');
      var usage=box.querySelector('#cpStoreUsage');
      var total=items.reduce(function(s,x){return s+x.size},0);
      usage.textContent=items.length?items.length+'件・合計 '+fmtSize(total)+' / 200 MB':'';
      box.querySelector('#cpStoreClearAll').style.display=items.length?'':'none';
      if(!items.length){
        list.innerHTML='<div class="cpStoreEmpty">まだ保存済みファイルはありません。<br>変換結果をダウンロードすると、ここに24時間保存されます。</div>';
        return;
      }
      var now=Date.now();
      list.innerHTML=items.map(function(x){
        return '<div class="cpStoreRow" data-id="'+esc(x.id)+'">'+
          '<span class="ic">'+FILE+'</span>'+
          '<span class="cpStoreMeta"><span class="cpStoreName" title="'+esc(x.name)+'">'+esc(x.name)+'</span>'+
          '<span class="cpStoreSub" style="display:block">'+fmtSize(x.size)+'・'+fmtRemain(TTL-(now-x.savedAt))+'で自動削除</span></span>'+
          '<button type="button" class="cpStoreBtn" data-act="dl">'+DL+'再ダウンロード</button>'+
          '<button type="button" class="cpStoreBtn danger" data-act="del" aria-label="'+esc(x.name)+'を削除">'+TRASH+'削除</button>'+
          '</div>';
      }).join('');
      list.querySelectorAll('.cpStoreRow').forEach(function(row){
        var id=row.getAttribute('data-id');
        var item=items.filter(function(x){return x.id===id})[0];
        row.querySelector('[data-act="dl"]').addEventListener('click',function(){
          var a=document.createElement('a');
          a.href=URL.createObjectURL(item.blob);
          a.download=item.name;
          a.dataset.cpStoreSkip='1'; // 再ダウンロードで保存し直さない（期限を延ばさない）
          document.body.appendChild(a);a.click();a.remove();
          setTimeout(function(){URL.revokeObjectURL(a.href)},4000);
          ga('cp_store_redownload');
        });
        row.querySelector('[data-act="del"]').addEventListener('click',function(){
          remove(id).then(function(){ga('cp_store_delete');toast('削除しました');renderList();});
        });
      });
    }).catch(function(){});
  }

  function init(){
    prune().then(function(){renderList()}).catch(function(){});
    // 残り時間表示と期限切れ削除を1分ごとに更新
    setInterval(function(){prune().then(function(){renderList()}).catch(function(){})},60000);
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);
  else init();
})();
