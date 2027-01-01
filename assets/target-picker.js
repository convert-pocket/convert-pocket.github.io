/* 変換ポケット 変換先ピッカー
   トップ／クラウド変換のジョブ行にある select[data-sel] を、
   ブラウザ標準ドロップダウンではなく検索・カテゴリ付き専用UIに置き換える。
   選択結果は元の select に書き戻して change を発火するので、
   既存の変換処理・歯車設定・推定サイズはそのまま動く。 */
(function () {
  'use strict';

  var IMG_FMT = 'png jpg jpeg webp gif bmp ico tiff tif svg'.split(' ');
  var AUD_FMT = 'mp3 wav ogg m4a flac aac opus aiff aif wma'.split(' ');
  var VID_FMT = 'mp4 webm mov mkv avi'.split(' ');
  var DOC_FMT = 'txt html csv json xlsx ttf woff woff2'.split(' ');
  var IMAGE = 'bgremove compress imgcompress resize iresize icrop mono rotate noexif blur imgtext imgfilter watermark imground upscale mosaic facemosaic border imgadjust imgsplit collage vignette thumbnail sharpen duotone pixel ascii rotfree flip partcolor tone oil glitch imggif svgtopng gifcompress gifspeed'.split(' ');
  var AV = 'denoise volume voladj speed aspeed acompress vcompress mute v720 thumb vtrim atrim vrotate vspeed vcrop vloop normalize fade pitch areverse vreverse boomerang videofade gifhq silence waveform spectrogram audioeq reverb speedpitch channel audio8d amerge asplit'.split(' ');
  var PDF = 'merge pdfpages pdfcompress pdfrotate pdftext pdfwm pdfpagenum pdfsplit pdfmeta pdfbooklet pdfcrop pdfimages pdfblank pdfredact'.split(' ');
  var CATS = [
    ['all', 'すべて'],
    ['popular', 'よく使う'],
    ['imgfmt', '画像形式'],
    ['audfmt', '音声形式'],
    ['vidfmt', '動画形式'],
    ['image', '画像加工'],
    ['av', '音声・動画加工'],
    ['doc', '文書・フォント'],
    ['pdf', 'PDF'],
    ['other', 'その他']
  ];
  var CAT_LABEL = { popular: 'よく使う変換先', imgfmt: '画像形式', audfmt: '音声形式', vidfmt: '動画形式', image: '画像加工', av: '音声・動画加工', doc: '文書・フォント', pdf: 'PDF', other: 'その他' };

  function catOf(value) {
    if (IMG_FMT.indexOf(value) >= 0) return 'imgfmt';
    if (AUD_FMT.indexOf(value) >= 0) return 'audfmt';
    if (VID_FMT.indexOf(value) >= 0) return 'vidfmt';
    if (DOC_FMT.indexOf(value) >= 0) return 'doc';
    if (value === 'pdf') return 'pdf';
    if (IMAGE.indexOf(value) >= 0) return 'image';
    if (AV.indexOf(value) >= 0) return 'av';
    if (PDF.indexOf(value) >= 0) return 'pdf';
    return 'other';
  }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  var style = document.createElement('style');
  style.textContent =
    '.cpTargetNative{position:absolute!important;width:1px!important;height:1px!important;min-width:0!important;opacity:0;pointer-events:none;overflow:hidden}' +
    '.cpTargetBtn{display:inline-flex;align-items:center;gap:8px;min-width:178px;max-width:100%;padding:9px 12px;border:1.5px solid #bfdbfe;border-radius:10px;background:#f8fbff;color:var(--ink,#0f172a);font:700 15px inherit;cursor:pointer;text-align:left}' +
    '.cpTargetBtn:hover:not(:disabled){border-color:var(--blue,#2563eb);background:#eff6ff}' +
    '.cpTargetBtn:disabled{opacity:.55;cursor:default}' +
    '.cpTargetBtn .cpTargetLabel{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
    '.cpTargetBtn svg{width:16px;height:16px;flex:none;color:var(--blue,#2563eb);transition:transform .15s}' +
    '.cpTargetBtn[aria-expanded="true"] svg{transform:rotate(180deg)}' +
    'html[data-theme="dark"] .cpTargetBtn{background:#0f1c33;border-color:#1e3a5f}' +
    '.cpTargetPanel{position:fixed;z-index:1000;width:min(92vw,392px);max-height:min(72vh,560px);display:flex;flex-direction:column;background:var(--card,#fff);color:var(--ink,#0f172a);border:1px solid var(--line,#e2e8f0);border-radius:16px;box-shadow:0 18px 48px rgba(15,23,42,.24);overflow:hidden}' +
    '.cpTargetHead{padding:12px 12px 10px;border-bottom:1px solid var(--line,#e2e8f0)}' +
    '.cpTargetSearch{position:relative}' +
    '.cpTargetSearch svg{position:absolute;left:11px;top:50%;transform:translateY(-50%);width:17px;height:17px;color:var(--sub,#64748b);pointer-events:none}' +
    '.cpTargetSearch input{width:100%;box-sizing:border-box;padding:10px 12px 10px 36px;border:1.5px solid var(--line,#e2e8f0);border-radius:11px;background:var(--bg,#f8fafc);color:var(--ink,#0f172a);font:600 15px inherit}' +
    '.cpTargetCats{display:flex;gap:6px;flex-wrap:wrap;margin-top:10px}' +
    '.cpTargetCat{border:1px solid var(--line,#e2e8f0);background:var(--card,#fff);color:var(--sub,#64748b);border-radius:999px;padding:5px 11px;font:700 12.5px inherit;cursor:pointer}' +
    '.cpTargetCat:hover{border-color:var(--blue,#2563eb);color:var(--blue,#2563eb)}' +
    '.cpTargetCat[aria-pressed="true"]{background:var(--blue,#2563eb);border-color:var(--blue,#2563eb);color:#fff}' +
    '.cpTargetList{overflow-y:auto;padding:6px;overscroll-behavior:contain}' +
    '.cpTargetGroup{padding:9px 10px 4px;font-size:11.5px;font-weight:800;letter-spacing:.04em;color:var(--sub,#64748b)}' +
    '.cpTargetOpt{display:flex;align-items:center;gap:10px;width:100%;box-sizing:border-box;border:0;background:none;color:var(--ink,#0f172a);border-radius:10px;padding:9px 10px;font:600 14.5px inherit;cursor:pointer;text-align:left}' +
    '.cpTargetOpt:hover,.cpTargetOpt.cpActive{background:#eff6ff}' +
    'html[data-theme="dark"] .cpTargetOpt:hover,html[data-theme="dark"] .cpTargetOpt.cpActive{background:#16283f}' +
    '.cpTargetOpt[aria-selected="true"]{color:var(--blue,#2563eb);font-weight:800}' +
    '.cpTargetOpt .cpTargetName{flex:1;min-width:0}' +
    '.cpTargetBadge{flex:none;background:#eff6ff;color:var(--blue,#2563eb);border-radius:7px;padding:2px 7px;font-size:10.5px;font-weight:800;letter-spacing:.03em}' +
    'html[data-theme="dark"] .cpTargetBadge{background:#16283f}' +
    '.cpTargetCheck{flex:none;width:17px;height:17px;color:var(--blue,#2563eb)}' +
    '.cpTargetEmpty{padding:26px 16px;text-align:center;color:var(--sub,#64748b);font-size:14px}' +
    '@media(max-width:640px){.cpTargetBtn{flex:1 1 0;min-width:0}.cpTargetPanel{width:calc(100vw - 20px)}}';
  document.head.appendChild(style);

  var openState = null; // {select, btn, panel, items, cat, query, active}

  function optionsOf(select) {
    var items = [], seen = {};
    select.querySelectorAll('option').forEach(function (o) {
      if (seen[o.value]) return;
      seen[o.value] = 1;
      var group = o.parentElement && o.parentElement.tagName === 'OPTGROUP' ? o.parentElement.label : '';
      items.push({
        value: o.value,
        label: o.textContent.replace(/^\s*→\s*/, '').trim(),
        popular: /よく使う/.test(group),
        cat: catOf(o.value)
      });
    });
    return items;
  }
  function labelOf(select) {
    var o = select.options[select.selectedIndex];
    return o ? o.textContent.replace(/^\s*→\s*/, '').trim() : '変換先を選ぶ';
  }
  function syncBtn(select, btn) {
    var label = labelOf(select);
    var el = btn.querySelector('.cpTargetLabel');
    if (el.textContent !== label) el.textContent = label;
    if (btn.disabled !== select.disabled) btn.disabled = select.disabled;
    var title = '変換先: ' + label;
    if (btn.title !== title) btn.title = title;
  }

  function closePanel(refocus) {
    if (!openState) return;
    var st = openState;
    openState = null;
    st.panel.remove();
    st.btn.setAttribute('aria-expanded', 'false');
    if (refocus && document.contains(st.btn)) st.btn.focus();
  }

  function placePanel() {
    if (!openState) return;
    var btn = openState.btn, panel = openState.panel;
    if (!document.contains(btn)) { closePanel(false); return; }
    var r = btn.getBoundingClientRect();
    var w = panel.offsetWidth, h = panel.offsetHeight;
    var left = Math.max(10, Math.min(r.left, innerWidth - w - 10));
    var top = r.bottom + 8;
    if (top + h > innerHeight - 10 && r.top - h - 8 >= 10) top = r.top - h - 8;
    top = Math.max(10, Math.min(top, Math.max(10, innerHeight - h - 10)));
    panel.style.left = left + 'px';
    panel.style.top = top + 'px';
  }

  function visibleItems() {
    var st = openState;
    var q = st.query.trim().toLowerCase();
    return st.items.filter(function (it) {
      if (st.cat === 'popular' && !it.popular) return false;
      if (st.cat !== 'all' && st.cat !== 'popular' && it.cat !== st.cat) return false;
      if (q && (it.label + ' ' + it.value).toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
  }

  function renderList() {
    var st = openState;
    var list = st.panel.querySelector('.cpTargetList');
    var items = visibleItems();
    st.visible = items;
    if (st.active >= items.length) st.active = items.length - 1;
    if (st.active < 0 && items.length) {
      var cur = items.findIndex(function (it) { return it.value === st.select.value; });
      st.active = cur >= 0 ? cur : 0;
    }
    if (!items.length) {
      list.innerHTML = '<div class="cpTargetEmpty">見つかりませんでした<br>別の言葉で検索してみてください</div>';
      return;
    }
    var html = '', lastGroup = null;
    var grouped = st.cat === 'all' && !st.query.trim();
    // 「すべて」では、よく使う→カテゴリ順に並べ替えて見出しを付ける
    var ordered = items;
    if (grouped) {
      var order = { popular: 0, imgfmt: 1, audfmt: 2, vidfmt: 3, image: 4, av: 5, doc: 6, pdf: 7, other: 8 };
      ordered = items.slice().sort(function (a, b) {
        var ga = a.popular ? 'popular' : a.cat, gb = b.popular ? 'popular' : b.cat;
        return order[ga] - order[gb];
      });
      st.visible = ordered;
      var curIdx = ordered.findIndex(function (it) { return it.value === st.select.value; });
      if (st.active < 0 || st.active >= ordered.length) st.active = curIdx >= 0 ? curIdx : 0;
    }
    ordered.forEach(function (it, i) {
      var g = it.popular && grouped ? 'popular' : it.cat;
      if (grouped && g !== lastGroup) {
        html += '<div class="cpTargetGroup">' + esc(CAT_LABEL[g]) + '</div>';
        lastGroup = g;
      }
      var selected = it.value === st.select.value;
      html += '<button type="button" role="option" class="cpTargetOpt' + (i === st.active ? ' cpActive' : '') + '"' +
        ' aria-selected="' + selected + '" data-value="' + esc(it.value) + '" data-idx="' + i + '">' +
        '<span class="cpTargetName">' + esc(it.label) + '</span>' +
        (it.popular && st.cat !== 'popular' ? '<span class="cpTargetBadge">よく使う</span>' : '') +
        (selected ? '<svg class="cpTargetCheck" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M20 6L9 17l-5-5"/></svg>' : '') +
        '</button>';
    });
    list.innerHTML = html;
    list.querySelectorAll('.cpTargetOpt').forEach(function (b) {
      b.addEventListener('click', function () { choose(b.dataset.value); });
      b.addEventListener('mousemove', function () {
        var i = +b.dataset.idx;
        if (openState && openState.active !== i) {
          openState.active = i;
          list.querySelectorAll('.cpTargetOpt').forEach(function (x) {
            x.classList.toggle('cpActive', +x.dataset.idx === i);
          });
        }
      });
    });
    var activeEl = list.querySelector('.cpTargetOpt.cpActive');
    if (activeEl && st.scrollToActive) {
      activeEl.scrollIntoView({ block: 'nearest' });
      st.scrollToActive = false;
    }
  }

  function choose(value) {
    if (!openState) return;
    var select = openState.select;
    closePanel(true);
    if (select.value !== value) {
      select.value = value;
      select.dispatchEvent(new Event('change', { bubbles: true }));
    }
  }

  function openPanel(select, btn) {
    if (openState && openState.btn === btn) { closePanel(true); return; }
    closePanel(false);
    var items = optionsOf(select);
    var present = { all: true };
    items.forEach(function (it) {
      present[it.cat] = true;
      if (it.popular) present.popular = true;
    });
    var panel = document.createElement('div');
    panel.className = 'cpTargetPanel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', '変換先を選ぶ');
    panel.innerHTML =
      '<div class="cpTargetHead">' +
        '<div class="cpTargetSearch">' +
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/></svg>' +
          '<input type="search" placeholder="変換先を検索（例: mp3、圧縮、PDF）" aria-label="変換先を検索">' +
        '</div>' +
        '<div class="cpTargetCats" role="group" aria-label="カテゴリ">' +
          CATS.filter(function (c) { return present[c[0]]; }).map(function (c) {
            return '<button type="button" class="cpTargetCat" data-cat="' + c[0] + '" aria-pressed="' + (c[0] === 'all') + '">' + c[1] + '</button>';
          }).join('') +
        '</div>' +
      '</div>' +
      '<div class="cpTargetList" role="listbox" aria-label="変換先一覧"></div>';
    document.body.appendChild(panel);
    openState = {
      select: select, btn: btn, panel: panel, items: items,
      cat: 'all', query: '', active: -1, visible: [], scrollToActive: true
    };
    btn.setAttribute('aria-expanded', 'true');
    renderList();
    placePanel();

    var input = panel.querySelector('input');
    input.addEventListener('input', function () {
      openState.query = input.value;
      openState.active = 0;
      renderList();
      placePanel();
    });
    panel.querySelectorAll('.cpTargetCat').forEach(function (b) {
      b.addEventListener('click', function () {
        openState.cat = b.dataset.cat;
        openState.active = 0;
        panel.querySelectorAll('.cpTargetCat').forEach(function (x) {
          x.setAttribute('aria-pressed', String(x === b));
        });
        renderList();
        placePanel();
      });
    });
    panel.addEventListener('keydown', function (e) {
      if (!openState) return;
      var n = openState.visible.length;
      if (e.key === 'Escape') { e.preventDefault(); closePanel(true); }
      else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (!n) return;
        openState.active = (openState.active + (e.key === 'ArrowDown' ? 1 : -1) + n) % n;
        openState.scrollToActive = true;
        renderList();
      } else if (e.key === 'Enter') {
        var it = openState.visible[openState.active];
        if (it) { e.preventDefault(); choose(it.value); }
      }
    });
    // スマホでキーボードが画面を覆わないよう、タッチ端末では自動フォーカスしない
    if (matchMedia('(pointer:fine)').matches) input.focus();
  }

  function enhance(select) {
    if (select.dataset.cpPicker) {
      var existing = select.parentElement && select.parentElement.querySelector(':scope > .cpTargetBtn');
      if (existing) syncBtn(select, existing);
      return;
    }
    select.dataset.cpPicker = '1';
    select.classList.add('cpTargetNative');
    select.setAttribute('aria-hidden', 'true');
    select.tabIndex = -1;
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'cpTargetBtn';
    btn.setAttribute('aria-haspopup', 'listbox');
    btn.setAttribute('aria-expanded', 'false');
    btn.setAttribute('aria-label', '変換先を選ぶ');
    btn.innerHTML = '<span class="cpTargetLabel"></span>' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
    select.after(btn);
    syncBtn(select, btn);
    btn.addEventListener('click', function (e) {
      e.stopPropagation();
      openPanel(select, btn);
    });
    btn.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (!openState || openState.btn !== btn) openPanel(select, btn);
      }
    });
  }

  var scanning = false;
  function scan() {
    if (scanning) return;
    scanning = true;
    try {
      document.querySelectorAll('select[data-sel]').forEach(enhance);
      if (openState && !document.contains(openState.btn)) closePanel(false);
    } finally { scanning = false; }
  }

  document.addEventListener('click', function (e) {
    if (openState && !openState.panel.contains(e.target) && !openState.btn.contains(e.target)) {
      closePanel(false);
    }
  }, true);
  addEventListener('resize', placePanel);
  addEventListener('scroll', function () { if (openState) placePanel(); }, true);

  new MutationObserver(scan).observe(document.documentElement, { childList: true, subtree: true });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', scan);
  else scan();
})();
