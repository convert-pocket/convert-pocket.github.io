/* 変換ポケット 画像→SVG ベクター化（トレース）
   ラスタ画像を埋め込むのではなく、色ごとに輪郭をなぞって
   本物のベクターパス（<path>）だけのSVGを作る。
   トレースエンジンは imagetracerjs 1.2.6（Unlicense / パブリックドメイン）を
   jsDelivr CDN から遅延ロードする。画像自体はブラウザの外に出ない。
   トップ（index.html）・個別ページ（engine.js）・クラウド変換（cloud-convert.js）
   の3経路から共通で使う。 */
(function () {
  'use strict';
  var CDN = 'https://cdn.jsdelivr.net/npm/imagetracerjs@1.2.6/imagetracer_v1.2.6.js';
  var MAX_TRACE_EDGE = 1024; // トレース前に長辺をここまで縮小（速度・容量対策）
  var NUMBER_OF_COLORS = 32;
  var loadPromise = null;

  function loadTracer() {
    if (window.ImageTracer) return Promise.resolve(window.ImageTracer);
    if (!loadPromise) {
      loadPromise = new Promise(function (resolve, reject) {
        var sc = document.createElement('script');
        sc.src = CDN;
        sc.onload = function () {
          if (window.ImageTracer) resolve(window.ImageTracer);
          else { loadPromise = null; reject(new Error('ベクター化エンジンの読み込みに失敗しました')); }
        };
        sc.onerror = function () {
          loadPromise = null;
          reject(new Error('ベクター化エンジンの読み込みに失敗しました（通信環境を確認してもう一度お試しください）'));
        };
        document.head.appendChild(sc);
      });
    }
    return loadPromise;
  }

  /* 中央値分割（median cut）で初期パレットを作る。
     imagetracerjs 標準の色サンプリングは、ロゴの黒文字が別の色に
     吸収されるなど色がずれることがあるため、画像の実際の色分布から
     パレットを作って渡す（決定論的で、写真でも色が破綻しにくい）。 */
  function medianPalette(data, w, h, n) {
    var total = w * h;
    var step = Math.max(1, Math.floor(total / 32768));
    var samples = [];
    for (var p = 0; p < total; p += step) {
      var i = p * 4;
      samples.push([data[i], data[i + 1], data[i + 2], data[i + 3]]);
    }
    var boxes = [samples];
    while (boxes.length < n) {
      var bi = -1, bRange = -1, bCh = 0;
      for (var bi2 = 0; bi2 < boxes.length; bi2++) {
        var box = boxes[bi2];
        if (box.length < 2) continue;
        for (var ch = 0; ch < 4; ch++) {
          var mn = 255, mx = 0;
          for (var s = 0; s < box.length; s++) {
            if (box[s][ch] < mn) mn = box[s][ch];
            if (box[s][ch] > mx) mx = box[s][ch];
          }
          if (mx - mn > bRange) { bRange = mx - mn; bi = bi2; bCh = ch; }
        }
      }
      if (bi < 0 || bRange <= 0) break;
      var sorted = boxes.splice(bi, 1)[0].sort(function (a, b) { return a[bCh] - b[bCh]; });
      var mid = sorted.length >> 1;
      boxes.push(sorted.slice(0, mid), sorted.slice(mid));
    }
    return boxes.map(function (box) {
      var r = 0, g = 0, b = 0, a = 0;
      for (var s = 0; s < box.length; s++) { r += box[s][0]; g += box[s][1]; b += box[s][2]; a += box[s][3]; }
      var n2 = Math.max(1, box.length);
      return { r: Math.round(r / n2), g: Math.round(g / n2), b: Math.round(b / n2), a: Math.round(a / n2) };
    });
  }

  /* bmp: ImageBitmap / HTMLImageElement / canvas など drawImage できるもの
     opts: { maxWidth: 出力SVGの最大幅（0=元の寸法）, onStatus: 状態表示コールバック }
     戻り値: SVG の Blob（<image> や data: は含まないベクターパスのみ） */
  async function traceBitmap(bmp, opts) {
    opts = opts || {};
    var srcW = bmp.width, srcH = bmp.height;
    if (!srcW || !srcH) throw new Error('画像を読み取れませんでした');
    // 出力寸法: 元の寸法（maxWidth 指定時のみ縮小）
    var maxW = Math.max(0, Math.round(Number(opts.maxWidth) || 0));
    var outW = srcW, outH = srcH;
    if (maxW && outW > maxW) { outH = Math.max(1, Math.round(outH * maxW / outW)); outW = maxW; }
    // トレース寸法: 長辺最大1024px。極小画像は輪郭が取れるよう64pxまで拡大してなぞる
    var longEdge = Math.max(outW, outH);
    var k = longEdge > MAX_TRACE_EDGE ? MAX_TRACE_EDGE / longEdge
      : longEdge < 64 ? 64 / longEdge : 1;
    var tw = Math.max(1, Math.round(outW * k));
    var th = Math.max(1, Math.round(outH * k));
    var traceLong = Math.max(tw, th);

    if (opts.onStatus) opts.onStatus('ベクター化エンジンを読み込んでいます（初回のみ）…');
    var tracer = await loadTracer();

    var c = document.createElement('canvas');
    c.width = tw; c.height = th;
    var ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    // 背景は塗らない: 透明PNGの透明部分はそのまま透明としてトレースする
    ctx.drawImage(bmp, 0, 0, tw, th);
    var imgd = ctx.getImageData(0, 0, tw, th);

    if (opts.onStatus) opts.onStatus('ベクター化（トレース）しています…');
    // 状態表示が描画されてから重い同期処理に入る
    await new Promise(function (r) { setTimeout(r, 30); });

    var svg = tracer.imagedataToSVG(imgd, {
      pal: medianPalette(imgd.data, tw, th, NUMBER_OF_COLORS),
      numberofcolors: NUMBER_OF_COLORS,
      colorquantcycles: 1,
      ltres: 1,
      qtres: 1,
      // 小さいパス（JPEGノイズ等）の省略。小さい画像では細部を残すため弱める
      pathomit: Math.max(2, Math.min(16, Math.round(16 * traceLong / MAX_TRACE_EDGE))),
      rightangleenhance: true,
      layering: 0,
      strokewidth: 1,
      linefilter: false,
      roundcoords: 1,
      viewbox: true,
      desc: false,
      // エッジを残すぼかしでJPEGノイズを均し、パス数を抑える
      blurradius: traceLong >= 512 ? 2 : traceLong >= 256 ? 1 : 0,
      blurdelta: 64,
      scale: outW / tw
    });

    if (svg.indexOf('<path') < 0) throw new Error('ベクター化できませんでした（画像が単色・透明のみの可能性があります）');
    // ヘッダーを元の寸法に合わせる（パス座標は scale 済み）。
    // トレース寸法の丸めで縦横比がわずかにずれる場合は、グループの
    // transform で縦方向だけ補正して元の寸法ぴったりにする。
    var vbH = th * (outW / tw);
    var yFix = Math.abs(vbH - outH) > 0.01
      ? '<g transform="scale(1 ' + (Math.round(outH / vbH * 100000) / 100000) + ')">' : '';
    svg = svg.replace(/^<svg[^>]*>/,
      '<svg xmlns="http://www.w3.org/2000/svg" width="' + outW + '" height="' + outH +
      '" viewBox="0 0 ' + outW + ' ' + outH + '"><!-- Created with imagetracer.js -->' + yFix);
    if (yFix) svg = svg.replace(/<\/svg>\s*$/, '</g></svg>');
    return new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
  }

  /* Blob/File から直接トレース。ブラウザが読めない形式（HEIC/TIFF等）は
     createImageBitmap が失敗するので、呼び出し側で代替経路に回す。 */
  async function traceBlob(blob, opts) {
    var bmp;
    try {
      bmp = await createImageBitmap(blob);
    } catch (e) {
      var err = new Error('このブラウザでは読み取れない画像形式です');
      err.cpDecodeError = true;
      throw err;
    }
    try {
      return await traceBitmap(bmp, opts);
    } finally {
      if (bmp.close) bmp.close();
    }
  }

  window.CPSvgTrace = { traceBitmap: traceBitmap, traceBlob: traceBlob, loadTracer: loadTracer };
})();
