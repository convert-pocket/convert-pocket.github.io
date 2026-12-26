/* 変換ポケット 言語切替 (JA/EN)
   判定順: 手動選択(localStorage 'cp-lang') > ブラウザ言語(navigator.language)
   > ブラウザ言語が日英以外の場合のみ IPジオロケーション(ipapi.co)で国判定（JP=日本語、それ以外=英語）
   IP APIが失敗しても表示は壊れない（英語にフォールバック）。
   翻訳範囲: ヘッダー/フッター/ヒーロー/ドロップゾーン/主要ボタン・見出し等の主要UI。
   変換中のステータス文や個別ページの説明文・FAQ本文は日本語のまま。 */
(function(){
  var DICT={
    'すべてのツール':'All Tools','アプリとしてインストール':'Install app','インストール':'Install','トップ':'Home','登録不要・無料':'Free · No sign-up',
    '人気の変換':'Popular conversions','変換の種類を選ぶ':'Choose conversion type',
    'ツールを検索':'Search tools','ツール・変換を検索':'Search tools & conversions','変換ポケットの特徴':'Features','カテゴリ別ツール一覧':'Tools by category',
    '使い方':'How to use','よくある質問':'FAQ','関連ツール・変換':'Related tools',
    'プロダクト':'Products','私たちについて':'About','利用規約':'Terms of Use',
    'プライバシーポリシー':'Privacy Policy','オープンソースライセンス':'Open Source Licenses',
    'お問い合わせ':'Contact','お問い合わせフォーム':'Contact form',
    'ファイルを選択':'Select files','変換する':'Convert','圧縮する':'Compress','圧縮':'Compress',
    '切り取る':'Trim','回転する':'Rotate','ダウンロード':'Download',
    'ZIPでまとめてダウンロード':'Download all as ZIP','Driveに保存':'Save to Drive','すべて変換':'Convert all','クリア':'Clear',
    'アップロードなし':'No upload','回数・容量制限なし':'No limits','登録不要':'No sign-up',
    '法人・商用利用OK':'Commercial use OK','変換先':'Convert to','待機中':'Waiting',
    '変換中…':'Converting…','完了':'Done','エラー':'Error','削除':'Delete',
    '動画':'Video','音声':'Audio','画像':'Image','PDF・その他':'PDF & more','開発者向け':'Developer',
    'ビデオ & オーディオ':'Video & Audio','PDF & 文書':'PDF & Documents','GIF':'GIF','その他':'More','すべてのツール一覧':'All tools',
    'すべてのツール一覧を見る':'See all tools','開発者ツール':'Developer tools','ガイド記事':'Guides','その他・開発者向け':'More & developer','ツールを検索（例：MP4、圧縮、QR）':'Search tools (e.g. MP4, compress, QR)','該当するツールがありません。別のキーワードでお試しください。':'No tools match. Try another keyword.',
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
    '変換':'Convert','加工・編集':'Edit','ツール':'Tools',
    '3ステップで完了します。':'Done in 3 steps.','ファイルを選ぶ':'Select a file','実行する':'Run',
    '上のエリアにドラッグ＆ドロップするか、「ファイルを選択」から選びます。':'Drag & drop into the area above, or use “Select files”.',
    'ボタンを押すとブラウザの中で処理が始まります。動画・音声は初回だけエンジンの読み込みに少し時間がかかります。':'Press the button and processing starts in your browser. Audio/video may take a moment to load the engine the first time.',
    '完了したら結果をダウンロードできます。ファイルがサーバーに送られることはありません。':'Download the result when done. Your files are never sent to a server.',
    'こちらも無料・アップロード不要で使えます。':'Also free, with no upload required.',
    '変換ポケット トップ（全変換）':'Convert Pocket home (all conversions)',
    '複数ファイルもまとめてOK。Ctrl+Vで貼り付けもできます。ファイルはアップロードされません':'Multiple files OK. You can also paste with Ctrl+V. Files are never uploaded.',
    'ファイルを選んで「変換する」を押してください。':'Select files and press “Convert”.',
    '当サイトはアクセス解析（Google Analytics）のためCookieを使用します。変換ファイルの内容が送信されることはありません。詳しくは':'This site uses cookies for Google Analytics. Your file contents are never sent. See our ',
    'をご覧ください。':' for details.',
    '画像・音声・動画・PDFの変換から背景透過、ノイズ除去まで。すべての処理はブラウザ内で完結するため、アップロード不要でプライバシーも万全です。回数制限なし、登録不要、法人・商用利用OK。':'From image, audio, video and PDF conversion to background removal and noise reduction. Everything runs in your browser — no uploads, full privacy. No limits, no sign-up, commercial use OK.',
    'サポートへのお問い合わせ:':'Support:',
    '最近使った変換':'Recently used',
    '保存済みファイル（24時間）':'Saved files (24 hours)',
    'ダウンロードした変換結果を、このブラウザの中だけに24時間保存します。サーバーには送信されません。24時間を過ぎると自動で削除されます（合計200MBまで）。':'Downloaded results are kept in this browser only for 24 hours. Nothing is sent to a server. They are deleted automatically after 24 hours (up to 200 MB total).',
    '再ダウンロード':'Download again','すべて削除':'Delete all',
    'この端末で最近使った変換・ツールです。クリックすると専用ページへ移動します。':'Recently used tools on this device. Click to open the dedicated page.',
    '画像拡大':'Image Upscaler','音声逆再生':'Audio Reverser','動画ループ':'Video Looper','PDFに透かし':'PDF Watermark','画像モザイク':'Image Mosaic','EXIF・位置情報削除':'EXIF / Location Remover','証明写真メーカー':'ID Photo Maker','証明写真':'ID Photo','音声分割':'Audio Splitter','PDFに署名':'PDF Sign',
    '拡大する':'Upscale','逆再生する':'Reverse','ループ動画を作る':'Make loop video','透かしを入れる':'Add watermark',

    '自動顔モザイク':'Face Mosaic','音声・動画の文字起こし':'Transcribe Audio/Video','使い方ガイド':'Guides',
    'QR・バーコード読み取り':'QR / Barcode Reader','PDFページ編集':'PDF Page Editor','画像連結':'Image Joiner','カラーパレット抽出':'Color Palette Extractor','PDFページ番号':'PDF Page Numbers','音量調整':'Volume Adjuster','GIF速度変更':'GIF Speed Changer','枠・余白追加':'Border / Padding',
    '画像自由回転':'Free Image Rotator','画像反転':'Image Flipper','部分カラー':'Partial Color','トーンカーブ・ガンマ':'Tone Curve / Gamma','動画スクリーンショット':'Video Screenshot','速度＋ピッチ変更':'Speed + Pitch Changer','モノラル⇔ステレオ':'Mono / Stereo Converter','PDF内画像抽出':'PDF Image Extractor','PDF白紙追加・空白削除':'PDF Blank Page Tool','バーコード作成':'Barcode Generator','カレンダー作成':'Calendar Maker','名刺メーカー':'Business Card Maker',
    '手動ぼかし・モザイク':'Manual Blur / Mosaic','画像注釈':'Image Annotator','SNSサイズ一括リサイズ':'SNS Size Resizer','動画メタデータ編集':'Video Metadata Editor','音声ループ作成':'Audio Loop Maker','スペクトログラム生成':'Spectrogram Generator','PDF比較':'PDF Compare','PDFファイル添付':'PDF File Attacher','請求書メーカー':'Invoice Maker','履歴書メーカー':'Resume Maker','抽選・ルーレット':'Lottery / Roulette','タイマー':'Timer','進数変換':'Radix Converter','ローマ数字変換':'Roman Numerals','日付計算':'Date Calculator',
    '油絵・水彩風フィルター':'Oil / Watercolor Filter','グリッチ加工':'Glitch Effect','ブーメラン動画':'Boomerang Video','8Dオーディオ風':'8D Audio Effect','PDF黒塗り':'PDF Redaction','グラフ作成':'Chart Maker','ワードクラウド':'Word Cloud','パスワード強度チェック':'Password Strength Checker','カラーネーム検索':'Color Name Search','計算式・電卓':'Calculator',
    'XML整形・変換':'XML Formatter / Converter','JSON→TypeScript':'JSON to TypeScript','curl→コード変換':'curl to Code','ケース変換':'Case Converter','PX→REM変換':'PX to REM','User-Agent解析':'User-Agent Parser','URL解析':'URL Parser','メタタグ生成':'Meta Tag Generator','TOML⇔JSON':'TOML to JSON','JSONPathテスター':'JSONPath Tester','Chmod計算':'Chmod Calculator','サブネット計算':'Subnet Calculator','コード圧縮・整形':'Code Minifier / Formatter','HMAC生成':'HMAC Generator','AES暗号化':'AES Encryption','gitignore生成':'.gitignore Generator','HTTPステータス':'HTTP Status Codes','ファビコン生成':'Favicon Generator',
    '反転する':'Flip','部分カラーにする':'Apply partial color','ガンマ調整する':'Adjust gamma','スクリーンショットを撮る':'Take screenshots','画像を抽出する':'Extract images',
    'カメラで読み取る':'Scan with camera','カメラを止める':'Stop camera','コピー':'Copy','リンクを開く':'Open link',
    '編集したPDFを保存':'Save edited PDF','元に戻す':'Reset','連結する':'Join images','色を抽出する':'Extract colors','CSS変数をコピー':'Copy CSS variables',
    'ページ番号を入れる':'Add page numbers','音量を調整する':'Adjust volume','速度を変更する':'Change speed','枠・余白を追加する':'Add border / padding',
    '色調補正':'Color Adjustment','画像分割':'Image Splitter','コラージュ作成':'Collage Maker','ビネット・ぼかし背景':'Vignette / Blurred Background','サムネイル作成':'Thumbnail Maker','無音カット':'Silence Cutter','波形画像生成':'Waveform Image','動画逆再生':'Video Reverser','字幕焼き付け':'Subtitle Burner','PDF分割':'PDF Splitter','PDFメタデータ編集':'PDF Metadata Editor','画像シャープ・鮮明化':'Image Sharpener','デュオトーン':'Duotone','ドット絵化':'Pixel Art Maker','アスキーアート変換':'ASCII Art Converter','動画→GIF高画質':'Video to GIF (High Quality)','イコライザー':'Equalizer','リバーブ・エコー':'Reverb / Echo','動画フェード':'Video Fade','PDF小冊子面付け':'PDF Booklet Imposition','PDF余白カット':'PDF Margin Cropper','テキスト整形':'Text Formatter','正規表現置換':'Regex Replace','グラデーションCSS生成':'Gradient CSS Generator','影（box-shadow）生成':'Box Shadow Generator','文字コード変換':'Character Encoding Converter',
    '色調補正する':'Adjust colors','画像を分割する':'Split image','コラージュを作る':'Make collage','加工する':'Apply','サムネイルを作る':'Make thumbnail','無音をカットする':'Cut silence','波形画像を作る':'Make waveform','逆再生する':'Reverse','字幕を焼き付ける':'Burn subtitles','1ページずつ分割する':'Split into pages','メタデータを保存する':'Save metadata',
    'JWTデコード':'JWT Decoder','YAML⇔JSON':'YAML / JSON','SQL整形':'SQL Formatter','Cron式の説明':'Cron Explainer',
    'QRコード・バーコードの画像をここにドロップ':'Drop a QR code / barcode image here','連結する画像をここにドロップ':'Drop images to join here','色を抽出する画像をここにドロップ':'Drop an image to extract colors here','GIFファイルをここにドロップ':'Drop a GIF file here',
    '顔にモザイクをかける':'Mosaic faces','文字起こしする':'Transcribe','顔を再検出':'Re-detect faces','枠を全部消す':'Clear boxes',
    '顔が写った写真をここにドロップ':'Drop a photo with faces here','音声・動画ファイルをここにドロップ':'Drop an audio/video file here',
    '自動顔モザイクツール':'Face Mosaic Tool','文字起こしツール':'Transcription Tool',
    /* ===== 補完（監査指摘対応） ===== */
    '変換ポケット':'Convert Pocket','カテゴリ':'Categories','スマホ対応':'Works on phones',
    'ファイル変換、':'File conversion, ','アップロードなし':'no upload','で。':'.',
    '画像・音声・動画・PDFの変換も、音声のノイズ除去も、あなたのブラウザの中で実行します。ファイルはサーバーに送られないので安全。回数制限もありません。':'Convert images, audio, video and PDF — even remove audio noise — right in your browser. Files are never sent to a server, and there are no limits.',
    'ファイルサイズの目安: 画像 50MB / 音声 200MB / 動画 500MB / PDF 100MB まで（制限ではなく目安です。大きいほど端末のメモリを使い、処理に時間がかかります）':'Size guide: images up to 50MB / audio 200MB / video 500MB / PDF 100MB (a guideline, not a limit — larger files use more memory and take longer).',
    '全て同じ変換先にする':'Convert all to','一括適用':'Apply to all',
    '結果ファイル名の接尾辞':'Result filename suffix','連番を付ける':'Add serial numbers',
    '複数ファイルは「すべて変換」で順に処理され、結果はZIPでまとめてダウンロードできます。':'Multiple files are processed in order with “Convert all”, and results can be downloaded together as a ZIP.',
    '形式名や機能名で探せます。例: MP3、背景、圧縮、JSON':'Search by format or feature. e.g. MP3, background, compress, JSON',
    '変換・ツールを検索（例: mp3、背景透過、圧縮）':'Search conversions & tools (e.g. mp3, background, compress)',
    '見つかりませんでした。別のキーワードでお試しください。':'No matches. Try another keyword.',
    '変換履歴':'Conversion history','履歴をクリア':'Clear history',
    'この端末での変換履歴です（最大50件）。ファイル名を含め、履歴はこの端末の中だけに保存され、送信されません。':'Your conversion history on this device (up to 50 entries). File names are stored only on this device and never sent.',
    '動画・音声・画像・PDFなど、カテゴリごとに変換とツールをまとめました。クリックすると専用ページへ移動します。':'Conversions and tools grouped by category: video, audio, images, PDF and more. Click to open the dedicated page.',
    '上のエリアにドラッグ＆ドロップするか、「ファイルを選択」から選びます。複数まとめてOKです。':'Drag & drop into the area above, or use “Select files”. Multiple files OK.',
    '変換先を選んで変換':'Choose a format and convert',
    'ファイルごとに変換先の形式を選んで「すべて変換」を押します。動画・音声は初回だけエンジンの読み込みに少し時間がかかります。':'Pick the output format for each file and press “Convert all”. Audio/video may take a moment to load the engine the first time.',
    '完了したら個別に、またはZIPでまとめてダウンロードできます。':'Download results individually or together as a ZIP.',
    '大手変換サイトとの違いは、処理の場所です。':'What makes us different: where the processing happens.',
    'ファイルが外に出ない':'Your files stay put',
    '変換はすべてあなたの端末の中で行われます。写真や動画がサーバーにアップロードされることはありません。':'All conversion happens on your device. Photos and videos are never uploaded to a server.',
    '制限なし・無料':'Free, no limits',
    '1日の回数制限やファイルサイズ制限はありません。アカウント登録も不要です。':'No daily limits, no file-size caps, no account needed.',
    'どこでも使える':'Works anywhere',
    'Windows・Mac・スマホのブラウザでそのまま動きます。ソフトのインストールはいりません。':'Runs in your browser on Windows, Mac and phones. Nothing to install.',
    '動画切り抜き':'Video Crop','画像比較':'Image Compare','画像に文字入れ':'Add Text to Image',
    '画像フィルター':'Image Filters','画像に透かし':'Image Watermark','角丸・円形切り抜き':'Rounded / Circle Crop',
    'GIF圧縮':'GIF Compressor','音量正規化':'Volume Normalizer','音声フェード':'Audio Fade',
    '音声ピッチ変更':'Pitch Changer','PDF→テキスト':'PDF to Text','画像 → PDF':'Image to PDF',
    '動画をMP3に変換':'Video to MP3','すべてのツールを見る':'See all tools',
    'HEICをJPGに変換':'HEIC to JPG','PNGをJPGに変換':'PNG to JPG','JPGをPNGに変換':'JPG to PNG',
    '画像をPDFに変換':'Image to PDF','PDFをPNGに変換':'PDF to PNG','MOVをMP4に変換':'MOV to MP4',
    '© 2026 変換ポケット':'© 2026 Convert Pocket','バージョン: v1.1.0':'Version: v1.1.0',
    'ショートカットキー':'Keyboard shortcuts','変換を開始':'Start conversion',
    'クリップボードのファイルを貼り付け':'Paste files from clipboard',
    'この一覧を表示 / 閉じる':'Show / hide this list','この一覧を閉じる':'Close this list',
    'Macでは Ctrl の代わりに Command キーでも使えます。':'On Mac, Command works instead of Ctrl.',
    '閉じる':'Close',
    /* 個別ページ主要部 */
    '背景透過ツール':'Background Remover Tool',
    '人物や商品写真は「AI切り抜き」、QRコード・ロゴ・イラストは「単色透過」がおすすめです。モードを切り替えて透過PNGにできます。画像はサーバーに送られません。':'Use “AI cutout” for people and product photos, and “Solid-color” for QR codes, logos and illustrations. Images are never sent to a server.',
    '透過モード':'Transparency mode',
    'AI切り抜き（写真向け）':'AI cutout (for photos)',
    '単色透過（QR・ロゴ・イラスト向け）':'Solid-color (for QR, logos, illustrations)',
    'AIモデル':'AI model','標準（small・速い）':'Standard (small, fast)',
    '高精度（medium・初回約84MB）':'High accuracy (medium, ~84MB first time)',
    'くっきりモード（半透明部分を締める）':'Crisp mode (tighten semi-transparent areas)',
    '許容誤差':'Tolerance',
    'QRコード・ロゴ・イラストは「単色透過」がおすすめです。くっきりモードは半透明に残った部分を締めますが、細い部分が欠ける場合があります。結果は市松模様の背景でプレビュー表示されます。':'For QR codes, logos and illustrations, “Solid-color” is recommended. Crisp mode tightens semi-transparent leftovers but may clip fine details. Results preview on a checkerboard.',
    'QRコード作成ツール':'QR Code Generator Tool',
    'URLやテキストを入れるだけでQRコードが作れます。生成はブラウザの中で行われ、入力内容は送信されません。':'Create a QR code from a URL or text. Generation happens in your browser; your input is never sent.',
    'URL・テキスト':'URL / Text','連絡先':'Contact','メール':'Email','電話':'Phone','位置情報':'Location',
    'SSID（ネットワーク名）':'SSID (network name)','パスワード':'Password','暗号化方式':'Encryption',
    'なし（オープン）':'None (open)','名前':'Name','電話番号':'Phone number','メールアドレス':'Email address',
    '宛先メールアドレス':'Recipient email','件名':'Subject','本文':'Body','メッセージ':'Message',
    '緯度':'Latitude','経度':'Longitude','現在地を取得':'Use current location',
    '位置情報はQRコードの生成にのみ使い、サーバーに送信されません。':'Your location is used only to generate the QR code and is never sent to a server.',
    '前景色':'Foreground','背景色':'Background','背景':'Background','色を指定':'Use color','透明':'Transparent',
    'サイズ':'Size','誤り訂正':'Error correction','L（低）':'L (low)','M（標準）':'M (medium)','Q（高）':'Q (high)','H（最高）':'H (highest)',
    'ロゴ画像（中央）':'Logo image (center)','QRコードを作る':'Create QR code',
    'PNGダウンロード':'Download PNG','SVGダウンロード':'Download SVG',
    '変換前後比較ツール':'Before / After Compare Tool',
    '変換前と変換後の画像を重ねて、スライダーを動かして見比べられます。圧縮の画質確認やフィルターの効き具合チェックに。画像はサーバーに送られません。':'Overlay before/after images and drag the slider to compare. Great for checking compression quality or filter strength. Images are never sent to a server.',
    '変換前の画像をドロップ':'Drop the “before” image','変換後の画像をドロップ':'Drop the “after” image',
    '1枚目（左側に表示）。Ctrl+Vで貼り付けもできます':'First image (shown on the left). Paste with Ctrl+V works too.',
    '2枚目（右側に表示）':'Second image (shown on the right)',
    '変換前':'Before','変換後':'After','比較スライダー':'Comparison slider','前後を入れ替え':'Swap before/after',
    '変換前と変換後の画像をそれぞれ選んでください。スライダーや画像上のドラッグで境界を動かせます。':'Select both images, then drag the slider (or the image) to move the boundary.',
    'ビットレート':'Bitrate','128kbps（軽量）':'128kbps (light)','192kbps（標準）':'192kbps (standard)','320kbps（高音質）':'320kbps (high quality)',
    /* dev-toolsタブ名 */
    'JSON整形':'JSON Formatter','Base64（テキスト）':'Base64 (text)','画像Base64':'Image Base64',
    'URLエンコード':'URL Encode','ハッシュ生成':'Hash Generator','UUID生成':'UUID Generator',
    '文字数カウント':'Character Counter','パスワード生成':'Password Generator',
    'カラーコード変換':'Color Code Converter','正規表現テスター':'Regex Tester',
    'UNIXタイムスタンプ':'UNIX Timestamp','Markdownプレビュー':'Markdown Preview',
    'ダミーテキスト生成':'Dummy Text Generator','単位変換':'Unit Converter',
    '画像カラーピッカー':'Image Color Picker','テキスト差分比較':'Text Diff',
    'モールス信号変換':'Morse Code','ローマ字変換':'Romaji Converter',
    '入力内容は送信なし':'Input never sent','無料・登録不要':'Free · No sign-up',
    '無料ファイル変換':'Free file converter','無料・':'Free · ','切り抜き':'cutout','音声抽出':'audio extraction','をMP3に変換':' to MP3','をJPGに変換':' to JPG','をPNGに変換':' to PNG','をPDFに変換':' to PDF','に変換':' conversion','ノイズ除去':'Noise Remover','アップロード不要':'No upload','コピー':'Copy','結果':'Result','整形する':'Format','結果をコピー':'Copy result',
    'エンコード':'Encode','デコード':'Decode',
  };
  var originals=new WeakMap();
  function translateNode(node,lang){
    var orig=originals.get(node);
    if(orig===undefined){orig=node.nodeValue;originals.set(node,orig);}
    if(lang==='ja'){node.nodeValue=orig;return;}
    var trimmed=orig.trim();
    if(DICT[trimmed]){node.nodeValue=orig.replace(trimmed,DICT[trimmed]);return;}
    var m;
    if(m=trimmed.match(/^(.+) ファイルをここにドロップ$/))node.nodeValue=orig.replace(trimmed,'Drop a '+m[1]+' file here');
    else if(m=trimmed.match(/^(.+) ファイルをドロップするだけで変換できます。処理はあなたのブラウザの中で行われ、ファイルが送信されることはありません。$/))
      node.nodeValue=orig.replace(trimmed,'Just drop a '+m[1]+' file to convert. Processing happens in your browser; files are never sent.');
  }
  var origTitle=document.title;
  function apply(lang){
    document.documentElement.lang=lang;
    if(lang==='en'){
      var t=origTitle;
      Object.keys(DICT).sort(function(a,b){return b.length-a.length;}).forEach(function(k){
        if(k.length>=3&&t.indexOf(k)>=0)t=t.split(k).join(DICT[k]);
      });
      document.title=t.replace(' - 無料・アップロード不要 | ',' - Free, no upload | ')
                      .replace(' - 無料・ブラウザ内処理 | ',' - Free, in-browser | ');
    }else document.title=origTitle;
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
