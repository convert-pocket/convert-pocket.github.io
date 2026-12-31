/* URLからファイルを取り込む（トップページ）
   - まずブラウザから直接 fetch（CORS許可サイトはログインなしで取得可）
   - CORS等で直接取得できない場合は、Googleログイン中のみ
     サーバー保存用Workerの /fetch プロキシ経由で取得（25MBまで）
   - 未ログインで直接取得もできない場合は、日本語で理由と対処を案内
   - GAには固定文字列イベントのみ（URL・ファイル名は送らない） */
(function () {
  'use strict';
  var DIRECT_MAX = 500 * 1024 * 1024; // 直接取得の上限（目安の最大に合わせる）

  function toast(msg) {
    var t = document.querySelector('#toast');
    if (!t) { t = document.createElement('div'); t.id = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
    t.textContent = msg; t.classList.add('show');
    setTimeout(function () { t.classList.remove('show'); }, 4200);
  }
  function ga(name) { try { if (window.gtag) gtag('event', name); } catch (e) {} }

  var input = null, button = null, note = null, busy = false, pendingUrl = '';

  function setNote(html) {
    if (!note) return;
    if (!html) { note.style.display = 'none'; note.innerHTML = ''; return; }
    note.innerHTML = html;
    note.style.display = 'block';
    var lb = note.querySelector('#cpUrlLogin');
    if (lb) lb.onclick = function () {
      if (typeof window.cpServerLogin === 'function') {
        window.cpServerLogin();
        toast('ログインが完了したら自動で取得します');
        waitTokenThenProxy(pendingUrl, 90);
      } else {
        toast('ログイン画面を開けませんでした。下の「サーバー保存（1時間）」からログインしてください');
      }
    };
  }
  function setBusy(on) {
    busy = on;
    if (button) { button.disabled = on; button.innerHTML = svgLink() + (on ? '取得中…' : 'URLから追加'); }
    if (input) input.disabled = on;
  }
  function fileNameFrom(urlStr, disposition, type) {
    var cd = String(disposition || '');
    var m = /filename\*\s*=\s*UTF-8''([^;]+)/i.exec(cd);
    if (m) { try { return decodeURIComponent(m[1].trim().replace(/^"|"$/g, '')); } catch (e) {} }
    m = /filename\s*=\s*"([^"]+)"/i.exec(cd) || /filename\s*=\s*([^;]+)/i.exec(cd);
    if (m) return m[1].trim();
    try {
      var base = decodeURIComponent(new URL(urlStr).pathname.split('/').filter(Boolean).pop() || '');
      if (base) return base;
    } catch (e) {}
    var ext = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif', 'image/webp': '.webp',
      'application/pdf': '.pdf', 'audio/mpeg': '.mp3', 'video/mp4': '.mp4', 'application/zip': '.zip',
      'text/plain': '.txt' }[String(type || '').split(';')[0].trim()] || '.bin';
    return 'download' + ext;
  }
  function addBlob(name, blob) {
    var file = new File([blob], name, { type: blob.type || '' });
    if (typeof window.cpAddFiles === 'function') { window.cpAddFiles([file]); return true; }
    return false;
  }
  function done(name, via) {
    ga(via === 'proxy' ? 'url_open_added_proxy' : 'url_open_added_direct');
    toast('「' + name + '」を追加しました');
    if (input) input.value = '';
    setNote('');
    setBusy(false);
  }
  function fail(msg) {
    ga('url_open_error');
    toast(msg);
    setBusy(false);
  }

  function workerUrl() {
    var cfg = window.CP_SERVER_SAVE_CONFIG || {};
    return cfg.workerUrl || '';
  }
  /* server-save.js は cp-ui.js が遅延読み込みするため、公開口が出るまで少し待つ */
  function waitFor(fn, tries) {
    return new Promise(function (resolve) {
      (function check(n) {
        var v = fn();
        if (v || n <= 0) { resolve(v || null); return; }
        setTimeout(function () { check(n - 1); }, 250);
      })(tries);
    });
  }
  function getToken() {
    return waitFor(function () { return window.cpServerIdToken; }, 20).then(function (f) {
      return f ? f() : null;
    });
  }
  function proxyFetch(urlStr, token) {
    return fetch(workerUrl() + '/fetch', {
      method: 'POST',
      headers: { 'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: urlStr })
    }).then(function (res) {
      if (!res.ok) {
        return res.json().catch(function () { return {}; }).then(function (d) {
          throw new Error(d.error || 'URL先から取得できませんでした');
        });
      }
      var name = '';
      try { name = decodeURIComponent(res.headers.get('X-File-Name') || ''); } catch (e) {}
      return res.blob().then(function (blob) {
        return { name: name || fileNameFrom(urlStr, res.headers.get('Content-Disposition'), blob.type), blob: blob };
      });
    });
  }
  function waitTokenThenProxy(urlStr, tries) {
    if (!urlStr) return;
    setBusy(true);
    (function check(n) {
      getToken().then(function (token) {
        if (token) {
          proxyFetch(urlStr, token).then(function (r) {
            if (addBlob(r.name, r.blob)) done(r.name, 'proxy');
            else fail('ファイルを追加できませんでした');
          }).catch(function (e) { fail((e && e.message) || 'URL先から取得できませんでした'); });
          return;
        }
        if (n <= 0) { setBusy(false); return; }
        setTimeout(function () { check(n - 1); }, 1000);
      });
    })(tries);
  }
  function corsGuidance(urlStr) {
    ga('url_open_cors');
    pendingUrl = urlStr;
    setBusy(false);
    setNote('このURLは、配布元サイトの制限（CORS）のためブラウザから直接取得できませんでした。' +
      'Googleログインするとサーバー経由で取得できます（25MBまで）。' +
      'または、ファイルを一度ダウンロードして「ファイルを選択」から追加してください。 ' +
      '<button type="button" class="btn ghost" id="cpUrlLogin" style="margin-left:6px">Googleログインして取得</button>');
    toast('直接取得できませんでした。ログインするとサーバー経由で取得できます');
  }

  function addFromUrl(raw) {
    if (busy) return;
    var urlStr = String(raw || '').trim();
    if (!urlStr) { toast('URLを入力してください'); return; }
    var u;
    try { u = new URL(urlStr); } catch (e) { toast('URLの形式が正しくありません'); return; }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') {
      toast('http:// または https:// で始まるURLを入力してください'); return;
    }
    ga('url_open');
    setNote('');
    setBusy(true);
    toast('URLからファイルを取得しています…');
    fetch(urlStr, { credentials: 'omit', redirect: 'follow' }).then(function (res) {
      if (!res.ok) {
        fail('URL先から取得できませんでした（HTTP ' + res.status + '）。URLが正しいか確認してください');
        return null;
      }
      return res.blob().then(function (blob) {
        if (!blob.size) { fail('URL先のファイルが空でした'); return; }
        if (blob.size > DIRECT_MAX) { fail('500MBを超えるファイルは取り込めません'); return; }
        var name = fileNameFrom(res.url || urlStr, res.headers.get('Content-Disposition'), blob.type);
        if (addBlob(name, blob)) done(name, 'direct');
        else fail('ファイルを追加できませんでした');
      });
    }).catch(function () {
      /* CORS・ネットワーク等で直接取得できない → ログイン中ならプロキシ、未ログインなら案内 */
      if (!workerUrl()) { corsGuidance(urlStr); return; }
      getToken().then(function (token) {
        if (!token) { corsGuidance(urlStr); return; }
        proxyFetch(urlStr, token).then(function (r) {
          if (addBlob(r.name, r.blob)) done(r.name, 'proxy');
          else fail('ファイルを追加できませんでした');
        }).catch(function (e) { fail((e && e.message) || 'URL先から取得できませんでした'); });
      });
    });
  }

  function svgLink() {
    return '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>';
  }
  function init() {
    var drop = document.getElementById('drop');
    if (!drop || document.getElementById('cpUrlOpen')) return;
    var row = document.createElement('div');
    row.id = 'cpUrlOpen';
    row.className = 'cpUrlRow';
    input = document.createElement('input');
    input.type = 'url'; input.id = 'cpUrlInput';
    input.placeholder = 'ファイルのURLを貼り付け（例: https://example.com/photo.png）';
    input.setAttribute('aria-label', 'ファイルのURL');
    input.autocomplete = 'off'; input.spellcheck = false;
    input.style.cssText = 'flex:1 1 320px;max-width:560px;min-height:44px;padding:10px 14px;font-size:16px;' +
      'border:1px solid var(--line,#d7dde8);border-radius:12px;background:var(--card,#fff);color:inherit;box-sizing:border-box';
    button = document.createElement('button');
    button.type = 'button'; button.className = 'btn ghost'; button.id = 'cpUrlAdd';
    button.innerHTML = svgLink() + 'URLから追加';
    button.onclick = function () { addFromUrl(input.value); };
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); addFromUrl(input.value); }
    });
    row.appendChild(input);
    row.appendChild(button);
    note = document.createElement('p');
    note.id = 'cpUrlNote';
    note.setAttribute('role', 'status');
    note.style.cssText = 'display:none;max-width:720px;margin:10px auto 0;text-align:center;' +
      'color:var(--sub,#5b6b82);font-size:13px;line-height:1.7';
    var panel = document.getElementById('cpMoreSources');
    if (!panel) { panel = document.createElement('div'); panel.id = 'cpMoreSources'; panel.hidden = true; panel.style.display = 'none'; drop.appendChild(panel); }
    var sources = document.getElementById('cpCloudOpen');
    if (!sources) { sources = document.createElement('div'); sources.id = 'cpCloudOpen'; sources.className = 'cpSources'; panel.appendChild(sources); }
    var urlBtn = document.createElement('button');
    urlBtn.type = 'button'; urlBtn.className = 'btn ghost'; urlBtn.id = 'cpOpenUrl';
    urlBtn.innerHTML = svgLink() + 'URLから';
    urlBtn.onclick = function () { input.focus(); input.scrollIntoView({ block: 'center', behavior: 'smooth' }); };
    sources.appendChild(urlBtn);
    panel.appendChild(row);
    panel.appendChild(note);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();

  window.cpUrlOpen = { addFromUrl: addFromUrl };
})();
