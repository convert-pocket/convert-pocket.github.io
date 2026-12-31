/* クラウド変換 (/cloud/ 専用ページ): boxd上の変換サーバーで動画・音声・画像を変換する。
   アップロード進捗 (XHR) → 変換進捗 (ジョブAPIをポーリング) → ダウンロード進捗 (XHR) を
   それぞれ％と全体％で表示する。ファイルは変換直後にサーバーから削除される。 */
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
    var mount = document.getElementById('cloudConvertMount');
    if (!mount || document.getElementById('cloudConvert')) return;

    var sec = el('section');
    sec.id = 'cloudConvert';
    sec.innerHTML =
      '<div class="ccDrop" id="ccDrop" role="button" tabindex="0" aria-label="ファイルを選択、またはここにドロップ">' +
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M17.5 19a4.5 4.5 0 0 0 .42-8.98 6 6 0 0 0-11.7 1.62A4 4 0 0 0 7 19z"/><path d="M12 12v9M8.5 15.5L12 12l3.5 3.5"/></svg>' +
        '<h2>ファイルをドロップ</h2>' +
        '<p>動画・音声・画像（200MB・15分まで）</p>' +
        '<span class="btn">ファイルを選択</span>' +
        '<p class="ccFileName" id="ccFileName"></p>' +
      '</div>' +
      '<div class="ccCtl">' +
        '<label class="ccField"><span>変換先</span><select id="ccTo" aria-label="変換先の形式"></select></label>' +
        '<label class="ccField"><span>画質・音質</span><select id="ccQuality" aria-label="画質・音質">' +
          '<option value="high">高画質</option><option value="standard" selected>標準</option>' +
          '<option value="light">軽量</option><option value="tiny">最軽量</option></select></label>' +
        '<button type="button" class="btn ccGo" id="ccGo">クラウドで変換</button>' +
      '</div>' +
      '<div class="ccProgress" id="ccProgress" hidden>' +
        '<div class="ccOverall"><span id="ccStage">準備中…</span><strong id="ccOverallPct">0%</strong></div>' +
        '<div class="ccBar ccBarBig"><i id="ccOverallBar"></i></div>' +
        '<div class="ccStep"><span>アップロード</span><div class="ccBar"><i id="ccUpBar"></i></div><b id="ccUpPct">0%</b></div>' +
        '<div class="ccStep"><span>変換</span><div class="ccBar"><i id="ccConvBar"></i></div><b id="ccConvPct">0%</b></div>' +
        '<div class="ccStep"><span>ダウンロード</span><div class="ccBar"><i id="ccDlBar"></i></div><b id="ccDlPct">0%</b></div>' +
      '</div>' +
      '<div class="ccStatus" id="ccStatus" role="status" aria-live="polite"></div>' +
      '<p class="ccNote">ファイルは変換のためだけにサーバーへ送信され、変換が終わるとすぐに削除されます。保存はされません。</p>';
    mount.appendChild(sec);

    var file = el('input');
    file.type = 'file';
    file.accept = 'video/*,audio/*,image/*';
    file.hidden = true;
    file.setAttribute('aria-label', 'クラウド変換するファイル');
    sec.appendChild(file);

    var to = sec.querySelector('#ccTo');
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

    var drop = sec.querySelector('#ccDrop');
    var fileName = sec.querySelector('#ccFileName');
    var btn = sec.querySelector('#ccGo');
    var status = sec.querySelector('#ccStatus');
    var prog = sec.querySelector('#ccProgress');
    var chosen = null;

    function setFile(f) {
      chosen = f || null;
      fileName.textContent = f ? f.name + '（' + fmtSize(f.size) + '）' : '';
      status.textContent = '';
    }
    drop.onclick = function () { file.click(); };
    drop.onkeydown = function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); file.click(); }
    };
    file.onchange = function () { setFile(file.files && file.files[0]); };
    ['dragenter', 'dragover'].forEach(function (ev) {
      drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add('over'); });
    });
    ['dragleave', 'drop'].forEach(function (ev) {
      drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove('over'); });
    });
    drop.addEventListener('drop', function (e) {
      var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) setFile(f);
    });

    var bars = {
      up: [sec.querySelector('#ccUpBar'), sec.querySelector('#ccUpPct')],
      conv: [sec.querySelector('#ccConvBar'), sec.querySelector('#ccConvPct')],
      dl: [sec.querySelector('#ccDlBar'), sec.querySelector('#ccDlPct')]
    };
    var overallBar = sec.querySelector('#ccOverallBar');
    var overallPct = sec.querySelector('#ccOverallPct');
    var stageEl = sec.querySelector('#ccStage');
    var pct = { up: 0, conv: 0, dl: 0 };
    function render(stage) {
      ['up', 'conv', 'dl'].forEach(function (k) {
        bars[k][0].style.width = pct[k] + '%';
        bars[k][1].textContent = pct[k] + '%';
      });
      var overall = Math.round(pct.up * 0.4 + pct.conv * 0.5 + pct.dl * 0.1);
      overallBar.style.width = overall + '%';
      overallPct.textContent = overall + '%';
      if (stage) stageEl.textContent = stage;
    }
    function fail(msg) {
      status.textContent = msg;
      status.classList.add('err');
      btn.disabled = false;
    }

    var lastUrl = null;
    btn.onclick = function () {
      var f = chosen;
      status.classList.remove('err');
      status.innerHTML = '';
      if (!f) { status.textContent = 'ファイルを選んでください'; return; }
      if (f.size > MAX) { status.textContent = '200MBまでのファイルに対応しています（' + fmtSize(f.size) + '）'; return; }
      btn.disabled = true;
      prog.hidden = false;
      pct = { up: 0, conv: 0, dl: 0 };
      render('アップロード中… 0%');
      if (window.gtag) gtag('event', 'cloud_convert', { conversion_pair: 'cloud->' + to.value });

      var xhr = new XMLHttpRequest();
      xhr.open('POST', API + '/jobs?to=' + encodeURIComponent(to.value) +
               '&quality=' + encodeURIComponent(sec.querySelector('#ccQuality').value));
      xhr.setRequestHeader('X-Filename', encodeURIComponent(f.name));
      xhr.responseType = 'json';
      xhr.upload.onprogress = function (e) {
        if (e.lengthComputable) {
          pct.up = Math.round(e.loaded / e.total * 100);
          render('アップロード中… ' + pct.up + '%（' + fmtSize(e.loaded) + ' / ' + fmtSize(e.total) + '）');
        }
      };
      xhr.onerror = function () { fail('サーバーに接続できませんでした。時間をおいてお試しください'); };
      xhr.onload = function () {
        var j = xhr.response || {};
        if (xhr.status !== 202 || !j.id) {
          fail(j.error || '変換に失敗しました（' + xhr.status + '）');
          return;
        }
        pct.up = 100;
        render('変換待ち…');
        poll(j.id, f);
      };
      xhr.send(f);
    };

    function poll(id, f) {
      fetch(API + '/jobs/' + encodeURIComponent(id))
        .then(function (r) { return r.json(); })
        .then(function (j) {
          if (j.state === 'error') { fail(j.error || '変換に失敗しました'); return; }
          if (j.state === 'done') {
            pct.conv = 100;
            render('ダウンロード中… 0%');
            download(id, j, f);
            return;
          }
          pct.conv = Math.max(pct.conv, j.percent || 0);
          render(j.state === 'queued' ? '変換待ち…' : '変換中… ' + pct.conv + '%');
          setTimeout(function () { poll(id, f); }, 600);
        })
        .catch(function () { setTimeout(function () { poll(id, f); }, 1500); });
    }

    function download(id, j, f) {
      var xhr = new XMLHttpRequest();
      xhr.open('GET', API + '/jobs/' + encodeURIComponent(id) + '/download');
      xhr.responseType = 'blob';
      xhr.onprogress = function (e) {
        if (e.lengthComputable) {
          pct.dl = Math.round(e.loaded / e.total * 100);
          render('ダウンロード中… ' + pct.dl + '%（' + fmtSize(e.loaded) + ' / ' + fmtSize(e.total) + '）');
        }
      };
      xhr.onerror = function () { fail('ダウンロードに失敗しました。もう一度お試しください'); };
      xhr.onload = function () {
        if (xhr.status !== 200) { fail('ダウンロードに失敗しました（' + xhr.status + '）'); return; }
        var blob = xhr.response;
        var name = j.name || f.name.replace(/\.[^.]*$/, '') + '.' + to.value;
        pct.dl = 100;
        render('完了');
        if (lastUrl) URL.revokeObjectURL(lastUrl);
        lastUrl = URL.createObjectURL(blob);
        status.textContent = '変換できました（' + fmtSize(blob.size) + '）';
        var a = el('a', 'btn ccDl', 'ダウンロード: ' + name);
        a.href = lastUrl;
        a.download = name;
        status.appendChild(el('br'));
        status.appendChild(a);
        a.click();
        if (window.cpServerAutoSave) { try { cpServerAutoSave(blob, name); } catch (e) {} }
        btn.disabled = false;
      };
      xhr.send();
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
