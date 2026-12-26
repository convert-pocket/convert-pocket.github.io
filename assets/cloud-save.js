/* クラウド保存（Google Drive / Dropbox）
   - Google Drive: GIS（Google Identity Services）トークンクライアントで drive.file スコープのみ取得し、
     変換結果Blobを Drive API v3 multipart アップロードでユーザーのDriveへ直接保存
   - Dropbox: OAuth認可コード＋PKCE（public client、App secret不使用）で
     files.content.write / files.metadata.read スコープのみ取得し、
     files/upload でApp Folderへ直接保存。認可コードは cloud-auth/dropbox.html から
     postMessage（同一オリジンのみ）で受け取る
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

  /* ---------- Turnstile認証（クラウド保存前） ----------
     保存開始前にモーダルでロボットでないことを確認する。
     一度通れば同一セッション内30分は再認証なし（sessionStorageに時刻のみ）。
     トークンのサーバー検証は静的サイトのため未実施（クライアント側ゲート）。 */
  var TURNSTILE_SITEKEY = '0x4AAAAAAHCJtxAaGYZoloI-';
  var TURNSTILE_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
  var TS_OK_KEY = 'cp-turnstile-ok';
  var TS_OK_TTL = 30 * 60 * 1000;
  var turnstilePromise = null;
  var tsModalOpen = false;

  function turnstileVerified() {
    try {
      var t = Number(sessionStorage.getItem(TS_OK_KEY) || 0);
      return t > 0 && Date.now() - t < TS_OK_TTL;
    } catch (e) { return false; }
  }
  function markTurnstileVerified() {
    try { sessionStorage.setItem(TS_OK_KEY, String(Date.now())); } catch (e) {}
  }
  function loadTurnstile() {
    if (window.turnstile && window.turnstile.render) return Promise.resolve();
    if (!turnstilePromise) {
      turnstilePromise = new Promise(function (resolve, reject) {
        var s = document.createElement('script');
        s.src = TURNSTILE_SRC;
        s.async = true;
        s.defer = true;
        var timer = setTimeout(function () {
          turnstilePromise = null;
          reject(new Error('turnstile-load-timeout'));
        }, 15000);
        s.onload = function () { clearTimeout(timer); resolve(); };
        s.onerror = function () {
          clearTimeout(timer);
          turnstilePromise = null;
          reject(new Error('turnstile-load-failed'));
        };
        document.head.appendChild(s);
      });
    }
    return turnstilePromise;
  }

  var SHIELD_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 3l7 3v5c0 4.5-3 8.5-7 10-4-1.5-7-5.5-7-10V6l7-3z"/><path d="M9 12l2 2 4-4"/></svg>';
  var tsCssInjected = false;
  function injectTurnstileCss() {
    if (tsCssInjected) return;
    tsCssInjected = true;
    var st = document.createElement('style');
    st.textContent =
      '.cp-ts-overlay{position:fixed;inset:0;z-index:2000;background:rgba(15,23,42,.55);' +
      'display:flex;align-items:center;justify-content:center;padding:16px}' +
      '.cp-ts-card{background:var(--card,#fff);color:var(--ink,#111);border:1px solid var(--line,#ddd);' +
      'border-radius:16px;box-shadow:0 20px 50px rgba(0,0,0,.3);padding:22px;max-width:380px;width:100%;text-align:center}' +
      '.cp-ts-card h2{font-size:17px;margin:10px 0 6px;display:flex;align-items:center;justify-content:center;gap:8px}' +
      '.cp-ts-card h2 svg{width:22px;height:22px;color:var(--blue,#2563eb);flex:none}' +
      '.cp-ts-card p{font-size:13px;color:var(--sub,#64748b);margin:0 0 14px;line-height:1.6}' +
      '.cp-ts-widget{display:flex;justify-content:center;min-height:65px}' +
      '.cp-ts-msg{font-size:13px;color:var(--err,#dc2626);min-height:18px;margin:10px 0 0}' +
      '.cp-ts-cancel{margin-top:14px;padding:9px 22px;font-size:14px}';
    document.head.appendChild(st);
  }

  // 認証が通れば true、キャンセル/エラーなら false
  function verifyHuman() {
    if (turnstileVerified()) return Promise.resolve(true);
    if (tsModalOpen) return Promise.resolve(false);
    tsModalOpen = true;
    injectTurnstileCss();
    return new Promise(function (resolve) {
      var overlay = document.createElement('div');
      overlay.className = 'cp-ts-overlay';
      overlay.setAttribute('role', 'dialog');
      overlay.setAttribute('aria-modal', 'true');
      overlay.setAttribute('aria-label', 'ロボットでないことの確認');
      overlay.innerHTML =
        '<div class="cp-ts-card">' +
        '<h2>' + SHIELD_ICON + 'ロボットでないことの確認</h2>' +
        '<p>クラウド保存の前に確認をお願いします。<br>認証にはCloudflare Turnstileを使用しています。</p>' +
        '<div class="cp-ts-widget"></div>' +
        '<p class="cp-ts-msg" role="status"></p>' +
        '<button type="button" class="btn ghost cp-ts-cancel">キャンセル</button>' +
        '</div>';
      document.body.appendChild(overlay);
      var msg = overlay.querySelector('.cp-ts-msg');
      var widgetId = null;
      var done = false;
      function finish(ok) {
        if (done) return;
        done = true;
        tsModalOpen = false;
        document.removeEventListener('keydown', onKey);
        if (widgetId !== null && window.turnstile && window.turnstile.remove) {
          try { window.turnstile.remove(widgetId); } catch (e) {}
        }
        if (overlay.parentElement) overlay.parentElement.removeChild(overlay);
        resolve(ok);
      }
      function onKey(ev) { if (ev.key === 'Escape') cancel(); }
      function cancel() {
        if (window.gtag) gtag('event', 'cloud_turnstile_cancel');
        finish(false);
      }
      document.addEventListener('keydown', onKey);
      overlay.querySelector('.cp-ts-cancel').onclick = cancel;
      overlay.addEventListener('click', function (ev) { if (ev.target === overlay) cancel(); });
      loadTurnstile().then(function () {
        if (done) return;
        widgetId = window.turnstile.render(overlay.querySelector('.cp-ts-widget'), {
          sitekey: TURNSTILE_SITEKEY,
          theme: document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light',
          callback: function () {
            markTurnstileVerified();
            if (window.gtag) gtag('event', 'cloud_turnstile_pass');
            finish(true);
          },
          'error-callback': function () {
            if (window.gtag) gtag('event', 'cloud_turnstile_error');
            msg.textContent = '認証に失敗しました。もう一度お試しください。';
          },
          'expired-callback': function () {
            msg.textContent = '認証の有効期限が切れました。もう一度確認してください。';
          },
          'timeout-callback': function () {
            msg.textContent = '認証がタイムアウトしました。もう一度お試しください。';
          },
        });
      }).catch(function () {
        if (done) return;
        if (window.gtag) gtag('event', 'cloud_turnstile_error');
        msg.textContent = '認証を読み込めませんでした。通信環境を確認して、キャンセル後にもう一度お試しください。';
      });
    });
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


  var SPINNER_ICON = '<svg class="cp-cloud-spinner" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><path d="M21 12a9 9 0 1 1-6.2-8.56"/></svg>';
  var statusCssInjected = false;
  function injectStatusCss() {
    if (statusCssInjected) return;
    statusCssInjected = true;
    var st = document.createElement('style');
    st.textContent =
      '.cp-cloud-spinner{width:16px;height:16px;flex:none;animation:cp-cloud-spin .8s linear infinite}' +
      '@keyframes cp-cloud-spin{to{transform:rotate(360deg)}}' +
      '.cp-cloud-status{display:inline-flex;align-items:center;gap:7px;margin-left:10px;' +
      'font-size:13px;color:var(--muted,#64748b);white-space:nowrap;vertical-align:middle}' +
      '.cp-cloud-status .cp-cloud-spinner{width:14px;height:14px}' +
      '.cp-cloud-arrow[aria-busy="true"]{opacity:.8;color:var(--accent,#2563eb)}';
    document.head.appendChild(st);
  }
  // 保存中表示: 矢印ボタンの場合は矢印内にスピナー＋ボタン横にステータス文言（レイアウトを崩さない）
  // 通常ボタンの場合はボタン内にスピナー＋文言。戻り値は終了時に呼ぶ関数。
  function beginSaving(btn, text) {
    injectStatusCss();
    if (!btn) return function () {};
    var label = btn.innerHTML;
    btn.disabled = true;
    btn.setAttribute('aria-busy', 'true');
    var status = null;
    if (btn.classList && btn.classList.contains('cp-cloud-arrow')) {
      btn.innerHTML = SPINNER_ICON;
      status = document.createElement('span');
      status.className = 'cp-cloud-status';
      status.setAttribute('role', 'status');
      status.innerHTML = SPINNER_ICON + text;
      var wrap = btn.parentElement;
      if (wrap && wrap.parentElement) wrap.parentElement.insertBefore(status, wrap.nextSibling);
      else if (wrap) wrap.appendChild(status);
    } else {
      btn.innerHTML = SPINNER_ICON + text;
    }
    return function () {
      btn.disabled = false;
      btn.removeAttribute('aria-busy');
      btn.innerHTML = label;
      if (status && status.parentElement) status.parentElement.removeChild(status);
    };
  }

  function saveToDrive(blob, name, btn) {
    if (!CLIENT_ID) { toast('Drive保存は現在利用できません'); return Promise.resolve(false); }
    return verifyHuman().then(function (ok) {
      if (!ok) { toast('Driveへの保存をキャンセルしました'); return false; }
      return saveToDriveInner(blob, name, btn);
    });
  }
  function saveToDriveInner(blob, name, btn) {
    var endSaving = beginSaving(btn, 'Driveに保存中…');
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
      .then(function (ok) { endSaving(); return ok; });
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

  /* ---------- Dropbox（OAuth認可コード＋PKCE） ---------- */
  var dbxCfg = (window.CP_CLOUD_SAVE_CONFIG && window.CP_CLOUD_SAVE_CONFIG.dropbox) || {};
  var DBX_APP_KEY = dbxCfg.appKey || '';
  var DBX_REDIRECT_URI = dbxCfg.redirectUri || 'https://convert-pocket.github.io/cloud-auth/dropbox.html';
  var DBX_SCOPES = (dbxCfg.scopes && dbxCfg.scopes.length)
    ? dbxCfg.scopes.join(' ')
    : 'files.content.write files.metadata.read';

  var dbxAccessToken = null;   // メモリのみ
  var dbxTokenExpiresAt = 0;   // epoch ms

  function base64UrlEncode(bytes) {
    var bin = '';
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function randomString(len) {
    var chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~';
    var buf = new Uint8Array(len);
    crypto.getRandomValues(buf);
    var s = '';
    for (var i = 0; i < len; i++) s += chars[buf[i] % chars.length];
    return s;
  }

  // PKCE: code_verifier（43〜128文字）と S256 の code_challenge を生成
  function createPkce() {
    var verifier = randomString(64);
    return crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
      .then(function (hash) {
        return { verifier: verifier, challenge: base64UrlEncode(new Uint8Array(hash)) };
      });
  }

  function requestDropboxCode() {
    return createPkce().then(function (pkce) {
      return new Promise(function (resolve, reject) {
        var state = randomString(32);
        var params = new URLSearchParams({
          client_id: DBX_APP_KEY,
          response_type: 'code',
          code_challenge: pkce.challenge,
          code_challenge_method: 'S256',
          redirect_uri: DBX_REDIRECT_URI,
          scope: DBX_SCOPES,
          token_access_type: 'online',
          state: state,
        });
        var popup = window.open(
          'https://www.dropbox.com/oauth2/authorize?' + params.toString(),
          'cp-dropbox-auth',
          'width=520,height=720'
        );
        if (!popup) { reject(new Error('popup-blocked')); return; }

        var done = false;
        var timer = null;
        function cleanup() {
          window.removeEventListener('message', onMessage);
          if (timer) clearInterval(timer);
        }
        function finish(fn, val) {
          if (done) return;
          done = true;
          cleanup();
          fn(val);
        }
        function onMessage(ev) {
          // コールバックページ（同一オリジン）からのみ受け付ける
          if (ev.origin !== window.location.origin) return;
          var d = ev.data;
          if (!d || d.type !== 'cp-dropbox-auth') return;
          if (d.state !== state) { finish(reject, new Error('state-mismatch')); return; }
          if (d.code) finish(resolve, { code: d.code, verifier: pkce.verifier });
          else finish(reject, new Error(d.error || 'auth-error'));
        }
        window.addEventListener('message', onMessage);
        // ポップアップを閉じたらキャンセル扱い
        timer = setInterval(function () {
          if (popup.closed) finish(reject, new Error('popup-closed'));
        }, 500);
      });
    });
  }

  function exchangeDropboxToken(code, verifier) {
    var body = new URLSearchParams({
      code: code,
      grant_type: 'authorization_code',
      client_id: DBX_APP_KEY,
      redirect_uri: DBX_REDIRECT_URI,
      code_verifier: verifier,
    });
    return fetch('https://api.dropboxapi.com/oauth2/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    }).then(function (res) {
      if (!res.ok) throw new Error('token-exchange-failed-' + res.status);
      return res.json();
    }).then(function (json) {
      if (!json.access_token) throw new Error('token-error');
      dbxAccessToken = json.access_token;
      dbxTokenExpiresAt = Date.now() + (Number(json.expires_in) || 14400) * 1000;
      return dbxAccessToken;
    });
  }

  function requestDropboxToken() {
    if (dbxAccessToken && Date.now() < dbxTokenExpiresAt - 60000) {
      return Promise.resolve(dbxAccessToken);
    }
    return requestDropboxCode().then(function (r) {
      return exchangeDropboxToken(r.code, r.verifier);
    });
  }

  // Dropbox-API-Arg ヘッダーはASCIIのみ許容のため、非ASCIIを \uXXXX にエスケープ
  function dropboxApiArg(obj) {
    return JSON.stringify(obj).replace(/[\u007f-\uffff]/g, function (c) {
      return '\\u' + ('0000' + c.charCodeAt(0).toString(16)).slice(-4);
    });
  }

  function uploadToDropbox(blob, name, token) {
    // App Folder配下に保存。同名ファイルは autorename で自動リネーム
    var path = '/' + String(name || 'converted-file').replace(/^\/+/, '');
    return fetch('https://content.dropboxapi.com/2/files/upload', {
      method: 'POST',
      headers: {
        'Authorization': 'Bearer ' + token,
        'Dropbox-API-Arg': dropboxApiArg({ path: path, mode: 'add', autorename: true, mute: false }),
        'Content-Type': 'application/octet-stream',
      },
      body: blob,
    }).then(function (res) {
      if (res.status === 401) {
        dbxAccessToken = null;
        dbxTokenExpiresAt = 0;
        throw new Error('unauthorized');
      }
      if (!res.ok) throw new Error('upload-failed-' + res.status);
      return res.json().catch(function () { return {}; });
    });
  }

  function saveToDropbox(blob, name, btn) {
    if (!DBX_APP_KEY) { toast('Dropbox保存は現在利用できません'); return Promise.resolve(false); }
    return verifyHuman().then(function (ok) {
      if (!ok) { toast('Dropboxへの保存をキャンセルしました'); return false; }
      return saveToDropboxInner(blob, name, btn);
    });
  }
  function saveToDropboxInner(blob, name, btn) {
    var endSaving = beginSaving(btn, 'Dropboxに保存中…');
    return requestDropboxToken()
      .then(function (token) { return uploadToDropbox(blob, name, token); })
      .then(function () {
        toast('Dropboxに保存しました');
        if (window.gtag) gtag('event', 'cloud_save', { cloud_service: 'dropbox' });
        return true;
      })
      .catch(function (e) {
        if (e && /popup|closed|cancel|access_denied/i.test(e.message || '')) {
          toast('Dropboxへの保存をキャンセルしました');
        } else {
          toast('Dropboxへの保存に失敗しました。もう一度お試しください');
        }
        return false;
      })
      .then(function (ok) { endSaving(); return ok; });
  }

  var DROPBOX_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 3l4.5 3L12 9 7.5 6 12 3z"/><path d="M7.5 6L3 9l4.5 3L12 9M16.5 6L21 9l-4.5 3L12 9"/><path d="M7.5 12L12 15l4.5-3L21 15l-4.5 3h-9L3 15l4.5-3z"/></svg>';

  // getter: () => ({blob, name}) を返す関数。クリック時点の結果を保存する
  function makeDropboxButton(getter) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn ghost cp-dropbox-btn';
    b.style.padding = '9px 18px';
    b.style.fontSize = '14px';
    b.innerHTML = DROPBOX_ICON + 'Dropboxに保存';
    b.onclick = function () {
      var r = getter();
      if (r && r.blob) saveToDropbox(r.blob, r.name || 'converted-file', b);
    };
    return b;
  }


  /* ---------- クラウド保存ドロップダウン（矢印ボタン） ---------- */
  var ARROW_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
  var menuCssInjected = false;
  function injectMenuCss() {
    if (menuCssInjected) return;
    menuCssInjected = true;
    var st = document.createElement('style');
    st.textContent =
      '.cp-cloud-wrap{position:relative;display:inline-block;vertical-align:top}' +
      '.cp-cloud-arrow{padding:9px 10px!important;font-size:14px;line-height:1}' +
      '.cp-cloud-arrow svg{width:16px;height:16px;display:block}' +
      '.cp-cloud-menu{position:absolute;right:0;top:calc(100% + 6px);z-index:1200;min-width:220px;' +
      'background:var(--card,#fff);color:var(--text,#111);border:1px solid var(--border,#ddd);' +
      'border-radius:12px;box-shadow:0 12px 32px rgba(0,0,0,.18);padding:6px;display:none}' +
      '.cp-cloud-menu.open{display:block}' +
      '.cp-cloud-menu button{display:flex;align-items:center;gap:10px;width:100%;text-align:left;' +
      'background:none;border:0;padding:11px 12px;border-radius:8px;font-size:14px;cursor:pointer;color:inherit}' +
      '.cp-cloud-menu button:hover{background:var(--hover,rgba(37,99,235,.08))}' +
      '.cp-cloud-menu button svg{width:18px;height:18px;flex:none}' +
      '@media(max-width:560px){.cp-cloud-menu{right:auto;left:0;min-width:200px}}';
    document.head.appendChild(st);
  }
  function closeAllCloudMenus(except) {
    document.querySelectorAll('.cp-cloud-menu.open').forEach(function (m) {
      if (m !== except) {
        m.classList.remove('open');
        var b = m.parentElement && m.parentElement.querySelector('.cp-cloud-arrow');
        if (b) b.setAttribute('aria-expanded', 'false');
      }
    });
  }
  document.addEventListener('click', function (ev) {
    if (!ev.target.closest || !ev.target.closest('.cp-cloud-wrap')) closeAllCloudMenus(null);
  });
  document.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape') closeAllCloudMenus(null);
  });
  // getter: () => ({blob, name})。ダウンロード横の小さい矢印ボタン＋ドロップダウン
  function makeCloudMenu(getter) {
    injectMenuCss();
    var wrap = document.createElement('span');
    wrap.className = 'cp-cloud-wrap';
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn ghost cp-cloud-arrow';
    btn.title = 'クラウドに保存';
    btn.setAttribute('aria-label', 'クラウドに保存');
    btn.setAttribute('aria-haspopup', 'true');
    btn.setAttribute('aria-expanded', 'false');
    btn.innerHTML = ARROW_ICON;
    var menu = document.createElement('div');
    menu.className = 'cp-cloud-menu';
    menu.setAttribute('role', 'menu');
    function addItem(icon, label, saveFn) {
      var item = document.createElement('button');
      item.type = 'button';
      item.setAttribute('role', 'menuitem');
      item.innerHTML = icon + label;
      item.onclick = function () {
        closeAllCloudMenus(null);
        var r = getter();
        if (r && r.blob) saveFn(r.blob, r.name || 'converted-file', btn);
      };
      menu.appendChild(item);
    }
    if (CLIENT_ID) addItem(DRIVE_ICON, 'Google Driveに保存', saveToDrive);
    if (DBX_APP_KEY) addItem(DROPBOX_ICON, 'Dropboxに保存', saveToDropbox);
    btn.onclick = function (ev) {
      ev.stopPropagation();
      var open = menu.classList.contains('open');
      closeAllCloudMenus(null);
      if (!open) {
        menu.classList.add('open');
        btn.setAttribute('aria-expanded', 'true');
      }
    };
    wrap.appendChild(btn);
    wrap.appendChild(menu);
    return wrap;
  }

  window.CPCloudSave = {
    enabled: function () { return !!CLIENT_ID; },
    saveToDrive: saveToDrive,
    makeDriveButton: makeDriveButton,
    driveIcon: DRIVE_ICON,
    dropboxEnabled: function () { return !!DBX_APP_KEY; },
    saveToDropbox: saveToDropbox,
    makeDropboxButton: makeDropboxButton,
    dropboxIcon: DROPBOX_ICON,
    makeCloudMenu: makeCloudMenu,
    cloudEnabled: function () { return !!CLIENT_ID || !!DBX_APP_KEY; },
  };
})();
