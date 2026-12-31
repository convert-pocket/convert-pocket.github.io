/* クラウド変換: boxd上の変換サーバーで動画・音声・画像を変換する。
   ファイルは変換のためだけに送信され、サーバー側で変換直後に削除される。 */
(function () {
  var API = 'https://convertpocket.boxd.sh';
  var MAX = 200 * 1024 * 1024;
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text) e.textContent = text;
    return e;
  }
  function fmtSize(n) {
    if (n < 1024) return n + ' B';
    if (n < 1048576) return (n / 1024).toFixed(1) + ' KB';
    return (n / 1048576).toFixed(1) + ' MB';
  }
  function init() {
    var jobs = document.getElementById('jobs');
    if (!jobs || document.getElementById('cloudConvert')) return;
    var style = el('style');
    style.textContent =
      '#cloudConvert{margin:28px auto 0;background:var(--card,#fff);border:1px solid var(--line,#e2e8f0);border-radius:16px;padding:22px;text-align:left}' +
      '#cloudConvert h2{margin:0 0 6px;font-size:20px}' +
      '#cloudConvert .ccLead{color:var(--sub,#64748b);font-size:14px;margin:0 0 14px}' +
      '#cloudConvert .ccRow{display:flex;gap:10px;flex-wrap:wrap;align-items:center}' +
      '#cloudConvert select,#cloudConvert input[type=file]{font:inherit;font-size:15px;padding:10px;border:1px solid var(--line,#e2e8f0);border-radius:10px;background:var(--card,#fff);color:var(--ink,#0f172a);max-width:100%}' +
      '#cloudConvert .ccStatus{font-size:14px;margin-top:12px;min-height:1.4em}' +
      '#cloudConvert .ccNote{color:var(--sub,#64748b);font-size:12.5px;margin-top:8px}' +
      '@media(max-width:640px){#cloudConvert .ccRow>*{flex:1 1 100%}#cloudConvert select,#cloudConvert input[type=file]{font-size:16px;width:100%}}';
    document.head.appendChild(style);

    var sec = el('section');
    sec.id = 'cloudConvert';
    sec.appendChild(el('h2', '', 'クラウド変換（大きいファイル向け）'));
    sec.appendChild(el('p', 'ccLead',
      '動画・音声・画像をサーバーで変換します。端末が重いときや、ブラウザ内変換が遅いときにどうぞ。200MB・15分まで。'));
    var row = el('div', 'ccRow');
    var file = el('input');
    file.type = 'file';
    file.accept = 'video/*,audio/*,image/*';
    file.setAttribute('aria-label', 'クラウド変換するファイル');
    var to = el('select');
    to.setAttribute('aria-label', '変換先の形式');
    [['動画', ['mp4', 'webm', 'mov', 'mkv', 'avi', 'gif']],
     ['音声', ['mp3', 'wav', 'ogg', 'm4a', 'flac', 'aac', 'opus']],
     ['画像', ['jpg', 'png', 'webp', 'bmp', 'tiff']]].forEach(function (g) {
      var og = el('optgroup');
      og.label = g[0];
      g[1].forEach(function (f) {
        var o = el('option', '', f.toUpperCase());
        o.value = f;
        og.appendChild(o);
      });
      to.appendChild(og);
    });
    var quality = el('select');
    quality.setAttribute('aria-label', '画質・音質');
    [['high', '高画質'], ['standard', '標準'], ['light', '軽量'], ['tiny', '最軽量']].forEach(function (q) {
      var o = el('option', '', q[1]);
      o.value = q[0];
      if (q[0] === 'standard') o.selected = true;
      quality.appendChild(o);
    });
    var btn = el('button', 'btn', 'クラウドで変換');
    btn.type = 'button';
    row.appendChild(file);
    row.appendChild(to);
    row.appendChild(quality);
    row.appendChild(btn);
    sec.appendChild(row);
    var status = el('div', 'ccStatus');
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    sec.appendChild(status);
    sec.appendChild(el('p', 'ccNote',
      'ファイルは変換のためだけにサーバーへ送信され、変換が終わるとすぐに削除されます。保存はされません。'));
    jobs.parentNode.insertBefore(sec, jobs.nextSibling);

    var lastUrl = null;
    btn.onclick = function () {
      var f = file.files && file.files[0];
      if (!f) { status.textContent = 'ファイルを選んでください'; return; }
      if (f.size > MAX) { status.textContent = '200MBまでのファイルに対応しています（' + fmtSize(f.size) + '）'; return; }
      btn.disabled = true;
      status.textContent = 'アップロードして変換中…（' + fmtSize(f.size) + '）';
      if (window.gtag) gtag('event', 'cloud_convert', { conversion_pair: 'cloud->' + to.value });
      fetch(API + '/convert?to=' + encodeURIComponent(to.value) +
            '&quality=' + encodeURIComponent(quality.value), {
        method: 'POST',
        headers: { 'X-Filename': encodeURIComponent(f.name) },
        body: f
      }).then(function (res) {
        if (!res.ok) {
          return res.json().catch(function () { return {}; }).then(function (j) {
            throw new Error(j.error || ('変換に失敗しました（' + res.status + '）'));
          });
        }
        var cd = res.headers.get('Content-Disposition') || '';
        var m = cd.match(/filename\*=UTF-8''([^;]+)/);
        var name = m ? decodeURIComponent(m[1]) : f.name.replace(/\.[^.]*$/, '') + '.' + to.value;
        return res.blob().then(function (blob) { return { blob: blob, name: name }; });
      }).then(function (r) {
        if (lastUrl) URL.revokeObjectURL(lastUrl);
        lastUrl = URL.createObjectURL(r.blob);
        status.textContent = '変換できました（' + fmtSize(r.blob.size) + '）';
        var a = el('a', 'btn', 'ダウンロード: ' + r.name);
        a.href = lastUrl;
        a.download = r.name;
        a.style.marginTop = '8px';
        status.appendChild(el('br'));
        status.appendChild(a);
        if (window.cpServerAutoSave) { try { cpServerAutoSave(r.blob, r.name); } catch (e) {} }
      }).catch(function (e) {
        status.textContent = (e.message && e.message !== 'Failed to fetch')
          ? e.message
          : 'サーバーに接続できませんでした。時間をおいてお試しください';
      }).then(function () { btn.disabled = false; });
    };
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
