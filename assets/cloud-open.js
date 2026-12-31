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
  function svgDrive() { return '<svg viewBox="0 0 87.3 78" width="22" height="22" aria-hidden="true"><path d="m6.6 66.85 3.85 6.65c.8 1.4 1.95 2.5 3.3 3.3l13.75-23.8h-27.5c0 1.55.4 3.1 1.2 4.5z" fill="#0066da"/><path d="m43.65 25-13.75-23.8c-1.35.8-2.5 1.9-3.3 3.3l-25.4 44a9.06 9.06 0 0 0 -1.2 4.5h27.5z" fill="#00ac47"/><path d="m73.55 76.8c1.35-.8 2.5-1.9 3.3-3.3l1.6-2.75 7.65-13.25c.8-1.4 1.2-2.95 1.2-4.5h-27.502l5.852 11.5z" fill="#ea4335"/><path d="m43.65 25 13.75-23.8c-1.35-.8-2.9-1.2-4.5-1.2h-18.5c-1.6 0-3.15.45-4.5 1.2z" fill="#00832d"/><path d="m59.8 53h-32.3l-13.75 23.8c1.35.8 2.9 1.2 4.5 1.2h50.8c1.6 0 3.15-.45 4.5-1.2z" fill="#2684fc"/><path d="m73.4 26.5-12.7-22c-.8-1.4-1.95-2.5-3.3-3.3l-13.75 23.8 16.15 28h27.45c0-1.55-.4-3.1-1.2-4.5z" fill="#ffba00"/></svg>'; }
  function svgDropbox() { return '<svg viewBox="0 0 43 40" width="22" height="22" aria-hidden="true"><path d="m12.5 0l-12.5 8.1 8.7 7 12.5-7.8-8.7-7.3zm-12.5 21.9l12.5 8.2 8.7-7.3-12.5-7.7-8.7 6.8zm21.2 0.9l8.8 7.3 12.4-8.1-8.6-6.9-12.6 7.7zm21.2-14.7l-12.4-8.1-8.8 7.3 12.6 7.8 8.6-7zm-21.1 16.3l-8.8 7.3-3.7-2.5v2.8l12.5 7.5 12.5-7.5v-2.8l-3.8 2.5-8.7-7.3z" fill="#007EE5"/></svg>'; }
  function svgUpload() { return '<svg viewBox="0 0 512 512" width="22" height="22" aria-hidden="true"><path d="M250.939,199.426l-66.086,87.23c-3.164,4.18-0.184,10.184,5.062,10.184h28.191 c3.508,0,6.352,2.843,6.352,6.351v89.817c0,3.508,2.839,6.351,6.347,6.351h50.391c3.503,0,6.347-2.843,6.347-6.351v-89.817 c0-3.508,2.844-6.351,6.352-6.351h28.191c5.246,0,8.226-6.004,5.058-10.184l-66.082-87.23 C258.522,196.07,253.478,196.07,250.939,199.426z" fill="currentColor"/><path d="M488.576,136.156l-63.015-63.015l-6.649-6.649L355.897,3.477C353.67,1.25,350.646,0,347.498,0H31.826 c-6.559,0-11.879,5.317-11.879,11.875v488.246c0,6.559,5.32,11.879,11.879,11.879h448.351c6.558,0,11.875-5.32,11.875-11.879 V144.554C492.053,141.406,490.802,138.383,488.576,136.156z M324.123,179.809h89.558c6.562,0,11.879,5.316,11.879,11.874v241.946 c0,6.558-5.317,11.875-11.879,11.875H98.322c-6.562,0-11.879-5.317-11.879-11.875V78.371c0-6.562,5.317-11.879,11.879-11.879 h202.046c6.559,0,11.875,5.317,11.875,11.879v89.558C312.244,174.488,317.564,179.809,324.123,179.809z" fill="currentColor"/></svg>'; }
  function init() {
    var drop = document.getElementById('drop');
    if (!drop || document.getElementById('cpCloudOpen')) return;
    var row = document.createElement('div');
    row.id = 'cpCloudOpen';
    row.className = 'cpSources';
    var b0 = document.createElement('button');
    b0.type = 'button'; b0.className = 'btn ghost cpSourceBtn'; b0.id = 'cpOpenDevice';
    b0.innerHTML = svgUpload() + '<span>デバイスから</span>';
    b0.onclick = function () { var fi = document.getElementById('fileInput'); if (fi) fi.click(); };
    row.appendChild(b0);
    if (dCfg.appKey) {
      var b2 = document.createElement('button');
      b2.type = 'button'; b2.className = 'btn ghost cpSourceBtn'; b2.id = 'cpOpenDropbox';
      b2.innerHTML = svgDropbox() + '<span>Dropboxから</span>';
      b2.onclick = openDropboxChooser;
      row.appendChild(b2);
    }
    if (gCfg.clientId && gCfg.pickerApiKey) {
      var b1 = document.createElement('button');
      b1.type = 'button'; b1.className = 'btn ghost cpSourceBtn'; b1.id = 'cpOpenDrive';
      b1.innerHTML = svgDrive() + '<span>Googleドライブから</span>';
      b1.onclick = openDrivePicker;
      row.appendChild(b1);
    }
    var panel=document.getElementById('cpMoreSources');
    if(!panel){panel=document.createElement('div');panel.id='cpMoreSources';panel.hidden=true;panel.style.display='none';drop.appendChild(panel);}
    panel.appendChild(row);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();

  window.cpCloudOpen = { openDrive: openDrivePicker, openDropbox: openDropboxChooser, addBlob: addBlob };
})();
