/* クラウド変換 (/cloud/): 通常変換（トップ）と同じUI・機能で、
   変換・圧縮・加工を NothingHost 上のサーバーで行う。
   基本はストリーム方式: サーバーに保存せず、送りながら変換してそのまま受け取る。
   流しながら変換できない形式（MP4/MOVで目次が末尾にあるもの、ICO出力など）だけ
   一時ファイル方式に自動で切り替え、変換・ダウンロード後にすぐ削除する。
   上限: 1ファイル1GBまで、動画・音声は60分まで。
   複数ファイル / ファイルごとの変換先・歯車設定 / 進捗％
   / 個別ダウンロード・すべてZIP・1つずつ全部（cp-ui.js が #zipAll 横に追加）
   / Drive・Dropbox・URL からの追加は cloud-open.js / url-open.js が
     #drop・#fileInput・window.cpAddFiles を使って行う（トップと共通）。 */
(function () {
  'use strict';
  var API = 'https://convert-pocket.nth.tw';
  var MAX = 1024 * 1024 * 1024; // 1GB
  var MAX_MIN = 60; // 動画・音声は60分まで
  var IMG_EXT = 'png jpg jpeg webp gif bmp ico tiff tif heic heif avif svg'.split(' ');
  var AUD_EXT = 'mp3 wav ogg m4a flac aac opus wma aiff aif amr ac3'.split(' ');
  var VID_EXT = 'mp4 webm mov mkv avi m4v 3gp wmv flv mpeg mpg ts mts'.split(' ');
  var IMG_OUT = ['png', 'jpg', 'webp', 'gif', 'bmp', 'ico', 'tiff', 'svg'];
  var AUD_OUT = ['mp3', 'wav', 'ogg', 'm4a', 'flac', 'aac', 'opus', 'aiff', 'wma'];
  var VID_OUT = ['mp4', 'webm', 'mov', 'mkv', 'avi', 'gif', 'mp3', 'wav', 'm4a'];
  var POPULAR = ['mp3', 'jpg', 'png', 'mp4', 'webp', 'gif', 'pdfcompress'];
  // 圧縮・加工: target に加工キーを持ち、サーバーへ to=出力形式&op=加工キー を送る。
  // to:'same' は入力と同形式 (jpg/png/webp、それ以外は jpg)。
  var OPS = {
    vcompress:   { label: '動画圧縮（MP4・720p）', to: 'mp4', kind: 'video', preset: { crf: 28, maxHeight: 720 } },
    mute:        { label: '音声を消す（MP4）', to: 'mp4', kind: 'video' },
    vrotate:     { label: '動画を90°回転（MP4）', to: 'mp4', kind: 'video' },
    vspeed:      { label: '動画速度1.5倍（MP4）', to: 'mp4', kind: 'video' },
    vreverse:    { label: '動画逆再生（MP4）', to: 'mp4', kind: 'video' },
    thumb:       { label: 'サムネイル抽出（PNG）', to: 'png', kind: 'thumb' },
    gifcompress: { label: 'GIF圧縮（GIF）', to: 'gif', kind: 'gif', preset: { advGifFps: 10, advGifWidth: 480 } },
    acompress:   { label: '音声圧縮（MP3）', to: 'mp3', kind: 'audio', preset: { bitrate: 128 } },
    normalize:   { label: '音量正規化（MP3）', to: 'mp3', kind: 'audio' },
    volume:      { label: '音量アップ（MP3）', to: 'mp3', kind: 'audio' },
    aspeed:      { label: '速度1.5倍（MP3）', to: 'mp3', kind: 'audio' },
    areverse:    { label: '逆再生（MP3）', to: 'mp3', kind: 'audio' },
    waveform:    { label: '波形画像（PNG）', to: 'png', kind: null },
    spectrogram: { label: 'スペクトログラム（PNG）', to: 'png', kind: null },
    imgcompress: { label: '画像圧縮', to: 'same', kind: 'image', preset: { imgQuality: 80 } },
    mono:        { label: 'モノクロ（PNG）', to: 'png', kind: 'image' },
    blur:        { label: 'ぼかし（PNG）', to: 'png', kind: 'image' },
    rotate:      { label: '右90°回転（PNG）', to: 'png', kind: 'image' },
    flip:        { label: '反転（PNG）', to: 'png', kind: 'image' },
    sharpen:     { label: 'シャープ（PNG）', to: 'png', kind: 'image' },
    noexif:      { label: 'EXIF削除', to: 'same', kind: 'image' },
    pdfcompress: { label: 'PDF圧縮（PDF）', to: 'pdf', kind: null },
    pdfrotate:   { label: 'PDF回転・右90°（PDF）', to: 'pdf', kind: null },
    pdfmeta:     { label: 'メタデータ削除（PDF）', to: 'pdf', kind: null }
  };
  var TEMP_ONLY_OPS = ['vreverse', 'areverse', 'waveform', 'spectrogram'];
  function sameExt(j) {
    if (j.ext === 'jpg' || j.ext === 'jpeg') return 'jpg';
    if (j.ext === 'png' || j.ext === 'webp') return j.ext;
    return 'jpg';
  }
  function outExt(j) {
    var op = OPS[j.target];
    if (!op) return j.target;
    return op.to === 'same' ? sameExt(j) : op.to;
  }
  function opLabel(j, t) {
    var op = OPS[t];
    if (!op) return null;
    if (op.to === 'same') return op.label + '（' + sameExt(j).toUpperCase() + '）';
    return op.label;
  }
  var CAT_STYLE = {
    image: { label: '画像', c: '#7c3aed', icon: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21"/>' },
    audio: { label: '音声', c: '#db2777', icon: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>' },
    video: { label: '動画', c: '#2563eb', icon: '<rect x="2" y="5" width="15" height="14" rx="2"/><path d="m17 10 5-3v10l-5-3"/>' },
    pdf: { label: 'PDF', c: '#dc2626', icon: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/>' },
    other: { label: 'ファイル', c: '#64748b', icon: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/>' }
  };
  var ADV_DEFAULTS = { imgQuality: 92, maxWidth: 0, bgColor: '#ffffff', stripMeta: true, maxHeight: 0, crf: 23, bitrate: 192, advGifFps: 12, advGifWidth: 640 };
  var GEAR_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>';
  var DL_SVG = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/></svg>';

  var jobs = [], nextId = 1, converting = false;
  var SCRIPT_SRC = (document.currentScript && document.currentScript.src) || '';
  function $(s) { return document.querySelector(s); }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function fmtSize(n) {
    if (n < 1024) return n + ' B';
    if (n < 1048576) return (n / 1024).toFixed(1) + ' KB';
    if (n < 1073741824) return (n / 1048576).toFixed(1) + ' MB';
    return (n / 1073741824).toFixed(2) + ' GB';
  }
  function toast(msg) {
    var t = $('#toast');
    if (!t) return;
    t.textContent = msg; t.classList.add('show');
    setTimeout(function () { t.classList.remove('show'); }, 3200);
  }
  function extOf(name) { var m = /\.([^.]+)$/.exec(name || ''); return m ? m[1].toLowerCase() : ''; }
  function category(ext) {
    if (ext === 'pdf') return 'pdf';
    if (IMG_EXT.indexOf(ext) >= 0) return 'image';
    if (AUD_EXT.indexOf(ext) >= 0) return 'audio';
    if (VID_EXT.indexOf(ext) >= 0) return 'video';
    return 'other';
  }
  function targetsFor(j) {
    if (j.cat === 'pdf') return ['pdfcompress', 'pdfrotate', 'pdfmeta'];
    if (j.cat === 'image') return IMG_OUT.filter(function (t) { return t !== j.ext && !(j.ext === 'jpeg' && t === 'jpg'); })
      .concat(['pdf'], j.ext === 'gif' ? ['gifcompress'] : [],
        ['imgcompress', 'mono', 'blur', 'rotate', 'flip', 'sharpen', 'noexif']);
    if (j.cat === 'audio') return AUD_OUT.filter(function (t) { return t !== j.ext; })
      .concat(['acompress', 'normalize', 'volume', 'aspeed', 'areverse', 'waveform', 'spectrogram']);
    if (j.cat === 'video') return VID_OUT.slice()
      .concat(['vcompress', 'mute', 'vrotate', 'vspeed', 'vreverse', 'thumb', 'gifcompress',
        'acompress', 'normalize', 'volume', 'aspeed', 'areverse', 'waveform', 'spectrogram']);
    return [];
  }
  function defaultTarget(j) {
    if (j.cat === 'pdf') return 'pdfcompress';
    if (j.cat === 'image') return j.ext === 'jpg' || j.ext === 'jpeg' ? 'png' : 'jpg';
    if (j.cat === 'audio') return j.ext === 'mp3' ? 'wav' : 'mp3';
    if (j.cat === 'video') return j.ext === 'mp4' ? 'webm' : 'mp4';
    return '';
  }
  function advKind(j) {
    if (OPS[j.target]) return OPS[j.target].kind;
    if (AUD_OUT.indexOf(j.target) >= 0) return 'audio';
    if (j.target === 'gif') return 'gif';
    if (['mp4', 'webm', 'mov', 'mkv', 'avi'].indexOf(j.target) >= 0) return 'video';
    if (j.cat === 'image') return 'image';
    return null;
  }
  function advPanel(j) {
    var kind = advKind(j);
    if (!kind || !j._advOpen) return '';
    function sel(field, opts) {
      return '<select data-adv="' + j.id + ':' + field + '">' + opts.map(function (o) {
        return '<option value="' + o[0] + '"' + (String(j[field]) === String(o[0]) ? ' selected' : '') + '>' + o[1] + '</option>';
      }).join('') + '</select>';
    }
    var h = '<div class="advPanel" role="group" aria-label="詳細設定">';
    if (kind === 'image') {
      h += '<label>品質</label><input type="range" min="10" max="100" step="1" value="' + j.imgQuality + '" data-adv="' + j.id + ':imgQuality" aria-label="品質"><span data-advval="' + j.id + '">' + j.imgQuality + '</span>';
      h += '<label>サイズ変更（最大幅）</label>' + sel('maxWidth', [[0, '元のサイズ'], [1920, '1920px'], [1280, '1280px'], [800, '800px'], [480, '480px']]);
      h += '<label>背景色（透過部分）</label><input type="color" value="' + j.bgColor + '" data-adv="' + j.id + ':bgColor" aria-label="背景色">';
      h += '<span class="advNote">メタデータ（EXIF・位置情報）は再変換で自動削除されます</span>';
    } else if (kind === 'video') {
      h += '<label>画質</label>' + sel('crf', [[18, '高画質'], [23, '標準'], [28, '軽量'], [35, '最軽量']]);
      h += '<label>サイズ変更（最大の高さ）</label>' + sel('maxHeight', [[0, '元のサイズ'], [1080, '1080p'], [720, '720p'], [480, '480p']]);
      h += '<label>メタデータ削除</label><input type="checkbox" data-adv="' + j.id + ':stripMeta"' + (j.stripMeta ? ' checked' : '') + ' aria-label="メタデータ削除">';
    } else if (kind === 'audio') {
      h += '<label>ビットレート</label>' + sel('bitrate', [[128, '128kbps（軽量）'], [192, '192kbps（標準）'], [320, '320kbps（高音質）']]);
      h += '<label>メタデータ削除</label><input type="checkbox" data-adv="' + j.id + ':stripMeta"' + (j.stripMeta ? ' checked' : '') + ' aria-label="メタデータ削除">';
    } else if (kind === 'thumb') {
      h += '<label>サイズ変更（最大幅）</label>' + sel('maxWidth', [[0, '元のサイズ'], [1920, '1920px'], [1280, '1280px'], [800, '800px'], [480, '480px']]);
    } else if (kind === 'gif') {
      h += '<label>fps</label>' + sel('advGifFps', [[8, '8fps'], [10, '10fps'], [12, '12fps'], [15, '15fps'], [24, '24fps']]);
      h += '<label>幅</label>' + sel('advGifWidth', [[320, '320px'], [480, '480px'], [640, '640px'], [800, '800px']]);
      h += '<label>メタデータ削除</label><input type="checkbox" data-adv="' + j.id + ':stripMeta"' + (j.stripMeta ? ' checked' : '') + ' aria-label="メタデータ削除">';
    }
    if (jobs.length > 1) h += '<button type="button" class="advBtn" data-advall="' + j.id + '">すべてのファイルに適用</button>';
    h += '<button type="button" class="advBtn" data-advreset="' + j.id + '">設定をリセット</button></div>';
    return h;
  }
  function resultName(j) {
    var suffix = ($('#nameSuffix') && $('#nameSuffix').value || '').replace(/[\\/:*?"<>|]/g, '');
    var serial = $('#nameSerial') && $('#nameSerial').checked;
    var stem = j.file.name.replace(/\.[^.]*$/, '') || 'converted';
    var idx = jobs.filter(function (x) { return x.result; }).indexOf(j);
    return stem + suffix + (serial && idx >= 0 ? '_' + (idx + 1) : '') + '.' + outExt(j);
  }
  function overallPct(j) {
    if (j.mode === 'local') {
      if (j.status === 'done') return 100;
      return Math.min(99, Math.round((j.pct.up || 0) * 0.2 + (j.pct.conv || 0) * 0.7 + (j.pct.dl || 0) * 0.1));
    }
    if (j.mode === 'stream') {
      if (j.status === 'done') return 100;
      return Math.min(99, Math.round((j.pct.up || 0) * 0.7 + (j.pct.dl || 0) * 0.3));
    }
    return Math.round((j.pct.up || 0) * 0.4 + (j.pct.conv || 0) * 0.5 + (j.pct.dl || 0) * 0.1);
  }
  function render() {
    var box = $('#jobs');
    if (!box) return;
    box.classList.toggle('show', jobs.length > 0);
    var done = jobs.filter(function (j) { return j.status === 'done'; }).length;
    var working = jobs.some(function (j) { return j.status === 'working'; });
    var allPct = jobs.length ? Math.round(jobs.reduce(function (a, j) {
      return a + (j.status === 'done' ? 100 : j.status === 'error' ? 100 : overallPct(j));
    }, 0) / jobs.length) : 0;
    $('#jobsSummary').innerHTML = jobs.length + '件中 <span class="doneN">' + done + '件完了</span>' +
      (working || (done && done < jobs.length) ? ' ・ 全体 ' + allPct + '%' : '');
    $('#convertAll').querySelector('span').textContent = jobs.length > 1 ? 'すべて処理（' + jobs.length + '件）' : 'すべて処理';
    $('#convertAll').disabled = converting || !jobs.some(function (j) { return j.status !== 'done' && j.cat !== 'other'; });
    $('#zipAll').disabled = !done;
    $('#jobList').innerHTML = jobs.map(function (j) {
      var st = CAT_STYLE[j.cat];
      var allT = targetsFor(j);
      var pop = allT.filter(function (t) { return POPULAR.indexOf(t) >= 0; })
        .sort(function (a, b) { return POPULAR.indexOf(a) - POPULAR.indexOf(b); });
      var rest = allT.filter(function (t) { return POPULAR.indexOf(t) < 0; });
      function opt(t) {
        var lbl = opLabel(j, t);
        return '<option value="' + t + '"' + (t === j.target ? ' selected' : '') + '>' +
          (lbl || ('→ ' + (t === 'svg' ? 'SVG（ベクター化）' : t.toUpperCase()))) + '</option>';
      }
      var opts = (pop.length ? '<optgroup label="よく使う変換先">' + pop.map(opt).join('') + '</optgroup>' : '') +
                 (rest.length ? '<optgroup label="その他">' + rest.map(opt).join('') + '</optgroup>' : '');
      var statusText = { ready: '待機中', working: j.stage || '処理中…', done: '完了', error: 'エラー' }[j.status];
      var dl = j.status === 'done' && j.result
        ? '<button class="btn" style="padding:9px 18px;font-size:14px" data-dl="' + j.id + ':0">' + DL_SVG + 'ダウンロード</button>' : '';
      var stepLabels = j.mode === 'stream'
        ? [['送信', 'up'], ['処理（送信と同時）', 'conv'], ['受信', 'dl']]
        : j.mode === 'local'
          ? [['読み込み', 'up'], ['ベクター化（トレース）', 'conv'], ['完了', 'dl']]
          : [['アップロード', 'up'], ['処理', 'conv'], ['ダウンロード', 'dl']];
      var steps = j.status === 'working' || (j.status === 'done' && j.pct.dl)
        ? '<div class="ccSteps">' +
          stepLabels.map(function (s) {
            return '<div class="ccStep" data-step="' + s[1] + '">' + s[0] + ' <b>' + (j.pct[s[1]] || 0) + '%</b>' +
              '<div class="bar"><i style="width:' + (j.pct[s[1]] || 0) + '%"></i></div></div>';
          }).join('') + '</div>' : '';
      return '<div class="job" data-job="' + j.id + '">' +
        '<div class="ic" style="background:' + st.c + '"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">' + st.icon + '</svg></div>' +
        '<div class="meta"><div class="name">' + esc(j.file.name) +
          (j.ext ? '<span class="fmtBadge">' + esc(j.ext.toUpperCase()) + '</span>' : '') + '</div>' +
          '<div class="sub">' + st.label + ' ・ ' + fmtSize(j.file.size) +
          (j.status === 'done' && j.result ? ' → ' + fmtSize(j.result.size) : '') +
          (j.error ? ' ・ <span style="color:var(--err)">' + esc(j.error) + '</span>' : '') + '</div>' +
          '<div class="bar ccMainBar" style="display:' + (j.status === 'working' ? 'block' : 'none') + '"><i style="width:' + overallPct(j) + '%"></i></div></div>' +
        (j.cat === 'other'
          ? '<div class="sub">動画・音声・画像・PDFに対応しています</div>'
          : '<div class="targetWrap"><label>変換・加工先</label><span class="arrow">→</span>' +
            '<select data-sel="' + j.id + '" aria-label="変換・加工先"' + (j.status === 'working' ? ' disabled' : '') + '>' + opts + '</select>' +
            (advKind(j) ? '<button type="button" class="gearBtn" data-advtoggle="' + j.id + '" aria-expanded="' + (j._advOpen ? 'true' : 'false') + '" aria-label="詳細設定" title="詳細設定（品質・サイズなど）">' + GEAR_SVG + '</button>' : '') +
            '</div>') +
        '<span class="st ' + j.status + '">' + esc(statusText) + (j.status === 'working' ? ' ' + overallPct(j) + '%' : '') + '</span>' +
        dl +
        '<button type="button" class="iconbtn" data-remove="' + j.id + '" aria-label="削除" title="削除"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/></svg></button>' +
        advPanel(j) + steps +
        '</div>';
    }).join('');
    bindJobEvents();
  }
  // Progress updates must NOT rebuild the job list: render() on every
  // upload/download/poll event destroyed and recreated the whole row
  // (select, gear, buttons) many times a second -> visible flicker
  // (ちかちか) and lost focus. Update only text/bar widths, throttled.
  function renderProgress(j) {
    if (j.status !== 'working') return; // 完了後に遅れて発火したタイマーが表示を戻さないように
    var now = Date.now();
    if (j._progAt && now - j._progAt < 150) {
      if (!j._progTimer) j._progTimer = setTimeout(function () {
        j._progTimer = null; j._progAt = 0; renderProgress(j);
      }, 160);
      return;
    }
    j._progAt = now;
    var row = document.querySelector('[data-job="' + j.id + '"]');
    if (!row) { render(); return; }
    var pct = overallPct(j);
    var bar = row.querySelector('.ccMainBar i');
    if (bar) bar.style.width = pct + '%';
    var st = row.querySelector('.st');
    if (st) {
      var txt = (j.stage || '処理中…') + ' ' + pct + '%';
      if (st.textContent !== txt) st.textContent = txt;
    }
    ['up', 'conv', 'dl'].forEach(function (k) {
      var step = row.querySelector('[data-step="' + k + '"]');
      if (!step) return;
      var b = step.querySelector('b'), i = step.querySelector('.bar i');
      var v = (j.pct[k] || 0) + '%';
      if (b && b.textContent !== v) b.textContent = v;
      if (i) i.style.width = v;
    });
    var done = jobs.filter(function (x) { return x.status === 'done'; }).length;
    var allPct = jobs.length ? Math.round(jobs.reduce(function (a, x) {
      return a + (x.status === 'done' || x.status === 'error' ? 100 : overallPct(x));
    }, 0) / jobs.length) : 0;
    var sum = $('#jobsSummary');
    if (sum) {
      var html = jobs.length + '件中 <span class="doneN">' + done + '件完了</span> ・ 全体 ' + allPct + '%';
      if (sum.innerHTML !== html) sum.innerHTML = html;
    }
  }
  function bindJobEvents() {
    document.querySelectorAll('[data-sel]').forEach(function (sel) {
      sel.onchange = function () {
        var j = jobs.find(function (x) { return x.id == sel.dataset.sel; });
        if (j) {
          j.target = sel.value;
          // 圧縮系はプリセット（720p・128kbps・品質80など）を歯車設定へ反映
          if (OPS[j.target] && OPS[j.target].preset) Object.assign(j, OPS[j.target].preset);
          j.status = j.result ? 'done' : 'ready'; render();
        }
      };
    });
    document.querySelectorAll('[data-advtoggle]').forEach(function (b) {
      b.onclick = function () {
        var j = jobs.find(function (x) { return x.id == b.dataset.advtoggle; });
        if (j) { j._advOpen = !j._advOpen; render(); }
      };
    });
    document.querySelectorAll('[data-adv]').forEach(function (inp) {
      var parts = inp.dataset.adv.split(':');
      var j = jobs.find(function (x) { return x.id == parts[0]; });
      if (!j) return;
      inp.oninput = inp.onchange = function () {
        var f = parts[1];
        if (inp.type === 'checkbox') j[f] = inp.checked;
        else if (inp.type === 'color') j[f] = inp.value;
        else j[f] = parseInt(inp.value, 10);
        var v = document.querySelector('[data-advval="' + j.id + '"]');
        if (v && f === 'imgQuality') v.textContent = inp.value;
      };
    });
    document.querySelectorAll('[data-advall]').forEach(function (b) {
      b.onclick = function () {
        var src = jobs.find(function (x) { return x.id == b.dataset.advall; });
        if (!src) return;
        jobs.forEach(function (j) {
          Object.keys(ADV_DEFAULTS).forEach(function (k) { j[k] = src[k]; });
        });
        toast('すべてのファイルに設定を適用しました');
        render();
      };
    });
    document.querySelectorAll('[data-advreset]').forEach(function (b) {
      b.onclick = function () {
        var j = jobs.find(function (x) { return x.id == b.dataset.advreset; });
        if (j) { Object.assign(j, ADV_DEFAULTS); render(); }
      };
    });
    document.querySelectorAll('[data-remove]').forEach(function (b) {
      b.onclick = function () {
        jobs = jobs.filter(function (x) { return x.id != b.dataset.remove; });
        render();
      };
    });
    document.querySelectorAll('[data-dl]').forEach(function (b) {
      b.onclick = function () {
        var j = jobs.find(function (x) { return x.id == b.dataset.dl.split(':')[0]; });
        if (j && j.result) downloadBlob(j.result, resultName(j));
      };
    });
  }
  function downloadBlob(blob, name) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  }
  function addFiles(files) {
    var added = 0;
    Array.prototype.forEach.call(files || [], function (f) {
      var j = Object.assign({
        id: nextId++, file: f, ext: extOf(f.name), status: 'ready',
        pct: { up: 0, conv: 0, dl: 0 }, result: null, error: '', _advOpen: false
      }, ADV_DEFAULTS);
      j.cat = category(j.ext);
      j.target = defaultTarget(j);
      if (f.size > MAX) { j.status = 'error'; j.error = '1GBまでのファイルに対応しています'; }
      jobs.push(j); added++;
    });
    if (added) render();
    return added;
  }
  window.cpAddFiles = addFiles;

  function jobParams(j) {
    var kind = advKind(j);
    var p = new URLSearchParams();
    p.set('to', outExt(j));
    if (OPS[j.target]) p.set('op', j.target);
    if (kind === 'video') { p.set('crf', j.crf); p.set('maxh', j.maxHeight || 0); }
    if (kind === 'audio') p.set('bitrate', j.bitrate);
    if (kind === 'gif') { p.set('fps', j.advGifFps); p.set('gifw', j.advGifWidth); }
    if (kind === 'image' || kind === 'thumb') {
      if (kind === 'image') p.set('imgq', j.imgQuality);
      if (j.maxWidth) p.set('maxw', j.maxWidth);
      if (kind === 'image' && outExt(j) === 'jpg') p.set('bg', j.bgColor);
    }
    p.set('stripmeta', j.stripMeta ? '1' : '0');
    return p.toString();
  }
  // MP4/MOV/M4A は「目次」(moov) がファイル末尾にあると流しながら読めない。
  // 先頭の箱(box)をたどって、映像データ(mdat)より前に moov があるか調べる。
  function needsTempFile(j) {
    if (j.target === 'ico' || j.target === 'svg' || j.target === 'pdf' || j.cat === 'pdf' || TEMP_ONLY_OPS.indexOf(j.target) >= 0) return Promise.resolve(true);
    // 大きいファイルは「送りながら受け取る」ストリーム方式だと回線や
    // 中継の相性で途中で止まることがあるため、一時ファイル方式
    // （アップロード→変換→ダウンロードの順番方式）にする。
    // 巨大ファイル（256MB超）は一時ファイルの容量都合でストリームのまま。
    var sendSize = (j._sendFile || j.file).size;
    if (sendSize >= 16 * 1024 * 1024 && sendSize <= 256 * 1024 * 1024)
      return Promise.resolve(true);
    if (['mp4', 'mov', 'm4v', 'm4a', '3gp'].indexOf(j.ext) < 0 || j.file.size < 4 * 1024 * 1024)
      return Promise.resolve(false);
    var offset = 0, hops = 0;
    function step() {
      if (offset + 8 > j.file.size || hops++ > 32) return Promise.resolve(false);
      return j.file.slice(offset, offset + 16).arrayBuffer().then(function (buf) {
        var v = new DataView(buf);
        var size = v.getUint32(0);
        var type = String.fromCharCode(v.getUint8(4), v.getUint8(5), v.getUint8(6), v.getUint8(7));
        if (type === 'moov') return false;
        if (type === 'mdat') return true;
        if (size === 1) size = Number(v.getBigUint64(8));
        else if (size === 0) return false;
        if (size < 8) return false;
        offset += size;
        return step();
      }).catch(function () { return false; });
    }
    return step();
  }
  function probeDuration(j) {
    if (j.cat !== 'video' && j.cat !== 'audio') return Promise.resolve(0);
    return new Promise(function (resolve) {
      var url = URL.createObjectURL(j.file);
      var el = document.createElement(j.cat === 'video' ? 'video' : 'audio');
      var done = false;
      function finish(d) { if (!done) { done = true; URL.revokeObjectURL(url); resolve(d || 0); } }
      el.preload = 'metadata';
      el.onloadedmetadata = function () { finish(isFinite(el.duration) ? el.duration : 0); };
      el.onerror = function () { finish(0); };
      setTimeout(function () { finish(0); }, 4000);
      el.src = url;
    });
  }

  // サーバーの ffmpeg は SVG を読み取れない（librsvg 無し）ため、
  // SVG入力はブラウザでPNGに描画してから送る。xmlns無し・viewBoxのみ・
  // width/heightが%のSVGも整えて読む（トップ変換と同じ対策）。
  function prepareSendFile(j) {
    j._sendFile = null;
    if (j.ext !== 'svg' || j.target === 'svg') return Promise.resolve();
    j.status = 'working'; j.stage = 'SVGを描画中…'; render();
    return j.file.text().then(function (text) {
      text = text.replace(/^\uFEFF/, '');
      var m = text.match(/<svg\b([^>]*)>/i);
      if (!m) throw new Error('SVGを読み取れませんでした（<svg>タグがありません）');
      var attrs = m[1];
      function attr(n) {
        var a = attrs.match(new RegExp('\\b' + n + '\\s*=\\s*["\']([^"\']*)["\']', 'i'));
        return a ? a[1].trim() : '';
      }
      function len(v) {
        var mm = String(v || '').match(/^([0-9]*\.?[0-9]+)\s*(px|pt|pc|mm|cm|in|em|rem)?$/i);
        if (!mm) return 0;
        var f = { px: 1, pt: 96 / 72, pc: 16, mm: 96 / 25.4, cm: 96 / 2.54, in: 96, em: 16, rem: 16 }[(mm[2] || 'px').toLowerCase()] || 1;
        return parseFloat(mm[1]) * f;
      }
      var vb = attr('viewBox').split(/[\s,]+/).map(Number);
      var vbW = vb.length === 4 && vb[2] > 0 ? vb[2] : 0, vbH = vb.length === 4 && vb[3] > 0 ? vb[3] : 0;
      var w = len(attr('width')), h = len(attr('height'));
      if (!w && vbW) w = vbW;
      if (!h && vbH) h = vbH;
      if (w && !h && vbW && vbH) h = w * vbH / vbW;
      if (h && !w && vbW && vbH) w = h * vbW / vbH;
      if (!w || !h) { w = w || 800; h = h || 600; }
      var longest = Math.max(w, h);
      var want = Math.max(512, j.maxWidth || 0);
      if (longest < want) { var k = want / longest; w *= k; h *= k; }
      else if (longest > 4096) { var k2 = 4096 / longest; w *= k2; h *= k2; }
      w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h));
      var head = '<svg' + attrs;
      if (!/\bxmlns\s*=/i.test(attrs)) head += ' xmlns="http://www.w3.org/2000/svg"';
      head = head.replace(/\s(width|height)\s*=\s*["'][^"']*["']/gi, '');
      head += ' width="' + w + '" height="' + h + '">';
      var fixed = text.slice(0, m.index) + head + text.slice(m.index + m[0].length);
      var url = URL.createObjectURL(new Blob([fixed], { type: 'image/svg+xml;charset=utf-8' }));
      return new Promise(function (resolve, reject) {
        var img = new Image();
        img.onload = function () {
          var c = document.createElement('canvas'); c.width = w; c.height = h;
          c.getContext('2d').drawImage(img, 0, 0, w, h);
          URL.revokeObjectURL(url);
          c.toBlob(function (blob) {
            if (!blob) { reject(new Error('SVGを読み取れませんでした')); return; }
            var stem = j.file.name.replace(/\.[^.]*$/, '') || 'converted';
            j._sendFile = new File([blob], stem + '.png', { type: 'image/png' });
            resolve();
          }, 'image/png');
        };
        img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('SVGを読み取れませんでした')); };
        img.src = url;
      });
    });
  }
  function convertJob(j) {
    j._busyRetry = 0;
    return probeDuration(j).then(function (dur) {
      if (dur > MAX_MIN * 60) {
        j.status = 'error';
        j.error = '動画・音声は60分までのファイルに対応しています（このファイルは約' +
          Math.round(dur / 60) + '分）';
        render();
        return;
      }
      if (j.target === 'svg') return convertJobSvg(j);
      return prepareSendFile(j).then(function () {
        return needsTempFile(j).then(function (temp) {
          return temp ? convertJobTemp(j) : convertJobStream(j);
        });
      }).catch(function (e) {
        j.status = 'error'; j.error = e.message || '処理に失敗しました'; render();
      });
    });
  }
  // SVG出力は本物のベクター化（トレース）。サーバー側の埋め込み生成は使わず、
  // ブラウザ内で輪郭をなぞって<path>だけのSVGを作る（svg-trace.js）。
  // ブラウザが読めない形式（HEIC/TIFF等）や巨大ファイルだけ、サーバーで
  // 一度PNGに変換してからトレースする。
  function loadSvgTrace() {
    if (window.CPSvgTrace) return Promise.resolve(window.CPSvgTrace);
    return new Promise(function (resolve, reject) {
      var sc = document.createElement('script');
      sc.src = SCRIPT_SRC ? SCRIPT_SRC.replace(/cloud-convert\.js(\?.*)?$/, 'svg-trace.js?v=20261231a')
                          : '../assets/svg-trace.js?v=20261231a';
      sc.onload = function () {
        if (window.CPSvgTrace) resolve(window.CPSvgTrace);
        else reject(new Error('ベクター化モジュールの読み込みに失敗しました'));
      };
      sc.onerror = function () { reject(new Error('ベクター化モジュールの読み込みに失敗しました')); };
      document.head.appendChild(sc);
    });
  }
  function convertJobSvg(j) {
    j.mode = 'local';
    j.status = 'working'; j.error = ''; j.result = null;
    j.pct = { up: 100, conv: 5, dl: 0 };
    j.stage = 'ベクター化（トレース）中…';
    render();
    if (window.gtag) gtag('event', 'cloud_convert', { conversion_pair: 'cloud-svg-trace' });
    var traceOpts = {
      maxWidth: j.maxWidth,
      onStatus: function (m) { j.stage = m; j.pct.conv = Math.max(j.pct.conv, 30); renderProgress(j); }
    };
    function finishSvg(blob) {
      j.result = blob;
      j.pct = { up: 100, conv: 100, dl: 100 };
      j.status = 'done'; j.stage = '';
      render();
      if (window.cpServerAutoSave) { try { cpServerAutoSave(j.result, resultName(j)); } catch (e) {} }
    }
    function traceViaServer(trace) {
      // サーバーでPNG化（中間ファイルは自動保存しない）してからトレース
      j.target = 'png';
      j._noAutoSave = true;
      j.stage = 'サーバーで読み込んでからベクター化します…';
      render();
      return needsTempFile(j).then(function (temp) {
        return temp ? convertJobTemp(j) : convertJobStream(j);
      }).then(function () {
        j._noAutoSave = false;
        var pngBlob = j.result;
        j.target = 'svg';
        if (j.status === 'error' || !pngBlob) { render(); return; }
        j.mode = 'local';
        j.status = 'working'; j.result = null;
        j.pct = { up: 100, conv: 40, dl: 0 };
        j.stage = 'ベクター化（トレース）中…';
        render();
        return trace.traceBlob(pngBlob, traceOpts).then(finishSvg);
      });
    }
    return loadSvgTrace().then(function (trace) {
      if (j.file.size > 100 * 1024 * 1024) return traceViaServer(trace);
      return trace.traceBlob(j.file, traceOpts).then(finishSvg, function (e) {
        if (e && e.cpDecodeError) return traceViaServer(trace);
        throw e;
      });
    }).catch(function (e) {
      j.target = 'svg';
      j._noAutoSave = false;
      j.status = 'error';
      j.error = e.message || 'ベクター化に失敗しました';
      render();
    });
  }
  // ストリーム方式: 保存せず、送りながら変換してそのまま受け取る
  function convertJobStream(j, noFallback) {
    return new Promise(function (resolve) {
      j.mode = 'stream';
      j.status = 'working'; j.error = ''; j.result = null;
      j.pct = { up: 0, conv: 0, dl: 0 }; j.stage = '送信しながら処理中…（保存しません）';
      render();
      if (window.gtag) gtag('event', 'cloud_convert', { conversion_pair: 'cloud-stream->' + j.target });
      var xhr = new XMLHttpRequest();
      // 進捗（送信・受信）が45秒止まったら、止まったままにせず
      // 一時ファイル方式へ切り替えてやり直す
      var lastMove = Date.now(), settled = false;
      var watchdog = setInterval(function () {
        if (settled) { clearInterval(watchdog); return; }
        if (Date.now() - lastMove > 45000) {
          clearInterval(watchdog);
          settled = true;
          try { xhr.abort(); } catch (e) {}
          if (!noFallback) { j.stage = '止まったため方式を変えてやり直します…'; render(); convertJobTemp(j, true).then(resolve); }
          else { j.status = 'error'; j.error = '処理が途中で止まりました。もう一度お試しください'; render(); resolve(); }
        }
      }, 5000);
      function settle() { settled = true; clearInterval(watchdog); }
      xhr.open('POST', API + '/stream?' + jobParams(j));
      xhr.setRequestHeader('X-Filename', encodeURIComponent((j._sendFile || j.file).name));
      xhr.responseType = 'blob';
      xhr.upload.onprogress = function (e) {
        lastMove = Date.now();
        if (e.lengthComputable) {
          j.pct.up = Math.round(e.loaded / e.total * 100);
          j.pct.conv = j.pct.up;
          renderProgress(j);
        }
      };
      xhr.onprogress = function (e) {
        lastMove = Date.now();
        // 受信総量は変換が終わるまで分からないため、元ファイル比の目安で表示
        j.pct.dl = Math.min(99, Math.round(e.loaded / Math.max(1, j.file.size) * 100));
        j.stage = '処理しながら受信中… ' + fmtSize(e.loaded);
        renderProgress(j);
      };
      xhr.onerror = function () {
        if (settled) return;
        settle();
        // 途中で切れたら一時ファイル方式で一度だけやり直す
        if (!noFallback) { j.stage = '切断されたため方式を変えてやり直します…'; render(); convertJobTemp(j, true).then(resolve); return; }
        j.status = 'error'; j.error = 'サーバーに接続できませんでした。時間をおいてお試しください';
        render(); resolve();
      };
      xhr.onload = function () {
        if (settled) return;
        settle();
        if (xhr.status === 200) {
          j.result = xhr.response;
          j.pct = { up: 100, conv: 100, dl: 100 };
          j.status = 'done'; j.stage = '';
          render();
          if (window.cpServerAutoSave && !j._noAutoSave) { try { cpServerAutoSave(j.result, resultName(j)); } catch (e) {} }
          resolve(); return;
        }
        // JSONエラー: 流しながら変換できない形式なら一時ファイル方式へ
        var reader = new FileReader();
        reader.onload = function () {
          var r = {};
          try { r = JSON.parse(reader.result); } catch (e) {}
          if (r.code === 'busy' && (j._busyRetry = (j._busyRetry || 0) + 1) <= 20) {
            // 混み合っているだけ: 一時ファイル方式へ逃げず、順番待ちして再試行
            j.stage = '混み合っているため順番待ち中…';
            j.pct = { up: 0, conv: 0, dl: 0 };
            render();
            setTimeout(function () { convertJobStream(j).then(resolve); }, 4000);
          } else if (r.code === 'stream_unsupported' || xhr.status === 404) {
            convertJobTemp(j, true).then(resolve);
          } else {
            j.status = 'error'; j.error = r.error || '処理に失敗しました（' + xhr.status + '）';
            render(); resolve();
          }
        };
        reader.onerror = function () {
          j.status = 'error'; j.error = '処理に失敗しました（' + xhr.status + '）';
          render(); resolve();
        };
        reader.readAsText(xhr.response);
      };
      xhr.send(j._sendFile || j.file);
    });
  }
  // 一時ファイル方式（フォールバック）: 変換・ダウンロード後にすぐ削除される
  function convertJobTemp(j, isFallback) {
    return new Promise(function (resolve) {
      j.mode = 'temp';
      j.status = 'working'; j.error = ''; j.result = null;
      j.pct = { up: 0, conv: 0, dl: 0 }; j.stage = 'アップロード中…（一時ファイル方式）';
      render();
      if (window.gtag) gtag('event', 'cloud_convert', { conversion_pair: 'cloud->' + j.target });
      var xhr = new XMLHttpRequest();
      xhr.open('POST', API + '/jobs?' + jobParams(j));
      xhr.setRequestHeader('X-Filename', encodeURIComponent((j._sendFile || j.file).name));
      if (isFallback) xhr.setRequestHeader('X-CP-Fallback', '1');
      xhr.responseType = 'json';
      xhr.upload.onprogress = function (e) {
        if (e.lengthComputable) {
          j.pct.up = Math.round(e.loaded / e.total * 100);
          j.stage = 'アップロード中…（一時ファイル方式）';
          renderProgress(j);
        }
      };
      xhr.onerror = function () {
        j.status = 'error'; j.error = 'サーバーに接続できませんでした。時間をおいてお試しください';
        render(); resolve();
      };
      xhr.onload = function () {
        var r = xhr.response || {};
        if (xhr.status !== 202 || !r.id) {
          j.status = 'error'; j.error = r.error || '処理に失敗しました（' + xhr.status + '）';
          render(); resolve(); return;
        }
        j.pct.up = 100; j.stage = '処理待ち…'; render();
        poll(r.id, j, resolve);
      };
      xhr.send(j._sendFile || j.file);
    });
  }
  function poll(id, j, resolve, state) {
    state = state || { fails: 0, lastPct: -1, lastMove: Date.now() };
    fetch(API + '/jobs/' + encodeURIComponent(id))
      .then(function (r) { return r.json(); })
      .then(function (r) {
        if (r.state === 'error') {
          j.status = 'error'; j.error = r.error || '処理に失敗しました';
          render(); resolve(); return;
        }
        if (r.state === 'done') {
          j.pct.conv = 100; j.stage = 'ダウンロード中…'; render();
          downloadResult(id, j, resolve); return;
        }
        state.fails = 0;
        j.pct.conv = Math.max(j.pct.conv, r.percent || 0);
        if (j.pct.conv !== state.lastPct || r.state === 'queued') {
          state.lastPct = j.pct.conv; state.lastMove = Date.now();
        } else if (Date.now() - state.lastMove > 180000) {
          j.status = 'error';
          j.error = '処理が途中で止まりました。もう一度お試しください';
          render(); resolve(); return;
        }
        j.stage = r.state === 'queued' ? '処理待ち（順番待ち）…' : '処理中…';
        renderProgress(j);
        setTimeout(function () { poll(id, j, resolve, state); }, 600);
      })
      .catch(function () {
        if (++state.fails > 20) {
          j.status = 'error';
          j.error = 'サーバーに接続できませんでした。時間をおいてお試しください';
          render(); resolve(); return;
        }
        setTimeout(function () { poll(id, j, resolve, state); }, 1500);
      });
  }
  function downloadResult(id, j, resolve) {
    var xhr = new XMLHttpRequest();
    xhr.open('GET', API + '/jobs/' + encodeURIComponent(id) + '/download');
    xhr.responseType = 'blob';
    xhr.onprogress = function (e) {
      if (e.lengthComputable) {
        j.pct.dl = Math.round(e.loaded / e.total * 100);
        renderProgress(j);
      }
    };
    xhr.onerror = function () {
      j.status = 'error'; j.error = 'ダウンロードに失敗しました。もう一度お試しください';
      render(); resolve();
    };
    xhr.onload = function () {
      if (xhr.status !== 200) {
        j.status = 'error'; j.error = 'ダウンロードに失敗しました（' + xhr.status + '）';
        render(); resolve(); return;
      }
      j.result = xhr.response;
      j.pct.dl = 100; j.status = 'done'; j.stage = '';
      render();
      if (window.cpServerAutoSave && !j._noAutoSave) { try { cpServerAutoSave(j.result, resultName(j)); } catch (e) {} }
      resolve();
    };
    xhr.send();
  }
  function convertAll() {
    if (converting) return;
    var targets = jobs.filter(function (j) { return j.cat !== 'other' && j.status !== 'working' && j.file.size <= MAX; });
    if (!targets.length) { toast('処理できるファイルがありません'); return; }
    converting = true; render();
    var chain = Promise.resolve();
    targets.forEach(function (j) { chain = chain.then(function () { return convertJob(j); }); });
    chain.then(function () {
      converting = false; render();
      var done = jobs.filter(function (j) { return j.status === 'done'; }).length;
      toast(done + ' / ' + jobs.length + '件の処理が完了しました');
    });
  }
  function zipAll() {
    var done = jobs.filter(function (j) { return j.status === 'done' && j.result; });
    if (!done.length || typeof JSZip === 'undefined') return;
    var zip = new JSZip(), used = {};
    done.forEach(function (j) {
      var name = resultName(j);
      if (used[name]) {
        var i = 2, stem = name.replace(/\.[^.]*$/, ''), ext = name.slice(stem.length);
        while (used[stem + ' (' + i + ')' + ext]) i++;
        name = stem + ' (' + i + ')' + ext;
      }
      used[name] = 1;
      zip.file(name, j.result);
    });
    zip.generateAsync({ type: 'blob' }).then(function (blob) {
      downloadBlob(blob, 'converted.zip');
    });
  }
  function init() {
    var drop = $('#drop'), input = $('#fileInput');
    if (!drop || !input) return;
    $('#cpPickFile').onclick = function (e) { e.stopPropagation(); input.click(); };
    var toggle = $('#cpMoreToggle');
    if (toggle) toggle.onclick = function (e) {
      e.stopPropagation();
      var p = $('#cpMoreSources'), open = p.hidden;
      p.hidden = !open; p.style.display = open ? '' : 'none';
      toggle.setAttribute('aria-expanded', String(open));
    };
    drop.addEventListener('click', function (e) {
      if (e.target.closest('button, a, input, select, #cpMoreSources')) return;
      input.click();
    });
    input.onchange = function () { addFiles(input.files); input.value = ''; };
    ['dragenter', 'dragover'].forEach(function (ev) {
      drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add('over'); });
    });
    ['dragleave', 'drop'].forEach(function (ev) {
      drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove('over'); });
    });
    drop.addEventListener('drop', function (e) {
      if (e.dataTransfer && e.dataTransfer.files.length) addFiles(e.dataTransfer.files);
    });
    document.addEventListener('paste', function (e) {
      var files = e.clipboardData && e.clipboardData.files;
      if (files && files.length) addFiles(files);
    });
    document.addEventListener('keydown', function (e) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'o') { e.preventDefault(); input.click(); }
    });
    $('#convertAll').onclick = convertAll;
    $('#zipAll').onclick = zipAll;
    $('#clearAll').onclick = function () { if (!converting) { jobs = []; render(); } };
    render();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
