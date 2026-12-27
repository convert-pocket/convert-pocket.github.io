/* クラウドから開く（Google Drive / Dropbox）
   - Google Drive: GISトークンクライアントで drive.readonly スコープを取得し、
     Drive API v3 の files.list で一覧表示 → 選択ファイルを alt=media で取得してジョブに追加
   - Dropbox: Chooser（dropins.js、App keyのみ）で選択 → 直接リンクから取得してジョブに追加
   - 既存 cloud-save-config.js の clientId / appKey を再利用（キー新規追加なし）
   - アクセストークンはメモリ内のみ。GAには固定文字列イベントのみ */
(function () {
  'use strict';
  var cfg = window.CP_CLOUD_SAVE_CONFIG || {};
  var gCfg = cfg.google || {};
  var dCfg = cfg.dropbox || {};
  var GIS_SRC = 'https://accounts.google.com/gsi/client';
  var DROPINS_SRC = 'https://www.dropbox.com/static/api/2/dropins.js';
  var DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.readonly';

  var gisPromise = null, dropinsPromise = null;
  var driveToken = null, driveTokenExp = 0;

  function toast(msg) {
    var t = document.querySelector('#toast');
    if (!t) { t = document.createElement('div'); t.id = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
    t.textContent = msg; t.classList.add('show');
    setTimeout(function () { t.classList.remove('show'); }, 3600);
  }
  function ga(name) { try { if (window.gtag) gtag('event', name); } catch (e) {} }
  function loadScript(src, attrs) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = src; s.async = true;
      if (attrs) for (var k in attrs) s.setAttribute(k, attrs[k]);
      s.onload = resolve;
      s.onerror = function () { reject(new Error('script load failed')); };
      document.head.appendChild(s);
      setTimeout(function () { reject(new Error('timeout')); }, 20000);
    });
  }
  function addBlob(name, blob) {
    var file = new File([blob], name, { type: blob.type || '' });
    if (typeof window.cpAddFiles === 'function') { window.cpAddFiles([file]); return true; }
    return false;
  }

  /* ---------- Google Drive ---------- */
  function driveAuth() {
    if (driveToken && Date.now() < driveTokenExp - 60000) return Promise.resolve(driveToken);
    if (!gCfg.clientId) return Promise.reject(new Error('not-configured'));
    if (!gisPromise) gisPromise = loadScript(GIS_SRC);
    return gisPromise.then(function () {
      return new Promise(function (resolve, reject) {
        if (!window.google || !google.accounts || !google.accounts.oauth2) { reject(new Error('gis-unavailable')); return; }
        var client = google.accounts.oauth2.initTokenClient({
          client_id: gCfg.clientId, scope: DRIVE_SCOPE,
          callback: function (resp) {
            if (resp && resp.access_token) {
              driveToken = resp.access_token;
              driveTokenExp = Date.now() + (Number(resp.expires_in || 3600) * 1000);
              resolve(driveToken);
            } else reject(new Error('auth-denied'));
          },
          error_callback: function () { reject(new Error('auth-error')); }
        });
        client.requestAccessToken();
      });
    });
  }
  function driveList(token, query) {
    var q = "trashed=false and mimeType!='application/vnd.google-apps.folder'";
    if (query) q += " and name contains '" + query.replace(/'/g, "\\'") + "'";
    var url = 'https://www.googleapis.com/drive/v3/files?pageSize=50&orderBy=modifiedTime desc'
      + '&fields=files(id,name,mimeType,size,modifiedTime)&q=' + encodeURIComponent(q);
    return fetch(url, { headers: { Authorization: 'Bearer ' + token } }).then(function (r) {
      if (!r.ok) throw new Error('list-' + r.status);
      return r.json();
    }).then(function (j) { return j.files || []; });
  }
  function driveDownload(token, f) {
    var isGoogleDoc = /^application\/vnd\.google-apps\./.test(f.mimeType || '');
    var url, name = f.name;
    if (isGoogleDoc) {
      var exp = { 'application/vnd.google-apps.document': ['application/pdf', '.pdf'],
                  'application/vnd.google-apps.spreadsheet': ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '.xlsx'],
                  'application/vnd.google-apps.presentation': ['application/pdf', '.pdf'] }[f.mimeType];
      if (!exp) return Promise.reject(new Error('unsupported-google-doc'));
      url = 'https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(f.id) + '/export?mimeType=' + encodeURIComponent(exp[0]);
      if (!/\.[^.]+$/.test(name)) name += exp[1];
    } else {
      url = 'https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(f.id) + '?alt=media';
    }
    return fetch(url, { headers: { Authorization: 'Bearer ' + token } }).then(function (r) {
      if (!r.ok) throw new Error('download-' + r.status);
      return r.blob();
    }).then(function (blob) { return { name: name, blob: blob }; });
  }
  function fmtSize(n) {
    n = Number(n || 0); if (!n) return '';
    if (n < 1024) return n + ' B';
    if (n < 1048576) return (n / 1024).toFixed(1) + ' KB';
    return (n / 1048576).toFixed(1) + ' MB';
  }
  function openDrivePicker() {
    if (!gCfg.clientId) { toast('Google Drive連携が設定されていません'); return; }
    ga('cloud_open_drive');
    toast('Google Driveに接続しています…');
    driveAuth().then(function (token) { return driveList(token, '').then(function (files) { showDriveModal(token, files); }); })
      .catch(function (e) {
        ga('cloud_open_drive_error');
        toast(e && e.message === 'auth-denied' || e && e.message === 'auth-error'
          ? 'Google Driveへのアクセスが許可されませんでした'
          : 'Google Driveのファイル一覧を取得できませんでした。時間をおいて再度お試しください');
      });
  }
  function showDriveModal(token, files) {
    var old = document.getElementById('cpDriveModal'); if (old) old.remove();
    var m = document.createElement('div');
    m.id = 'cpDriveModal';
    m.setAttribute('role', 'dialog'); m.setAttribute('aria-label', 'Google Driveからファイルを選ぶ');
    m.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px';
    m.innerHTML = '<div style="background:var(--card,#fff);color:var(--text,#111);border-radius:14px;max-width:560px;width:100%;max-height:80dvh;display:flex;flex-direction:column;padding:18px;box-shadow:0 12px 40px rgba(0,0,0,.3)">'
      + '<h3 style="margin:0 0 10px;font-size:17px">Google Driveから選ぶ</h3>'
      + '<input type="search" id="cpDriveSearch" placeholder="ファイル名で検索" style="padding:10px;border:1px solid var(--border,#ccc);border-radius:8px;margin-bottom:10px;font-size:16px">'
      + '<div id="cpDriveList" style="overflow-y:auto;flex:1"></div>'
      + '<button type="button" id="cpDriveClose" class="btn ghost" style="margin-top:12px">閉じる</button></div>';
    document.body.appendChild(m);
    var listEl = m.querySelector('#cpDriveList');
    function render(list) {
      listEl.innerHTML = '';
      if (!list.length) { listEl.innerHTML = '<p style="color:var(--sub,#666)">ファイルが見つかりませんでした</p>'; return; }
      list.forEach(function (f) {
        var b = document.createElement('button');
        b.type = 'button';
        b.style.cssText = 'display:flex;justify-content:space-between;gap:10px;width:100%;text-align:left;padding:10px;border:0;border-bottom:1px solid var(--border,#eee);background:none;cursor:pointer;color:inherit;font-size:14px';
        var nm = document.createElement('span'); nm.textContent = f.name;
        nm.style.cssText = 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap';
        var sz = document.createElement('span'); sz.textContent = fmtSize(f.size);
        sz.style.cssText = 'color:var(--sub,#888);flex:none';
        b.appendChild(nm); b.appendChild(sz);
        b.onclick = function () {
          b.disabled = true; nm.textContent = '取得中… ' + f.name;
          driveDownload(token, f).then(function (r) {
            if (addBlob(r.name, r.blob)) { ga('cloud_open_drive_added'); toast('「' + r.name + '」を追加しました'); m.remove(); }
            else toast('ファイルを追加できませんでした');
          }).catch(function () {
            ga('cloud_open_drive_error'); b.disabled = false; nm.textContent = f.name;
            toast('ファイルを取得できませんでした（Googleドキュメント形式などは取得できない場合があります）');
          });
        };
        listEl.appendChild(b);
      });
    }
    render(files);
    var timer = null;
    m.querySelector('#cpDriveSearch').addEventListener('input', function (e) {
      clearTimeout(timer);
      timer = setTimeout(function () {
        driveList(token, e.target.value.trim()).then(render).catch(function () { toast('検索に失敗しました'); });
      }, 400);
    });
    m.querySelector('#cpDriveClose').onclick = function () { m.remove(); };
    m.addEventListener('click', function (e) { if (e.target === m) m.remove(); });
  }

  /* ---------- Dropbox ---------- */
  function openDropboxChooser() {
    if (!dCfg.appKey) { toast('Dropbox連携が設定されていません'); return; }
    ga('cloud_open_dropbox');
    if (!dropinsPromise) dropinsPromise = loadScript(DROPINS_SRC, { id: 'dropboxjs', 'data-app-key': dCfg.appKey });
    dropinsPromise.then(function () {
      if (!window.Dropbox || !Dropbox.choose) throw new Error('chooser-unavailable');
      Dropbox.choose({
        linkType: 'direct', multiselect: true,
        success: function (chosen) {
          chosen.forEach(function (f) {
            toast('「' + f.name + '」を取得しています…');
            fetch(f.link).then(function (r) { if (!r.ok) throw new Error('dl'); return r.blob(); })
              .then(function (blob) {
                if (addBlob(f.name, blob)) { ga('cloud_open_dropbox_added'); toast('「' + f.name + '」を追加しました'); }
              })
              .catch(function () { ga('cloud_open_dropbox_error'); toast('「' + f.name + '」を取得できませんでした'); });
          });
        },
        cancel: function () {},
        error: function () { ga('cloud_open_dropbox_error'); toast('Dropboxのファイル選択を開けませんでした'); }
      });
    }).catch(function () {
      ga('cloud_open_dropbox_error');
      toast('Dropboxに接続できませんでした。時間をおいて再度お試しください');
    });
  }

  /* ---------- ボタン設置 ---------- */
  function svgDrive() { return '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M7.7 3h8.6L22 13l-2.9 5H4.9L2 13z"/><path d="M7.7 3L2 13h5.7L13.4 3M16.3 3L22 13h-5.7L10.6 3M4.9 18l2.8-5h8.6l2.8 5"/></svg>'; }
  function svgDropbox() { return '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 2l7 4.5L12 11 5 6.5z"/><path d="M5 6.5L12 11l7-4.5M5 13l7 4.5L19 13M12 11v7"/></svg>'; }
  function init() {
    var drop = document.getElementById('drop');
    if (!drop || document.getElementById('cpCloudOpen')) return;
    if (!gCfg.clientId && !dCfg.appKey) return;
    var row = document.createElement('div');
    row.id = 'cpCloudOpen';
    row.style.cssText = 'display:flex;gap:10px;justify-content:center;flex-wrap:wrap;margin-top:12px';
    if (gCfg.clientId) {
      var b1 = document.createElement('button');
      b1.type = 'button'; b1.className = 'btn ghost'; b1.id = 'cpOpenDrive';
      b1.innerHTML = svgDrive() + 'Driveから選ぶ';
      b1.onclick = openDrivePicker;
      row.appendChild(b1);
    }
    if (dCfg.appKey) {
      var b2 = document.createElement('button');
      b2.type = 'button'; b2.className = 'btn ghost'; b2.id = 'cpOpenDropbox';
      b2.innerHTML = svgDropbox() + 'Dropboxから選ぶ';
      b2.onclick = openDropboxChooser;
      row.appendChild(b2);
    }
    drop.insertAdjacentElement('afterend', row);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();

  window.cpCloudOpen = { openDrive: openDrivePicker, openDropbox: openDropboxChooser, addBlob: addBlob };
})();
