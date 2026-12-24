/* 変換ポケット 言語切替 (JA/EN)
   判定順: 手動選択(localStorage 'cp-lang') > ブラウザ言語(navigator.language)
   > ブラウザ言語が日英以外の場合のみ IPジオロケーション(ipapi.co)で国判定（JP=日本語、それ以外=英語）
   IP APIが失敗しても表示は壊れない（英語にフォールバック）。
   翻訳範囲: ヘッダー/フッター/ヒーロー/ドロップゾーン/主要ボタン・見出し等の主要UI。
   変換中のステータス文や個別ページの説明文・FAQ本文は日本語のまま。 */
(function(){
  var DICT={
    'すべてのツール':'All Tools','トップ':'Home','登録不要・無料':'Free · No sign-up',
    '人気の変換':'Popular conversions','変換の種類を選ぶ':'Choose conversion type',
    'ツールを検索':'Search tools','ツール・変換を検索':'Search tools & conversions','変換ポケットの特徴':'Features','カテゴリ別ツール一覧':'Tools by category',
    '使い方':'How to use','よくある質問':'FAQ','関連ツール・変換':'Related tools',
    'プロダクト':'Products','私たちについて':'About','利用規約':'Terms of Use',
    'プライバシーポリシー':'Privacy Policy','オープンソースライセンス':'Open Source Licenses',
    'お問い合わせ':'Contact','お問い合わせフォーム':'Contact form',
    'ファイルを選択':'Select files','変換する':'Convert','圧縮する':'Compress',
    '切り取る':'Trim','回転する':'Rotate','ダウンロード':'Download',
    'ZIPでまとめてダウンロード':'Download all as ZIP','すべて変換':'Convert all','クリア':'Clear',
    'アップロードなし':'No upload','回数・容量制限なし':'No limits','登録不要':'No sign-up',
    '法人・商用利用OK':'Commercial use OK','変換先':'Convert to','待機中':'Waiting',
    '変換中…':'Converting…','完了':'Done','エラー':'Error','削除':'Delete',
    '動画':'Video','音声':'Audio','画像':'Image','PDF・その他':'PDF & more','開発者向け':'Developer',
    '動画圧縮':'Video Compressor','動画トリミング':'Video Trimmer','動画回転':'Video Rotate',
    '動画速度変更':'Video Speed','フレーム抽出':'Frame Extractor','動画フレーム抽出':'Video Frame Extractor',
    '背景透過':'Background Remover','OCR（文字起こし）':'OCR','画像圧縮':'Image Compressor',
    '画像ぼかし':'Image Blur','画像リサイズ':'Image Resize','画像切り抜き':'Image Crop',
    'GIFアニメーション作成':'GIF Maker','音声ノイズ除去':'Noise Remover','音声トリミング':'Audio Trimmer',
    '音声結合':'Audio Merger','音声＋画像→動画':'Audio + Image to Video',
    'PDF結合':'PDF Merger','PDFページ抽出':'PDF Page Extractor','PDF圧縮':'PDF Compressor',
    'PDF回転':'PDF Rotator','ZIP作成':'ZIP Creator','QRコード作成':'QR Code Generator',
    '開発者向けツール':'Developer Tools',
    'ファイルをここにドロップ':'Drop files here',
    '動画ファイルをここにドロップ':'Drop a video file here',
    '音声ファイルをここにドロップ':'Drop an audio file here',
    '画像ファイルをここにドロップ':'Drop an image file here',
    'PDFファイルをここにドロップ':'Drop a PDF file here',
    '画像 / 音声 / 動画 / PDF / ZIP に対応。複数ファイルもまとめてOK':'Images / audio / video / PDF / ZIP supported. Multiple files OK.',
    '実際に使われた回数の多い順に表示します。クリックすると専用ページへ移動します。':'Sorted by actual usage. Click to open the dedicated page.',
    'まずファイルをドロップ（または選択）してください。ファイルに合った変換先だけが選べるようになります。':'Drop or select a file first. Only conversions that fit your file will be shown.',
    'この変換を適用':'Apply this conversion','変換元':'From',
    '3ステップで完了します。':'Done in 3 steps.','ファイルを選ぶ':'Select a file','実行する':'Run',
    '上のエリアにドラッグ＆ドロップするか、「ファイルを選択」から選びます。':'Drag & drop into the area above, or use “Select files”.',
    'ボタンを押すとブラウザの中で処理が始まります。動画・音声は初回だけエンジンの読み込みに少し時間がかかります。':'Press the button and processing starts in your browser. Audio/video may take a moment to load the engine the first time.',
    '完了したら結果をダウンロードできます。ファイルがサーバーに送られることはありません。':'Download the result when done. Your files are never sent to a server.',
    'こちらも無料・アップロード不要で使えます。':'Also free, with no upload required.',
    '変換ポケット トップ（全変換）':'Convert Pocket home (all conversions)',
    '複数ファイルもまとめてOK。Ctrl+Vで貼り付けもできます。ファイルはアップロードされません':'Multiple files OK. You can also paste with Ctrl+V. Files are never uploaded.',
    'ファイルを選んで「変換する」を押してください。':'Select files and press “Convert”.',
    '当サイトはアクセス解析（Google Analytics）のためCookieを使用します。変換ファイルの内容が送信されることはありません。詳しくは':'This site uses cookies for Google Analytics. Your file contents are never sent. See our',
    'をご覧ください。':'for details.',
    '画像・音声・動画・PDFの変換から背景透過、ノイズ除去まで。すべての処理はブラウザ内で完結するため、アップロード不要でプライバシーも万全です。回数制限なし、登録不要、法人・商用利用OK。':'From image, audio, video and PDF conversion to background removal and noise reduction. Everything runs in your browser — no uploads, full privacy. No limits, no sign-up, commercial use OK.',
    'サポートへのお問い合わせ:':'Support:',
    '最近使った変換':'Recently used',
    'この端末で最近使った変換・ツールです。クリックすると専用ページへ移動します。':'Recently used tools on this device. Click to open the dedicated page.',
    '画像拡大':'Image Upscaler','音声逆再生':'Audio Reverser','動画ループ':'Video Looper','PDFに透かし':'PDF Watermark','画像モザイク':'Image Mosaic','音声分割':'Audio Splitter','PDFに署名':'PDF Sign',
    '拡大する':'Upscale','逆再生する':'Reverse','ループ動画を作る':'Make loop video','透かしを入れる':'Add watermark'
  };
  var originals=new WeakMap();
  function translateNode(node,lang){
    var orig=originals.get(node);
    if(orig===undefined){orig=node.nodeValue;originals.set(node,orig);}
    if(lang==='ja'){node.nodeValue=orig;return;}
    var trimmed=orig.trim();
    if(DICT[trimmed])node.nodeValue=orig.replace(trimmed,DICT[trimmed]);
  }
  function apply(lang){
    document.documentElement.lang=lang;
    var walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT,{
      acceptNode:function(n){
        var p=n.parentElement;
        if(!p||['SCRIPT','STYLE','TEXTAREA'].includes(p.tagName))return NodeFilter.FILTER_REJECT;
        return n.nodeValue.trim()?NodeFilter.FILTER_ACCEPT:NodeFilter.FILTER_REJECT;
      }
    });
    var nodes=[];while(walker.nextNode())nodes.push(walker.currentNode);
    nodes.forEach(function(n){translateNode(n,lang);});
    document.querySelectorAll('[placeholder]').forEach(function(el){
      if(!el.dataset.i18nPh)el.dataset.i18nPh=el.placeholder;
      el.placeholder=lang==='en'?(DICT[el.dataset.i18nPh]||el.dataset.i18nPh):el.dataset.i18nPh;
    });
    var btn=document.getElementById('langToggle');
    if(btn)btn.textContent=lang==='en'?'日本語':'EN';
  }
  function setLang(lang,save){
    if(save)try{localStorage.setItem('cp-lang',lang);}catch(e){}
    apply(lang);
  }
  function init(){
    var nav=document.querySelector('.nav');
    if(nav&&!document.getElementById('langToggle')){
      var btn=document.createElement('button');
      btn.id='langToggle';btn.type='button';btn.textContent='EN';
      btn.setAttribute('aria-label','Switch language');
      btn.style.cssText='border:1px solid var(--line,#e2e8f0);background:var(--card,#fff);border-radius:999px;padding:5px 13px;font-weight:700;font-size:13px;cursor:pointer;color:inherit;font-family:inherit;flex:none';
      btn.onclick=function(){
        setLang(document.documentElement.lang==='en'?'ja':'en',true);
      };
      nav.appendChild(btn);
    }
    var saved=null;
    try{saved=localStorage.getItem('cp-lang');}catch(e){}
    if(saved==='ja'||saved==='en'){apply(saved);return;}
    var bl=(navigator.language||'').toLowerCase();
    if(bl.startsWith('ja')){apply('ja');return;}
    if(bl.startsWith('en')){apply('en');return;}
    // ブラウザ言語が日英以外: IPジオロケーションで補助判定（失敗時は英語）
    var done=false;
    var timer=setTimeout(function(){if(!done){done=true;apply('en');}},2500);
    fetch('https://ipapi.co/json/')
      .then(function(r){return r.json();})
      .then(function(d){
        if(done)return;done=true;clearTimeout(timer);
        apply(d&&d.country_code==='JP'?'ja':'en');
      })
      .catch(function(){if(!done){done=true;clearTimeout(timer);apply('en');}});
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);
  else init();
})();
