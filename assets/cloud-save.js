/* クラウド保存（Google Drive）
   - GIS（Google Identity Services）トークンクライアントで drive.file スコープのみ取得
   - 変換結果Blobを Drive API v3 multipart アップロードでユーザーのDriveへ直接保存
   - アクセストークンはメモリ内のみ（localStorage等に保存しない）
   - GISスクリプトはボタンが押されたときに遅延読み込み
   - GAには固定文字列イベントのみ送信（ファイル名・内容は送らない） */
(function () {
  'use strict';
  var cfg = (window.CP_CLOUD_SAVE_CONFIG && window.CP_CLOUD_SAVE_CONFIG.google) || {};
  var CLIENT_ID = cfg.clientId || '';
  var SCOPE = cfg.scope || 'https://www.googleapis.com/auth/drive.file';
  var GIS_SRC = 'https://accounts.google.com/gsi/client';

  var gisPromise = null;
  var tokenClient = null;
  var accessToken = null;      // メモリのみ
  var tokenExpiresAt = 0;      // epoch ms

  function toast(msg) {
    var t = document.querySelector('#toast');
    if (!t) {
      t = document.createElement('div');
      t.id = 'toast';
      t.setAttribute('role', 'status');
      document.body.appendChild(t);
    }
    t.textContent = msg;
    t.classList.add('show');
    setTimeout(function () { t.classList.remove('show'); }, 3200);
  }

  function loadGis() {
    if (window.google && window.google.accounts && window.google.accounts.oauth2) {
      return Promise.resolve();
    }
    if (!gisPromise) {
      gisPromise = new Promise(function (resolve, reject) {
        var s = document.createElement('script');
        s.src = GIS_SRC;
        s.async = true;
        s.defer = true;
        s.onload = function () { resolve(); };
        s.onerror = function () { gisPromise = null; reject(new Error('gis-load-failed')); };
        document.head.appendChild(s);
      });
    }
    return gisPromise;
  }

  function requestToken() {
    if (accessToken && Date.now() < tokenExpiresAt - 60000) {
      return Promise.resolve(accessToken);
    }
    return loadGis().then(function () {
      return new Promise(function (resolve, reject) {
        if (!tokenClient) {
          tokenClient = window.google.accounts.oauth2.initTokenClient({
            client_id: CLIENT_ID,
            scope: SCOPE,
            callback: function () {}, // 実際の応答は requestAccessToken ごとに差し替える
          });
        }
        tokenClient.callback = function (resp) {
          if (resp && resp.access_token) {
            accessToken = resp.access_token;
            tokenExpiresAt = Date.now() + (Number(resp.expires_in) || 3600) * 1000;
            resolve(accessToken);
          } else {
            reject(new Error((resp && resp.error) || 'token-error'));
          }
        };
        tokenClient.error_callback = function (err) {
          reject(new Error((err && err.type) || 'token-error'));
        };
        // 既に同意済みならポップアップなしで取得を試みる
        tokenClient.requestAccessToken({ prompt: accessToken ? '' : 'consent' });
      });
    });
  }

  function uploadToDrive(blob, name, token) {
    var boundary = 'cp_drive_' + Math.random().toString(36).slice(2) + Date.now().toString(36);
    var metadata = { name: name, mimeType: blob.type || 'application/octet-stream' };
    var head = '--' + boundary + '\r\n' +
      'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
      JSON.stringify(metadata) + '\r\n' +
      '--' + boundary + '\r\n' +
      'Content-Type: ' + (blob.type || 'application/octet-stream') + '\r\n\r\n';
    var tail = '\r\n--' + boundary + '--';
    var body = new Blob([head, blob, tail], { type: 'multipart/related; boundary=' + boundary });
    return fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name', {
      method: 'POST',
      headers: {
        'Authorization': 'Bearer ' + token,
        'Content-Type': 'multipart/related; boundary=' + boundary,
      },
      body: body,
    }).then(function (res) {
      if (res.status === 401) {
        accessToken = null;
        tokenExpiresAt = 0;
        throw new Error('unauthorized');
      }
      if (!res.ok) throw new Error('upload-failed-' + res.status);
      return res.json().catch(function () { return {}; });
    });
  }

  function saveToDrive(blob, name, btn) {
    if (!CLIENT_ID) { toast('Drive保存は現在利用できません'); return Promise.resolve(false); }
    var label = btn ? btn.innerHTML : null;
    if (btn) { btn.disabled = true; btn.textContent = 'Driveに保存中…'; }
    return requestToken()
      .then(function (token) { return uploadToDrive(blob, name, token); })
      .then(function () {
        toast('Google Driveに保存しました');
        if (window.gtag) gtag('event', 'cloud_save', { cloud_service: 'google_drive' });
        return true;
      })
      .catch(function (e) {
        if (e && /popup|closed|cancel/i.test(e.message || '')) {
          toast('Driveへの保存をキャンセルしました');
        } else {
          toast('Driveへの保存に失敗しました。もう一度お試しください');
        }
        return false;
      })
      .then(function (ok) {
        if (btn) { btn.disabled = false; if (label !== null) btn.innerHTML = label; }
        return ok;
      });
  }

  var DRIVE_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M7 18a4 4 0 1 1 .6-7.96A5.5 5.5 0 0 1 18.3 12 3.5 3.5 0 0 1 17.5 18H7z"/><path d="M12 12v6M9.5 15.5L12 13l2.5 2.5"/></svg>';

  // getter: () => ({blob, name}) を返す関数。クリック時点の結果を保存する
  function makeDriveButton(getter) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn ghost cp-drive-btn';
    b.style.padding = '9px 18px';
    b.style.fontSize = '14px';
    b.innerHTML = DRIVE_ICON + 'Driveに保存';
    b.onclick = function () {
      var r = getter();
      if (r && r.blob) saveToDrive(r.blob, r.name || 'converted-file', b);
    };
    return b;
  }

  window.CPCloudSave = {
    enabled: function () { return !!CLIENT_ID; },
    saveToDrive: saveToDrive,
    makeDriveButton: makeDriveButton,
    driveIcon: DRIVE_ICON,
  };
})();
