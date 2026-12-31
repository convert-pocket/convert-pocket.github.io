/* クラウドから開く（Google Drive / Dropbox）
   - Google Drive: GISトークンクライアントで drive.file スコープのみ取得し、
     Google公式Picker（gapi picker）でユーザーが選んだファイルだけを
     alt=media / export で取得してジョブに追加（全ファイル閲覧権限は使わない）
   - Dropbox: Chooser（dropins.js、App keyのみ）で選択 → 直接リンクから取得してジョブに追加
   - 既存 cloud-save-config.js の clientId / appKey を再利用。
     Picker用APIキーは公開用・ドメイン制限済みのもののみ config に置く
   - アクセストークンはメモリ内のみ。GAには固定文字列イベントのみ */
(function () {
  'use strict';
  var cfg = window.CP_CLOUD_SAVE_CONFIG || {};
  var gCfg = cfg.google || {};
  var dCfg = cfg.dropbox || {};
  var GIS_SRC = 'https://accounts.google.com/gsi/client';
  var GAPI_SRC = 'https://apis.google.com/js/api.js';
  var DROPINS_SRC = 'https://www.dropbox.com/static/api/2/dropins.js';
  var DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';

  var gisPromise = null, pickerPromise = null, dropinsPromise = null;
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
  function loadPicker() {
    if (window.google && google.picker) return Promise.resolve();
    if (!pickerPromise) {
      pickerPromise = loadScript(GAPI_SRC).then(function () {
        return new Promise(function (resolve, reject) {
          if (!window.gapi || !gapi.load) { reject(new Error('gapi-unavailable')); return; }
          gapi.load('picker', { callback: resolve, onerror: function () { reject(new Error('picker-load-failed')); } });
        });
      });
    }
    return pickerPromise;
  }
  function openDrivePicker() {
    if (!gCfg.clientId || !gCfg.pickerApiKey) { toast('Google Drive連携が設定されていません'); return; }
    ga('cloud_open_drive');
    toast('Google Driveに接続しています…');
    Promise.all([driveAuth(), loadPicker()]).then(function (r) {
      var token = r[0];
      if (!window.google || !google.picker) throw new Error('picker-unavailable');
      var view = new google.picker.DocsView(google.picker.ViewId.DOCS)
        .setIncludeFolders(true)
        .setSelectFolderEnabled(false);
      var picker = new google.picker.PickerBuilder()
        .addView(view)
        .setOAuthToken(token)
        .setDeveloperKey(gCfg.pickerApiKey)
        .setAppId(gCfg.appId || String(gCfg.clientId).split('-')[0])
        .setLocale('ja')
        .setTitle('Google Driveから選ぶ')
        .setCallback(function (data) {
          if (!data || data.action !== google.picker.Action.PICKED) return;
          var docs = data.docs || (data[google.picker.Response.DOCUMENTS] || []);
          docs.forEach(function (d) {
            var f = { id: d.id, name: d.name, mimeType: d.mimeType };
            toast('「' + f.name + '」を取得しています…');
            driveDownload(token, f).then(function (res) {
              if (addBlob(res.name, res.blob)) { ga('cloud_open_drive_added'); toast('「' + res.name + '」を追加しました'); }
              else toast('ファイルを追加できませんでした');
            }).catch(function () {
              ga('cloud_open_drive_error');
              toast('ファイルを取得できませんでした（Googleドキュメント形式などは取得できない場合があります）');
            });
          });
        })
        .build();
      picker.setVisible(true);
    }).catch(function (e) {
      ga('cloud_open_drive_error');
      toast(e && (e.message === 'auth-denied' || e.message === 'auth-error')
        ? 'Google Driveへのアクセスが許可されませんでした'
        : 'Google Driveのファイル選択を開けませんでした。時間をおいて再度お試しください');
    });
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
    if (!(gCfg.clientId && gCfg.pickerApiKey) && !dCfg.appKey) return;
    var row = document.createElement('div');
    row.id = 'cpCloudOpen';
    row.className = 'cpSources';
    if (gCfg.clientId && gCfg.pickerApiKey) {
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
    var panel=document.getElementById('cpMoreSources');
    if(!panel){panel=document.createElement('div');panel.id='cpMoreSources';panel.hidden=true;panel.style.display='none';drop.appendChild(panel);}
    panel.appendChild(row);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();

  window.cpCloudOpen = { openDrive: openDrivePicker, openDropbox: openDropboxChooser, addBlob: addBlob };
})();
