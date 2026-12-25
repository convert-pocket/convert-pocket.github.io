#!/usr/bin/env node
/* 変換ポケット 個別ページ生成スクリプト
   使い方: node tools/generate-pages.mjs
   テンプレート1つ＋ペア定義から、変換ごとの個別ページHTMLを生成する。
   生成一覧は tools/pages.json に出力（sitemap更新用）。
   文章・デザインはすべて自作。変換エンジンは ../assets/engine.js を共通利用。 */
import {writeFileSync,mkdirSync,rmSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';

const ROOT=join(dirname(fileURLToPath(import.meta.url)),'..');
const SITE='https://convert-pocket.github.io';
const GA='G-7HM4JFVTT8';

/* ===== ページ定義 =====
   kind: 'pair' 通常変換 / 'special' 専用ツール
   pair: from(受付拡張子配列) -> target(エンジンの変換先キー) */
const PAGES=[
  // --- 特殊ツール ---
  {slug:'video-compressor',kind:'special',tool:'compressor',cat:'video',title:'動画圧縮（720p）',h1:'動画圧縮ツール',
   desc:'MP4・MOVなどの動画を720pに圧縮して容量を軽量化。高画質（CRF18）・標準（CRF28）・軽量（CRF35）の品質選択付き。アップロード不要、ブラウザ内処理、無料・登録不要。',
   lead:'大きい動画を720p（または480p/1080p）に圧縮して軽くします。高画質（CRF18）・標準（CRF28）・軽量（CRF35）から品質を選べます。動画はサーバーにアップロードされず、ブラウザの中で処理されます。'},
  {slug:'video-to-frames',kind:'special',tool:'frames',cat:'video',title:'動画フレーム抽出',h1:'動画フレーム抽出ツール',
   desc:'動画から静止画フレームを連番JPGでまとめて抽出。1〜10fps指定、ZIP一括保存対応。アップロード不要・無料・登録不要。',
   lead:'動画から静止画フレームを連番JPGで切り出します。サムネイル選びや資料作りに。処理はブラウザの中で完結します。'},
  {slug:'pdf-merge',kind:'special',tool:'merge',cat:'pdf',title:'PDF結合',h1:'PDF結合ツール',
   desc:'複数のPDFを1つのファイルに結合。並び替え対応、アップロード不要、ブラウザ内処理、無料・登録不要。',
   lead:'複数のPDFを上から順に1つの merged.pdf にまとめます。ファイルはサーバーに送られません。'},
  {slug:'qr-code',kind:'special',tool:'qr',cat:'tool',title:'QRコード作成',h1:'QRコード作成ツール',
   desc:'URLやテキストからQRコードを無料で作成してPNGダウンロード。日本語対応、入力内容は送信されません。登録不要。',
   lead:'URLやテキストを入れるだけでQRコードが作れます。生成はブラウザの中で行われ、入力内容は送信されません。'},
  {slug:'background-removal',kind:'special',tool:'pair',cat:'image',from:['png','jpg','jpeg','webp','heic','heif'],target:'bgremove',title:'背景透過（切り抜き）',h1:'背景透過ツール',
   desc:'AI切り抜き（写真向け）と単色透過（QR・ロゴ・イラスト向け）を切り替えて背景を透明にしたPNGを出力。アップロード不要、ブラウザ内処理、無料・登録不要。',
   lead:'人物や商品写真は「AI切り抜き」、QRコード・ロゴ・イラストは「単色透過」がおすすめです。モードを切り替えて透過PNGにできます。画像はサーバーに送られません。'},
  {slug:'ocr',kind:'special',tool:'pair',cat:'image',from:['png','jpg','jpeg','webp','heic','heif','bmp'],target:'ocr',title:'OCR（画像から文字起こし）',h1:'OCR文字起こしツール',
   desc:'画像の中の文字を読み取ってテキスト（TXT）に変換。日本語・英語対応、アップロード不要、無料・登録不要。',
   lead:'スクリーンショットや書類写真から文字を読み取ってTXTファイルにします。日本語と英語に対応しています。'},
  {slug:'noise-removal',kind:'special',tool:'pair',cat:'audio',from:['mp3','wav','ogg','m4a','flac','aac','mp4','mov','webm','mkv'],target:'denoise',title:'音声ノイズ除去',h1:'音声ノイズ除去ツール',
   desc:'エアコンやファンの音などの環境ノイズをAIで除去してMP3出力。動画からの音声抽出にも対応。アップロード不要・無料。',
   lead:'定常的な環境ノイズをAI（RNNoise）で除去します。動画ファイルは音声を抽出してMP3で出力します。'},
  {slug:'image-compressor',kind:'special',tool:'imgcompress',cat:'image',from:['png','jpg','jpeg','webp','heic','heif','bmp'],target:'compress',title:'画像圧縮（可逆・不可逆）',h1:'画像圧縮ツール',
   desc:'可逆圧縮（ロスレス・PNG、画質そのまま）と不可逆圧縮（JPG/WebP、品質10〜100指定）を選んで画像を軽量化。アップロード不要、ブラウザ内処理、無料・登録不要。',
   lead:'画質を落とさない可逆圧縮（PNG）と、小さくできる不可逆圧縮（JPG/WebP・品質指定）を選べます。複数ファイルのまとめ処理とZIPダウンロードにも対応しています。'},
  {slug:'video-trimmer',kind:'special',tool:'vtrim',cat:'video',title:'動画トリミング（切り取り）',h1:'動画トリミングツール',
   desc:'動画の開始秒と終了秒を指定して必要な部分だけをMP4で切り取り。アップロード不要、ブラウザ内処理、無料・登録不要。',
   lead:'開始秒と終了秒を指定して、動画の必要な部分だけを切り取ります。動画はサーバーにアップロードされません。'},
  {slug:'audio-trimmer',kind:'special',tool:'atrim',cat:'audio',title:'音声トリミング（切り取り）',h1:'音声トリミングツール',
   desc:'音声の開始秒と終了秒を指定して必要な部分だけをMP3で切り取り。着信音やサンプル作成に。アップロード不要・無料・登録不要。',
   lead:'開始秒と終了秒を指定して、音声の必要な部分だけをMP3で切り取ります。ファイルはサーバーに送られません。'},
  {slug:'image-blur',kind:'special',tool:'pair',cat:'image',from:['png','jpg','jpeg','webp','heic','heif','bmp'],target:'blur',title:'画像ぼかし',h1:'画像ぼかしツール',
   desc:'画像全体にぼかしをかけてPNG出力。顔や個人情報が写った写真の共有前に。アップロード不要、ブラウザ内処理、無料・登録不要。',
   lead:'画像全体にぼかしをかけてPNGで出力します。共有前のプライバシー加工にどうぞ。'},
  {slug:'pdf-extract',kind:'special',tool:'pdfextract',cat:'pdf',title:'PDFページ抽出',h1:'PDFページ抽出ツール',
   desc:'PDFから必要なページだけを指定して新しいPDFに抽出（例: 1-3,5）。アップロード不要、ブラウザ内処理、無料・登録不要。',
   lead:'ページ範囲を指定して、必要なページだけのPDFを作ります。ファイルはサーバーに送られません。'},
  {slug:'video-rotate',kind:'special',tool:'vrotate',cat:'video',title:'動画回転（90°）',h1:'動画回転ツール',
   desc:'縦向き・横向きが逆になった動画を右90°・左90°に回転してMP4出力。スマホ動画の向き修正に。アップロード不要、ブラウザ内処理、無料・登録不要。',
   lead:'動画を右回り・左回りに90°回転してMP4で出力します。スマホで撮った動画の向き修正に。動画はサーバーにアップロードされません。'},
  {slug:'audio-merge',kind:'special',tool:'amerge',cat:'audio',title:'音声結合',h1:'音声結合ツール',
   desc:'複数の音声ファイル（MP3・WAV・M4Aなど形式混在OK）を順番につないで1つのMP3に結合。並び替え対応、アップロード不要、無料・登録不要。',
   lead:'複数の音声ファイルを上から順につないで、1つの merged.mp3 にまとめます。形式が混ざっていても大丈夫です。'},
  {slug:'image-resize',kind:'special',tool:'iresize',cat:'image',title:'画像リサイズ（幅指定）',h1:'画像リサイズツール',
   desc:'画像の幅をpx指定してアスペクト比を保ったままリサイズ。PNG/JPG出力選択可、複数ファイルまとめてOK。アップロード不要、無料・登録不要。',
   lead:'幅をpxで指定して、縦横比を保ったまま画像の大きさを変えます。複数ファイルのまとめ処理にも対応しています。'},
  {slug:'image-crop',kind:'special',tool:'icrop',cat:'image',title:'画像切り抜き（中央クロップ）',h1:'画像切り抜きツール',
   desc:'画像の中央を正方形・16:9・4:3・自由比率で切り抜いてPNG出力。アイコンやサムネイル作成に。アップロード不要、ブラウザ内処理、無料・登録不要。',
   lead:'画像の中央を指定した比率で切り抜いてPNGで出力します。アイコンやSNS用画像の作成にどうぞ。'},
  {slug:'video-speed',kind:'special',tool:'vspeed',cat:'video',title:'動画速度変更（0.5倍/1.5倍/2倍）',h1:'動画速度変更ツール',
   desc:'動画を0.5倍スロー・1.5倍・2倍速に変更してMP4出力。音声も連動して速度変更。アップロード不要、ブラウザ内処理、無料・登録不要。',
   lead:'動画の再生速度を0.5倍・1.5倍・2倍に変えてMP4で出力します。音声も一緒に速度が変わります。'},
  {slug:'pdf-compress',kind:'special',tool:'pdfcompress',cat:'pdf',title:'PDF圧縮',h1:'PDF圧縮ツール',
   desc:'PDFのメタデータ除去と内部圧縮で容量を軽量化し、削減率を表示。アップロード不要、ブラウザ内処理、無料・登録不要。',
   lead:'PDFを軽量化して削減率を表示します。メタデータも取り除かれるので、共有前の整理にも使えます。'},
  {slug:'images-to-gif',kind:'special',tool:'imggif',cat:'image',title:'複数画像からGIFアニメーション作成',h1:'GIFアニメーション作成ツール',
   desc:'複数の画像をつないでGIFアニメーションを作成。表示間隔（秒）指定、並び替え対応。アップロード不要、ブラウザ内処理、無料・登録不要。',
   lead:'複数の画像を上から順につないでGIFアニメーションにします。1枚あたりの表示時間も指定できます。'},
  {slug:'pdf-rotate',kind:'special',tool:'pdfrotate',cat:'pdf',title:'PDF回転（90/180/270度）',h1:'PDF回転ツール',
   desc:'PDFの全ページを90度・180度・270度回転。横向きスキャンの向き修正に。アップロード不要、ブラウザ内処理、無料・登録不要。',
   lead:'PDFの全ページを指定した角度だけ回転します。横向きにスキャンされた書類の修正にどうぞ。'},
  {slug:'zip-creator',kind:'special',tool:'zipmake',cat:'tool',title:'ZIP作成（ファイルをまとめる）',h1:'ZIP作成ツール',
   desc:'複数のファイルをまとめてZIPファイルを作成。圧縮して容量削減、ファイル名指定可。アップロード不要、ブラウザ内処理、無料・登録不要。',
   lead:'複数のファイルを1つのZIPにまとめます。メール送付やバックアップの前にどうぞ。'},
  {slug:'audio-to-video',kind:'special',tool:'audiovideo',cat:'audio',title:'音声＋画像からMP4動画作成',h1:'音声＋画像→動画ツール',
   desc:'静止画1枚と音声ファイルを組み合わせてMP4動画を作成。音楽動画やポッドキャストの動画化に。アップロード不要、無料・登録不要。',
   lead:'画像1枚と音声を組み合わせてMP4動画を作ります。音楽や音声配信を動画サイトへ投稿したいときに。'},
  {slug:'image-text',kind:'special',tool:'imgtext',cat:'image',title:'画像に文字入れ',h1:'画像文字入れツール',
   desc:'画像にテキストを入れてPNG出力。位置（上・中央・下）・文字色・サイズ・縁取りを指定可能。アップロード不要、ブラウザ内処理、無料・登録不要。',
   lead:'写真や画像に文字を入れてPNGで出力します。位置・色・サイズ・縁取りを選べます。画像はサーバーに送られません。'},
  {slug:'image-filter',kind:'special',tool:'imgfilter',cat:'image',title:'画像フィルター（セピア・白黒・反転など）',h1:'画像フィルターツール',
   desc:'セピア・白黒・鮮やか・ぼかし弱・シャープ風・反転のフィルターを画像にかけてPNG出力。アップロード不要、ブラウザ内処理、無料・登録不要。',
   lead:'画像にフィルターをかけて雰囲気を変えます。複数ファイルのまとめ処理にも対応しています。'},
  {slug:'image-watermark',kind:'special',tool:'watermark',cat:'image',title:'画像に透かし（ウォーターマーク）',h1:'画像透かしツール',
   desc:'画像にテキスト透かしを入れてPNG出力。透明度・位置（中央・右下・繰り返し配置）を指定可能。無断転載防止に。アップロード不要、無料・登録不要。',
   lead:'画像に透かし文字を入れて、無断転載や盗用を防ぎます。繰り返し配置で全体に敷くこともできます。'},
  {slug:'image-round',kind:'special',tool:'imground',cat:'image',title:'画像の角丸・円形切り抜き',h1:'画像角丸・円形切り抜きツール',
   desc:'画像の角を丸くしたり、円形に切り抜いて透過PNG出力。アイコンやプロフィール画像作成に。アップロード不要、ブラウザ内処理、無料・登録不要。',
   lead:'画像を角丸・円形に切り抜いて、透過PNGで出力します。アイコン作成にどうぞ。'},
  {slug:'svg-to-png',kind:'special',tool:'svgtopng',cat:'image',title:'SVGをPNGに変換',h1:'SVG → PNG 変換ツール',
   desc:'SVGファイルを幅指定でPNG画像に変換。ロゴやアイコンのラスタライズに。アップロード不要、ブラウザ内処理、無料・登録不要。',
   lead:'SVGを好きな幅のPNGに変換します。高さは縦横比に合わせて自動計算されます。'},
  {slug:'audio-normalize',kind:'special',tool:'normalize',cat:'audio',title:'音量正規化（ラウドネス統一）',h1:'音量正規化ツール',
   desc:'音声・動画の音量をラウドネス正規化（loudnorm）で統一してMP3出力。小さすぎる・大きすぎる音量を整えます。アップロード不要、無料・登録不要。',
   lead:'音量のばらつきを整えて、聞きやすい大きさに統一します。動画ファイルは音声を抽出してMP3で出力します。'},
  {slug:'audio-fade',kind:'special',tool:'fade',cat:'audio',title:'音声フェードイン・フェードアウト',h1:'音声フェードツール',
   desc:'音声の冒頭と末尾にフェードイン・フェードアウトを秒数指定でかけてMP3出力。動画からの音声抽出にも対応。アップロード不要、無料・登録不要。',
   lead:'音声のはじめと終わりを、秒数を指定してなめらかにフェードさせます。'},
  {slug:'audio-pitch',kind:'special',tool:'pitch',cat:'audio',title:'音声ピッチ変更（声の高さ変更）',h1:'音声ピッチ変更ツール',
   desc:'音声のピッチ（声の高さ）を高く・低く変更してMP3出力。長さはそのまま。動画からの音声抽出にも対応。アップロード不要、無料・登録不要。',
   lead:'声の高さを変えます。再生時間は変わりません。動画ファイルは音声を抽出してMP3で出力します。'},
  {slug:'video-crop',kind:'special',tool:'vcrop',cat:'video',title:'動画切り抜き（1:1・9:16・16:9）',h1:'動画切り抜きツール',
   desc:'動画の中央を1:1・9:16（縦型）・16:9に切り抜いてMP4出力。SNS投稿用に。アップロード不要、ブラウザ内処理、無料・登録不要。',
   lead:'動画を中央基準で切り抜いて、SNS向けの比率にします。縦型9:16や正方形1:1に対応しています。'},
  {slug:'pdf-to-text',kind:'special',tool:'pdftext',cat:'pdf',title:'PDFをテキストに変換（抽出）',h1:'PDFテキスト抽出ツール',
   desc:'PDFの全ページからテキストを抽出してTXTファイルに。プレビュー表示付き。アップロード不要、ブラウザ内処理、無料・登録不要。',
   lead:'PDFの中の文字を取り出してテキストファイルにします。スキャン画像だけのPDFはOCR文字起こしをご利用ください。'},
  {slug:'gif-compressor',kind:'special',tool:'gifcompress',cat:'image',title:'GIF圧縮',h1:'GIF圧縮ツール',
   desc:'アニメーションGIFをfpsと幅の削減で圧縮し、削減率を表示。アップロード不要、ブラウザ内処理、無料・登録不要。',
   lead:'GIFのフレームレートと大きさを落として軽量化します。削減率も表示されます。'},
  {slug:'image-upscale',kind:'special',tool:'upscale',cat:'image',title:'画像拡大（2倍・3倍）',h1:'画像拡大ツール',
   desc:'画像を2倍・3倍に拡大してPNG出力。高品質補間＋シャープ風フィルタで輪郭を強調。アップロード不要、ブラウザ内処理、無料・登録不要。',
   lead:'画像を2倍・3倍に拡大してPNGで出力します。高品質補間とシャープ風フィルタで輪郭を整えます。AI超解像ではないため、元の画像にない細部が復元されるわけではありません。'},
  {slug:'audio-reverse',kind:'special',tool:'areverse',cat:'audio',title:'音声逆再生',h1:'音声逆再生ツール',
   desc:'音声を逆再生（巻き戻し再生）してMP3出力。動画からの音声抽出にも対応。効果音作りや遊びに。アップロード不要、無料・登録不要。',
   lead:'音声を後ろから再生する「逆再生」にしてMP3で出力します。動画ファイルは音声を抽出して逆再生します。'},
  {slug:'video-loop',kind:'special',tool:'vloop',cat:'video',title:'動画ループ（繰り返し結合）',h1:'動画ループツール',
   desc:'動画を2回・3回繰り返してつないだループ動画をMP4出力。SNS投稿や背景動画に。アップロード不要、ブラウザ内処理、無料・登録不要。',
   lead:'動画を2回・3回繰り返して1本につなぎ、MP4で出力します。短い動画を長くしたいときにどうぞ。'},
  {slug:'pdf-watermark',kind:'special',tool:'pdfwm',cat:'pdf',title:'PDFに透かし文字',h1:'PDF透かしツール',
   desc:'PDFの全ページに斜め・半透明の透かし文字（例: 機密文書 / CONFIDENTIAL）を入れて出力。日本語対応。機密文書の共有前に。アップロード不要、無料・登録不要。',
   lead:'PDFの全ページに、斜め・半透明の透かし文字を入れます。「機密文書」「社外秘」のような日本語にも対応しています。'},
  {slug:'image-mosaic',kind:'special',tool:'mosaic',cat:'image',title:'画像モザイク・ぼかし',h1:'画像モザイクツール',
   desc:'画像全体にモザイクまたは強いぼかしをかけてPNG出力。粗さ3段階。顔隠し・個人情報隠しに。アップロード不要、ブラウザ内処理、無料・登録不要。',
   lead:'画像全体にモザイク（または強いぼかし）をかけます。顔や個人情報が写った写真を共有する前の加工にどうぞ。複数ファイルのまとめ処理にも対応しています。'},
  {slug:'audio-split',kind:'special',tool:'asplit',cat:'audio',title:'音声分割（秒数指定）',h1:'音声分割ツール',
   desc:'音声・動画を指定秒数ごとにMP3へ分割。連番出力、ZIP一括ダウンロード対応。アップロード不要、ブラウザ内処理、無料・登録不要。',
   lead:'音声を指定した秒数ごとに切り分けて、連番MP3にします。長い録音を分けて保存・共有したいときに。動画ファイルは音声を抽出して分割します。'},
  {slug:'pdf-sign',kind:'special',tool:'pdfsign',cat:'pdf',title:'PDFに署名・手書き文字入れ',h1:'PDF署名ツール',
   desc:'手書き署名を描いてPDFの最終ページに貼り付け。位置（左下・中央・右下）と大きさ選択可。アップロード不要、ブラウザ内処理、無料・登録不要。',
   lead:'下の枠に署名や手書き文字を描くと、PDFの最終ページに貼り付けられます。マウスでも指（タッチ）でも書けます。PDFはサーバーに送られません。'},
  {slug:'image-compare',kind:'special',tool:'compare',cat:'image',title:'変換前後比較（画像スライダー）',h1:'変換前後比較ツール',
   desc:'2枚の画像を重ねてスライダーで変換前後を比較。圧縮・フィルター・背景透過の結果確認に。アップロード不要、ブラウザ内処理、無料・登録不要。',
   lead:'変換前と変換後の画像を重ねて、スライダーを動かして見比べられます。圧縮の画質確認やフィルターの効き具合チェックに。画像はサーバーに送られません。'},
  {slug:'exif-remover',kind:'special',tool:'exif',cat:'image',title:'写真の位置情報・EXIF削除',h1:'EXIF・位置情報削除ツール',
   desc:'写真のEXIF情報（撮影日時・カメラ・GPS位置情報など）を表示して削除。SNS投稿前のプライバシー対策に。アップロード不要、ブラウザ内処理、無料・登録不要。',
   lead:'写真に埋め込まれた撮影日時・カメラ名・GPS位置情報などのEXIF情報を確認して、削除した画像をダウンロードできます。SNSやブログに投稿する前のプライバシー対策に。写真はサーバーに送られません。'},
  {slug:'id-photo',kind:'special',tool:'idphoto',cat:'image',title:'証明写真メーカー（履歴書・パスポート・免許証）',h1:'証明写真メーカー',
   desc:'写真から履歴書（3×4cm）・パスポート（3.5×4.5cm）・運転免許証（2.4×3cm）・マイナンバーカード（3.5×4.5cm）サイズの証明写真を作成。顔ガイド付き、L判印刷シート出力対応。アップロード不要・無料・登録不要。',
   lead:'スマホやカメラで撮った写真を、履歴書・パスポート・運転免許証・マイナンバーカードの規定サイズに切り抜いて証明写真にします。顔ガイドに合わせて位置と拡大を調整し、単体画像とコンビニ印刷用のL判シートをダウンロードできます。写真はサーバーに送られません。'},
  {slug:'face-mosaic',kind:'special',tool:'facemosaic',cat:'image',title:'自動顔モザイク（顔検出・ぼかし・黒塗り）',h1:'自動顔モザイクツール',
   desc:'写真の顔をAIで自動検出してモザイク・ぼかし・黒塗りを適用。検出漏れはドラッグで手動追加、複数一括＋ZIP対応。アップロード不要、ブラウザ内処理、無料・登録不要。',
   lead:'写真の顔を自動で検出して、モザイク・ぼかし・黒塗りをかけます。SNS投稿前のプライバシー加工に。検出漏れはプレビューをドラッグして手動で範囲を追加できます。写真はサーバーに送られません。'},
  {slug:'transcribe',kind:'special',tool:'transcribe',cat:'audio',title:'音声・動画の文字起こし（Whisper）',h1:'文字起こしツール',
   desc:'音声・動画をAI（Whisper）で文字起こししてTXTと字幕SRTを出力。日本語・英語対応、アップロード不要、ブラウザ内処理、無料・登録不要。',
   lead:'会議・インタビュー・動画の音声を、AI（Whisper）でテキストに変換します。字幕ファイル（SRT）も同時に出力できます。音声はサーバーに送られず、認識はブラウザの中で行われます。'},
  {slug:'qr-reader',kind:'special',tool:'qrreader',cat:'tool',title:'QR・バーコード読み取り',h1:'QR・バーコード読み取りツール',
   desc:'画像やカメラからQRコード・バーコード（JAN/EAN/UPCなど）を読み取って内容を表示・コピー。アップロード不要、ブラウザ内処理、無料・登録不要。',
   lead:'スクリーンショットや写真の中のQRコードを読み取ります。カメラでの読み取りにも対応し、バーコードは対応ブラウザ（Chrome系）で読めます。画像や映像がサーバーに送られることはありません。'},
  {slug:'pdf-pages',kind:'special',tool:'pdfpages',cat:'pdf',title:'PDFページ編集（並べ替え・削除・回転）',h1:'PDFページ編集ツール',
   desc:'PDFのページをサムネイルで確認しながら並べ替え・削除・90°回転して保存。アップロード不要、ブラウザ内処理、無料・登録不要。',
   lead:'PDFのページ順を入れ替えたり、不要なページを消したり、向きを回転したりして保存できます。ファイルはサーバーに送られません。'},
  {slug:'image-join',kind:'special',tool:'imgjoin',cat:'image',title:'画像連結（縦・横につなぐ）',h1:'画像連結ツール',
   desc:'複数の画像を縦または横につないで1枚の画像に。間隔・背景色・出力形式（PNG/JPG）指定、並び替え対応。アップロード不要、無料・登録不要。',
   lead:'複数の画像を上から順に、縦または横につないで1枚にします。スクリーンショットの連結や比較画像作りにどうぞ。画像はサーバーに送られません。'},
  {slug:'color-palette',kind:'special',tool:'palette',cat:'image',title:'カラーパレット抽出（主要色・HEX・CSS変数）',h1:'カラーパレット抽出ツール',
   desc:'画像から主要色を抽出して割合順に表示。HEX・RGBコピー、CSS変数出力対応。配色の参考に。アップロード不要、ブラウザ内処理、無料・登録不要。',
   lead:'写真やイラストの主要色を取り出して、HEX・RGBやCSS変数としてコピーできます。デザインの配色決めにどうぞ。画像はサーバーに送られません。'},
  {slug:'pdf-pagenum',kind:'special',tool:'pdfpagenum',cat:'pdf',title:'PDFにページ番号を追加',h1:'PDFページ番号ツール',
   desc:'PDFの全ページにページ番号を追加。位置（上下・左中右）・開始番号・書式（1 / 1-10 / - 1 -）を指定可能。アップロード不要、無料・登録不要。',
   lead:'PDFの全ページにページ番号を入れます。位置・開始番号・書式を選べるので、資料やレポートの仕上げにどうぞ。ファイルはサーバーに送られません。'},
  {slug:'video-volume',kind:'special',tool:'voladj',cat:'video',title:'動画・音声の音量調整（%指定）',h1:'音量調整ツール',
   desc:'動画・音声の音量をスライダーで0〜400%に調整。動画はMP4、音声はMP3で出力。アップロード不要、ブラウザ内処理、無料・登録不要。',
   lead:'小さすぎる動画・音声を大きく、大きすぎるものを小さくできます。音量は0〜400%で指定できます。ファイルはサーバーに送られません。'},
  {slug:'gif-speed',kind:'special',tool:'gifspeed',cat:'image',title:'GIF速度変更（0.5倍・1.5倍・2倍）',h1:'GIF速度変更ツール',
   desc:'アニメーションGIFの再生速度を0.5倍・1.5倍・2倍に変更。アップロード不要、ブラウザ内処理、無料・登録不要。',
   lead:'GIFアニメーションをゆっくりにしたり、速くしたりできます。ファイルはサーバーに送られません。'},
  {slug:'image-border',kind:'special',tool:'border',cat:'image',title:'画像に枠・余白追加（Instagram用正方形余白）',h1:'画像枠・余白追加ツール',
   desc:'画像の周囲に色・太さ指定の枠・余白を追加。Instagram投稿用の正方形余白プリセット付き、複数一括＋ZIP対応。アップロード不要、無料・登録不要。',
   lead:'写真の周りに枠や余白を付けられます。Instagram用に正方形キャンバスへ中央配置するモードもあります。画像はサーバーに送られません。'},
  {slug:'image-adjust',kind:'special',tool:'imgadjust',cat:'image',title:'画像の色調補正（明るさ・コントラスト・彩度・色温度）',h1:'色調補正ツール',
   desc:'写真の明るさ・コントラスト・彩度・色温度をスライダーで調整してPNG出力。プレビュー付き、複数一括＋ZIP対応。アップロード不要、ブラウザ内処理、無料・登録不要。',
   lead:'写真の明るさ・コントラスト・彩度・色温度をスライダーで調整できます。プレビューで確認しながら、暗い写真を明るくしたり、色味を暖かく・涼しくしたりできます。画像はサーバーに送られません。'},
  {slug:'image-split',kind:'special',tool:'imgsplit',cat:'image',title:'画像分割（グリッド分割・連番PNG）',h1:'画像分割ツール',
   desc:'画像を縦・横のグリッドに分割して連番PNGで出力。ZIP一括ダウンロード対応。SNSの分割投稿やパズル作成に。アップロード不要、無料・登録不要。',
   lead:'1枚の画像を縦・横のマス目に分割して、連番PNGとして出力します。Instagramの分割投稿や、大きな画像の切り分けにどうぞ。画像はサーバーに送られません。'},
  {slug:'image-collage',kind:'special',tool:'collage',cat:'image',title:'コラージュ作成（複数画像をグリッド配置）',h1:'コラージュ作成ツール',
   desc:'複数の写真をグリッド状に並べて1枚のコラージュ画像に。列数・間隔・背景色を指定可能。アップロード不要、ブラウザ内処理、無料・登録不要。',
   lead:'複数の写真を選ぶだけで、グリッド状に並べたコラージュ画像が作れます。列数・間隔・背景色を調整できます。各写真は正方形に中央クロップされます。画像はサーバーに送られません。'},
  {slug:'image-vignette',kind:'special',tool:'vignette',cat:'image',title:'ビネット・ぼかし背景（正方形化）',h1:'ビネット・ぼかし背景ツール',
   desc:'写真の四隅を暗くするビネット加工と、ぼかし背景で正方形化する加工に対応。SNS投稿前の仕上げに。アップロード不要、ブラウザ内処理、無料・登録不要。',
   lead:'写真の四隅を暗くして雰囲気を出す「ビネット」と、長方形の写真をぼかし背景で正方形にする加工ができます。複数ファイルのまとめ処理にも対応しています。'},
  {slug:'thumbnail-maker',kind:'special',tool:'thumbnail',cat:'image',title:'サムネイル作成（YouTube 1280×720・文字入れ）',h1:'サムネイル作成ツール',
   desc:'背景画像＋大きな文字でYouTubeサムネイル（1280×720）を作成。正方形・縦型・OGPサイズのプリセット、文字色・サイズ・位置・背景の暗さ調整付き。アップロード不要・無料。',
   lead:'背景画像に大きな文字を入れて、YouTubeサムネイル（1280×720）などを作れます。背景画像なしで単色背景でもOKです。文字の色・大きさ・位置、背景の暗さも調整できます。'},
  {slug:'audio-silence',kind:'special',tool:'silence',cat:'audio',title:'無音カット（無音区間の自動除去）',h1:'無音カットツール',
   desc:'音声・動画の無音区間を自動でカットしてMP3出力。講義・会議録音の聞き流しを短縮。しきい値調整付き。アップロード不要、ブラウザ内処理、無料・登録不要。',
   lead:'音声の「間（無音）」を自動で詰めて、短いMP3にします。講義や会議の録音を聞き流すときに便利です。動画ファイルは音声を抽出して処理します。'},
  {slug:'audio-waveform',kind:'special',tool:'waveform',cat:'audio',title:'波形画像生成（音声の波形をPNGに）',h1:'波形画像生成ツール',
   desc:'音声・動画の波形をPNG画像として生成。サイズ・波形色・背景色を指定可能。動画サムネイルや資料作りに。アップロード不要、無料・登録不要。',
   lead:'音声ファイルの波形を画像（PNG）にします。ポッドキャストの告知画像や資料の挿絵にどうぞ。動画ファイルからも生成できます。'},
  {slug:'video-subtitle',kind:'special',tool:'subtitle',cat:'video',title:'字幕焼き付け（SRTを動画に埋め込み）',h1:'字幕焼き付けツール',
   desc:'SRT字幕ファイルを動画に焼き付けてMP4出力。文字起こしツールのSRTと組み合わせ可能。アップロード不要、ブラウザ内処理、無料・登録不要。',
   lead:'SRT形式の字幕を動画の映像に直接焼き付けてMP4で出力します。文字起こしツールで作った字幕SRTをそのまま使えます。日本語字幕はフォントの都合で文字化けする場合があります。'},
  {slug:'video-reverse',kind:'special',tool:'vreverse',cat:'video',title:'動画逆再生（巻き戻し再生）',h1:'動画逆再生ツール',
   desc:'動画を逆再生（巻き戻し）してMP4出力。音声も逆再生。面白動画や効果演出に。アップロード不要、ブラウザ内処理、無料・登録不要。',
   lead:'動画を後ろから再生する「逆再生」にしてMP4で出力します。音声も一緒に逆再生されます。長い動画は処理に時間がかかるため、短い動画がおすすめです。'},
  {slug:'pdf-split',kind:'special',tool:'pdfsplit',cat:'pdf',title:'PDF分割（1ページずつに分ける）',h1:'PDF分割ツール',
   desc:'PDFを1ページずつのファイルに分割して連番出力。ZIP一括ダウンロード対応。アップロード不要、ブラウザ内処理、無料・登録不要。',
   lead:'複数ページのPDFを、1ページずつのPDFファイルに分けて連番で出力します。ZIPでまとめてダウンロードもできます。ファイルはサーバーに送られません。'},
  {slug:'pdf-metadata',kind:'special',tool:'pdfmeta',cat:'pdf',title:'PDFメタデータ編集（タイトル・作者・キーワード）',h1:'PDFメタデータ編集ツール',
   desc:'PDFのタイトル・作者・件名・キーワードを表示・編集して保存。文書プロパティの整理に。アップロード不要、ブラウザ内処理、無料・登録不要。',
   lead:'PDFに埋め込まれたタイトル・作者・件名・キーワードを確認して書き換えられます。提出・共有前の文書情報の整理にどうぞ。ファイルはサーバーに送られません。'},
  {slug:'image-rotate-free',kind:'special',tool:'rotfree',cat:'image',title:'画像自由回転（角度指定・傾き補正）',h1:'画像自由回転ツール',
   desc:'画像を-180〜180度の自由な角度で回転してPNG出力。背景は透明・白・色指定から選択。写真の傾き補正に。アップロード不要、ブラウザ内処理、無料・登録不要。',
   lead:'画像を好きな角度で回転できます。少し傾いた写真の水平補正や、斜めデザインの作成に。回転で生じる余白は透明・白・好きな色から選べます。複数ファイルのまとめ処理にも対応しています。'},
  {slug:'image-flip',kind:'special',tool:'flip',cat:'image',title:'画像反転（左右・上下・鏡像）',h1:'画像反転ツール',
   desc:'画像を左右反転（鏡像）・上下反転してPNG出力。自撮りの鏡像修正やデザイン素材作りに。アップロード不要、ブラウザ内処理、無料・登録不要。',
   lead:'画像を左右（鏡像）または上下に反転します。自撮り写真の左右の向きを直したり、対称デザインの素材を作ったりできます。複数ファイルのまとめ処理にも対応しています。'},
  {slug:'image-grayscale-part',kind:'special',tool:'partcolor',cat:'image',title:'部分カラー（円形範囲だけカラー・他モノクロ）',h1:'部分カラーツール',
   desc:'画像全体をモノクロにして、円形の範囲だけカラーのまま残す部分カラー加工。中心位置と半径を指定可能。アップロード不要、無料・登録不要。',
   lead:'写真全体をモノクロにして、円の中だけカラーで残す「部分カラー」加工です。主役を際立たせるおしゃれな写真が作れます。中心の位置と円の大きさを調整できます。'},
  {slug:'image-tone',kind:'special',tool:'tone',cat:'image',title:'トーンカーブ簡易・ガンマ調整（明暗補正）',h1:'トーンカーブ・ガンマ調整ツール',
   desc:'ガンマ値で画像の明暗の階調を調整してPNG出力。暗い写真を自然に明るく、眠い写真を引き締め。アップロード不要、ブラウザ内処理、無料・登録不要。',
   lead:'ガンマ値を変えて、写真の明暗の出方を調整します。明るくしても白飛びしにくく、暗い写真の救済や、眠い写真の引き締めに便利です。複数ファイルのまとめ処理にも対応しています。'},
  {slug:'video-snapshot',kind:'special',tool:'snapshot',cat:'video',title:'動画スクリーンショット（指定秒を画像保存）',h1:'動画スクリーンショットツール',
   desc:'動画の指定した秒数の場面をPNG画像として切り出し。複数秒をまとめて指定でき、ZIP一括保存対応。アップロード不要、ブラウザ内処理、無料・登録不要。',
   lead:'動画の「この瞬間」を指定秒で切り出してPNG画像にします。複数秒をまとめて指定することもできます。動画はサーバーにアップロードされません。'},
  {slug:'audio-speed-pitch',kind:'special',tool:'speedpitch',cat:'audio',title:'音声速度＋ピッチ同時変更（倍速・スロー）',h1:'音声速度＋ピッチ変更ツール',
   desc:'音声の再生速度とピッチ（声の高さ）を連動して変更しMP3出力。0.5〜2倍、早回し・スロー再生の効果音作りに。動画からの音声抽出にも対応。アップロード不要、無料。',
   lead:'レコードの回転速度を変えるように、速度と声の高さを一緒に変えます。速くすると声も高く、遅くすると低くなります。動画ファイルは音声を抽出してMP3で出力します。'},
  {slug:'audio-channel',kind:'special',tool:'channel',cat:'audio',title:'モノラル⇔ステレオ変換・左右入れ替え',h1:'音声チャンネル変換ツール',
   desc:'音声をモノラル化・ステレオ化、左右チャンネルの入れ替え、左のみ・右のみの複製に対応してMP3出力。動画からの音声抽出にも対応。アップロード不要、無料。',
   lead:'ステレオをモノラルにまとめたり、モノラルをステレオにしたり、左右を入れ替えたりできます。片側だけ音が出る録音の修正にも便利です。'},
  {slug:'pdf-images',kind:'special',tool:'pdfimages',cat:'pdf',title:'PDF内画像抽出（埋め込み画像を取り出す）',h1:'PDF画像抽出ツール',
   desc:'PDFに埋め込まれた画像だけを元の画質のまま抽出してJPG・PNGで保存。ZIP一括ダウンロード対応。アップロード不要、ブラウザ内処理、無料・登録不要。',
   lead:'PDFの中の写真や図版だけを取り出します。ページ全体を画像化するのではなく、埋め込まれた画像そのものを抽出するので画質が落ちません。ファイルはサーバーに送られません。'},
  {slug:'pdf-blank',kind:'special',tool:'pdfblank',cat:'pdf',title:'PDF白紙ページ追加・空白ページ削除',h1:'PDF白紙ページ追加・削除ツール',
   desc:'PDFに白紙ページを追加したり、空白ページを自動検出して削除したりできます。印刷・製本前の調整に。アップロード不要、ブラウザ内処理、無料・登録不要。',
   lead:'白紙ページを先頭・末尾・各ページの後ろに追加できます。逆に、スキャンで混ざった空白ページを自動で見つけて取り除くこともできます。'},
  {slug:'barcode-maker',kind:'special',tool:'barcode',cat:'tool',title:'バーコード作成（JAN・EAN・CODE128）',h1:'バーコード作成ツール',
   desc:'JANコード（EAN-13）・EAN-8・CODE128・CODE39のバーコードを作成してPNG・SVGダウンロード。入力内容は送信されません。無料・登録不要。',
   lead:'商品コードや管理番号からバーコード画像を作れます。JAN（EAN-13）はチェックデジットの自動計算にも対応しています。入力内容は送信されません。'},
  {slug:'calendar-maker',kind:'special',tool:'calendar',cat:'tool',title:'カレンダー画像作成（年月指定・祝日表示）',h1:'カレンダー作成ツール',
   desc:'年月を指定してカレンダーをPNG画像で作成。日本の祝日（簡易計算）・土日の色分け、タイトルと色のカスタマイズ対応。無料・登録不要。',
   lead:'好きな年月のカレンダーを画像で作れます。日本の祝日も表示され、タイトルやテーマカラーも変えられます。印刷やSNS投稿、壁紙にどうぞ。'},
  {slug:'name-card',kind:'special',tool:'namecard',cat:'tool',title:'名刺メーカー（テンプレート・印刷シート）',h1:'名刺作成ツール',
   desc:'名前・肩書き・連絡先を入れるだけで名刺（91×55mm）を作成。デザインテンプレート4種、単体PNGとA4印刷シート出力対応。入力内容は送信されません。無料。',
   lead:'入力するだけで名刺デザインが完成します。単体画像と、A4用紙に10枚面付けした印刷シートの両方をダウンロードできます。入力内容は送信されません。'},
  // --- 画像ペア ---
  {slug:'image-sharpen',kind:'special',tool:'sharpen',cat:'image',title:'画像シャープ・鮮明化（輪郭強調）',h1:'画像シャープツール',
   desc:'ぼやけた画像の輪郭を強調して鮮明化。強さ調整付き、複数一括対応。アップロード不要、ブラウザ内処理、無料・登録不要。',
   lead:'画像の輪郭を強調して、くっきり鮮明にします。強さを調整できます。複数ファイルのまとめ処理にも対応しています。'},
  {slug:'image-duotone',kind:'special',tool:'duotone',cat:'image',title:'デュオトーン・色付け（2色グラデーション）',h1:'デュオトーンツール',
   desc:'写真を暗部と明部の2色グラデーションに変換するデュオトーン加工。色は自由に選択可能。アップロード不要、無料・登録不要。',
   lead:'写真の明暗を2色のグラデーションに置き換える、おしゃれなデュオトーン加工です。暗部の色と明部の色を選べます。'},
  {slug:'image-pixel',kind:'special',tool:'pixel',cat:'image',title:'ドット絵化（ピクセルアート変換）',h1:'ドット絵化ツール',
   desc:'写真やイラストをドット絵（ピクセルアート）に変換。横のドット数を指定可能。アップロード不要、ブラウザ内処理、無料・登録不要。',
   lead:'画像を粗いドット絵に変換します。横のドット数を少なくするほどレトロな雰囲気になります。'},
  {slug:'image-ascii',kind:'special',tool:'ascii',cat:'image',title:'アスキーアート変換（画像→テキスト・PNG）',h1:'アスキーアート変換ツール',
   desc:'画像を文字で描くアスキーアートに変換。テキスト（TXT）と画像（PNG）の両方を出力。アップロード不要、無料・登録不要。',
   lead:'画像の明暗を文字の濃淡に置き換えたアスキーアートを作ります。コピーできるテキストと、画像の両方をダウンロードできます。'},
  {slug:'video-gif-quality',kind:'special',tool:'gifhq',cat:'video',title:'動画→GIF高画質変換（fps・幅指定）',h1:'動画→GIF高画質ツール',
   desc:'動画をパレット最適化で高画質なGIFアニメーションに変換。fpsと幅を指定可能。アップロード不要、ブラウザ内処理、無料・登録不要。',
   lead:'動画から色のきれいなGIFアニメーションを作ります。fpsと幅を指定でき、パレット最適化で色あせを抑えます。長い動画は容量が大きくなるため、短い動画がおすすめです。'},
  {slug:'audio-eq',kind:'special',tool:'audioeq',cat:'audio',title:'イコライザー（低音ブースト・高音・声強調）',h1:'イコライザーツール',
   desc:'低音ブースト・高音強調・声（ボーカル）強調のプリセットで音質を調整してMP3出力。動画からの音声抽出にも対応。アップロード不要、無料。',
   lead:'プリセットを選ぶだけで音のバランスを調整します。低音を効かせたい、声を聞き取りやすくしたいときに。動画ファイルは音声を抽出してMP3で出力します。'},
  {slug:'audio-reverb',kind:'special',tool:'reverb',cat:'audio',title:'リバーブ・エコー（残響効果）',h1:'リバーブ・エコーツール',
   desc:'音声にホール・部屋・洞窟のような残響（リバーブ）やエコーをかけてMP3出力。動画からの音声抽出にも対応。アップロード不要、無料。',
   lead:'音声に残響効果をかけます。小さな部屋、ホール、エコー、洞窟の4種類から選べます。動画ファイルは音声を抽出してMP3で出力します。'},
  {slug:'video-fade',kind:'special',tool:'videofade',cat:'video',title:'動画フェードイン・フェードアウト',h1:'動画フェードツール',
   desc:'動画の冒頭と末尾にフェードイン・フェードアウトを秒数指定でかけてMP4出力。音声も連動。アップロード不要、ブラウザ内処理、無料。',
   lead:'動画のはじめと終わりを、秒数を指定してなめらかにフェードさせます。音声も一緒にフェードします。'},
  {slug:'pdf-booklet',kind:'special',tool:'pdfbooklet',cat:'pdf',title:'PDF小冊子面付け（中綴じ印刷用）',h1:'PDF小冊子面付けツール',
   desc:'PDFを中綴じ小冊子の印刷順に並べ替え。両面印刷して折るだけで冊子に。2アップ面付けにも対応。アップロード不要、無料・登録不要。',
   lead:'ページ順を中綴じ小冊子の印刷順に並べ替えます。両面印刷（短辺綴じ）して半分に折り、中央をホチキスで留めれば冊子になります。'},
  {slug:'pdf-crop',kind:'special',tool:'pdfcrop',cat:'pdf',title:'PDF余白カット（トリミング）',h1:'PDF余白カットツール',
   desc:'PDFの上下左右の余白を%指定でカットしてトリミング。全ページ一括。アップロード不要、ブラウザ内処理、無料・登録不要。',
   lead:'PDFの余白を上下左右それぞれ%で指定して切り取ります。スキャンした書類の余白を詰めたいときに。'},
  {slug:'text-tools',kind:'special',tool:'texttools',cat:'tool',title:'テキスト整形（重複行削除・ソート・全角半角変換）',h1:'テキスト整形ツール',
   desc:'重複行の削除、行のソート、行番号付け、空白削除、全角半角変換などをブラウザの中で。入力内容は送信されません。無料・登録不要。',
   lead:'テキストを貼り付けて、重複行の削除・ソート・行番号・空白削除・全角半角変換などの整形ができます。入力内容は送信されません。'},
  {slug:'png-to-jpg',kind:'pair',cat:'image',from:['png'],target:'jpg',title:'PNGをJPGに変換',h1:'PNG → JPG 変換'},
  {slug:'jpg-to-png',kind:'pair',cat:'image',from:['jpg','jpeg'],target:'png',title:'JPGをPNGに変換',h1:'JPG → PNG 変換'},
  {slug:'heic-to-jpg',kind:'pair',cat:'image',from:['heic','heif'],target:'jpg',title:'HEICをJPGに変換',h1:'HEIC → JPG 変換'},
  {slug:'png-to-webp',kind:'pair',cat:'image',from:['png'],target:'webp',title:'PNGをWebPに変換',h1:'PNG → WebP 変換'},
  {slug:'jpg-to-webp',kind:'pair',cat:'image',from:['jpg','jpeg'],target:'webp',title:'JPGをWebPに変換',h1:'JPG → WebP 変換'},
  {slug:'webp-to-png',kind:'pair',cat:'image',from:['webp'],target:'png',title:'WebPをPNGに変換',h1:'WebP → PNG 変換'},
  {slug:'webp-to-jpg',kind:'pair',cat:'image',from:['webp'],target:'jpg',title:'WebPをJPGに変換',h1:'WebP → JPG 変換'},
  {slug:'image-to-pdf',kind:'pair',cat:'image',from:['png','jpg','jpeg','webp','heic','heif','bmp'],target:'pdf',title:'画像をPDFに変換',h1:'画像 → PDF 変換'},
  {slug:'pdf-to-png',kind:'pair',cat:'pdf',from:['pdf'],target:'png',title:'PDFをPNGに変換',h1:'PDF → PNG 変換'},
  {slug:'pdf-to-jpg',kind:'pair',cat:'pdf',from:['pdf'],target:'jpg',title:'PDFをJPGに変換',h1:'PDF → JPG 変換'},
  // --- 音声・動画ペア ---
  {slug:'mp4-to-mp3',kind:'pair',cat:'video',from:['mp4'],target:'mp3',title:'MP4をMP3に変換（音声抽出）',h1:'MP4 → MP3 変換'},
  {slug:'mp4-to-gif',kind:'pair',cat:'video',from:['mp4'],target:'gif',title:'MP4をGIFに変換',h1:'MP4 → GIF 変換'},
  {slug:'mov-to-mp4',kind:'pair',cat:'video',from:['mov'],target:'mp4',title:'MOVをMP4に変換',h1:'MOV → MP4 変換'},
  {slug:'webm-to-mp4',kind:'pair',cat:'video',from:['webm'],target:'mp4',title:'WebMをMP4に変換',h1:'WebM → MP4 変換'},
  {slug:'mp4-to-webm',kind:'pair',cat:'video',from:['mp4'],target:'webm',title:'MP4をWebMに変換',h1:'MP4 → WebM 変換'},
  {slug:'mov-to-mp3',kind:'pair',cat:'video',from:['mov'],target:'mp3',title:'MOVをMP3に変換（音声抽出）',h1:'MOV → MP3 変換'},
  {slug:'avi-to-mp4',kind:'pair',cat:'video',from:['avi'],target:'mp4',title:'AVIをMP4に変換',h1:'AVI → MP4 変換'},
  {slug:'gif-to-mp4',kind:'pair',cat:'video',from:['gif'],target:'mp4',title:'GIFをMP4に変換',h1:'GIF → MP4 変換'},
  {slug:'mp3-to-wav',kind:'pair',cat:'audio',from:['mp3'],target:'wav',title:'MP3をWAVに変換',h1:'MP3 → WAV 変換'},
  {slug:'wav-to-mp3',kind:'pair',cat:'audio',from:['wav'],target:'mp3',title:'WAVをMP3に変換',h1:'WAV → MP3 変換'},
  {slug:'m4a-to-mp3',kind:'pair',cat:'audio',from:['m4a'],target:'mp3',title:'M4AをMP3に変換',h1:'M4A → MP3 変換'},
  {slug:'flac-to-mp3',kind:'pair',cat:'audio',from:['flac'],target:'mp3',title:'FLACをMP3に変換',h1:'FLAC → MP3 変換'},
  {slug:'mp3-to-m4a',kind:'pair',cat:'audio',from:['mp3'],target:'m4a',title:'MP3をM4Aに変換',h1:'MP3 → M4A 変換'},
];

const esc=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;');
const fromLabel=p=>p.from?p.from.map(e=>e.toUpperCase()).join(' / '):'';
function pageDesc(p){
  if(p.desc)return p.desc;
  return `${p.title}を無料で。ファイルはサーバーにアップロードされず、ブラウザの中で変換されます。回数制限なし、登録不要、法人・商用利用OK。`;
}
function pageLead(p){
  if(p.lead)return p.lead;
  return `${fromLabel(p)} ファイルをドロップするだけで変換できます。処理はあなたのブラウザの中で行われ、ファイルが送信されることはありません。`;
}
function faqs(p){
  const base=[
    ['本当にアップロードされないのですか？','はい。変換処理はブラウザ内のプログラムで行われ、ファイルの内容がネットワークに送られることはありません。'],
    ['料金はかかりますか？法人利用はできますか？','無料です。登録も不要で、個人利用はもちろん法人・団体での業務利用（商用利用）も可能です。'],
    ['他の形式の変換もできますか？','トップページの変換ポケットでは、画像・音声・動画・PDFのさまざまな変換に対応しています。'],
  ];
  if(p.slug==='video-compressor')base.unshift(['高画質・標準・軽量の違いは？','高画質（CRF18）は可逆圧縮に近い高画質で容量は大きめ、標準（CRF28）は画質と容量のバランス型、軽量（CRF35）は画質を落として小さくします。完全な可逆圧縮はファイルが非常に大きくなるため、このツールでは高画質モードで代替しています。']);
  if(p.slug==='image-compressor')base.unshift(['可逆圧縮と不可逆圧縮の違いは？','可逆圧縮（ロスレス）は画質を一切落とさずPNGで出力します。写真ではあまり小さくならないこともあります。不可逆圧縮は画質を少し落とす代わりに大きく小さくでき、JPG/WebPと品質（10〜100）を選べます。']);
  if(p.slug==='video-to-frames')base.unshift(['対応形式は？','ブラウザで再生できるMP4・WebM・MOVに対応しています。MKVなどは先にMP4へ変換してください。長尺動画では最大300枚に自動調整されます。']);
  if(p.slug==='pdf-merge')base.unshift(['順番は変えられますか？','はい。追加したPDFは上下ボタンで並び替えでき、その順番で結合されます。']);
  if(p.slug==='qr-code')base.unshift(['入力内容は送信されますか？','いいえ。QRコードの生成もブラウザの中で行われ、入力したURLやテキストがサーバーに送られることはありません。日本語にも対応しています。']);
  if(p.slug==='background-removal')base.unshift(['AI切り抜きと単色透過、どちらを選べばいいですか？','人物・商品などの写真は「AI切り抜き（写真向け）」が得意です。QRコード・ロゴ・イラストのように背景が単色の画像は「単色透過（QR・ロゴ・イラスト向け）」がおすすめです。四隅の色を背景として検出し、近似色を透明化します。AI切り抜きではQRの黒い部分まで半透明になることがあります。']);
  if(p.slug==='video-trimmer'||p.slug==='audio-trimmer')base.unshift(['秒の指定方法は？','開始秒と終了秒を数字で入力してください（小数も可）。例: 5秒から12.5秒までなら開始5・終了12.5です。']);
  if(p.slug==='pdf-extract')base.unshift(['ページの指定方法は？','「1-3,5」のように、範囲とカンマ区切りで指定できます。存在しないページ番号は自動で除かれます。']);
  if(p.slug==='image-blur')base.unshift(['ぼかしの強さは変えられますか？','画像サイズに応じて自動で強いぼかしがかかります。顔や文字が判読できない程度の強さです。']);
  if(p.slug==='video-rotate')base.unshift(['右回りと左回り、どちらを選べばいいですか？','画面が左に倒れている場合は右回り、右に倒れている場合は左回りを選んでください。迷ったら一度変換して確認するのが確実です。']);
  if(p.slug==='audio-merge')base.unshift(['形式が違う音声同士でも結合できますか？','はい。MP3・WAV・M4A・FLACなどが混ざっていても、内部で形式を揃えてからつなぎます。順番は上下ボタンで変えられます。']);
  if(p.slug==='image-resize')base.unshift(['縦横比は崩れませんか？','崩れません。指定した幅に合わせて高さが自動計算されます。元の幅より大きく指定すれば拡大もできます。']);
  if(p.slug==='gif-to-mp4')base.unshift(['なぜGIFをMP4にするのですか？','MP4の方が容量が小さく、SNSや動画プレイヤーでの再生互換性も高いためです。アニメーションはそのまま動画になります。']);
  if(p.slug==='image-crop')base.unshift(['切り抜く位置は選べますか？','中央を基準に切り抜きます。比率は正方形・16:9・4:3のほか、自由比率で好きな縦横比も指定できます。']);
  if(p.slug==='video-speed')base.unshift(['音声も速度が変わりますか？','はい。映像と音声の両方に同じ倍率がかかります。音声のない動画は映像のみ速度変更されます。']);
  if(p.slug==='pdf-compress')base.unshift(['どのくらい小さくなりますか？','PDFの作りによります。メタデータ除去と内部構造の圧縮を行うため、画像が多いPDFでは削減が小さい場合があります。結果画面に削減率が表示されます。']);
  if(p.slug==='images-to-gif')base.unshift(['画像の大きさがバラバラでも大丈夫ですか？','はい。1枚目の画像の大きさに合わせて自動で揃えます。表示間隔は0.1〜10秒で指定できます。']);
  if(p.slug==='pdf-rotate')base.unshift(['一部のページだけ回転できますか？','このツールは全ページ一括回転です。ページを分けて回転したい場合は、PDFページ抽出と組み合わせてください。']);
  if(p.slug==='zip-creator')base.unshift(['どんなファイルでも入れられますか？','はい。形式を問わず複数ファイルをまとめられます。同名ファイルは自動で連番が付きます。']);
  if(p.slug==='audio-to-video')base.unshift(['動画の長さはどうなりますか？','音声の長さに合わせた動画になります。画像は横幅が偶数になるよう自動調整されます。']);
  if(p.slug==='image-text')base.unshift(['文字の位置や色は変えられますか？','上・中央・下の位置、文字色、サイズ（小・中・大）、縁取りの有無を選べます。改行を入れると複数行にもできます。']);
  if(p.slug==='image-filter')base.unshift(['どんなフィルターがありますか？','セピア、白黒、鮮やか、ぼかし（弱）、シャープ風、色反転の6種類です。出力はPNGです。']);
  if(p.slug==='image-watermark')base.unshift(['透かしを全体に敷けますか？','はい。配置で「繰り返し」を選ぶと、斜めに繰り返し配置されます。透明度も調整できます。']);
  if(p.slug==='image-round')base.unshift(['背景は透明になりますか？','はい。切り取られた部分は透明な透過PNGで出力されます。円形は中央を正方形に切り抜いてから円形にします。']);
  if(p.slug==='svg-to-png')base.unshift(['出力サイズは指定できますか？','幅をpxで指定できます。高さは元の縦横比に合わせて自動計算されます。']);
  if(p.slug==='audio-normalize')base.unshift(['ノイズ除去や音量アップとの違いは？','正規化は全体の音量バランス（ラウドネス）を基準値に揃える処理です。単に大きくする音量アップや、環境音を消すノイズ除去とは目的が違います。']);
  if(p.slug==='audio-fade')base.unshift(['フェードの秒数はどう指定しますか？','冒頭のフェードインと末尾のフェードアウトを、それぞれ秒数で指定します。片方だけ0秒にすることもできます。']);
  if(p.slug==='audio-pitch')base.unshift(['再生時間は変わりますか？','変わりません。ピッチだけを高く・低く変更します。']);
  if(p.slug==='video-crop')base.unshift(['切り抜く位置は選べますか？','中央を基準に切り抜きます。比率は1:1・9:16・16:9から選べます。']);
  if(p.slug==='pdf-to-text')base.unshift(['スキャンしたPDFでも抽出できますか？','テキスト情報のないスキャン画像PDFは抽出できません。その場合はOCR文字起こしツールをお試しください。']);
  if(p.slug==='gif-compressor')base.unshift(['どのくらい小さくなりますか？','元のGIFによります。fpsと幅を下げるほど小さくなりますが、動きや画質は少し落ちます。結果画面に削減率が表示されます。']);
  if(p.slug==='image-upscale')base.unshift(['AI超解像ですか？','いいえ。高品質な補間（なめらかな拡大）とシャープ風フィルタによる拡大で、元の画像にない細部が復元されるわけではありません。小さい画像を大きく表示・印刷したいときの簡易拡大としてお使いください。']);
  if(p.slug==='audio-reverse')base.unshift(['動画ファイルでも使えますか？','はい。動画は音声を抽出して逆再生し、MP3で出力します。映像の逆再生には対応していません。']);
  if(p.slug==='video-loop')base.unshift(['何回まで繰り返せますか？','2回・3回から選べます。元の動画の長さの2倍・3倍の動画になります。音声のない動画にも対応しています。']);
  if(p.slug==='pdf-watermark')base.unshift(['日本語の透かし文字は入れられますか？','はい。「機密文書」「社外秘」のような日本語に対応しています。日本語を含む場合は、透かし文字に必要な分だけのフォント（Noto Sans JP）をGoogle Fontsから取得して埋め込みます。このとき透かし文字だけがGoogleに送信されますが、PDFファイル自体が送信されることはありません。英数字のみの場合はフォント取得も行いません。']);
  if(p.slug==='image-mosaic')base.unshift(['モザイクとぼかしの違いは？','モザイクは四角いブロック状に粗くし、ぼかしはなめらかにぼやかします。どちらも粗さを3段階で選べます。顔や個人情報を隠す用途には、粗めの設定がおすすめです。']);
  if(p.slug==='audio-split')base.unshift(['分割したファイルはどう保存されますか？','「ファイル名_001.mp3」のような連番MP3として出力され、個別ダウンロードのほかZIPでまとめて保存もできます。動画ファイルは音声を抽出して分割します。']);
  if(p.slug==='pdf-sign')base.unshift(['署名はどこに入りますか？','PDFの最終ページの下部（左下・中央・右下から選択）に、手書きした署名が画像として貼り付けられます。マウスでも指でも書けます。']);
  if(p.slug==='image-compare')base.unshift(['画像の大きさが違っても比べられますか？','はい。2枚目（変換後）は1枚目（変換前）の表示サイズに合わせて重ねられます。同じ寸法の画像同士だと位置がぴったり合います。']);
  if(p.slug==='exif-remover')base.unshift(['位置情報だけを消せますか？','このツールは位置情報を含むEXIF情報をすべて削除します。撮影日時やカメラ名も一緒に消えるので、投稿・共有用のコピーとしてお使いください。元の写真は変更されません。']);
  if(p.slug==='id-photo')base.unshift(['コンビニで印刷できますか？','はい。「L判印刷シートをダウンロード」で作った画像をコンビニのマルチコピー機でL判写真プリントすると、規定サイズの証明写真が複数枚まとめて印刷できます。切り取り線に沿って切ってお使いください。']);
  if(p.slug==='face-mosaic')base.unshift(['顔が検出できないときは？','横顔・小さい顔・暗い写真・顔が隠れている写真では検出できないことがあります。プレビュー上をドラッグすると、手動でモザイク範囲を追加できます。加工後の画像に検出漏れがないか、必ず確認してください。']);
  if(p.slug==='transcribe')base.unshift(['対応形式と長さの上限は？','MP3・WAV・M4A・OGG・MP4・MOV・WebMなど、ブラウザで再生できる音声・動画に対応しています。1時間を超える音声は処理が重いため、分割してからご利用ください。モデルは初回のみダウンロード（標準base約76MB／軽量tiny約42MB）され、次回からは速く起動します。']);
  if(p.slug==='qr-reader')base.unshift(['バーコードも読み取れますか？','JAN・EAN・UPCなどのバーコードは、BarcodeDetectorに対応したブラウザ（Chrome系）で画像・カメラの両方から読み取れます。QRコードはどのブラウザでも読み取れます。読み取り結果が送信されることはありません。']);
  if(p.slug==='pdf-pages')base.unshift(['ページの順番を変えられますか？','はい。サムネイル下の左右ボタンで並べ替え、回転ボタンで90°ずつ回転、削除ボタンでページを除いてから保存できます。「元に戻す」で読み込み直しもできます。']);
  if(p.slug==='image-join')base.unshift(['大きさの違う画像同士でも連結できますか？','はい。縦連結では幅を、横連結では高さを1枚目の画像に合わせて自動で揃えます。間隔と背景色も指定できます。']);
  if(p.slug==='color-palette')base.unshift(['抽出した色はどう使えますか？','色見本やHEX・RGBをクリックするとコピーできます。CSS変数（--color-1 など）としてまとめてコピーすることもできます。']);
  if(p.slug==='pdf-pagenum')base.unshift(['表紙を除いて2ページ目から1番にできますか？','開始番号を0にすると、1ページ目が0、2ページ目が1になります。書式は「1」「1 / 10」「- 1 -」から選べます。']);
  if(p.slug==='video-volume')base.unshift(['音量を上げすぎるとどうなりますか？','200%を超えるあたりから音が割れやすくなります。まずは150%程度から試すのがおすすめです。音量正規化ツールと違い、全体を一律に倍率で調整します。']);
  if(p.slug==='gif-speed')base.unshift(['GIFの容量は変わりますか？','速度変更に伴って再エンコードするため、容量は少し変わることがあります。軽くしたい場合はGIF圧縮ツールもお試しください。']);
  if(p.slug==='image-border')base.unshift(['Instagram用正方形余白とは？','長方形の写真を切り取らずに、正方形キャンバスの中央へ配置して余白を付けるモードです。投稿時に上下左右が切れるのを防げます。']);
  if(p.slug==='image-adjust')base.unshift(['色温度とは何ですか？','画像全体の色味を暖かく（赤み寄り）・涼しく（青み寄り）調整する項目です。室内照明で黄色くなった写真の補正などに使えます。']);
  if(p.slug==='image-split')base.unshift(['分割した画像の順番は？','ファイル名に r1c1（1行目1列目）のような位置が付きます。左上から右へ、行ごとに並べると元の画像に戻ります。']);
  if(p.slug==='image-collage')base.unshift(['写真の縦横比はどうなりますか？','各写真は正方形に中央クロップされて並びます。列数・間隔・背景色は指定できます。']);
  if(p.slug==='image-vignette')base.unshift(['ぼかし背景の正方形化とは？','長方形の写真を切り取らずに、正方形キャンバスの中央へ配置し、余白を同じ写真のぼかしで埋める加工です。SNS投稿時に上下が切れるのを防げます。']);
  if(p.slug==='thumbnail-maker')base.unshift(['背景画像なしでも作れますか？','はい。背景画像を選ばなければ単色背景＋文字のサムネイルになります。サイズはYouTube用1280×720のほか、正方形・縦型・OGP（1200×630）も選べます。']);
  if(p.slug==='audio-silence')base.unshift(['声の小さい部分まで消えてしまいませんか？','しきい値（dB）で無音と判定する音量を調整できます。小さな声が多い録音では、しきい値を低め（-50dBなど）にしてください。']);
  if(p.slug==='audio-waveform')base.unshift(['動画ファイルでも波形を作れますか？','はい。動画は音声トラックから波形を生成します。サイズ・波形の色・背景色を指定できます。']);
  if(p.slug==='video-subtitle')base.unshift(['日本語字幕は焼き付けられますか？','ブラウザ内エンジンのフォント事情により、日本語字幕は文字化け・豆腐（□）になる場合があります。英数字の字幕は問題なく焼き付けられます。日本語の場合は事前に短い動画で確認するのがおすすめです。']);
  if(p.slug==='video-reverse')base.unshift(['長い動画でも逆再生できますか？','仕組み上、全フレームを保持するため長い・高解像度の動画はメモリを多く使い、失敗することがあります。1分程度までの短い動画がおすすめです。']);
  if(p.slug==='pdf-split')base.unshift(['特定のページだけ取り出したい場合は？','ページ範囲を指定して抽出する「PDFページ抽出」ツールが便利です。このツールは全ページを1ページずつに分けます。']);
  if(p.slug==='pdf-metadata')base.unshift(['メタデータを消すこともできますか？','はい。各項目を空欄にして保存すると、その情報は削除されます。タイトル・作者・件名・キーワードを編集できます。']);
  if(p.slug==='noise-removal')base.unshift(['どんな音に効きますか？','エアコン・ファン・環境音のような定常的なノイズの除去が得意です。動画から音声を抽出して除去することもできます。']);
  // FAQは各ページ3問まで（専用質問がある場合はそれ＋共通2問）
  return base.length>3?[base[0],base[1],base[2]]:base;
}
function related(p){
  const same=PAGES.filter(x=>x.slug!==p.slug&&x.cat===p.cat);
  const specials=PAGES.filter(x=>x.kind==='special'&&x.slug!==p.slug&&!same.includes(x));
  return [...same,...specials].slice(0,8);
}

const CSS=`
:root{--blue:#2563eb;--blue2:#1d4ed8;--ink:#0f172a;--sub:#64748b;--line:#e2e8f0;--bg:#f8fafc;--card:#fff;--ok:#16a34a;--err:#dc2626;--radius:16px}
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:"Hiragino Kaku Gothic ProN","Noto Sans JP",system-ui,sans-serif;color:var(--ink);background:var(--bg);line-height:1.7}
a{color:var(--blue);text-decoration:none}
header{position:sticky;top:0;background:rgba(255,255,255,.92);backdrop-filter:blur(8px);border-bottom:1px solid var(--line);z-index:50}
.nav{max-width:1100px;margin:auto;display:flex;align-items:center;gap:24px;padding:12px 20px}
.logo{display:flex;align-items:center;gap:10px;font-weight:800;font-size:20px;color:var(--ink);white-space:nowrap;flex:none}
.logo svg{width:34px;height:34px}
.nav nav{display:flex;gap:18px;font-size:14px;font-weight:600}
.nav nav a{color:var(--ink)}
.nav .sp{flex:1}
.badge-free{background:#dcfce7;color:#166534;font-size:12px;font-weight:700;padding:4px 12px;border-radius:999px}
.hero{max-width:1100px;margin:auto;padding:44px 20px 8px;text-align:center}
.hero h1{font-size:34px;line-height:1.35}
.hero h1 .hl{color:var(--blue)}
.hero p{color:var(--sub);max-width:680px;margin:14px auto 0}
.trust{display:flex;gap:18px;justify-content:center;flex-wrap:wrap;margin-top:18px;font-size:13.5px;font-weight:700;color:var(--sub)}
.trust span{display:inline-flex;align-items:center;gap:5px}
.trust svg{width:16px;height:16px;color:var(--ok)}
.wrap{max-width:1100px;margin:auto;padding:0 20px}
.toolBox{background:var(--card);border:1px solid var(--line);border-radius:20px;padding:26px;margin-top:26px;box-shadow:0 8px 30px rgba(15,23,42,.05)}
.drop{border:2.5px dashed #93c5fd;border-radius:18px;padding:44px 24px;text-align:center;cursor:pointer;transition:.15s}
.drop.over{border-color:var(--blue);background:#eff6ff}
.drop svg{width:54px;height:54px;color:var(--blue)}
.drop h2{font-size:21px;margin:10px 0 4px}
.drop p{color:var(--sub);font-size:14px}
.btn{display:inline-flex;align-items:center;gap:8px;background:var(--blue);color:#fff;border:0;border-radius:12px;padding:13px 28px;font-size:16px;font-weight:700;cursor:pointer;transition:.15s;font-family:inherit}
.btn:hover:not(:disabled){background:var(--blue2)}
.btn:disabled{opacity:.45;cursor:not-allowed}
.btn svg{width:18px;height:18px;color:#fff;flex:none}
.btn.ghost{background:#fff;color:var(--blue);border:1.5px solid var(--blue)}
.btn.ghost svg{color:var(--blue)}
.drop .btn{margin-top:18px}
.ctl{display:flex;gap:14px;flex-wrap:wrap;align-items:flex-end;margin-top:20px}
.ctl .field{display:flex;flex-direction:column;gap:6px}
.ctl label{font-weight:700;font-size:13.5px;color:var(--sub)}
.ctl input{padding:11px 14px;border:1.5px solid var(--line);border-radius:11px;font-size:15px;font-weight:700;font-family:inherit;background:#fff;width:130px}
.ctl select{padding:11px 14px;border:1.5px solid var(--line);border-radius:11px;font-size:15px;font-weight:700;font-family:inherit;background:#fff}
.status{color:var(--sub);font-size:14px;margin-top:16px;min-height:1.6em}
.bar{height:9px;background:var(--line);border-radius:99px;overflow:hidden;margin-top:6px;display:none}
.bar i{display:block;height:100%;width:0;background:var(--blue);border-radius:99px;transition:width .2s}
.fileList{margin-top:16px;display:flex;flex-direction:column;gap:10px}
.fileRow{display:flex;align-items:center;gap:12px;border:1px solid var(--line);border-radius:13px;padding:12px 16px;flex-wrap:wrap}
.fileRow .name{font-weight:700;word-break:break-all}
.fileRow .sub{color:var(--sub);font-size:13px}
.fileRow .sp{flex:1}
.iconbtn{background:none;border:0;cursor:pointer;color:var(--sub);padding:6px;border-radius:8px}
.iconbtn:hover{background:var(--bg);color:var(--blue)}
.iconbtn svg{width:18px;height:18px;display:block}
.results{margin-top:18px;display:flex;flex-direction:column;gap:10px}
.checker{background:repeating-conic-gradient(#e2e8f0 0% 25%,#fff 0% 50%) 0 0/16px 16px}
.resultThumb{width:72px;height:72px;object-fit:contain;border:1px solid var(--line);border-radius:10px;flex:none}
.ctl input[type=range]{width:150px;padding:0;border:0}
.ctl .checkField{display:flex;align-items:center;gap:8px;font-weight:700;font-size:13.5px;color:var(--sub);padding-bottom:11px}
.ctl .checkField input{width:auto}
.qrPreview canvas.checker{background:repeating-conic-gradient(#e2e8f0 0% 25%,#fff 0% 50%) 0 0/16px 16px}
.cmpDrops{display:grid;grid-template-columns:1fr 1fr;gap:14px}
@media(max-width:640px){.cmpDrops{grid-template-columns:1fr}}
.cmpStage{position:relative;margin-top:20px;border:1px solid var(--line);border-radius:14px;overflow:hidden;background:repeating-conic-gradient(#e2e8f0 0% 25%,#fff 0% 50%) 0 0/16px 16px;touch-action:none;user-select:none}
.cmpStage img{display:block;width:100%;height:auto;pointer-events:none}
.cmpStage .cmpAfter{position:absolute;inset:0;width:100%;height:100%;object-fit:fill}
.cmpLine{position:absolute;top:0;bottom:0;width:3px;background:var(--blue);transform:translateX(-50%);pointer-events:none}
.cmpHandle{position:absolute;top:50%;width:38px;height:38px;border-radius:50%;background:var(--blue);color:#fff;display:grid;place-items:center;transform:translate(-50%,-50%);pointer-events:none;box-shadow:0 4px 14px rgba(15,23,42,.3)}
.cmpHandle svg{width:20px;height:20px}
.cmpTag{position:absolute;top:10px;background:rgba(15,23,42,.72);color:#fff;font-size:12px;font-weight:800;padding:3px 10px;border-radius:999px;pointer-events:none}
html[data-theme="dark"] .cmpStage{background:repeating-conic-gradient(#1e293b 0% 25%,#111c30 0% 50%) 0 0/16px 16px}
html[data-theme="dark"] .checker,html[data-theme="dark"] .qrPreview canvas.checker{background:repeating-conic-gradient(#1e293b 0% 25%,#111c30 0% 50%) 0 0/16px 16px}

.exifInfo{margin-top:18px;display:flex;flex-direction:column;gap:10px}
.exifCard{border:1px solid var(--line);border-radius:13px;padding:14px 16px;background:var(--card)}
.exifCard h3{font-size:14.5px;word-break:break-all}
.exifCard table{width:100%;border-collapse:collapse;font-size:13.5px;margin-top:8px}
.exifCard th{text-align:left;color:var(--sub);font-weight:700;padding:4px 10px 4px 0;white-space:nowrap;vertical-align:top;width:130px}
.exifCard td{padding:4px 0;word-break:break-all}
.gpsYes{color:var(--err);font-weight:800}
.gpsNo{color:var(--ok);font-weight:800}
.idStageWrap{display:flex;gap:22px;flex-wrap:wrap;margin-top:20px;align-items:flex-start}
.idStage{position:relative;width:min(360px,100%);margin:auto;background:#e2e8f0;border:1px solid var(--line);border-radius:12px;overflow:hidden;touch-action:none;cursor:grab;flex:none}
.idStage:active{cursor:grabbing}
.idStage canvas{display:block;width:100%;height:auto}
.idGuide{position:absolute;inset:0;pointer-events:none}
.idGuide svg{width:100%;height:100%;display:block}
.idCtl{flex:1;min-width:240px;display:flex;flex-direction:column;gap:14px}
.idCtl .field{display:flex;flex-direction:column;gap:6px}
.idCtl input[type=range]{width:100%}
section{padding:48px 0 4px}
section h2{font-size:25px;text-align:center}
section .lead{text-align:center;color:var(--sub);margin:8px auto 26px;max-width:640px}
.steps{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:16px}
.step{background:var(--card);border:1px solid var(--line);border-radius:var(--radius);padding:26px;text-align:center}
.step .n{width:44px;height:44px;margin:0 auto 12px;border-radius:50%;background:var(--blue);color:#fff;font-weight:800;font-size:19px;display:grid;place-items:center}
.step p{color:var(--sub);font-size:14px}
.relGrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:12px}
.rel{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:15px 17px;font-weight:700;color:var(--ink);display:flex;align-items:center;gap:9px;transition:.15s}
.rel:hover{border-color:var(--blue);box-shadow:0 6px 20px rgba(37,99,235,.12);transform:translateY(-2px)}
.rel svg{width:16px;height:16px;color:var(--sub);flex:none}
details{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:16px 20px;margin-bottom:10px}
summary{font-weight:700;cursor:pointer}
details p{color:var(--sub);font-size:14px;margin-top:8px}
footer{margin-top:64px;background:#0f172a;color:#cbd5e1;padding:48px 20px 28px;font-size:13.5px}
.footGrid{max-width:1100px;margin:auto;display:grid;grid-template-columns:2fr 1fr 1fr 1fr;gap:36px;text-align:left}
@media(max-width:800px){.footGrid{grid-template-columns:1fr 1fr}}
.footBrand .logo{color:#fff;margin-bottom:12px}
.footBrand p{line-height:1.8;margin-bottom:10px}
.footBrand a{color:#93c5fd}
.footCol h4{color:#fff;font-size:14px;margin-bottom:14px}
.footCol a{display:block;color:#cbd5e1;margin-bottom:9px}
.footCol a:hover{color:#fff;text-decoration:underline}
.footBottom{max-width:1100px;margin:36px auto 0;padding-top:20px;border-top:1px solid #1e293b;display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px;color:#94a3b8}
#cookieBar{position:fixed;left:16px;right:16px;bottom:16px;max-width:720px;margin:0 auto;background:#0f172a;color:#e2e8f0;border-radius:14px;padding:14px 18px;display:none;align-items:center;gap:14px;box-shadow:0 12px 32px rgba(15,23,42,.35);z-index:50;font-size:13.5px;line-height:1.6}
#cookieBar.show{display:flex}#cookieBar a{color:#93c5fd}
#cookieBar button{flex:none;background:#2563eb;color:#fff;border:0;border-radius:9px;padding:8px 16px;font-weight:700;cursor:pointer}
.toast{position:fixed;bottom:24px;left:50%;transform:translate(-50%,80px);background:var(--ink);color:#fff;padding:12px 22px;border-radius:12px;font-weight:600;transition:.25s;z-index:99;max-width:90vw}
.toast.show{transform:translate(-50%,0)}
.qrBox{display:flex;gap:28px;flex-wrap:wrap;align-items:flex-start}
.qrForm{flex:1;min-width:260px}
.qrForm label{font-weight:700;font-size:14px;display:block;margin-bottom:8px}
.qrForm textarea{width:100%;padding:12px 14px;border:1.5px solid var(--line);border-radius:12px;font-size:15px;font-family:inherit;resize:vertical;min-height:84px}
.qrPreview{width:232px;text-align:center}
.qrPreview canvas{width:232px;height:232px;max-width:100%;border:1px solid var(--line);border-radius:14px;background:#fff}
.qrTabs{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:20px}
.qrTabs button{border:1px solid var(--line);background:#fff;border-radius:999px;padding:8px 16px;font-weight:700;cursor:pointer;color:var(--sub);font-family:inherit;font-size:14px}
.qrTabs button.on{background:var(--blue);border-color:var(--blue);color:#fff}
.qrPane label{margin-top:12px}
.qrPane label:first-child{margin-top:0}
.qrPane input,.qrPane select{width:100%;padding:11px 14px;border:1.5px solid var(--line);border-radius:11px;font-size:15px;font-family:inherit;background:#fff}
.qrCustom{display:flex;gap:14px;flex-wrap:wrap;margin-top:18px}
.qrCustom .field{display:flex;flex-direction:column;gap:6px}
.qrCustom label{font-weight:700;font-size:13px;color:var(--sub)}
.qrCustom input[type=color]{width:52px;height:40px;border:1.5px solid var(--line);border-radius:10px;background:#fff;padding:3px;cursor:pointer}
.qrCustom select,.qrCustom input[type=file]{padding:9px 11px;border:1.5px solid var(--line);border-radius:11px;font-size:14px;font-weight:700;font-family:inherit;background:#fff}
.framesGrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:12px;margin-top:18px}
.frameItem{border:1px solid var(--line);border-radius:12px;overflow:hidden;background:#fff}
.frameItem img{width:100%;display:block;aspect-ratio:16/9;object-fit:cover;background:#0f172a}
.frameItem .fi{display:flex;align-items:center;justify-content:space-between;padding:7px 10px;font-size:12.5px;font-weight:700;color:var(--sub)}
.frameItem button{background:none;border:0;cursor:pointer;color:var(--blue);padding:4px;border-radius:7px}
.frameItem button svg{width:17px;height:17px;display:block}
.ghLink{display:inline-flex;align-items:center;gap:6px;color:var(--ink);font-size:14px;font-weight:700;padding:6px 10px;border:1px solid var(--line);border-radius:999px;background:#fff}
.ghLink:hover{border-color:var(--blue);color:var(--blue)}
.ghLink svg{width:18px;height:18px}
.footCol a .ghIco{width:15px;height:15px;vertical-align:-2px;margin-right:6px}

/* ===== すべてのツール メガメニュー ===== */
.allTools{position:relative;flex:none}
.allTools>button{display:inline-flex;align-items:center;gap:5px;background:none;border:0;cursor:pointer;font-family:inherit;font-size:14px;font-weight:700;color:var(--ink);padding:8px 4px}
.allTools>button svg{width:15px;height:15px;color:var(--sub);transition:.2s}
.allTools:hover>button,.allTools.open>button{color:var(--blue)}
.allTools:hover>button svg,.allTools.open>button svg{transform:rotate(180deg);color:var(--blue)}
.allTools::after{content:'';position:absolute;left:-10px;right:-10px;top:100%;height:16px}
.mega{position:absolute;top:calc(100% + 12px);left:50%;transform:translate(-27%,8px);width:min(940px,94vw);background:#fff;border:1px solid var(--line);border-radius:18px;box-shadow:0 24px 60px rgba(15,23,42,.16);padding:24px 26px;display:grid;grid-template-columns:repeat(5,1fr);gap:8px 22px;opacity:0;visibility:hidden;pointer-events:none;transition:.18s;z-index:60;text-align:left;max-height:calc(100vh - 96px);overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin}
.allTools:hover .mega,.allTools:focus-within .mega{opacity:1;visibility:visible;pointer-events:auto;transform:translate(-27%,0)}
.allTools.suppressed .mega{opacity:0!important;visibility:hidden!important;pointer-events:none!important}
.allTools.open .mega{opacity:1;visibility:visible;pointer-events:auto;transform:translate(-27%,0)}
.mega h4{font-size:12px;font-weight:800;color:var(--sub);letter-spacing:.08em;margin:2px 0 8px;padding:0 8px}
.mega a{display:block;padding:6px 8px;border-radius:8px;color:var(--ink);font-size:13.5px;font-weight:600;line-height:1.45}
.mega a:hover{background:#eff6ff;color:var(--blue2)}
.mega a small{display:block;color:var(--sub);font-size:11.5px;font-weight:500}
@media(max-width:760px){.mega{position:fixed;left:10px;right:10px;top:62px;width:auto;transform:translateY(8px);grid-template-columns:1fr 1fr;max-height:78vh;overflow:auto;padding:18px}
.allTools.open .mega{transform:translateY(0)}
.badge-free{display:none}#langToggle{padding:4px 9px!important;font-size:12px!important}.pair .fmt{white-space:normal}.nav{gap:14px}}
@media(max-width:640px){.logo{font-size:14.5px;gap:5px}.logo svg{width:24px;height:24px}.nav{gap:7px;padding:10px 10px}.allTools>button{font-size:13px;padding:6px 8px;white-space:nowrap}.badge-free{display:none}.nav nav{display:none}.ghLink span{display:none}.hero h1{font-size:27px}.qrPreview{margin:0 auto}}


.pageGrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:14px;margin-top:18px}
.pageCard{border:1px solid var(--line);border-radius:12px;padding:10px;background:var(--card);text-align:center}
.pageCard img{max-width:100%;height:150px;object-fit:contain;border:1px solid var(--line);border-radius:8px;background:#fff;transition:transform .2s}
.pageLabel{font-size:12.5px;font-weight:700;color:var(--sub);margin:8px 0 6px}
.pageBtns{display:flex;justify-content:center;gap:4px}
.pageBtns button{background:none;border:1px solid var(--line);cursor:pointer;color:var(--sub);padding:6px;border-radius:8px}
.pageBtns button:hover:not(:disabled){color:var(--blue);border-color:var(--blue)}
.pageBtns button:disabled{opacity:.35;cursor:not-allowed}
.pageBtns svg{width:16px;height:16px;display:block}
.swatchGrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:12px;margin-top:18px}
.swatch{border:1px solid var(--line);border-radius:12px;overflow:hidden;background:var(--card)}
.swatchChip{display:block;width:100%;height:64px;border:0;cursor:pointer;padding:0}
.swatchInfo{display:flex;flex-direction:column;align-items:flex-start;gap:2px;padding:8px 10px}
.swatchInfo button{background:none;border:0;cursor:pointer;color:var(--ink);font-weight:700;font-size:13.5px;font-family:inherit;padding:0;text-align:left}
.swatchInfo button:hover{color:var(--blue)}
.swatchInfo span{color:var(--sub);font-size:12px;font-weight:600}

/* ===== ダークモード ===== */
html[data-theme="dark"]{--blue:#3b82f6;--blue2:#93c5fd;--ink:#e2e8f0;--sub:#94a3b8;--line:#22314d;--bg:#0b1220;--card:#111c30;--ok:#4ade80;--err:#f87171;color-scheme:dark}
html[data-theme="dark"] header{background:rgba(11,18,32,.92)}
html[data-theme="dark"] .badge-free{background:#14532d;color:#bbf7d0}
html[data-theme="dark"] .btn.ghost,html[data-theme="dark"] .mega,html[data-theme="dark"] .ghLink,html[data-theme="dark"] .moreBtn,html[data-theme="dark"] .jobsBar .applyBtn,html[data-theme="dark"] .selTabs button,html[data-theme="dark"] .catTabs button,html[data-theme="dark"] .devTabs button,html[data-theme="dark"] .qrTabs button{background:var(--card)}
html[data-theme="dark"] .drop{border-color:#1d4ed8}
html[data-theme="dark"] .drop.over,html[data-theme="dark"] .framesDrop.over{background:#13233f}
html[data-theme="dark"] .mega a:hover,html[data-theme="dark"] .jobsBar .applyBtn:hover,html[data-theme="dark"] .moreBtn:hover{background:#16263f}
html[data-theme="dark"] input,html[data-theme="dark"] select,html[data-theme="dark"] textarea{background:var(--card);color:var(--ink)}
html[data-theme="dark"] .job select,html[data-theme="dark"] .job .params input{background:#0f1c33;border-color:#1e3a5f}
html[data-theme="dark"] .pair .fmt,html[data-theme="dark"] .job .fmtBadge{background:#16263f;color:#93c5fd}
html[data-theme="dark"] .pair .usecount{background:#451a03;color:#fcd34d}
html[data-theme="dark"] .hero{background:linear-gradient(160deg,#0f1e38,#0b1220 70%)}
html[data-theme="dark"] .trust span{background:var(--card)}
html[data-theme="dark"] .actions{background:rgba(17,28,48,.95)}
html[data-theme="dark"] .frameItem,html[data-theme="dark"] .mdPreview,html[data-theme="dark"] .regexOut{background:var(--card)}
html[data-theme="dark"] .mdPreview code{background:#1e293b}
html[data-theme="dark"] .regexHit{background:#854d0e;color:#fef9c3}
html[data-theme="dark"] .imgB64Preview{background:repeating-conic-gradient(#1e293b 0% 25%,#111c30 0% 50%) 0 0/20px 20px}
html[data-theme="dark"] .toast{background:#e2e8f0;color:#0f172a}
html[data-theme="dark"] footer{background:#020617}
`;

const ICONS={
  upload:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M17 8l-5-5-5 5M12 3v12"/></svg>',
  file:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/></svg>',
  check:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M20 6L9 17l-5-5"/></svg>',
  arrow:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
  dl:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M7 10l5 5 5-5M12 15V3"/></svg>',
  conv:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 2l4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14M7 22l-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/></svg>',
};

const COMMON_JS=`
const escHtml=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const $=s=>document.querySelector(s);
const toast=m=>{const t=$('#toast');t.textContent=m;t.classList.add('show');setTimeout(()=>t.classList.remove('show'),2800)};
const fmtSize=n=>n<1024?n+' B':n<1048576?(n/1024).toFixed(1)+' KB':n<1073741824?(n/1048576).toFixed(1)+' MB':(n/1073741824).toFixed(2)+' GB';
function download(blob,name){const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),4000)}
function setProgress(p){const b=$('#bar');if(b){b.style.display='block';$('#barFill').style.width=Math.round(Math.min(1,p)*100)+'%'}}
function hideProgress(){const b=$('#bar');if(b){b.style.display='none';$('#barFill').style.width='0'}}
function setStatus(m){const s=$('#status');if(s)s.textContent=m}
async function copyText(t,msg){try{await navigator.clipboard.writeText(t);toast(msg||'コピーしました')}catch(e){toast('コピーに失敗しました')}}
function wireDrop(dropEl,inputEl,onFiles){
  dropEl.onclick=e=>{if(e.target.tagName!=='INPUT')inputEl.click()};
  inputEl.onchange=()=>{onFiles([...inputEl.files]);inputEl.value=''};
  ['dragover','dragenter'].forEach(ev=>dropEl.addEventListener(ev,e=>{e.preventDefault();dropEl.classList.add('over')}));
  ['dragleave','drop'].forEach(ev=>dropEl.addEventListener(ev,e=>{e.preventDefault();dropEl.classList.remove('over')}));
  dropEl.addEventListener('drop',e=>onFiles([...e.dataTransfer.files]));
  document.addEventListener('paste',e=>{
    const fs=[...((e.clipboardData&&e.clipboardData.files)||[])];
    if(fs.length){e.preventDefault();onFiles(fs)}
  });
}
`;

function pairBody(p){
  return `
  <div class="toolBox">
    <div class="drop" id="drop">${ICONS.upload}
      <h2 id="dropTitle">${esc(fromLabel(p))} ファイルをここにドロップ</h2>
      <p>複数ファイルもまとめてOK。Ctrl+Vで貼り付けもできます。ファイルはアップロードされません</p>
      <button class="btn" type="button">${ICONS.file}ファイルを選択</button>
      <input type="file" id="fileInput" accept="${p.from.map(e=>'.'+e).join(',')}" multiple hidden>
    </div>
    <div class="fileList" id="fileList"></div>
    <div class="ctl">
      ${p.target==='bgremove'?`<div class="field"><label for="bgMode">透過モード</label>
        <select id="bgMode">
          <option value="ai" selected>AI切り抜き（写真向け）</option>
          <option value="solid">単色透過（QR・ロゴ・イラスト向け）</option>
        </select>
      </div>
      <div class="field" id="bgModelField"><label for="bgModel">AIモデル</label>
        <select id="bgModel">
          <option value="small" selected>標準（small・速い）</option>
          <option value="medium">高精度（medium・初回約84MB）</option>
          <option value="ormbg">ormbg（初回約44MB）</option>
        </select>
      </div>
      <label class="checkField" id="bgSharpField"><input type="checkbox" id="bgSharp" checked>くっきりモード（半透明部分を締める）</label>
      <div class="field" id="bgTolField" style="display:none"><label for="bgTolerance">許容誤差 <span id="bgTolVal">32</span></label>
        <input type="range" id="bgTolerance" min="0" max="120" step="1" value="32">
      </div>`:''}
      ${['mp3','m4a','ogg','denoise'].includes(p.target)?`<div class="field"><label for="bitrate">ビットレート</label>
        <select id="bitrate">
          <option value="128">128kbps（軽量）</option>
          <option value="192" selected>192kbps（標準）</option>
          <option value="320">320kbps（高音質）</option>
        </select>
      </div>`:''}
      <button class="btn" id="go" type="button" disabled>${ICONS.conv}変換する</button>
      <button class="btn ghost" id="zipAll" type="button" disabled>${ICONS.dl}ZIPでまとめてダウンロード</button>
    </div>
    <p class="status" id="status">ファイルを選んで「変換する」を押してください。</p>
    ${p.target==='bgremove'?'<p class="status">QRコード・ロゴ・イラストは「単色透過」がおすすめです。くっきりモードは半透明に残った部分を締めますが、細い部分が欠ける場合があります。結果は市松模様の背景でプレビュー表示されます。</p>':''}
    <div class="bar" id="bar"><i id="barFill"></i></div>
    <div class="results" id="results"></div>
  </div>`;
}
function pairScript(p){
  const needZip=p.cat==='pdf'||true;
  return `
<script src="https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js"><\/script>
${p.cat==='image'?'<script src="https://cdn.jsdelivr.net/npm/heic2any@0.0.4/dist/heic2any.min.js"><\/script>\n<script src="https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js"><\/script>':''}
<script type="module">
import {convertFile} from '../assets/engine.js';
${COMMON_JS}
const FROM=${JSON.stringify(p.from)},TARGET=${JSON.stringify(p.target)};
let files=[],results=[];
if(document.querySelector('#bgMode')){
  const syncBgMode=()=>{
    const solid=document.querySelector('#bgMode').value==='solid';
    document.querySelector('#bgTolField').style.display=solid?'':'none';
    document.querySelector('#bgModelField').style.display=solid?'none':'';
    document.querySelector('#bgSharpField').style.display=solid?'none':'';
  };
  document.querySelector('#bgMode').onchange=syncBgMode;syncBgMode();
  document.querySelector('#bgTolerance').oninput=e=>{document.querySelector('#bgTolVal').textContent=e.target.value};
}
wireDrop($('#drop'),$('#fileInput'),fs=>{
  for(const f of fs){
    const ext=(f.name.split('.').pop()||'').toLowerCase();
    if(!FROM.includes(ext)){toast('対応していない形式です: '+f.name);continue}
    files.push(f);
  }
  renderFiles();
});
function renderFiles(){
  $('#fileList').innerHTML=files.map((f,i)=>'<div class="fileRow"><span class="name">'+escHtml(f.name)+'</span><span class="sub">'+fmtSize(f.size)+'</span><span class="sp"></span><button class="iconbtn" data-del="'+i+'" title="削除"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6L6 18M6 6l12 12"/></svg></button></div>').join('');
  document.querySelectorAll('[data-del]').forEach(b=>b.onclick=()=>{files.splice(+b.dataset.del,1);renderFiles()});
  $('#go').disabled=!files.length;
  if(files.length)setStatus(files.length+' 件のファイルを選択中。「変換する」を押してください。');
}
$('#go').onclick=async()=>{if(window.cpAskNotify)cpAskNotify();
  const btn=$('#go');btn.disabled=true;results=[];$('#results').innerHTML='';$('#zipAll').disabled=true;
  let ok=0;
  for(let i=0;i<files.length;i++){
    setStatus('変換中… '+(i+1)+' / '+files.length+' 件目');
    try{
      const out=await convertFile(files[i],TARGET,{
        onProgress:p=>setProgress((i+p)/files.length),
        onStatus:m=>setStatus(m),
        bitrate:document.querySelector('#bitrate')?document.querySelector('#bitrate').value:undefined,
        bgMode:document.querySelector('#bgMode')?document.querySelector('#bgMode').value:undefined,
        bgTolerance:document.querySelector('#bgTolerance')?document.querySelector('#bgTolerance').value:undefined,
        bgSharp:document.querySelector('#bgSharp')?document.querySelector('#bgSharp').checked:undefined,
        bgModel:document.querySelector('#bgModel')?document.querySelector('#bgModel').value:undefined,
      });
      for(const r of out){
        results.push(r);
        const row=document.createElement('div');row.className='fileRow';
        row.innerHTML=(TARGET==='bgremove'?'<img class="resultThumb checker" alt="透過結果プレビュー" src="'+URL.createObjectURL(r.blob)+'">':'')+'<span class="name">'+escHtml(r.name)+'</span><span class="sub">'+fmtSize(r.blob.size)+'</span><span class="sp"></span>';
        const b=document.createElement('button');b.className='btn';b.style.padding='9px 18px';b.style.fontSize='14px';
        b.innerHTML='${ICONS.dl}ダウンロード';b.onclick=()=>download(r.blob,r.name);
        row.appendChild(b);$('#results').appendChild(row);
      }
      ok++;
      if(window.cpNotifyDone)cpNotifyDone();if(window.gtag)gtag('event','conversion',{conversion_pair:(files[i].name.split('.').pop()||'').toLowerCase()+'>'+TARGET});
    }catch(e){
      setStatus('エラー: '+(e.message||'変換に失敗しました'));
      toast(e.message||'変換に失敗しました');
    }
  }
  hideProgress();
  setStatus(ok+' / '+files.length+' 件の変換が完了しました。');
  $('#zipAll').disabled=!results.length;
  btn.disabled=false;
};
$('#zipAll').onclick=async()=>{
  const zip=new JSZip();
  for(const r of results)zip.file(r.name,r.blob);
  download(await zip.generateAsync({type:'blob'}),'converted.zip');
};
<\/script>`;
}


/* ===== 新規ツール共通（複数画像 / 単一ファイル） ===== */
function multiImgBody(dropTitle,accept,ctl,goLabel,status){
  return `
  <div class="toolBox">
    <div class="drop" id="drop">${ICONS.upload}
      <h2 id="dropTitle">${dropTitle}</h2>
      <p>複数まとめてOK。Ctrl+Vで貼り付けもできます。ファイルはアップロードされません</p>
      <button class="btn" type="button">${ICONS.file}ファイルを選択</button>
      <input type="file" id="fileInput" accept="${accept}" multiple hidden>
    </div>
    <div class="fileList" id="fileList"></div>
    <div class="ctl">
      ${ctl}
      <button class="btn" id="go" type="button" disabled>${ICONS.conv}${goLabel}</button>
      <button class="btn ghost" id="zipAll" type="button" disabled>${ICONS.dl}ZIPでまとめてダウンロード</button>
    </div>
    <p class="status" id="status">${status}</p>
    <div class="bar" id="bar"><i id="barFill"></i></div>
    <div class="results" id="results"></div>
  </div>`;
}
function singleBody(dropTitle,accept,ctl,goLabel,status,extra=''){
  return `
  <div class="toolBox">
    <div class="drop" id="drop">${ICONS.upload}
      <h2 id="dropTitle">${dropTitle}</h2>
      <p>Ctrl+Vで貼り付けもできます。ファイルはアップロードされません</p>
      <button class="btn" type="button">${ICONS.file}ファイルを選択</button>
      <input type="file" id="fileInput" accept="${accept}" hidden>
    </div>
    <div class="ctl">
      ${ctl}
      <button class="btn" id="go" type="button" disabled>${ICONS.conv}${goLabel}</button>
    </div>
    <p class="status" id="status">${status}</p>
    <div class="bar" id="bar"><i id="barFill"></i></div>
    <div class="results" id="results"></div>
    ${extra}
  </div>`;
}
const BITRATE_CTL=`<div class="field"><label for="bitrate">ビットレート</label>
        <select id="bitrate">
          <option value="128">128kbps（軽量）</option>
          <option value="192" selected>192kbps（標準）</option>
          <option value="320">320kbps（高音質）</option>
        </select>
      </div>`;
const IMG_ACCEPT='image/*,.png,.jpg,.jpeg,.webp,.heic,.heif,.bmp,.gif,.svg,.avif';
const AUDVID_ACCEPT='audio/*,video/*,.mp3,.wav,.ogg,.m4a,.flac,.aac,.opus,.mp4,.mov,.webm,.mkv,.avi,.m4v';

function multiImgScript(target,optsExpr,gaPair,zipName,exts){
  return `
<script src="https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js"><\/script>
<script src="https://cdn.jsdelivr.net/npm/heic2any@0.0.4/dist/heic2any.min.js"><\/script>
<script type="module">
import {convertFile} from '../assets/engine.js';
${COMMON_JS}
const EXTS=${JSON.stringify(exts)};
let files=[],results=[];
wireDrop($('#drop'),$('#fileInput'),fs=>{
  for(const f of fs){
    const ext=(f.name.split('.').pop()||'').toLowerCase();
    if(!EXTS.includes(ext)&&!f.type.startsWith('image/')){toast('対応していない形式です: '+f.name);continue}
    files.push(f);
  }
  renderFiles();
});
function renderFiles(){
  $('#fileList').innerHTML=files.map((f,i)=>'<div class="fileRow"><span class="name">'+escHtml(f.name)+'</span><span class="sub">'+fmtSize(f.size)+'</span><span class="sp"></span><button class="iconbtn" data-del="'+i+'" title="削除"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6L6 18M6 6l12 12"/></svg></button></div>').join('');
  document.querySelectorAll('[data-del]').forEach(b=>b.onclick=()=>{files.splice(+b.dataset.del,1);renderFiles()});
  $('#go').disabled=!files.length;
  if(files.length)setStatus(files.length+' 件のファイルを選択中。設定を確認して実行してください。');
}
$('#go').onclick=async()=>{if(window.cpAskNotify)cpAskNotify();
  const opts=${optsExpr};
  if(opts===null)return;
  const btn=$('#go');btn.disabled=true;results=[];$('#results').innerHTML='';$('#zipAll').disabled=true;
  let ok=0;
  for(let i=0;i<files.length;i++){
    setStatus('処理中… '+(i+1)+' / '+files.length+' 件目');
    try{
      const out=await convertFile(files[i],'${target}',{...opts,onProgress:p=>setProgress((i+p)/files.length),onStatus:setStatus});
      for(const r of out){
        results.push(r);
        const row=document.createElement('div');row.className='fileRow';
        row.innerHTML='<span class="name">'+escHtml(r.name)+'</span><span class="sub">'+fmtSize(r.blob.size)+'</span><span class="sp"></span>';
        const b=document.createElement('button');b.className='btn';b.style.padding='9px 18px';b.style.fontSize='14px';
        b.innerHTML='${ICONS.dl}ダウンロード';b.onclick=()=>download(r.blob,r.name);
        row.appendChild(b);$('#results').appendChild(row);
      }
      ok++;
      if(window.cpNotifyDone)cpNotifyDone();if(window.gtag)gtag('event','conversion',{conversion_pair:'${gaPair}'});
    }catch(e){
      setStatus('エラー: '+(e.message||'処理に失敗しました'));toast(e.message||'処理に失敗しました');
    }
  }
  hideProgress();
  setStatus(ok+' / '+files.length+' 件の処理が完了しました。');
  $('#zipAll').disabled=!results.length;
  btn.disabled=false;
};
$('#zipAll').onclick=async()=>{
  const zip=new JSZip();
  for(const r of results)zip.file(r.name,r.blob);
  download(await zip.generateAsync({type:'blob'}),'${zipName}');
};
<\/script>`;
}
function singleScript(target,optsExpr,gaPair,exts,checkMsg,afterExpr=''){
  return `
<script type="module">
import {convertFile} from '../assets/engine.js';
${COMMON_JS}
const EXTS=${JSON.stringify(exts)};
let file=null;
wireDrop($('#drop'),$('#fileInput'),fs=>{
  if(!fs[0])return;
  const ext=(fs[0].name.split('.').pop()||'').toLowerCase();
  if(EXTS.length&&!EXTS.includes(ext)){toast('${checkMsg}: '+fs[0].name);return}
  file=fs[0];
  $('#dropTitle').textContent=file.name+'（'+fmtSize(file.size)+'）';
  $('#go').disabled=false;
  setStatus('設定を確認して実行してください。');
});
$('#go').onclick=async()=>{if(window.cpAskNotify)cpAskNotify();
  if(!file)return;
  const opts=${optsExpr};
  if(opts===null)return;
  const btn=$('#go');btn.disabled=true;$('#results').innerHTML='';
  try{
    setStatus('処理中…');
    const out=await convertFile(file,'${target}',{...opts,onProgress:setProgress,onStatus:setStatus});
    hideProgress();
    const r=out[0];
    ${afterExpr}
    const row=document.createElement('div');row.className='fileRow';
    row.innerHTML='<span class="name">'+escHtml(r.name)+'</span><span class="sub">'+fmtSize(r.blob.size)+'</span><span class="sp"></span>';
    const b=document.createElement('button');b.className='btn';b.style.padding='9px 18px';b.style.fontSize='14px';
    b.innerHTML='${ICONS.dl}ダウンロード';b.onclick=()=>download(r.blob,r.name);
    row.appendChild(b);$('#results').appendChild(row);
    if(window.cpNotifyDone)cpNotifyDone();if(window.gtag)gtag('event','conversion',{conversion_pair:'${gaPair}'});
  }catch(e){
    hideProgress();setStatus('エラー: '+(e.message||'処理に失敗しました'));toast(e.message||'処理に失敗しました');
  }
  btn.disabled=false;
};
<\/script>`;
}

function specialBody(p){
  const nb=specialBodyNew(p);if(nb)return nb;
  if(p.tool==='compressor')return `
  <div class="toolBox">
    <div class="drop" id="drop">${ICONS.upload}
      <h2 id="dropTitle">動画ファイルをここにドロップ</h2>
      <p>MP4 / MOV / WebM / MKV などに対応。Ctrl+Vで貼り付けもできます。動画はアップロードされません</p>
      <button class="btn" type="button">${ICONS.file}ファイルを選択</button>
      <input type="file" id="fileInput" accept="video/*,.mp4,.mov,.webm,.mkv,.avi,.m4v" hidden>
    </div>
    <div class="ctl">
      <div class="field"><label for="res">圧縮後の解像度</label>
        <select id="res">
          <option value="v1080">1080p（フルHD）</option>
          <option value="v720" selected>720p（HD・おすすめ）</option>
          <option value="v480">480p（軽量）</option>
        </select>
      </div>
      <div class="field"><label for="crf">画質（品質）</label>
        <select id="crf">
          <option value="18">高画質（CRF18・可逆に近い）</option>
          <option value="28" selected>標準（CRF28・おすすめ）</option>
          <option value="35">軽量（CRF35・小さく）</option>
        </select>
      </div>
      <button class="btn" id="go" type="button" disabled>${ICONS.conv}圧縮する</button>
    </div>
    <p class="status" id="status">動画を選んで「圧縮する」を押してください。完全な可逆圧縮はファイルが非常に大きくなるため、高画質（CRF18）で代替しています。初回はエンジンの読み込みに少し時間がかかります。</p>
    <div class="bar" id="bar"><i id="barFill"></i></div>
    <div class="results" id="results"></div>
  </div>`;
  if(p.tool==='frames')return `
  <div class="toolBox">
    <div class="drop" id="drop">${ICONS.upload}
      <h2 id="dropTitle">動画ファイルをここにドロップ</h2>
      <p>ブラウザで再生できる MP4 / WebM / MOV に対応。Ctrl+Vで貼り付けもできます（MKVなどは先にMP4へ変換してください）</p>
      <button class="btn" type="button">${ICONS.file}ファイルを選択</button>
      <input type="file" id="fileInput" accept="video/*,.mp4,.webm,.mov,.m4v" hidden>
    </div>
    <div class="ctl">
      <div class="field"><label for="fps">抽出間隔（FPS）</label>
        <select id="fps">
          <option value="1">1 fps（1秒ごと）</option>
          <option value="2">2 fps（0.5秒ごと）</option>
          <option value="5">5 fps（0.2秒ごと）</option>
          <option value="10">10 fps（0.1秒ごと）</option>
        </select>
      </div>
      <button class="btn" id="go" type="button" disabled>${ICONS.conv}フレームを抽出</button>
      <button class="btn ghost" id="zipAll" type="button" disabled>${ICONS.dl}ZIPでまとめてダウンロード</button>
    </div>
    <p class="status" id="status">動画を選んで「フレームを抽出」を押してください。最大300枚まで抽出できます。</p>
    <div class="bar" id="bar"><i id="barFill"></i></div>
    <div class="framesGrid" id="framesGrid"></div>
  </div>`;
  if(p.tool==='merge')return `
  <div class="toolBox">
    <div class="drop" id="drop">${ICONS.upload}
      <h2 id="dropTitle">PDFファイルをここにドロップ</h2>
      <p>複数まとめてOK。Ctrl+Vで貼り付けもできます。上下ボタンで順番を変えられます</p>
      <button class="btn" type="button">${ICONS.file}ファイルを選択</button>
      <input type="file" id="fileInput" accept=".pdf,application/pdf" multiple hidden>
    </div>
    <div class="fileList" id="fileList"></div>
    <div class="ctl">
      <button class="btn" id="go" type="button" disabled>${ICONS.conv}PDFを結合する</button>
    </div>
    <p class="status" id="status">PDFを2つ以上選んで「PDFを結合する」を押してください。</p>
    <div class="bar" id="bar"><i id="barFill"></i></div>
    <div class="results" id="results"></div>
  </div>`;
  if(p.tool==='qr')return `
  <div class="toolBox">
    <div class="qrTabs" id="qrTabs" role="tablist">
      <button type="button" data-type="text" class="on">URL・テキスト</button>
      <button type="button" data-type="wifi">Wi-Fi</button>
      <button type="button" data-type="vcard">連絡先</button>
      <button type="button" data-type="mail">メール</button>
      <button type="button" data-type="tel">電話</button>
      <button type="button" data-type="sms">SMS</button>
      <button type="button" data-type="geo">位置情報</button>
    </div>
    <div class="qrBox">
      <div class="qrForm">
        <div class="qrPane" data-pane="text">
          <label for="qrText">URL・テキスト</label>
          <textarea id="qrText" placeholder="https://example.com/">https://convert-pocket.github.io/</textarea>
        </div>
        <div class="qrPane" data-pane="wifi" style="display:none">
          <label for="wifiSsid">SSID（ネットワーク名）</label>
          <input type="text" id="wifiSsid" placeholder="MyWiFi">
          <label for="wifiPass">パスワード</label>
          <input type="text" id="wifiPass" placeholder="password">
          <label for="wifiEnc">暗号化方式</label>
          <select id="wifiEnc"><option value="WPA" selected>WPA/WPA2</option><option value="WEP">WEP</option><option value="nopass">なし（オープン）</option></select>
        </div>
        <div class="qrPane" data-pane="vcard" style="display:none">
          <label for="vcName">名前</label>
          <input type="text" id="vcName" placeholder="山田 太郎">
          <label for="vcTel">電話番号</label>
          <input type="tel" id="vcTel" placeholder="090-0000-0000">
          <label for="vcMail">メールアドレス</label>
          <input type="email" id="vcMail" placeholder="taro@example.com">
        </div>
        <div class="qrPane" data-pane="mail" style="display:none">
          <label for="mailAddr">宛先メールアドレス</label>
          <input type="email" id="mailAddr" placeholder="info@example.com">
          <label for="mailSubject">件名</label>
          <input type="text" id="mailSubject" placeholder="お問い合わせ">
          <label for="mailBody">本文</label>
          <textarea id="mailBody" placeholder="本文を入力"></textarea>
        </div>
        <div class="qrPane" data-pane="tel" style="display:none">
          <label for="telNum">電話番号</label>
          <input type="tel" id="telNum" placeholder="090-0000-0000">
        </div>
        <div class="qrPane" data-pane="sms" style="display:none">
          <label for="smsNum">電話番号</label>
          <input type="tel" id="smsNum" placeholder="090-0000-0000">
          <label for="smsBody">メッセージ</label>
          <textarea id="smsBody" placeholder="メッセージを入力"></textarea>
        </div>
        <div class="qrPane" data-pane="geo" style="display:none">
          <label for="geoLat">緯度</label>
          <input type="text" id="geoLat" placeholder="35.681236">
          <label for="geoLng">経度</label>
          <input type="text" id="geoLng" placeholder="139.767125">
          <button class="btn ghost" id="geoGet" type="button" style="margin-top:14px;padding:10px 20px;font-size:14.5px">現在地を取得</button>
          <p class="status" id="geoStatus" style="margin-top:8px">位置情報はQRコードの生成にのみ使い、サーバーに送信されません。</p>
        </div>
        <div class="qrCustom">
          <div class="field"><label for="qrFg">前景色</label><input type="color" id="qrFg" value="#000000"></div>
          <div class="field"><label for="qrBg">背景色</label><input type="color" id="qrBg" value="#ffffff"></div>
          <div class="field"><label for="qrBgTransparent">背景</label>
            <select id="qrBgTransparent"><option value="" selected>色を指定</option><option value="transparent">透明</option></select>
          </div>
          <div class="field"><label for="qrSize">サイズ</label>
            <select id="qrSize"><option value="256">256px</option><option value="512" selected>512px</option><option value="1024">1024px</option></select>
          </div>
          <div class="field"><label for="qrEcc">誤り訂正</label>
            <select id="qrEcc"><option value="L">L（低）</option><option value="M" selected>M（標準）</option><option value="Q">Q（高）</option><option value="H">H（最高）</option></select>
          </div>
          <div class="field"><label for="qrLogo">ロゴ画像（中央）</label><input type="file" id="qrLogo" accept="image/*"></div>
        </div>
        <p class="status">ロゴを埋め込む場合は、読み取り精度のため誤り訂正レベルHがおすすめです。背景を透明にすると、貼り付け先の色によっては読み取れない場合があります。</p>
        <div class="ctl">
          <button class="btn" id="qrMake" type="button">${ICONS.conv}QRコードを作る</button>
          <button class="btn ghost" id="qrDl" type="button" disabled>${ICONS.dl}PNGダウンロード</button>
          <button class="btn ghost" id="qrDlSvg" type="button" disabled>${ICONS.dl}SVGダウンロード</button>
        </div>
        <p class="status" id="status">日本語テキストにも対応しています。入力内容はサーバーに送信されません。長すぎる内容はQRコードに収まらない場合があります。</p>
      </div>
      <div class="qrPreview">
        <canvas id="qrCanvas" width="512" height="512"></canvas>
        <p class="status" id="qrStatus">「QRコードを作る」を押してください</p>
      </div>
    </div>
  </div>`;
  if(p.tool==='vtrim'||p.tool==='atrim'){
    const isV=p.tool==='vtrim';
    return `
  <div class="toolBox">
    <div class="drop" id="drop">${ICONS.upload}
      <h2 id="dropTitle">${isV?'動画':'音声'}ファイルをここにドロップ</h2>
      <p>${isV?'MP4 / MOV / WebM / MKV など':'MP3 / WAV / M4A / FLAC など'}に対応。Ctrl+Vで貼り付けもできます。ファイルはアップロードされません</p>
      <button class="btn" type="button">${ICONS.file}ファイルを選択</button>
      <input type="file" id="fileInput" accept="${isV?'video/*,.mp4,.mov,.webm,.mkv,.avi,.m4v':'audio/*,.mp3,.wav,.ogg,.m4a,.flac,.aac'}" hidden>
    </div>
    <div class="ctl">
      <div class="field"><label for="startSec">開始秒</label><input type="number" id="startSec" value="0" min="0" step="0.1"></div>
      <div class="field"><label for="endSec">終了秒</label><input type="number" id="endSec" value="10" min="0" step="0.1"></div>
      <button class="btn" id="go" type="button" disabled>${ICONS.conv}切り取る</button>
    </div>
    <p class="status" id="status">${isV?'動画':'音声'}を選んで、開始秒と終了秒を指定してください。初回はエンジンの読み込みに少し時間がかかります。</p>
    <div class="bar" id="bar"><i id="barFill"></i></div>
    <div class="results" id="results"></div>
  </div>`;
  }
  if(p.tool==='vrotate')return `
  <div class="toolBox">
    <div class="drop" id="drop">${ICONS.upload}
      <h2 id="dropTitle">動画ファイルをここにドロップ</h2>
      <p>MP4 / MOV / WebM / MKV などに対応。Ctrl+Vで貼り付けもできます。動画はアップロードされません</p>
      <button class="btn" type="button">${ICONS.file}ファイルを選択</button>
      <input type="file" id="fileInput" accept="video/*,.mp4,.mov,.webm,.mkv,.avi,.m4v" hidden>
    </div>
    <div class="ctl">
      <div class="field"><label for="dir">回転方向</label>
        <select id="dir">
          <option value="cw" selected>右回りに90°（時計回り）</option>
          <option value="ccw">左回りに90°（反時計回り）</option>
        </select>
      </div>
      <button class="btn" id="go" type="button" disabled>${ICONS.conv}回転する</button>
    </div>
    <p class="status" id="status">動画を選んで回転方向を指定してください。初回はエンジンの読み込みに少し時間がかかります。</p>
    <div class="bar" id="bar"><i id="barFill"></i></div>
    <div class="results" id="results"></div>
  </div>`;
  if(p.tool==='amerge')return `
  <div class="toolBox">
    <div class="drop" id="drop">${ICONS.upload}
      <h2 id="dropTitle">音声ファイルをここにドロップ</h2>
      <p>MP3 / WAV / M4A / FLAC など、形式が混ざっていてもOK。Ctrl+Vで貼り付けもできます。上下ボタンで順番を変えられます</p>
      <button class="btn" type="button">${ICONS.file}ファイルを選択</button>
      <input type="file" id="fileInput" accept="audio/*,.mp3,.wav,.ogg,.m4a,.flac,.aac,.opus" multiple hidden>
    </div>
    <div class="fileList" id="fileList"></div>
    <div class="ctl">
      <button class="btn" id="go" type="button" disabled>${ICONS.conv}音声を結合する</button>
    </div>
    <p class="status" id="status">音声を2つ以上選んで「音声を結合する」を押してください。</p>
    <div class="bar" id="bar"><i id="barFill"></i></div>
    <div class="results" id="results"></div>
  </div>`;
  if(p.tool==='iresize')return `
  <div class="toolBox">
    <div class="drop" id="drop">${ICONS.upload}
      <h2 id="dropTitle">画像ファイルをここにドロップ</h2>
      <p>PNG / JPG / WebP / HEIC などに対応。複数まとめてOK。Ctrl+Vで貼り付けもできます</p>
      <button class="btn" type="button">${ICONS.file}ファイルを選択</button>
      <input type="file" id="fileInput" accept="image/*,.png,.jpg,.jpeg,.webp,.heic,.heif,.bmp,.gif" multiple hidden>
    </div>
    <div class="fileList" id="fileList"></div>
    <div class="ctl">
      <div class="field"><label for="width">幅（px）</label><input type="number" id="width" value="1280" min="16" max="10000" step="1"></div>
      <div class="field"><label for="fmt">出力形式</label>
        <select id="fmt">
          <option value="png" selected>PNG</option>
          <option value="jpg">JPG</option>
        </select>
      </div>
      <button class="btn" id="go" type="button" disabled>${ICONS.conv}リサイズする</button>
      <button class="btn ghost" id="zipAll" type="button" disabled>${ICONS.dl}ZIPでまとめてダウンロード</button>
    </div>
    <p class="status" id="status">画像を選んで、幅と出力形式を指定してください。高さは縦横比に合わせて自動計算されます。</p>
    <div class="bar" id="bar"><i id="barFill"></i></div>
    <div class="results" id="results"></div>
  </div>`;
  if(p.tool==='icrop')return `
  <div class="toolBox">
    <div class="drop" id="drop">${ICONS.upload}
      <h2 id="dropTitle">画像ファイルをここにドロップ</h2>
      <p>PNG / JPG / WebP / HEIC などに対応。複数まとめてOK。Ctrl+Vで貼り付けもできます</p>
      <button class="btn" type="button">${ICONS.file}ファイルを選択</button>
      <input type="file" id="fileInput" accept="image/*,.png,.jpg,.jpeg,.webp,.heic,.heif,.bmp,.gif" multiple hidden>
    </div>
    <div class="fileList" id="fileList"></div>
    <div class="ctl">
      <div class="field"><label for="ratio">切り抜き比率（中央基準）</label>
        <select id="ratio">
          <option value="1:1" selected>正方形 1:1</option>
          <option value="16:9">16:9（動画・サムネイル）</option>
          <option value="4:3">4:3</option>
          <option value="custom">自由比率</option>
        </select>
      </div>
      <div class="field" id="ratioWField" style="display:none"><label for="ratioW">横</label><input type="number" id="ratioW" value="3" min="1" max="100" step="1"></div>
      <div class="field" id="ratioHField" style="display:none"><label for="ratioH">縦</label><input type="number" id="ratioH" value="2" min="1" max="100" step="1"></div>
      <button class="btn" id="go" type="button" disabled>${ICONS.conv}切り抜く</button>
      <button class="btn ghost" id="zipAll" type="button" disabled>${ICONS.dl}ZIPでまとめてダウンロード</button>
    </div>
    <p class="status" id="status">画像を選んで比率を指定してください。中央を基準に切り抜いてPNGで出力します。</p>
    <div class="bar" id="bar"><i id="barFill"></i></div>
    <div class="results" id="results"></div>
  </div>`;
  if(p.tool==='vspeed')return `
  <div class="toolBox">
    <div class="drop" id="drop">${ICONS.upload}
      <h2 id="dropTitle">動画ファイルをここにドロップ</h2>
      <p>MP4 / MOV / WebM / MKV などに対応。Ctrl+Vで貼り付けもできます。動画はアップロードされません</p>
      <button class="btn" type="button">${ICONS.file}ファイルを選択</button>
      <input type="file" id="fileInput" accept="video/*,.mp4,.mov,.webm,.mkv,.avi,.m4v" hidden>
    </div>
    <div class="ctl">
      <div class="field"><label for="rate">速度</label>
        <select id="rate">
          <option value="0.5">0.5倍（スロー）</option>
          <option value="1.5" selected>1.5倍</option>
          <option value="2">2倍</option>
        </select>
      </div>
      <button class="btn" id="go" type="button" disabled>${ICONS.conv}速度を変更</button>
    </div>
    <p class="status" id="status">動画を選んで速度を指定してください。音声も連動して速度が変わります。</p>
    <div class="bar" id="bar"><i id="barFill"></i></div>
    <div class="results" id="results"></div>
  </div>`;
  if(p.tool==='pdfcompress')return `
  <div class="toolBox">
    <div class="drop" id="drop">${ICONS.upload}
      <h2 id="dropTitle">PDFファイルをここにドロップ</h2>
      <p>Ctrl+Vで貼り付けもできます。ファイルはアップロードされません</p>
      <button class="btn" type="button">${ICONS.file}ファイルを選択</button>
      <input type="file" id="fileInput" accept=".pdf,application/pdf" hidden>
    </div>
    <div class="ctl">
      <button class="btn" id="go" type="button" disabled>${ICONS.conv}PDFを圧縮する</button>
    </div>
    <p class="status" id="status">PDFを選んで「PDFを圧縮する」を押してください。メタデータ除去と内部圧縮で軽量化し、削減率を表示します。</p>
    <div class="bar" id="bar"><i id="barFill"></i></div>
    <div class="results" id="results"></div>
  </div>`;
  if(p.tool==='imggif')return `
  <div class="toolBox">
    <div class="drop" id="drop">${ICONS.upload}
      <h2 id="dropTitle">画像ファイルをここにドロップ</h2>
      <p>複数まとめてOK。Ctrl+Vで貼り付けもできます。上下ボタンで順番を変えられます</p>
      <button class="btn" type="button">${ICONS.file}ファイルを選択</button>
      <input type="file" id="fileInput" accept="image/*,.png,.jpg,.jpeg,.webp,.heic,.heif,.bmp" multiple hidden>
    </div>
    <div class="fileList" id="fileList"></div>
    <div class="ctl">
      <div class="field"><label for="interval">1枚の表示時間（秒）</label><input type="number" id="interval" value="0.5" min="0.1" max="10" step="0.1"></div>
      <button class="btn" id="go" type="button" disabled>${ICONS.conv}GIFを作成する</button>
    </div>
    <p class="status" id="status">画像を2枚以上選んで「GIFを作成する」を押してください。</p>
    <div class="bar" id="bar"><i id="barFill"></i></div>
    <div class="results" id="results"></div>
  </div>`;
  if(p.tool==='pdfrotate')return `
  <div class="toolBox">
    <div class="drop" id="drop">${ICONS.upload}
      <h2 id="dropTitle">PDFファイルをここにドロップ</h2>
      <p>Ctrl+Vで貼り付けもできます。ファイルはアップロードされません</p>
      <button class="btn" type="button">${ICONS.file}ファイルを選択</button>
      <input type="file" id="fileInput" accept=".pdf,application/pdf" hidden>
    </div>
    <div class="ctl">
      <div class="field"><label for="angle">回転角度（右回り）</label>
        <select id="angle">
          <option value="90" selected>90度</option>
          <option value="180">180度</option>
          <option value="270">270度</option>
        </select>
      </div>
      <button class="btn" id="go" type="button" disabled>${ICONS.conv}PDFを回転する</button>
    </div>
    <p class="status" id="status">PDFを選んで回転角度を指定してください。全ページが回転します。</p>
    <div class="bar" id="bar"><i id="barFill"></i></div>
    <div class="results" id="results"></div>
  </div>`;
  if(p.tool==='zipmake')return `
  <div class="toolBox">
    <div class="drop" id="drop">${ICONS.upload}
      <h2 id="dropTitle">ファイルをここにドロップ</h2>
      <p>形式を問わず複数まとめてOK。Ctrl+Vで貼り付けもできます</p>
      <button class="btn" type="button">${ICONS.file}ファイルを選択</button>
      <input type="file" id="fileInput" multiple hidden>
    </div>
    <div class="fileList" id="fileList"></div>
    <div class="ctl">
      <div class="field"><label for="zipName">ZIPファイル名</label><input type="text" id="zipName" value="archive" style="width:200px"></div>
      <button class="btn" id="go" type="button" disabled>${ICONS.conv}ZIPを作成する</button>
    </div>
    <p class="status" id="status">ファイルを1つ以上選んで「ZIPを作成する」を押してください。</p>
    <div class="bar" id="bar"><i id="barFill"></i></div>
    <div class="results" id="results"></div>
  </div>`;
  if(p.tool==='audiovideo')return `
  <div class="toolBox">
    <div class="drop" id="dropImg">${ICONS.upload}
      <h2 id="dropImgTitle">画像ファイルをここにドロップ</h2>
      <p>動画の表紙になる静止画1枚（PNG / JPG など）</p>
      <button class="btn" type="button">${ICONS.file}画像を選択</button>
      <input type="file" id="imgInput" accept="image/*,.png,.jpg,.jpeg,.webp,.bmp" hidden>
    </div>
    <div class="drop" id="dropAud" style="margin-top:16px">${ICONS.upload}
      <h2 id="dropAudTitle">音声ファイルをここにドロップ</h2>
      <p>MP3 / WAV / M4A / FLAC など。動画の長さは音声に合わせます</p>
      <button class="btn" type="button">${ICONS.file}音声を選択</button>
      <input type="file" id="audInput" accept="audio/*,.mp3,.wav,.ogg,.m4a,.flac,.aac" hidden>
    </div>
    <div class="ctl">
      <button class="btn" id="go" type="button" disabled>${ICONS.conv}MP4動画を作成する</button>
    </div>
    <p class="status" id="status">画像と音声の両方を選んでください。ファイルはアップロードされません。</p>
    <div class="bar" id="bar"><i id="barFill"></i></div>
    <div class="results" id="results"></div>
  </div>`;
  if(p.tool==='pdfextract')return `
  <div class="toolBox">
    <div class="drop" id="drop">${ICONS.upload}
      <h2 id="dropTitle">PDFファイルをここにドロップ</h2>
      <p>Ctrl+Vで貼り付けもできます。ファイルはアップロードされません</p>
      <button class="btn" type="button">${ICONS.file}ファイルを選択</button>
      <input type="file" id="fileInput" accept=".pdf,application/pdf" hidden>
    </div>
    <div class="ctl">
      <div class="field"><label for="pages">抽出するページ（例: 1-3,5）</label><input type="text" id="pages" value="1" style="width:200px"></div>
      <button class="btn" id="go" type="button" disabled>${ICONS.conv}ページを抽出</button>
    </div>
    <p class="status" id="status">PDFを選んで、抽出したいページを指定してください。</p>
    <div class="bar" id="bar"><i id="barFill"></i></div>
    <div class="results" id="results"></div>
  </div>`;
  if(p.tool==='imgcompress')return `
  <div class="toolBox">
    <div class="drop" id="drop">${ICONS.upload}
      <h2 id="dropTitle">画像ファイルをここにドロップ</h2>
      <p>PNG / JPG / WebP / HEIC などに対応。複数まとめてOK。Ctrl+Vで貼り付けもできます</p>
      <button class="btn" type="button">${ICONS.file}ファイルを選択</button>
      <input type="file" id="fileInput" accept="image/*,.png,.jpg,.jpeg,.webp,.heic,.heif,.bmp" multiple hidden>
    </div>
    <div class="fileList" id="fileList"></div>
    <div class="ctl">
      <div class="field"><label for="compMode">圧縮方式</label>
        <select id="compMode">
          <option value="lossy" selected>不可逆圧縮（小さく・JPG/WebP）</option>
          <option value="lossless">可逆圧縮（画質そのまま・PNG）</option>
        </select>
      </div>
      <div class="field" id="compFmtField"><label for="compFormat">出力形式</label>
        <select id="compFormat">
          <option value="jpg" selected>JPG</option>
          <option value="webp">WebP</option>
        </select>
      </div>
      <div class="field" id="qualityField"><label for="quality">品質 <span id="qualityVal">75</span></label>
        <input type="range" id="quality" min="10" max="100" step="1" value="75" style="width:180px">
      </div>
      <button class="btn" id="go" type="button" disabled>${ICONS.conv}圧縮する</button>
      <button class="btn ghost" id="zipAll" type="button" disabled>${ICONS.dl}ZIPでまとめてダウンロード</button>
    </div>
    <p class="status" id="status">画像を選んで圧縮方式を指定してください。可逆圧縮は画質そのままでPNG出力、不可逆圧縮は品質を下げるほど小さくなります。</p>
    <div class="bar" id="bar"><i id="barFill"></i></div>
    <div class="results" id="results"></div>
  </div>`;

  if(p.tool==='imgtext')return multiImgBody('画像ファイルをここにドロップ',IMG_ACCEPT,`
      <div class="field"><label for="text">入れる文字</label><input type="text" id="text" placeholder="例: サンプル" style="width:220px"></div>
      <div class="field"><label for="textPos">位置</label>
        <select id="textPos"><option value="top">上</option><option value="center">中央</option><option value="bottom" selected>下</option></select>
      </div>
      <div class="field"><label for="textColor">文字色</label><input type="color" id="textColor" value="#ffffff" style="width:64px;height:44px;padding:4px"></div>
      <div class="field"><label for="textSize">サイズ</label>
        <select id="textSize"><option value="small">小</option><option value="medium" selected>中</option><option value="large">大</option></select>
      </div>
      <div class="field"><label for="textStroke">縁取り</label>
        <select id="textStroke"><option value="on" selected>あり</option><option value="off">なし</option></select>
      </div>`,'文字を入れる','画像を選んで、入れる文字と位置・色・サイズを指定してください。PNGで出力します。');
  if(p.tool==='imgfilter')return multiImgBody('画像ファイルをここにドロップ',IMG_ACCEPT,`
      <div class="field"><label for="filter">フィルター</label>
        <select id="filter">
          <option value="sepia" selected>セピア</option>
          <option value="gray">白黒</option>
          <option value="vivid">鮮やか</option>
          <option value="softblur">ぼかし（弱）</option>
          <option value="sharp">シャープ風</option>
          <option value="invert">色反転</option>
        </select>
      </div>`,'フィルターをかける','画像を選んでフィルターを指定してください。PNGで出力します。');
  if(p.tool==='watermark')return multiImgBody('画像ファイルをここにドロップ',IMG_ACCEPT,`
      <div class="field"><label for="text">透かし文字</label><input type="text" id="text" placeholder="例: © 変換ポケット" style="width:220px"></div>
      <div class="field"><label for="opacity">透明度 <span id="opacityVal">35%</span></label>
        <input type="range" id="opacity" min="5" max="100" step="1" value="35" style="width:150px" oninput="document.getElementById('opacityVal').textContent=this.value+'%'">
      </div>
      <div class="field"><label for="textPos">配置</label>
        <select id="textPos"><option value="center" selected>中央</option><option value="bottom-right">右下</option><option value="tile">繰り返し（全体）</option></select>
      </div>
      <div class="field"><label for="textColor">文字色</label>
        <select id="textColor"><option value="#ffffff" selected>白</option><option value="#000000">黒</option></select>
      </div>
      <div class="field"><label for="textSize">サイズ</label>
        <select id="textSize"><option value="small">小</option><option value="medium" selected>中</option><option value="large">大</option></select>
      </div>`,'透かしを入れる','画像を選んで、透かし文字と透明度・配置を指定してください。PNGで出力します。');
  if(p.tool==='imground')return multiImgBody('画像ファイルをここにドロップ',IMG_ACCEPT,`
      <div class="field"><label for="shape">形</label>
        <select id="shape"><option value="round" selected>角丸</option><option value="circle">円形</option></select>
      </div>
      <div class="field"><label for="radius">丸みの大きさ（角丸のみ）</label>
        <select id="radius"><option value="small">小</option><option value="medium" selected>中</option><option value="large">大</option></select>
      </div>`,'切り抜く','画像を選んで形を指定してください。透過PNGで出力します。円形は中央を正方形に切り抜きます。');
  if(p.tool==='svgtopng')return multiImgBody('SVGファイルをここにドロップ','.svg,image/svg+xml',`
      <div class="field"><label for="width">幅（px）</label><input type="number" id="width" value="1024" min="16" max="8000" step="1"></div>`,'PNGに変換','SVGを選んで幅を指定してください。高さは縦横比に合わせて自動計算されます。');
  if(p.tool==='normalize')return singleBody('音声・動画ファイルをここにドロップ',AUDVID_ACCEPT,BITRATE_CTL,'音量を正規化する','ファイルを選んで「音量を正規化する」を押してください。ラウドネスを基準値に揃えてMP3で出力します。初回はエンジンの読み込みに少し時間がかかります。');
  if(p.tool==='fade')return singleBody('音声・動画ファイルをここにドロップ',AUDVID_ACCEPT,`
      <div class="field"><label for="fadeIn">フェードイン（秒）</label><input type="number" id="fadeIn" value="2" min="0" max="30" step="0.5"></div>
      <div class="field"><label for="fadeOut">フェードアウト（秒）</label><input type="number" id="fadeOut" value="2" min="0" max="30" step="0.5"></div>
      ${BITRATE_CTL}`,'フェードをかける','ファイルを選んで、フェードイン・アウトの秒数を指定してください。MP3で出力します。');
  if(p.tool==='pitch')return singleBody('音声・動画ファイルをここにドロップ',AUDVID_ACCEPT,`
      <div class="field"><label for="pitch">ピッチ</label>
        <select id="pitch">
          <option value="1.25" selected>高く（1.25倍）</option>
          <option value="1.1">少し高く（1.1倍）</option>
          <option value="0.9">少し低く（0.9倍）</option>
          <option value="0.8">低く（0.8倍）</option>
        </select>
      </div>
      ${BITRATE_CTL}`,'ピッチを変更','ファイルを選んでピッチを指定してください。再生時間は変わらず、MP3で出力します。');
  if(p.tool==='vcrop')return singleBody('動画ファイルをここにドロップ','video/*,.mp4,.mov,.webm,.mkv,.avi,.m4v',`
      <div class="field"><label for="ratio">切り抜き比率（中央基準）</label>
        <select id="ratio">
          <option value="9:16" selected>9:16（縦型・SNS）</option>
          <option value="1:1">1:1（正方形）</option>
          <option value="16:9">16:9（横型）</option>
        </select>
      </div>`,'切り抜く','動画を選んで比率を指定してください。中央を基準に切り抜いてMP4で出力します。');
  if(p.tool==='pdftext')return singleBody('PDFファイルをここにドロップ','.pdf,application/pdf','','テキストを抽出','PDFを選んで「テキストを抽出」を押してください。全ページのテキストをTXTにします。',
    `<label for="preview" style="font-weight:700;font-size:13.5px;color:var(--sub);display:block;margin-top:18px">抽出テキストのプレビュー</label>
     <textarea id="preview" rows="10" readonly style="width:100%;padding:12px 14px;border:1.5px solid var(--line);border-radius:12px;font-size:14px;font-family:inherit;resize:vertical;background:#fff" placeholder="抽出結果がここに表示されます"></textarea>`);
  if(p.tool==='gifcompress')return singleBody('GIFファイルをここにドロップ','.gif,image/gif',`
      <div class="field"><label for="gifFps">フレームレート</label>
        <select id="gifFps">
          <option value="15">15fps（なめらか）</option>
          <option value="12" selected>12fps（標準）</option>
          <option value="8">8fps（軽量）</option>
        </select>
      </div>
      <div class="field"><label for="gifWidth">最大幅</label>
        <select id="gifWidth">
          <option value="640">640px</option>
          <option value="480" selected>480px</option>
          <option value="320">320px（軽量）</option>
        </select>
      </div>`,'GIFを圧縮する','GIFを選んでfpsと最大幅を指定してください。削減率が表示されます。');
  return pairBody(p);
}

function specialBodyNew(p){
  if(p.tool==='compare')return `
  <div class="toolBox">
    <div class="cmpDrops">
      <div class="drop" id="dropBefore">${ICONS.upload}
        <h2 id="beforeTitle">変換前の画像をドロップ</h2>
        <p>1枚目（左側に表示）。Ctrl+Vで貼り付けもできます</p>
        <button class="btn" type="button">${ICONS.file}ファイルを選択</button>
        <input type="file" id="beforeInput" accept="image/*" hidden>
      </div>
      <div class="drop" id="dropAfter">${ICONS.upload}
        <h2 id="afterTitle">変換後の画像をドロップ</h2>
        <p>2枚目（右側に表示）</p>
        <button class="btn" type="button">${ICONS.file}ファイルを選択</button>
        <input type="file" id="afterInput" accept="image/*" hidden>
      </div>
    </div>
    <div class="cmpStage" id="cmpStage" style="display:none">
      <img id="cmpBefore" alt="変換前の画像">
      <img id="cmpAfter" class="cmpAfter" alt="変換後の画像">
      <span class="cmpTag" style="left:10px">変換前</span>
      <span class="cmpTag" style="right:10px">変換後</span>
      <div class="cmpLine" id="cmpLine"></div>
      <div class="cmpHandle" id="cmpHandle"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M8 7l-5 5 5 5M16 7l5 5-5 5"/></svg></div>
    </div>
    <div class="ctl">
      <div class="field" style="flex:1;min-width:220px"><label for="cmpRange">比較スライダー</label>
        <input type="range" id="cmpRange" min="0" max="100" step="0.1" value="50" style="width:100%">
      </div>
      <button class="btn ghost" id="cmpSwap" type="button">前後を入れ替え</button>
    </div>
    <p class="status" id="status">変換前と変換後の画像をそれぞれ選んでください。スライダーや画像上のドラッグで境界を動かせます。</p>
  </div>`;
  if(p.tool==='upscale')return multiImgBody('画像ファイルをここにドロップ',IMG_ACCEPT,`
      <div class="field"><label for="scale">拡大倍率</label>
        <select id="scale">
          <option value="2" selected>2倍</option>
          <option value="3">3倍</option>
        </select>
      </div>`,'拡大する','画像を選んで「拡大する」を押してください。高品質補間＋シャープ風フィルタでPNG出力します。AI超解像ではないため、元の画像にない細部は復元されません。');
  if(p.tool==='areverse')return singleBody('音声・動画ファイルをここにドロップ',AUDVID_ACCEPT,BITRATE_CTL,'逆再生する','ファイルを選んで「逆再生する」を押してください。後ろから再生する音声をMP3で出力します。初回はエンジンの読み込みに少し時間がかかります。');
  if(p.tool==='vloop')return singleBody('動画ファイルをここにドロップ','video/*,.mp4,.mov,.webm,.mkv,.avi,.m4v',`
      <div class="field"><label for="loopCount">繰り返し回数</label>
        <select id="loopCount">
          <option value="2" selected>2回（長さ2倍）</option>
          <option value="3">3回（長さ3倍）</option>
        </select>
      </div>`,'ループ動画を作る','動画を選んで「ループ動画を作る」を押してください。指定回数つないだMP4を出力します。初回はエンジンの読み込みに少し時間がかかります。');
  if(p.tool==='pdfwm')return singleBody('PDFファイルをここにドロップ','.pdf,application/pdf',`
      <div class="field"><label for="wmText">透かし文字（日本語OK）</label>
        <input type="text" id="wmText" value="機密文書" maxlength="40" style="width:220px">
      </div>
      <div class="field"><label for="wmOpacity">濃さ</label>
        <select id="wmOpacity">
          <option value="0.1">薄い</option>
          <option value="0.2" selected>標準</option>
          <option value="0.35">濃い</option>
        </select>
      </div>
      <div class="field"><label for="wmColor">色</label>
        <select id="wmColor">
          <option value="gray" selected>グレー</option>
          <option value="red">赤</option>
          <option value="blue">青</option>
        </select>
      </div>`,'透かしを入れる','PDFを選んで「透かしを入れる」を押してください。全ページに斜め・半透明の透かし文字が入ります。日本語を含む場合は、必要な文字のフォントだけをGoogle Fontsから取得します（PDF自体は送信されません）。');
  if(p.tool==='mosaic')return multiImgBody('画像ファイルをここにドロップ',IMG_ACCEPT,`
      <div class="field"><label for="mosaicMode">加工</label>
        <select id="mosaicMode">
          <option value="mosaic" selected>モザイク</option>
          <option value="blur">強いぼかし</option>
        </select>
      </div>
      <div class="field"><label for="mosaicSize">粗さ</label>
        <select id="mosaicSize">
          <option value="small">細かい</option>
          <option value="medium" selected>標準</option>
          <option value="large">粗い</option>
        </select>
      </div>`,'モザイクをかける','画像を選んで加工と粗さを指定してください。PNGで出力します。顔や個人情報を隠す用途には粗めがおすすめです。');
  if(p.tool==='asplit')return singleBody('音声・動画ファイルをここにドロップ',AUDVID_ACCEPT,`
      <div class="field"><label for="splitSec">分割秒数（秒ごと）</label><input type="number" id="splitSec" value="30" min="1" max="3600" step="1"></div>
      ${BITRATE_CTL}`,'分割する','ファイルを選んで分割秒数を指定してください。連番MP3に分割され、ZIPでまとめてダウンロードもできます。初回はエンジンの読み込みに少し時間がかかります。',
    `<div class="ctl"><button class="btn ghost" id="zipAll" type="button" disabled>${ICONS.dl}ZIPでまとめてダウンロード</button></div>`);
  if(p.tool==='pdfsign')return `
  <div class="toolBox">
    <div class="drop" id="drop">${ICONS.upload}
      <h2 id="dropTitle">PDFファイルをここにドロップ</h2>
      <p>Ctrl+Vで貼り付けもできます。ファイルはアップロードされません</p>
      <button class="btn" type="button">${ICONS.file}ファイルを選択</button>
      <input type="file" id="fileInput" accept=".pdf,application/pdf" hidden>
    </div>
    <label for="signCanvas" style="font-weight:700;font-size:13.5px;color:var(--sub);display:block;margin:18px 0 6px">署名・手書き文字（マウス／指で描けます）</label>
    <canvas id="signCanvas" width="900" height="330" style="width:100%;height:auto;aspect-ratio:900/330;border:1.5px dashed var(--line);border-radius:12px;background:#fff;touch-action:none;cursor:crosshair"></canvas>
    <div class="ctl">
      <div class="field"><label for="signColor">ペンの色</label>
        <select id="signColor"><option value="#111827" selected>黒</option><option value="#1d4ed8">青</option><option value="#dc2626">赤</option></select>
      </div>
      <div class="field"><label for="signPos">貼る位置（最終ページ）</label>
        <select id="signPos"><option value="bottom-right" selected>右下</option><option value="bottom-center">中央下</option><option value="bottom-left">左下</option></select>
      </div>
      <div class="field"><label for="signSize">大きさ</label>
        <select id="signSize"><option value="small">小</option><option value="medium" selected>中</option><option value="large">大</option></select>
      </div>
      <button class="btn ghost" id="signClear" type="button">書き直す</button>
      <button class="btn" id="go" type="button" disabled>${ICONS.conv}署名を入れる</button>
    </div>
    <p class="status" id="status">PDFを選んで、署名を描いてから「署名を入れる」を押してください。最終ページの下部に貼り付けられます。</p>
    <div class="bar" id="bar"><i id="barFill"></i></div>
    <div class="results" id="results"></div>
  </div>`;

  if(p.tool==='exif')return `
  <div class="toolBox">
    <div class="drop" id="drop">${ICONS.upload}
      <h2 id="dropTitle">写真ファイルをここにドロップ</h2>
      <p>複数まとめてOK。Ctrl+Vで貼り付けもできます。写真はアップロードされません</p>
      <button class="btn" type="button">${ICONS.file}ファイルを選択</button>
      <input type="file" id="fileInput" accept="image/*,.jpg,.jpeg,.png,.webp,.heic,.heif,.tif,.tiff" multiple hidden>
    </div>
    <div class="exifInfo" id="exifInfo"></div>
    <div class="ctl">
      <div class="field"><label for="exifFormat">出力形式</label>
        <select id="exifFormat">
          <option value="jpg" selected>JPG（おすすめ）</option>
          <option value="png">PNG（劣化なし・容量大）</option>
        </select>
      </div>
      <button class="btn" id="go" type="button" disabled>${ICONS.conv}EXIFを削除する</button>
      <button class="btn ghost" id="zipAll" type="button" disabled>${ICONS.dl}ZIPでまとめてダウンロード</button>
    </div>
    <p class="status" id="status">写真を選ぶと、埋め込まれたEXIF情報（撮影日時・カメラ・GPS位置情報の有無）を表示します。表示はこの端末の中だけで、送信されません。</p>
    <div class="bar" id="bar"><i id="barFill"></i></div>
    <div class="results" id="results"></div>
  </div>`;
  if(p.tool==='idphoto')return `
  <div class="toolBox">
    <div class="drop" id="drop">${ICONS.upload}
      <h2 id="dropTitle">顔写真をここにドロップ</h2>
      <p>Ctrl+Vで貼り付けもできます。写真はアップロードされません</p>
      <button class="btn" type="button">${ICONS.file}ファイルを選択</button>
      <input type="file" id="fileInput" accept="image/*,.jpg,.jpeg,.png,.webp,.heic,.heif" hidden>
    </div>
    <div class="idStageWrap" id="idWrap" style="display:none">
      <div class="idStage" id="idStage">
        <canvas id="idCanvas" width="354" height="472"></canvas>
        <div class="idGuide" aria-hidden="true"><svg viewBox="0 0 100 100" preserveAspectRatio="none">
          <ellipse cx="50" cy="42" rx="26" ry="34" fill="none" stroke="#2563eb" stroke-width="0.8" stroke-dasharray="2.5 2"/>
          <line x1="8" y1="8" x2="92" y2="8" stroke="#2563eb" stroke-width="0.6" stroke-dasharray="2.5 2"/>
          <line x1="8" y1="76" x2="92" y2="76" stroke="#2563eb" stroke-width="0.6" stroke-dasharray="2.5 2"/>
          <line x1="50" y1="0" x2="50" y2="100" stroke="#2563eb" stroke-width="0.4" stroke-dasharray="2.5 2" opacity="0.6"/>
        </svg></div>
      </div>
      <div class="idCtl">
        <div class="field"><label for="idSize">証明写真のサイズ</label>
          <select id="idSize">
            <option value="resume" selected>履歴書・受験 3.0×4.0cm</option>
            <option value="passport">パスポート 3.5×4.5cm</option>
            <option value="license">運転免許証 2.4×3.0cm</option>
            <option value="mynumber">マイナンバーカード 3.5×4.5cm</option>
            <option value="large">大判 4.0×5.0cm</option>
          </select>
        </div>
        <div class="field"><label for="idZoom">拡大 <span id="idZoomVal">100%</span></label>
          <input type="range" id="idZoom" min="50" max="300" step="1" value="100">
        </div>
        <div class="field"><label for="idX">左右の位置</label>
          <input type="range" id="idX" min="-100" max="100" step="1" value="0">
        </div>
        <div class="field"><label for="idY">上下の位置</label>
          <input type="range" id="idY" min="-100" max="100" step="1" value="0">
        </div>
        <div class="field"><label for="idBg">背景色の置き換え（単色背景の写真向け）</label>
          <select id="idBg">
            <option value="none" selected>置き換えない（そのまま）</option>
            <option value="#ffffff">白に置き換える</option>
            <option value="#dbeafe">青に置き換える</option>
            <option value="#e5e7eb">グレーに置き換える</option>
          </select>
        </div>
        <div class="field"><label for="idFormat">出力形式</label>
          <select id="idFormat">
            <option value="jpg" selected>JPG</option>
            <option value="png">PNG</option>
          </select>
        </div>
        <p class="status" style="margin:0">写真はドラッグでも動かせます。顔が点線の楕円に収まり、頭頂とあごが横線の内側に入るのが目安です。背景の置き換えは、四隅の色を背景として検出する単色透過方式のため、無地の壁などで撮った写真向けです。</p>
      </div>
    </div>
    <div class="ctl">
      <button class="btn" id="idDl" type="button" disabled>${ICONS.dl}証明写真をダウンロード</button>
      <button class="btn ghost" id="idSheet" type="button" disabled>${ICONS.dl}L判印刷シートをダウンロード</button>
    </div>
    <p class="status" id="status">顔写真を選んでください。300dpi換算のピクセル数で出力します。L判シートはコンビニの写真プリント（L判）でそのまま印刷できます。</p>
  </div>`;
  if(p.tool==='facemosaic')return `
  <div class="toolBox">
    <div class="drop" id="drop">${ICONS.upload}
      <h2 id="dropTitle">顔が写った写真をここにドロップ</h2>
      <p>複数まとめてOK。Ctrl+Vで貼り付けもできます。写真はアップロードされません</p>
      <button class="btn" type="button">${ICONS.file}ファイルを選択</button>
      <input type="file" id="fileInput" accept="image/*,.png,.jpg,.jpeg,.webp,.heic,.heif,.bmp" multiple hidden>
    </div>
    <div class="fileList" id="fileList"></div>
    <div id="faceWrap" style="display:none;margin-top:16px">
      <p class="status" style="margin:0 0 8px">1枚目のプレビューです。青枠が検出した顔です。検出漏れは、プレビュー上をドラッグして範囲を追加できます。枠をクリックすると消えます。</p>
      <div id="faceStage" style="position:relative;display:inline-block;max-width:100%;line-height:0;touch-action:none;cursor:crosshair">
        <img id="faceImg" alt="プレビュー" style="max-width:100%;height:auto;border-radius:12px;border:1px solid var(--line)">
        <div id="faceBoxes" style="position:absolute;inset:0"></div>
      </div>
      <div class="ctl">
        <button class="btn ghost" id="faceRedetect" type="button">顔を再検出</button>
        <button class="btn ghost" id="faceClear" type="button">枠を全部消す</button>
      </div>
    </div>
    <div class="ctl">
      <div class="field"><label for="faceMode">加工</label>
        <select id="faceMode">
          <option value="mosaic" selected>モザイク</option>
          <option value="blur">ぼかし</option>
          <option value="black">黒塗り</option>
        </select>
      </div>
      <div class="field"><label for="faceStrength">強さ</label>
        <select id="faceStrength">
          <option value="small">弱い</option>
          <option value="medium" selected>標準</option>
          <option value="large">強い</option>
        </select>
      </div>
      <button class="btn" id="go" type="button" disabled>${ICONS.conv}顔にモザイクをかける</button>
      <button class="btn ghost" id="zipAll" type="button" disabled>${ICONS.dl}ZIPでまとめてダウンロード</button>
    </div>
    <p class="status" id="status">写真を選ぶと、顔を自動で検出します。検出はブラウザの中で行われ、写真が送信されることはありません。横顔・小さい顔・暗い写真では検出できないことがあるため、結果を必ず確認してください。</p>
    <div class="bar" id="bar"><i id="barFill"></i></div>
    <div class="results" id="results"></div>
  </div>`;
  if(p.tool==='transcribe')return `
  <div class="toolBox">
    <div class="drop" id="drop">${ICONS.upload}
      <h2 id="dropTitle">音声・動画ファイルをここにドロップ</h2>
      <p>Ctrl+Vで貼り付けもできます。ファイルはアップロードされません</p>
      <button class="btn" type="button">${ICONS.file}ファイルを選択</button>
      <input type="file" id="fileInput" accept="audio/*,video/*,.mp3,.wav,.ogg,.m4a,.flac,.aac,.mp4,.mov,.webm" hidden>
    </div>
    <div class="ctl">
      <div class="field"><label for="asrModel">モデル</label>
        <select id="asrModel">
          <option value="base" selected>標準 base（日本語の精度が高い・初回約76MB）</option>
          <option value="tiny">軽量 tiny（速い・初回約42MB）</option>
        </select>
      </div>
      <div class="field"><label for="asrLang">言語</label>
        <select id="asrLang">
          <option value="japanese" selected>日本語</option>
          <option value="english">英語</option>
          <option value="auto">自動判定</option>
        </select>
      </div>
      <button class="btn" id="go" type="button" disabled>${ICONS.conv}文字起こしする</button>
    </div>
    <p class="status" id="status">音声・動画を選んで「文字起こしする」を押してください。AIモデル（Whisper）は初回のみダウンロードされ、認識はブラウザの中で行われます。音声が送信されることはありません。結果はTXTと字幕SRTでダウンロードできます。</p>
    <div class="bar" id="bar"><i id="barFill"></i></div>
    <textarea id="asrText" rows="8" readonly placeholder="文字起こし結果がここに表示されます" style="width:100%;margin-top:14px;padding:12px;border:1px solid var(--line);border-radius:12px;background:var(--card);color:var(--ink);font:inherit;line-height:1.7"></textarea>
    <div class="results" id="results"></div>
  </div>`;
  if(p.tool==='qrreader')return `
  <div class="toolBox">
    <div class="drop" id="drop">${ICONS.upload}
      <h2 id="dropTitle">QRコード・バーコードの画像をここにドロップ</h2>
      <p>スクリーンショットや写真から読み取ります。Ctrl+Vで貼り付けもできます。画像はアップロードされません</p>
      <button class="btn" type="button">${ICONS.file}ファイルを選択</button>
      <input type="file" id="fileInput" accept="image/*,.png,.jpg,.jpeg,.webp,.bmp,.gif" hidden>
    </div>
    <div class="ctl">
      <button class="btn ghost" id="camBtn" type="button"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>カメラで読み取る</button>
      <button class="btn ghost" id="camStop" type="button" style="display:none">カメラを止める</button>
    </div>
    <video id="camVideo" playsinline muted style="display:none;width:100%;max-width:520px;margin-top:16px;border-radius:14px;border:1px solid var(--line)"></video>
    <p class="status" id="status">画像を選ぶか、カメラを起動してください。QRコードは画像・カメラの両方、バーコード（JAN/EAN/UPCなど）は対応ブラウザ（Chrome系）のカメラ・画像で読み取れます。読み取り結果がサーバーに送られることはありません。</p>
    <div class="results" id="results"></div>
  </div>`;
  if(p.tool==='pdfpages')return `
  <div class="toolBox">
    <div class="drop" id="drop">${ICONS.upload}
      <h2 id="dropTitle">PDFファイルをここにドロップ</h2>
      <p>Ctrl+Vで貼り付けもできます。ファイルはアップロードされません</p>
      <button class="btn" type="button">${ICONS.file}ファイルを選択</button>
      <input type="file" id="fileInput" accept=".pdf,application/pdf" hidden>
    </div>
    <div class="ctl">
      <button class="btn" id="go" type="button" disabled>${ICONS.dl}編集したPDFを保存</button>
      <button class="btn ghost" id="resetPages" type="button" disabled>元に戻す</button>
    </div>
    <p class="status" id="status">PDFを選ぶとページのサムネイルが表示されます。左右ボタンで並べ替え、回転ボタンで90°回転、削除ボタンでページを除いてから保存できます。</p>
    <div class="bar" id="bar"><i id="barFill"></i></div>
    <div class="pageGrid" id="pageGrid"></div>
    <div class="results" id="results"></div>
  </div>`;
  if(p.tool==='imgjoin')return `
  <div class="toolBox">
    <div class="drop" id="drop">${ICONS.upload}
      <h2 id="dropTitle">連結する画像をここにドロップ</h2>
      <p>複数まとめてOK。Ctrl+Vで貼り付けもできます。ファイルはアップロードされません</p>
      <button class="btn" type="button">${ICONS.file}ファイルを選択</button>
      <input type="file" id="fileInput" accept="${IMG_ACCEPT}" multiple hidden>
    </div>
    <div class="fileList" id="fileList"></div>
    <div class="ctl">
      <div class="field"><label for="joinDir">つなぐ方向</label>
        <select id="joinDir">
          <option value="vertical" selected>縦につなぐ</option>
          <option value="horizontal">横につなぐ</option>
        </select>
      </div>
      <div class="field"><label for="joinGap">間隔px</label>
        <input type="number" id="joinGap" min="0" max="500" step="1" value="0" style="width:100px">
      </div>
      <div class="field"><label for="joinBg">背景色</label>
        <input type="color" id="joinBg" value="#ffffff" style="width:56px;height:44px;padding:3px;cursor:pointer">
      </div>
      <div class="field"><label for="joinFmt">出力形式</label>
        <select id="joinFmt">
          <option value="png" selected>PNG</option>
          <option value="jpg">JPG</option>
        </select>
      </div>
      <button class="btn" id="go" type="button" disabled>${ICONS.conv}連結する</button>
    </div>
    <p class="status" id="status">画像を2枚以上選んでください。縦連結では幅を、横連結では高さを1枚目に合わせて揃えます。順番は上下ボタンで変えられます。</p>
    <div class="results" id="results"></div>
  </div>`;
  if(p.tool==='palette')return `
  <div class="toolBox">
    <div class="drop" id="drop">${ICONS.upload}
      <h2 id="dropTitle">色を抽出する画像をここにドロップ</h2>
      <p>Ctrl+Vで貼り付けもできます。ファイルはアップロードされません</p>
      <button class="btn" type="button">${ICONS.file}ファイルを選択</button>
      <input type="file" id="fileInput" accept="${IMG_ACCEPT}" hidden>
    </div>
    <div class="ctl">
      <div class="field"><label for="palCount">抽出する色数</label>
        <select id="palCount">
          <option value="5">5色</option>
          <option value="8" selected>8色</option>
          <option value="12">12色</option>
        </select>
      </div>
      <button class="btn" id="go" type="button" disabled>${ICONS.conv}色を抽出する</button>
      <button class="btn ghost" id="copyCss" type="button" disabled>CSS変数をコピー</button>
    </div>
    <p class="status" id="status">画像を選んで「色を抽出する」を押してください。主要色を割合順に表示し、HEX・RGBをクリックでコピーできます。</p>
    <div class="swatchGrid" id="swatches"></div>
    <textarea id="cssOut" rows="6" readonly placeholder="CSS変数がここに表示されます" style="width:100%;margin-top:14px;padding:12px;border:1px solid var(--line);border-radius:12px;background:var(--card);color:var(--ink);font:inherit;line-height:1.7"></textarea>
  </div>`;
  if(p.tool==='pdfpagenum')return singleBody('PDFファイルをここにドロップ','.pdf,application/pdf',`
      <div class="field"><label for="pageNumPos">位置</label>
        <select id="pageNumPos">
          <option value="bottom-center" selected>下・中央</option>
          <option value="bottom-right">下・右</option>
          <option value="bottom-left">下・左</option>
          <option value="top-center">上・中央</option>
          <option value="top-right">上・右</option>
          <option value="top-left">上・左</option>
        </select>
      </div>
      <div class="field"><label for="pageNumStart">開始番号</label>
        <input type="number" id="pageNumStart" min="0" max="100000" step="1" value="1" style="width:100px">
      </div>
      <div class="field"><label for="pageNumFormat">書式</label>
        <select id="pageNumFormat">
          <option value="n" selected>1</option>
          <option value="n-total">1 / 10（現在 / 総数）</option>
          <option value="dash">- 1 -</option>
        </select>
      </div>`,'ページ番号を入れる','PDFを選んで位置・開始番号・書式を指定し、「ページ番号を入れる」を押してください。全ページに番号が追加されます。');
  if(p.tool==='voladj')return singleBody('動画・音声ファイルをここにドロップ',AUDVID_ACCEPT,`
      <div class="field"><label for="volPercent">音量 <span id="volVal">150%</span></label>
        <input type="range" id="volPercent" min="0" max="400" step="5" value="150" style="width:200px" oninput="document.getElementById('volVal').textContent=this.value+'%'">
      </div>
      ${BITRATE_CTL}`,'音量を調整する','動画・音声を選んで音量（0〜400%）を指定し、「音量を調整する」を押してください。動画はMP4、音声はMP3で出力します。大きくしすぎると音が割れることがあります。初回はエンジンの読み込みに少し時間がかかります。');
  if(p.tool==='gifspeed')return singleBody('GIFファイルをここにドロップ','.gif,image/gif',`
      <div class="field"><label for="rate">速度</label>
        <select id="rate">
          <option value="0.5">0.5倍（ゆっくり）</option>
          <option value="1.5" selected>1.5倍</option>
          <option value="2">2倍（速く）</option>
        </select>
      </div>`,'速度を変更する','GIFを選んで速度を指定し、「速度を変更する」を押してください。初回はエンジンの読み込みに少し時間がかかります。');
  if(p.tool==='border')return multiImgBody('画像ファイルをここにドロップ',IMG_ACCEPT,`
      <div class="field"><label for="borderMode">種類</label>
        <select id="borderMode">
          <option value="frame" selected>枠・余白（周囲に均等）</option>
          <option value="square">正方形余白（Instagram用）</option>
        </select>
      </div>
      <div class="field"><label for="borderColor">色</label>
        <input type="color" id="borderColor" value="#ffffff" style="width:56px;height:44px;padding:3px;cursor:pointer">
      </div>
      <div class="field"><label for="borderWidth">太さpx</label>
        <input type="number" id="borderWidth" min="0" max="1000" step="5" value="40" style="width:100px">
      </div>`,'枠・余白を追加する','画像を選んで種類・色・太さを指定してください。複数ファイルのまとめ処理とZIPダウンロードにも対応しています。');
  if(p.tool==='imgadjust')return `
  <div class="toolBox">
    <div class="drop" id="drop">${ICONS.upload}
      <h2 id="dropTitle">色調補正する画像をここにドロップ</h2>
      <p>複数まとめてOK。Ctrl+Vで貼り付けもできます。ファイルはアップロードされません</p>
      <button class="btn" type="button">${ICONS.file}ファイルを選択</button>
      <input type="file" id="fileInput" accept="${IMG_ACCEPT}" multiple hidden>
    </div>
    <div class="fileList" id="fileList"></div>
    <img id="adjPreview" alt="色調補正プレビュー" style="display:none;max-width:100%;max-height:420px;border-radius:14px;margin:14px auto 0">
    <div class="ctl">
      <div class="field"><label for="adjBrightness">明るさ <span id="adjBrightnessVal">100%</span></label>
        <input type="range" id="adjBrightness" min="0" max="200" step="1" value="100" style="width:170px">
      </div>
      <div class="field"><label for="adjContrast">コントラスト <span id="adjContrastVal">100%</span></label>
        <input type="range" id="adjContrast" min="0" max="200" step="1" value="100" style="width:170px">
      </div>
      <div class="field"><label for="adjSaturate">彩度 <span id="adjSaturateVal">100%</span></label>
        <input type="range" id="adjSaturate" min="0" max="300" step="1" value="100" style="width:170px">
      </div>
      <div class="field"><label for="adjTemp">色温度 <span id="adjTempVal">0</span></label>
        <input type="range" id="adjTemp" min="-100" max="100" step="1" value="0" style="width:170px">
      </div>
      <button class="btn" id="go" type="button" disabled>${ICONS.conv}色調補正する</button>
      <button class="btn ghost" id="zipAll" type="button" disabled>${ICONS.dl}ZIPでまとめてダウンロード</button>
    </div>
    <p class="status" id="status">画像を選ぶとプレビューが表示されます。スライダーで明るさ・コントラスト・彩度・色温度（正の値で暖かく、負の値で涼しく）を調整してください。複数ファイルのまとめ処理にも対応しています。</p>
    <div class="bar" id="bar"><i id="barFill"></i></div>
    <div class="results" id="results"></div>
  </div>`;
  if(p.tool==='imgsplit')return multiImgBody('分割する画像をここにドロップ',IMG_ACCEPT,`
      <div class="field"><label for="splitCols">横の分割数（列）</label>
        <input type="number" id="splitCols" min="1" max="10" step="1" value="3" style="width:100px">
      </div>
      <div class="field"><label for="splitRows">縦の分割数（行）</label>
        <input type="number" id="splitRows" min="1" max="10" step="1" value="3" style="width:100px">
      </div>`,'画像を分割する','画像を選んで縦・横の分割数を指定してください。連番PNG（例: photo_r1c1.png）で出力され、ZIPでまとめてダウンロードもできます。');
  if(p.tool==='collage')return `
  <div class="toolBox">
    <div class="drop" id="drop">${ICONS.upload}
      <h2 id="dropTitle">コラージュにする画像をここにドロップ</h2>
      <p>複数まとめてOK。Ctrl+Vで貼り付けもできます。ファイルはアップロードされません</p>
      <button class="btn" type="button">${ICONS.file}ファイルを選択</button>
      <input type="file" id="fileInput" accept="${IMG_ACCEPT}" multiple hidden>
    </div>
    <div class="fileList" id="fileList"></div>
    <div class="ctl">
      <div class="field"><label for="collageCols">列数（0=自動）</label>
        <input type="number" id="collageCols" min="0" max="6" step="1" value="0" style="width:100px">
      </div>
      <div class="field"><label for="collageGap">間隔px</label>
        <input type="number" id="collageGap" min="0" max="100" step="1" value="10" style="width:100px">
      </div>
      <div class="field"><label for="collageBg">背景色</label>
        <input type="color" id="collageBg" value="#ffffff" style="width:56px;height:44px;padding:3px;cursor:pointer">
      </div>
      <button class="btn" id="go" type="button" disabled>${ICONS.conv}コラージュを作る</button>
    </div>
    <p class="status" id="status">画像を2枚以上選んでください。各写真は正方形に中央クロップされてグリッド状に並びます。</p>
    <div class="bar" id="bar"><i id="barFill"></i></div>
    <div class="results" id="results"></div>
  </div>`;
  if(p.tool==='vignette')return multiImgBody('画像ファイルをここにドロップ',IMG_ACCEPT,`
      <div class="field"><label for="vigMode">加工の種類</label>
        <select id="vigMode">
          <option value="vignette" selected>ビネット（四隅を暗く）</option>
          <option value="squareblur">ぼかし背景で正方形化</option>
        </select>
      </div>
      <div class="field"><label for="vigStrength">ビネットの強さ <span id="vigStrengthVal">55</span></label>
        <input type="range" id="vigStrength" min="0" max="100" step="1" value="55" style="width:170px" oninput="document.getElementById('vigStrengthVal').textContent=this.value">
      </div>`,'加工する','画像を選んで加工の種類を指定してください。複数ファイルのまとめ処理とZIPダウンロードにも対応しています。');
  if(p.tool==='thumbnail')return `
  <div class="toolBox">
    <div class="drop" id="drop">${ICONS.upload}
      <h2 id="dropTitle">背景画像をここにドロップ（任意）</h2>
      <p>Ctrl+Vで貼り付けもできます。選ばなければ単色背景になります。ファイルはアップロードされません</p>
      <button class="btn" type="button">${ICONS.file}背景画像を選択</button>
      <input type="file" id="fileInput" accept="${IMG_ACCEPT}" hidden>
    </div>
    <div class="ctl">
      <div class="field" style="flex:1 1 260px"><label for="thumbText">文字（改行で複数行）</label>
        <textarea id="thumbText" rows="2" placeholder="例: 変換ポケット&#10;無料で使える" style="width:100%;padding:10px;border:1px solid var(--line);border-radius:10px;background:var(--card);color:var(--ink);font:inherit"></textarea>
      </div>
      <div class="field"><label for="thumbSize">サイズ</label>
        <select id="thumbSize">
          <option value="1280x720" selected>YouTube 1280×720</option>
          <option value="1080x1080">正方形 1080×1080</option>
          <option value="1080x1350">縦型 1080×1350</option>
          <option value="1200x630">OGP 1200×630</option>
        </select>
      </div>
      <div class="field"><label for="thumbColor">文字色</label>
        <input type="color" id="thumbColor" value="#ffffff" style="width:56px;height:44px;padding:3px;cursor:pointer">
      </div>
      <div class="field"><label for="thumbBg">背景色（画像なし時）</label>
        <input type="color" id="thumbBg" value="#2563eb" style="width:56px;height:44px;padding:3px;cursor:pointer">
      </div>
      <div class="field"><label for="thumbFont">文字サイズ <span id="thumbFontVal">110</span></label>
        <input type="range" id="thumbFont" min="24" max="300" step="2" value="110" style="width:170px" oninput="document.getElementById('thumbFontVal').textContent=this.value">
      </div>
      <div class="field"><label for="thumbPos">文字の位置</label>
        <select id="thumbPos">
          <option value="center" selected>中央</option>
          <option value="top">上</option>
          <option value="bottom">下</option>
        </select>
      </div>
      <div class="field"><label for="thumbDim">背景の暗さ <span id="thumbDimVal">35%</span></label>
        <input type="range" id="thumbDim" min="0" max="90" step="1" value="35" style="width:170px" oninput="document.getElementById('thumbDimVal').textContent=this.value+'%'">
      </div>
      <button class="btn" id="go" type="button">${ICONS.conv}サムネイルを作る</button>
    </div>
    <p class="status" id="status">文字を入力して「サムネイルを作る」を押してください。背景画像は任意です。</p>
    <div class="bar" id="bar"><i id="barFill"></i></div>
    <div class="results" id="results"></div>
  </div>`;
  if(p.tool==='silence')return singleBody('音声・動画ファイルをここにドロップ',AUDVID_ACCEPT,`
      <div class="field"><label for="silenceDb">無音と判定する音量 <span id="silenceDbVal">-40dB</span></label>
        <input type="range" id="silenceDb" min="-60" max="-10" step="1" value="-40" style="width:200px" oninput="document.getElementById('silenceDbVal').textContent=this.value+'dB'">
      </div>
      ${BITRATE_CTL}`,'無音をカットする','音声・動画を選んで「無音をカットする」を押してください。無音区間を詰めたMP3を出力します。小さな声が多い録音ではしきい値を低めにしてください。初回はエンジンの読み込みに少し時間がかかります。');
  if(p.tool==='waveform')return singleBody('音声・動画ファイルをここにドロップ',AUDVID_ACCEPT,`
      <div class="field"><label for="waveSize">画像サイズ</label>
        <select id="waveSize">
          <option value="1280x360" selected>1280×360</option>
          <option value="1920x540">1920×540</option>
          <option value="800x240">800×240</option>
        </select>
      </div>
      <div class="field"><label for="waveColor">波形の色</label>
        <input type="color" id="waveColor" value="#2563eb" style="width:56px;height:44px;padding:3px;cursor:pointer">
      </div>
      <div class="field"><label for="waveBg">背景色</label>
        <input type="color" id="waveBg" value="#ffffff" style="width:56px;height:44px;padding:3px;cursor:pointer">
      </div>`,'波形画像を作る','音声・動画を選んで「波形画像を作る」を押してください。波形のPNG画像を出力します。初回はエンジンの読み込みに少し時間がかかります。');
  if(p.tool==='subtitle')return `
  <div class="toolBox">
    <div class="drop" id="drop">${ICONS.upload}
      <h2 id="dropTitle">動画ファイルをここにドロップ</h2>
      <p>Ctrl+Vで貼り付けもできます。ファイルはアップロードされません</p>
      <button class="btn" type="button">${ICONS.file}動画を選択</button>
      <input type="file" id="fileInput" accept="video/*,.mp4,.mov,.webm,.mkv,.avi,.m4v" hidden>
    </div>
    <div class="ctl">
      <div class="field"><label for="srtInput">SRT字幕ファイル</label>
        <input type="file" id="srtInput" accept=".srt,text/plain">
      </div>
      <button class="btn" id="go" type="button" disabled>${ICONS.conv}字幕を焼き付ける</button>
    </div>
    <p class="status" id="status">動画とSRT字幕ファイルを選んでください。文字起こしツールで作った字幕SRTも使えます。日本語字幕はフォントの都合で文字化けする場合があります。初回はエンジンの読み込みに少し時間がかかります。</p>
    <div class="bar" id="bar"><i id="barFill"></i></div>
    <div class="results" id="results"></div>
  </div>`;
  if(p.tool==='vreverse')return singleBody('動画ファイルをここにドロップ','video/*,.mp4,.mov,.webm,.mkv,.avi,.m4v','','逆再生する','動画を選んで「逆再生する」を押してください。映像と音声を逆再生したMP4を出力します。長い動画はメモリを多く使うため、短い動画がおすすめです。初回はエンジンの読み込みに少し時間がかかります。');
  if(p.tool==='pdfsplit')return `
  <div class="toolBox">
    <div class="drop" id="drop">${ICONS.upload}
      <h2 id="dropTitle">分割するPDFをここにドロップ</h2>
      <p>Ctrl+Vで貼り付けもできます。ファイルはアップロードされません</p>
      <button class="btn" type="button">${ICONS.file}ファイルを選択</button>
      <input type="file" id="fileInput" accept=".pdf,application/pdf" hidden>
    </div>
    <div class="ctl">
      <button class="btn" id="go" type="button" disabled>${ICONS.conv}1ページずつ分割する</button>
      <button class="btn ghost" id="zipAll" type="button" disabled>${ICONS.dl}ZIPでまとめてダウンロード</button>
    </div>
    <p class="status" id="status">PDFを選んで「1ページずつ分割する」を押してください。連番PDFで出力されます。</p>
    <div class="bar" id="bar"><i id="barFill"></i></div>
    <div class="results" id="results"></div>
  </div>`;
  if(p.tool==='pdfmeta')return `
  <div class="toolBox">
    <div class="drop" id="drop">${ICONS.upload}
      <h2 id="dropTitle">PDFファイルをここにドロップ</h2>
      <p>Ctrl+Vで貼り付けもできます。ファイルはアップロードされません</p>
      <button class="btn" type="button">${ICONS.file}ファイルを選択</button>
      <input type="file" id="fileInput" accept=".pdf,application/pdf" hidden>
    </div>
    <div class="ctl">
      <div class="field" style="flex:1 1 200px"><label for="metaTitle">タイトル</label>
        <input type="text" id="metaTitle" placeholder="文書のタイトル" style="width:100%">
      </div>
      <div class="field" style="flex:1 1 200px"><label for="metaAuthor">作者</label>
        <input type="text" id="metaAuthor" placeholder="作者名" style="width:100%">
      </div>
      <div class="field" style="flex:1 1 200px"><label for="metaSubject">件名</label>
        <input type="text" id="metaSubject" placeholder="件名" style="width:100%">
      </div>
      <div class="field" style="flex:1 1 200px"><label for="metaKeywords">キーワード（カンマ区切り）</label>
        <input type="text" id="metaKeywords" placeholder="例: 見積書, 2026年" style="width:100%">
      </div>
      <button class="btn" id="go" type="button" disabled>${ICONS.conv}メタデータを保存する</button>
    </div>
    <p class="status" id="status">PDFを選ぶと現在のメタデータが表示されます。書き換えて「メタデータを保存する」を押してください。空欄にするとその情報は削除されます。</p>
    <div class="bar" id="bar"><i id="barFill"></i></div>
    <div class="results" id="results"></div>
  </div>`;
  if(p.tool==='sharpen')return multiImgBody('鮮明化する画像をここにドロップ',IMG_ACCEPT,`
      <div class="field"><label for="sharpenAmt">シャープの強さ <span id="sharpenAmtVal">100</span></label>
        <input type="range" id="sharpenAmt" min="0" max="300" step="10" value="100" style="width:200px" oninput="document.getElementById('sharpenAmtVal').textContent=this.value">
      </div>`,'鮮明化する','画像を選んで強さを指定してください。複数ファイルのまとめ処理とZIPダウンロードにも対応しています。');
  if(p.tool==='duotone')return multiImgBody('デュオトーンにする画像をここにドロップ',IMG_ACCEPT,`
      <div class="field"><label for="duoDark">暗部の色</label>
        <input type="color" id="duoDark" value="#1e1b4b" style="width:56px;height:44px;padding:3px;cursor:pointer">
      </div>
      <div class="field"><label for="duoLight">明部の色</label>
        <input type="color" id="duoLight" value="#fef3c7" style="width:56px;height:44px;padding:3px;cursor:pointer">
      </div>`,'デュオトーンにする','画像を選んで2色を指定してください。複数ファイルのまとめ処理とZIPダウンロードにも対応しています。');
  if(p.tool==='pixel')return multiImgBody('ドット絵にする画像をここにドロップ',IMG_ACCEPT,`
      <div class="field"><label for="pixelDots">横のドット数</label>
        <input type="number" id="pixelDots" min="8" max="400" step="1" value="64" style="width:110px">
      </div>`,'ドット絵にする','画像を選んで横のドット数を指定してください。少なくするほど粗くレトロになります。複数ファイルのまとめ処理にも対応しています。');
  if(p.tool==='ascii')return multiImgBody('アスキーアートにする画像をここにドロップ',IMG_ACCEPT,`
      <div class="field"><label for="asciiCols">横の文字数</label>
        <input type="number" id="asciiCols" min="20" max="240" step="10" value="100" style="width:110px">
      </div>
      <div class="field"><label for="asciiInvert">背景</label>
        <select id="asciiInvert">
          <option value="" selected>白背景・黒文字</option>
          <option value="1">黒背景・白文字</option>
        </select>
      </div>`,'アスキーアートにする','画像を選んでください。テキスト（TXT）と画像（PNG）の両方を出力します。複数ファイルのまとめ処理にも対応しています。');
  if(p.tool==='gifhq')return singleBody('動画ファイルをここにドロップ','video/*,.mp4,.mov,.webm,.mkv,.avi,.m4v',`
      <div class="field"><label for="gifFps">fps（なめらかさ）</label>
        <select id="gifFps">
          <option value="8">8fps（軽量）</option>
          <option value="10">10fps</option>
          <option value="12" selected>12fps（標準）</option>
          <option value="15">15fps</option>
          <option value="20">20fps</option>
          <option value="24">24fps（なめらか）</option>
        </select>
      </div>
      <div class="field"><label for="gifWidth">幅px</label>
        <select id="gifWidth">
          <option value="320">320px（軽量）</option>
          <option value="480">480px</option>
          <option value="640" selected>640px（標準）</option>
          <option value="800">800px</option>
          <option value="960">960px（大きく）</option>
        </select>
      </div>`,'GIFを作る','動画を選んでfpsと幅を指定してください。パレット最適化で色のきれいなGIFを作ります。長い動画は容量が大きくなるため、短い動画がおすすめです。初回はエンジンの読み込みに少し時間がかかります。');
  if(p.tool==='audioeq')return singleBody('音声・動画ファイルをここにドロップ',AUDVID_ACCEPT,`
      <div class="field"><label for="eqPreset">プリセット</label>
        <select id="eqPreset">
          <option value="bass" selected>低音ブースト</option>
          <option value="treble">高音強調</option>
          <option value="voice">声・ボーカル強調</option>
          <option value="flat">ドンシャリ（低音＋高音）</option>
        </select>
      </div>
      ${BITRATE_CTL}`,'イコライザーをかける','音声・動画を選んでプリセットを指定してください。MP3で出力します。初回はエンジンの読み込みに少し時間がかかります。');
  if(p.tool==='reverb')return singleBody('音声・動画ファイルをここにドロップ',AUDVID_ACCEPT,`
      <div class="field"><label for="reverbPreset">残響の種類</label>
        <select id="reverbPreset">
          <option value="small">小さな部屋</option>
          <option value="hall" selected>ホール</option>
          <option value="echo">エコー（やまびこ）</option>
          <option value="cave">洞窟</option>
        </select>
      </div>
      ${BITRATE_CTL}`,'リバーブをかける','音声・動画を選んで残響の種類を指定してください。MP3で出力します。初回はエンジンの読み込みに少し時間がかかります。');
  if(p.tool==='videofade')return singleBody('動画ファイルをここにドロップ','video/*,.mp4,.mov,.webm,.mkv,.avi,.m4v',`
      <div class="field"><label for="fadeIn">フェードイン秒数</label>
        <input type="number" id="fadeIn" min="0" max="10" step="0.5" value="1" style="width:100px">
      </div>
      <div class="field"><label for="fadeOut">フェードアウト秒数</label>
        <input type="number" id="fadeOut" min="0" max="10" step="0.5" value="1" style="width:100px">
      </div>`,'フェードをかける','動画を選んで秒数を指定してください。映像と音声の両方にフェードがかかります。初回はエンジンの読み込みに少し時間がかかります。');
  if(p.tool==='pdfbooklet')return singleBody('PDFファイルをここにドロップ','.pdf,application/pdf',`
      <div class="field"><label for="bookletMode">面付けの方法</label>
        <select id="bookletMode">
          <option value="order" selected>ページ順の並べ替え（プリンタの小冊子印刷用）</option>
          <option value="2up">2アップ面付け（A4横に2ページずつ配置）</option>
        </select>
      </div>`,'小冊子用に面付けする','4ページ以上のPDFを選んでください。ページ数が4の倍数でない場合は白紙が補われます。両面印刷（短辺綴じ）して折れば中綴じ冊子になります。');
  if(p.tool==='pdfcrop')return singleBody('PDFファイルをここにドロップ','.pdf,application/pdf',`
      <div class="field"><label for="cropAll">四辺まとめて %</label>
        <input type="number" id="cropAll" min="0" max="45" step="1" value="5" style="width:90px" oninput="for(const id of ['cropL','cropR','cropT','cropB'])document.getElementById(id).value=this.value">
      </div>
      <div class="field"><label for="cropL">左 %</label>
        <input type="number" id="cropL" min="0" max="45" step="1" value="5" style="width:80px">
      </div>
      <div class="field"><label for="cropR">右 %</label>
        <input type="number" id="cropR" min="0" max="45" step="1" value="5" style="width:80px">
      </div>
      <div class="field"><label for="cropT">上 %</label>
        <input type="number" id="cropT" min="0" max="45" step="1" value="5" style="width:80px">
      </div>
      <div class="field"><label for="cropB">下 %</label>
        <input type="number" id="cropB" min="0" max="45" step="1" value="5" style="width:80px">
      </div>`,'余白をカットする','PDFを選んで、切り取る余白を上下左右それぞれ%で指定してください。全ページに同じ割合で適用されます。');
  if(p.tool==='texttools')return `
  <div class="toolBox">
    <div class="ctl" style="align-items:flex-start">
      <div class="field" style="flex:1 1 320px"><label for="ttIn">入力テキスト</label>
        <textarea id="ttIn" rows="10" placeholder="ここにテキストを貼り付けてください" style="width:100%;padding:10px;border:1px solid var(--line);border-radius:10px;background:var(--card);color:var(--ink);font:inherit"></textarea>
      </div>
      <div class="field" style="flex:1 1 320px"><label for="ttOut">結果</label>
        <textarea id="ttOut" rows="10" readonly placeholder="結果がここに表示されます" style="width:100%;padding:10px;border:1px solid var(--line);border-radius:10px;background:var(--card);color:var(--ink);font:inherit"></textarea>
      </div>
    </div>
    <div class="ctl">
      <button class="btn ghost" type="button" data-tt="dedupe">重複行を削除</button>
      <button class="btn ghost" type="button" data-tt="sort">行をソート（昇順）</button>
      <button class="btn ghost" type="button" data-tt="sortdesc">行をソート（降順）</button>
      <button class="btn ghost" type="button" data-tt="number">行番号を付ける</button>
      <button class="btn ghost" type="button" data-tt="nonumber">行番号を外す</button>
      <button class="btn ghost" type="button" data-tt="trim">行頭・行末の空白削除</button>
      <button class="btn ghost" type="button" data-tt="blank">空行を削除</button>
      <button class="btn ghost" type="button" data-tt="zen2han">全角→半角</button>
      <button class="btn ghost" type="button" data-tt="han2zen">半角→全角</button>
      <button class="btn ghost" type="button" data-tt="upper">大文字に</button>
      <button class="btn ghost" type="button" data-tt="lower">小文字に</button>
      <button class="btn ghost" type="button" data-tt="reverse">行の順序を逆に</button>
    </div>
    <div class="ctl">
      <button class="btn" id="ttCopy" type="button">${ICONS.dl}結果をコピー</button>
      <button class="btn ghost" id="ttDl" type="button">${ICONS.dl}TXTでダウンロード</button>
      <button class="btn ghost" id="ttSwap" type="button">結果を入力に戻す</button>
    </div>
    <p class="status" id="status">テキストを貼り付けて、整形ボタンを押してください。入力内容は送信されません。</p>
  </div>`;
  if(p.tool==='rotfree')return multiImgBody('回転する画像をここにドロップ',IMG_ACCEPT,`
      <div class="field"><label for="rotAngle">回転角度 <span id="rotAngleVal">15</span>°</label>
        <input type="range" id="rotAngle" min="-180" max="180" step="1" value="15" style="width:200px" oninput="document.getElementById('rotAngleVal').textContent=this.value">
      </div>
      <div class="field"><label for="rotBgMode">余白の背景</label>
        <select id="rotBgMode">
          <option value="transparent" selected>透明</option>
          <option value="color">色を指定</option>
        </select>
      </div>
      <div class="field"><label for="rotBg">背景色</label>
        <input type="color" id="rotBg" value="#ffffff" style="width:56px;height:44px;padding:3px;cursor:pointer">
      </div>`,'回転する','画像を選んで角度を指定してください。正の値で時計回り、負の値で反時計回りに回転します。複数ファイルのまとめ処理にも対応しています。');
  if(p.tool==='flip')return multiImgBody('反転する画像をここにドロップ',IMG_ACCEPT,`
      <div class="field"><label for="flipDir">反転の向き</label>
        <select id="flipDir">
          <option value="h" selected>左右反転（鏡像）</option>
          <option value="v">上下反転</option>
        </select>
      </div>`,'反転する','画像を選んで向きを指定してください。複数ファイルのまとめ処理とZIPダウンロードにも対応しています。');
  if(p.tool==='partcolor')return multiImgBody('部分カラーにする画像をここにドロップ',IMG_ACCEPT,`
      <div class="field"><label for="partX">中心の横位置 <span id="partXVal">50</span>%</label>
        <input type="range" id="partX" min="0" max="100" step="1" value="50" style="width:160px" oninput="document.getElementById('partXVal').textContent=this.value">
      </div>
      <div class="field"><label for="partY">中心の縦位置 <span id="partYVal">50</span>%</label>
        <input type="range" id="partY" min="0" max="100" step="1" value="50" style="width:160px" oninput="document.getElementById('partYVal').textContent=this.value">
      </div>
      <div class="field"><label for="partR">円の大きさ <span id="partRVal">35</span>%</label>
        <input type="range" id="partR" min="5" max="100" step="1" value="35" style="width:160px" oninput="document.getElementById('partRVal').textContent=this.value">
      </div>`,'部分カラーにする','円の中だけカラーで残り、他はモノクロになります。中心位置と円の大きさを調整してください。');
  if(p.tool==='tone')return multiImgBody('ガンマ調整する画像をここにドロップ',IMG_ACCEPT,`
      <div class="field"><label for="gamma">ガンマ値 <span id="gammaVal">1.4</span></label>
        <input type="range" id="gamma" min="0.2" max="3" step="0.1" value="1.4" style="width:200px" oninput="document.getElementById('gammaVal').textContent=Number(this.value).toFixed(1)">
      </div>`,'ガンマ調整する','ガンマ値を1より大きくすると明るく、小さくすると暗く引き締まります。複数ファイルのまとめ処理にも対応しています。');
  if(p.tool==='snapshot')return singleBody('動画ファイルをここにドロップ','video/*,.mp4,.mov,.webm,.mkv,.avi,.m4v',`
      <div class="field" style="flex:1 1 260px"><label for="snapTimes">切り出す秒数（カンマ区切りで複数可）</label>
        <input type="text" id="snapTimes" value="1" placeholder="例: 1, 3.5, 10" style="width:100%">
      </div>`,'スクリーンショットを撮る','動画を選んで、切り出したい場面の秒数を指定してください。複数指定するとまとめてPNGで出力し、ZIPでも保存できます。',
      '<div class="framesGrid" id="snapGrid"></div><div class="ctl"><button class="btn ghost" id="zipAll" type="button" disabled>'+ICONS.dl+'ZIPでまとめてダウンロード</button></div>');
  if(p.tool==='speedpitch')return singleBody('音声・動画ファイルをここにドロップ',AUDVID_ACCEPT,`
      <div class="field"><label for="spRate">速度・ピッチ倍率 <span id="spRateVal">1.25</span>倍</label>
        <input type="range" id="spRate" min="0.5" max="2" step="0.05" value="1.25" style="width:200px" oninput="document.getElementById('spRateVal').textContent=Number(this.value).toFixed(2)">
      </div>
      ${BITRATE_CTL}`,'速度＋ピッチを変更','倍率を指定してください。速くすると声も高く、遅くすると低くなります。初回はエンジンの読み込みに少し時間がかかります。');
  if(p.tool==='channel')return singleBody('音声・動画ファイルをここにドロップ',AUDVID_ACCEPT,`
      <div class="field"><label for="channelMode">変換の種類</label>
        <select id="channelMode">
          <option value="mono" selected>ステレオ → モノラル</option>
          <option value="stereo">モノラル → ステレオ</option>
          <option value="swap">左右チャンネル入れ替え</option>
          <option value="left">左の音を両耳に複製</option>
          <option value="right">右の音を両耳に複製</option>
        </select>
      </div>
      ${BITRATE_CTL}`,'チャンネル変換する','変換の種類を選んでください。MP3で出力します。初回はエンジンの読み込みに少し時間がかかります。');
  if(p.tool==='pdfimages')return singleBody('PDFファイルをここにドロップ','.pdf,application/pdf','','画像を抽出する','PDFを選んで「画像を抽出する」を押してください。埋め込まれた画像を元の画質のまま取り出します。',
      '<div class="framesGrid" id="imgGrid"></div><div class="ctl"><button class="btn ghost" id="zipAll" type="button" disabled>'+ICONS.dl+'ZIPでまとめてダウンロード</button></div>');
  if(p.tool==='pdfblank')return singleBody('PDFファイルをここにドロップ','.pdf,application/pdf',`
      <div class="field"><label for="blankMode">操作</label>
        <select id="blankMode" onchange="var a=this.value==='add';document.getElementById('blankPosField').style.display=a?'':'none';document.getElementById('blankCountField').style.display=a?'':'none'">
          <option value="remove" selected>空白ページを検出して削除</option>
          <option value="add">白紙ページを追加</option>
        </select>
      </div>
      <div class="field" id="blankPosField" style="display:none"><label for="blankPos">追加する位置</label>
        <select id="blankPos">
          <option value="end" selected>末尾に追加</option>
          <option value="start">先頭に追加</option>
          <option value="each">各ページの後ろに追加</option>
        </select>
      </div>
      </div>
      <div class="field" id="blankCountField" style="display:none"><label for="blankCount">追加する枚数</label>
        <input type="number" id="blankCount" min="1" max="50" step="1" value="1" style="width:90px">
      </div>`,'実行する','「空白ページを検出して削除」は各ページを描画して白さで判定します。白紙追加は1ページ目のサイズで追加します。');
  if(p.tool==='barcode')return `
  <div class="toolBox">
    <div class="ctl">
      <div class="field" style="flex:1 1 240px"><label for="bcText">コードの内容</label>
        <input type="text" id="bcText" value="490123456789" placeholder="例: 490123456789（JANは12桁でOK）" style="width:100%">
      </div>
      <div class="field"><label for="bcFormat">規格</label>
        <select id="bcFormat">
          <option value="EAN13" selected>JANコード（EAN-13）</option>
          <option value="EAN8">EAN-8（短縮JAN）</option>
          <option value="CODE128">CODE128（英数字）</option>
          <option value="CODE39">CODE39（英数字・記号）</option>
        </select>
      </div>
      <div class="field"><label for="bcHeight">バーの高さ <span id="bcHeightVal">80</span>px</label>
        <input type="range" id="bcHeight" min="30" max="200" step="5" value="80" style="width:160px" oninput="document.getElementById('bcHeightVal').textContent=this.value">
      </div>
      <label class="checkField"><input type="checkbox" id="bcShowText" checked>数字を表示</label>
    </div>
    <div style="text-align:center;margin-top:22px;padding:18px;border:1px solid var(--line);border-radius:14px;background:#fff;overflow-x:auto">
      <svg id="bcSvg" role="img" aria-label="バーコードプレビュー"></svg>
    </div>
    <div class="ctl">
      <button class="btn" id="bcPng" type="button">${ICONS.dl}PNGでダウンロード</button>
      <button class="btn ghost" id="bcSvgDl" type="button">${ICONS.dl}SVGでダウンロード</button>
    </div>
    <p class="status" id="status">内容を入力すると自動で生成されます。JANコードは12桁入力でチェックデジット（13桁目）を自動計算します。入力内容は送信されません。</p>
  </div>`;
  if(p.tool==='calendar')return `
  <div class="toolBox">
    <div class="ctl">
      <div class="field"><label for="calYear">年</label>
        <input type="number" id="calYear" min="1900" max="2100" step="1" style="width:110px">
      </div>
      <div class="field"><label for="calMonth">月</label>
        <select id="calMonth">${[1,2,3,4,5,6,7,8,9,10,11,12].map(m=>`<option value="${m}">${m}月</option>`).join('')}</select>
      </div>
      <div class="field" style="flex:1 1 200px"><label for="calTitle">タイトル（任意）</label>
        <input type="text" id="calTitle" placeholder="例: 2027年1月の予定" style="width:100%">
      </div>
      <div class="field"><label for="calColor">テーマカラー</label>
        <input type="color" id="calColor" value="#2563eb" style="width:56px;height:44px;padding:3px;cursor:pointer">
      </div>
      <label class="checkField"><input type="checkbox" id="calHoliday" checked>日本の祝日を表示</label>
      <label class="checkField"><input type="checkbox" id="calMonStart">月曜始まり</label>
    </div>
    <div style="text-align:center;margin-top:22px">
      <canvas id="calCanvas" style="max-width:100%;height:auto;border:1px solid var(--line);border-radius:14px;background:#fff"></canvas>
    </div>
    <div class="ctl">
      <button class="btn" id="calDl" type="button">${ICONS.dl}PNGでダウンロード</button>
    </div>
    <p class="status" id="status">年月を選ぶと自動で描画されます。祝日は簡易計算のため、振替休日や国民の休日は一部反映されない場合があります。</p>
  </div>`;
  if(p.tool==='namecard')return `
  <div class="toolBox">
    <div class="ctl">
      <div class="field" style="flex:1 1 180px"><label for="ncName">名前</label>
        <input type="text" id="ncName" value="変換 太郎" placeholder="山田 太郎" style="width:100%">
      </div>
      <div class="field" style="flex:1 1 180px"><label for="ncRole">肩書き・会社名</label>
        <input type="text" id="ncRole" value="変換ポケット 開発担当" placeholder="株式会社○○ 営業部" style="width:100%">
      </div>
      <div class="field" style="flex:1 1 200px"><label for="ncContact">連絡先（改行で複数行）</label>
        <textarea id="ncContact" rows="3" style="width:100%;padding:11px 14px;border:1.5px solid var(--line);border-radius:11px;font-size:15px;font-family:inherit;background:#fff">090-1234-5678
taro@example.com
convert-pocket.github.io</textarea>
      </div>
    </div>
    <div class="ctl">
      <div class="field"><label for="ncTemplate">デザイン</label>
        <select id="ncTemplate">
          <option value="blue" selected>ブルー（左帯）</option>
          <option value="minimal">ミニマル（白・細線）</option>
          <option value="dark">ダーク</option>
          <option value="green">グリーン（下帯）</option>
        </select>
      </div>
      <div class="field"><label for="ncColor">アクセントカラー</label>
        <input type="color" id="ncColor" value="#2563eb" style="width:56px;height:44px;padding:3px;cursor:pointer">
      </div>
    </div>
    <div style="text-align:center;margin-top:22px">
      <canvas id="ncCanvas" style="max-width:100%;height:auto;border:1px solid var(--line);border-radius:10px;background:#fff"></canvas>
    </div>
    <div class="ctl">
      <button class="btn" id="ncDl" type="button">${ICONS.dl}名刺PNGをダウンロード</button>
      <button class="btn ghost" id="ncSheet" type="button">${ICONS.dl}A4印刷シート（10枚）をダウンロード</button>
    </div>
    <p class="status" id="status">入力すると自動で描画されます。名刺サイズは91×55mm（300dpi相当）です。A4シートは切り取り線付きで10枚面付けされます。入力内容は送信されません。</p>
  </div>`;
  return null;
}
function specialScript(p){
  if(p.tool==='pair')return pairScript(p);
  if(p.tool==='compare')return `
<script type="module">
${COMMON_JS}
let beforeUrl='',afterUrl='';
function setPos(pct){
  pct=Math.max(0,Math.min(100,pct));
  $('#cmpRange').value=pct;
  $('#cmpAfter').style.clipPath='inset(0 0 0 '+pct+'%)';
  $('#cmpLine').style.left=pct+'%';
  $('#cmpHandle').style.left=pct+'%';
}
function syncStage(){
  const ready=beforeUrl&&afterUrl;
  $('#cmpStage').style.display=ready?'':'none';
  if(ready){setPos(parseFloat($('#cmpRange').value)||50);setStatus('スライダーや画像上のドラッグで、変換前後の境界を動かして比べられます。')}
  else if(beforeUrl||afterUrl)setStatus('もう1枚の画像も選んでください。');
}
function loadInto(file,which){
  if(!file)return;
  if(!file.type.startsWith('image/')){toast('画像ファイルを選んでください: '+file.name);return}
  const url=URL.createObjectURL(file);
  if(which==='before'){if(beforeUrl)URL.revokeObjectURL(beforeUrl);beforeUrl=url;$('#cmpBefore').src=url;$('#beforeTitle').textContent=file.name}
  else{if(afterUrl)URL.revokeObjectURL(afterUrl);afterUrl=url;$('#cmpAfter').src=url;$('#afterTitle').textContent=file.name}
  syncStage();
}
function wireOne(dropEl,inputEl,which){
  dropEl.onclick=e=>{if(e.target.tagName!=='INPUT')inputEl.click()};
  inputEl.onchange=()=>{loadInto(inputEl.files[0],which);inputEl.value=''};
  ['dragover','dragenter'].forEach(ev=>dropEl.addEventListener(ev,e=>{e.preventDefault();dropEl.classList.add('over')}));
  ['dragleave','drop'].forEach(ev=>dropEl.addEventListener(ev,e=>{e.preventDefault();dropEl.classList.remove('over')}));
  dropEl.addEventListener('drop',e=>loadInto(e.dataTransfer.files[0],which));
}
wireOne($('#dropBefore'),$('#beforeInput'),'before');
wireOne($('#dropAfter'),$('#afterInput'),'after');
document.addEventListener('paste',e=>{
  const fs=[...((e.clipboardData&&e.clipboardData.files)||[])].filter(f=>f.type.startsWith('image/'));
  if(!fs.length)return;
  e.preventDefault();
  if(fs[0])loadInto(fs[0],beforeUrl?'after':'before');
  if(fs[1])loadInto(fs[1],'after');
});
$('#cmpRange').addEventListener('input',e=>setPos(parseFloat(e.target.value)||0));
const stage=$('#cmpStage');
let dragging=false;
function stagePos(e){const r=stage.getBoundingClientRect();setPos((e.clientX-r.left)/r.width*100)}
stage.addEventListener('pointerdown',e=>{dragging=true;stage.setPointerCapture(e.pointerId);stagePos(e)});
stage.addEventListener('pointermove',e=>{if(dragging)stagePos(e)});
['pointerup','pointercancel'].forEach(ev=>stage.addEventListener(ev,()=>{dragging=false}));
$('#cmpSwap').onclick=()=>{
  [beforeUrl,afterUrl]=[afterUrl,beforeUrl];
  if(beforeUrl)$('#cmpBefore').src=beforeUrl;
  if(afterUrl)$('#cmpAfter').src=afterUrl;
  const t=$('#beforeTitle').textContent;$('#beforeTitle').textContent=$('#afterTitle').textContent;$('#afterTitle').textContent=t;
  syncStage();
};
<\/script>`;
  if(p.tool==='imgcompress')return `
<script src="https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js"><\/script>
<script src="https://cdn.jsdelivr.net/npm/heic2any@0.0.4/dist/heic2any.min.js"><\/script>
<script src="https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js"><\/script>
<script type="module">
import {convertFile} from '../assets/engine.js';
${COMMON_JS}
const FROM=${JSON.stringify(p.from)};
let files=[],results=[];
function syncMode(){
  const lossy=$('#compMode').value==='lossy';
  $('#compFmtField').style.display=lossy?'':'none';
  $('#qualityField').style.display=lossy?'':'none';
}
$('#compMode').onchange=syncMode;syncMode();
$('#quality').oninput=()=>{$('#qualityVal').textContent=$('#quality').value};
wireDrop($('#drop'),$('#fileInput'),fs=>{
  for(const f of fs){
    const ext=(f.name.split('.').pop()||'').toLowerCase();
    if(!FROM.includes(ext)){toast('対応していない形式です: '+f.name);continue}
    files.push(f);
  }
  renderFiles();
});
function renderFiles(){
  $('#fileList').innerHTML=files.map((f,i)=>'<div class="fileRow"><span class="name">'+escHtml(f.name)+'</span><span class="sub">'+fmtSize(f.size)+'</span><span class="sp"></span><button class="iconbtn" data-del="'+i+'" title="削除"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6L6 18M6 6l12 12"/></svg></button></div>').join('');
  document.querySelectorAll('[data-del]').forEach(b=>b.onclick=()=>{files.splice(+b.dataset.del,1);renderFiles()});
  $('#go').disabled=!files.length;
  if(files.length)setStatus(files.length+' 件の画像を選択中。圧縮方式を選んで「圧縮する」を押してください。');
}
$('#go').onclick=async()=>{if(window.cpAskNotify)cpAskNotify();
  const btn=$('#go');btn.disabled=true;results=[];$('#results').innerHTML='';$('#zipAll').disabled=true;
  const compMode=$('#compMode').value;
  let ok=0,before=0,after=0;
  for(let i=0;i<files.length;i++){
    setStatus('圧縮中… '+(i+1)+' / '+files.length+' 件目'+(compMode==='lossless'?'（可逆圧縮の最適化には少し時間がかかります）':''));
    try{
      const out=await convertFile(files[i],'compress',{
        onProgress:p=>setProgress((i+p)/files.length),
        onStatus:m=>setStatus(m),
        compMode,compFormat:$('#compFormat').value,quality:$('#quality').value,
      });
      for(const r of out){
        results.push(r);before+=files[i].size;after+=r.blob.size;
        const ratio=files[i].size?Math.round((1-r.blob.size/files[i].size)*100):0;
        const row=document.createElement('div');row.className='fileRow';
        row.innerHTML='<span class="name">'+escHtml(r.name)+'</span><span class="sub">'+fmtSize(files[i].size)+' → '+fmtSize(r.blob.size)+(ratio>0?'（'+ratio+'%削減）':ratio<0?'（'+(-ratio)+'%増加）':'（同じ容量）')+'</span><span class="sp"></span>';
        const b=document.createElement('button');b.className='btn';b.style.padding='9px 18px';b.style.fontSize='14px';
        b.innerHTML='${ICONS.dl}ダウンロード';b.onclick=()=>download(r.blob,r.name);
        row.appendChild(b);$('#results').appendChild(row);
      }
      ok++;
      if(window.cpNotifyDone)cpNotifyDone();if(window.gtag)gtag('event','conversion',{conversion_pair:(files[i].name.split('.').pop()||'').toLowerCase()+'>compress-'+compMode});
    }catch(e){
      setStatus('エラー: '+(e.message||'圧縮に失敗しました'));
      toast(e.message||'圧縮に失敗しました');
    }
  }
  hideProgress();
  const totalRatio=before?Math.round((1-after/before)*100):0;
  setStatus(ok+' / '+files.length+' 件の圧縮が完了しました。合計 '+fmtSize(before)+' → '+fmtSize(after)+(totalRatio>0?'（'+totalRatio+'%削減）':''));
  $('#zipAll').disabled=!results.length;
  btn.disabled=false;
};
$('#zipAll').onclick=async()=>{
  const zip=new JSZip();
  for(const r of results)zip.file(r.name,r.blob);
  download(await zip.generateAsync({type:'blob'}),'compressed.zip');
};
<\/script>`;
  if(p.tool==='compressor')return `
<script type="module">
import {convertFile} from '../assets/engine.js';
${COMMON_JS}
let file=null;
wireDrop($('#drop'),$('#fileInput'),fs=>{
  if(!fs[0])return;
  const ext=(fs[0].name.split('.').pop()||'').toLowerCase();
  if(!['mp4','mov','webm','mkv','avi','m4v','wmv','flv','mpeg','mpg','3gp'].includes(ext)&&!fs[0].type.startsWith('video/')){toast('対応していない形式です: '+fs[0].name);return}
  file=fs[0];
  $('#dropTitle').textContent=file.name+'（'+fmtSize(file.size)+'）';
  $('#go').disabled=false;
  setStatus('解像度を選んで「圧縮する」を押してください。');
});
$('#go').onclick=async()=>{if(window.cpAskNotify)cpAskNotify();
  if(!file)return;
  const btn=$('#go');btn.disabled=true;$('#results').innerHTML='';
  const target=$('#res').value;
  try{
    setStatus('圧縮中…');
    const out=await convertFile(file,target,{onProgress:setProgress,onStatus:setStatus,crf:$('#crf').value});
    hideProgress();
    const r=out[0];
    const ratio=file.size?Math.round((1-r.blob.size/file.size)*100):0;
    setStatus('圧縮完了: '+fmtSize(file.size)+' → '+fmtSize(r.blob.size)+(ratio>0?'（'+ratio+'%削減）':''));
    const row=document.createElement('div');row.className='fileRow';
    row.innerHTML='<span class="name">'+escHtml(r.name)+'</span><span class="sub">'+fmtSize(r.blob.size)+'</span><span class="sp"></span>';
    const b=document.createElement('button');b.className='btn';b.style.padding='9px 18px';b.style.fontSize='14px';
    b.innerHTML='${ICONS.dl}ダウンロード';b.onclick=()=>download(r.blob,r.name);
    row.appendChild(b);$('#results').appendChild(row);
    if(window.cpNotifyDone)cpNotifyDone();if(window.gtag)gtag('event','conversion',{conversion_pair:'video>'+target});
  }catch(e){
    hideProgress();setStatus('エラー: '+(e.message||'圧縮に失敗しました'));toast(e.message||'圧縮に失敗しました');
  }
  btn.disabled=false;
};
<\/script>`;
  if(p.tool==='frames')return `
<script src="https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js"><\/script>
<script type="module">
${COMMON_JS}
const FRAMES_MAX=300;
let file=null,framesResults=[];
wireDrop($('#drop'),$('#fileInput'),fs=>{
  if(!fs[0])return;
  const ext=(fs[0].name.split('.').pop()||'').toLowerCase();
  if(!['mp4','webm','mov','m4v'].includes(ext)&&!fs[0].type.startsWith('video/')){toast('対応していない形式です: '+fs[0].name);return}
  file=fs[0];
  $('#dropTitle').textContent=file.name+'（'+fmtSize(file.size)+'）';
  $('#go').disabled=false;
  setStatus('抽出間隔を選んで「フレームを抽出」を押してください。');
});
function fmtTime(t){const m=Math.floor(t/60),sec=t-m*60;return m+':'+sec.toFixed(1).padStart(4,'0')}
$('#go').onclick=async()=>{if(window.cpAskNotify)cpAskNotify();
  if(!file)return;
  const btn=$('#go');btn.disabled=true;$('#zipAll').disabled=true;
  for(const r of framesResults)URL.revokeObjectURL(r.url);
  framesResults=[];$('#framesGrid').innerHTML='';
  const url=URL.createObjectURL(file);
  const video=document.createElement('video');
  video.muted=true;video.playsInline=true;video.preload='auto';video.src=url;
  try{
    await new Promise((resolve,reject)=>{
      video.onloadedmetadata=resolve;
      video.onerror=()=>reject(new Error('この動画はブラウザで再生できませんでした。先にMP4へ変換してからお試しください'));
    });
    const duration=video.duration;
    if(!isFinite(duration)||duration<=0)throw new Error('動画の長さを取得できませんでした');
    let fps=parseFloat($('#fps').value);
    let count=Math.max(1,Math.floor(duration*fps));
    let warn='';
    if(count>FRAMES_MAX){
      fps=FRAMES_MAX/duration;count=FRAMES_MAX;
      warn='長尺のため上限'+FRAMES_MAX+'枚に合わせて間隔を自動調整しました。';
      toast('上限'+FRAMES_MAX+'枚に合わせて間隔を調整しました');
    }
    const scale=Math.min(1,1920/(video.videoWidth||1920));
    const c=document.createElement('canvas');
    c.width=Math.round(video.videoWidth*scale);c.height=Math.round(video.videoHeight*scale);
    const ctx=c.getContext('2d');
    for(let i=0;i<count;i++){
      const t=Math.min(duration-0.01,i/fps);
      await new Promise((resolve,reject)=>{
        const to=setTimeout(()=>reject(new Error('フレームの読み込みがタイムアウトしました')),10000);
        video.onseeked=()=>{clearTimeout(to);resolve()};
        video.currentTime=t;
      });
      ctx.drawImage(video,0,0,c.width,c.height);
      const blob=await new Promise(r=>c.toBlob(r,'image/jpeg',0.9));
      framesResults.push({blob,url:URL.createObjectURL(blob),time:t,name:'frame_'+String(i+1).padStart(4,'0')+'.jpg'});
      setProgress((i+1)/count);
      setStatus('抽出中… '+(i+1)+' / '+count+' 枚');
    }
    $('#framesGrid').innerHTML=framesResults.map((r,i)=>
      '<div class="frameItem"><img src="'+r.url+'" alt="フレーム '+(i+1)+'"><div class="fi"><span>'+fmtTime(r.time)+'</span><button type="button" data-dl="'+i+'" title="このフレームを保存">${ICONS.dl}</button></div></div>'
    ).join('');
    document.querySelectorAll('[data-dl]').forEach(b=>b.onclick=()=>{const r=framesResults[+b.dataset.dl];download(r.blob,r.name)});
    hideProgress();
    setStatus(count+' 枚のフレームを抽出しました。'+warn);
    $('#zipAll').disabled=false;
    if(window.cpNotifyDone)cpNotifyDone();if(window.gtag)gtag('event','frames_extract',{frame_count:count});
  }catch(e){
    hideProgress();setStatus(e.message||'フレーム抽出に失敗しました');toast(e.message||'フレーム抽出に失敗しました');
  }finally{
    URL.revokeObjectURL(url);
    btn.disabled=false;
  }
};
$('#zipAll').onclick=async()=>{
  if(!framesResults.length)return;
  const zip=new JSZip();
  for(const r of framesResults)zip.file(r.name,r.blob);
  download(await zip.generateAsync({type:'blob'}),'frames.zip');
};
<\/script>`;
  if(p.tool==='merge')return `
<script type="module">
import {convertFile} from '../assets/engine.js';
${COMMON_JS}
let files=[];
wireDrop($('#drop'),$('#fileInput'),fs=>{
  for(const f of fs){
    if(!f.name.toLowerCase().endsWith('.pdf')){toast('PDFファイルを選んでください: '+f.name);continue}
    files.push(f);
  }
  renderFiles();
});
function renderFiles(){
  $('#fileList').innerHTML=files.map((f,i)=>
    '<div class="fileRow"><span class="sub">'+(i+1)+'.</span><span class="name">'+escHtml(f.name)+'</span><span class="sub">'+fmtSize(f.size)+'</span><span class="sp"></span>'+
    '<button class="iconbtn" data-up="'+i+'" title="上へ"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 19V5M5 12l7-7 7 7"/></svg></button>'+
    '<button class="iconbtn" data-down="'+i+'" title="下へ"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 5v14M19 12l-7 7-7-7"/></svg></button>'+
    '<button class="iconbtn" data-del="'+i+'" title="削除"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6L6 18M6 6l12 12"/></svg></button></div>'
  ).join('');
  document.querySelectorAll('[data-del]').forEach(b=>b.onclick=()=>{files.splice(+b.dataset.del,1);renderFiles()});
  document.querySelectorAll('[data-up]').forEach(b=>b.onclick=()=>{const i=+b.dataset.up;if(i>0){[files[i-1],files[i]]=[files[i],files[i-1]];renderFiles()}});
  document.querySelectorAll('[data-down]').forEach(b=>b.onclick=()=>{const i=+b.dataset.down;if(i<files.length-1){[files[i+1],files[i]]=[files[i],files[i+1]];renderFiles()}});
  $('#go').disabled=files.length<2;
  setStatus(files.length>=2?files.length+' 件のPDFを選択中。順番を確認して「PDFを結合する」を押してください。':'PDFを2つ以上選んで「PDFを結合する」を押してください。');
}
$('#go').onclick=async()=>{if(window.cpAskNotify)cpAskNotify();
  const btn=$('#go');btn.disabled=true;$('#results').innerHTML='';
  try{
    setStatus('結合中…');
    const out=await convertFile(files[0],'merge',{mergeFiles:files,onProgress:setProgress,onStatus:setStatus});
    hideProgress();
    const r=out[0];
    setStatus(files.length+' 件のPDFを結合しました。');
    const row=document.createElement('div');row.className='fileRow';
    row.innerHTML='<span class="name">'+escHtml(r.name)+'</span><span class="sub">'+fmtSize(r.blob.size)+'</span><span class="sp"></span>';
    const b=document.createElement('button');b.className='btn';b.style.padding='9px 18px';b.style.fontSize='14px';
    b.innerHTML='${ICONS.dl}ダウンロード';b.onclick=()=>download(r.blob,r.name);
    row.appendChild(b);$('#results').appendChild(row);
    if(window.cpNotifyDone)cpNotifyDone();if(window.gtag)gtag('event','conversion',{conversion_pair:'pdf>merge'});
  }catch(e){
    hideProgress();setStatus('エラー: '+(e.message||'結合に失敗しました'));toast(e.message||'結合に失敗しました');
  }
  btn.disabled=false;
};
<\/script>`;
  if(p.tool==='qr')return `
<script type="module">
${COMMON_JS}
/* qrcode-generator: Kazuhiko Arase (MIT) */
let qrLibLoaded=false,qrReady=false,qrType='text',logoImg=null,logoDataUrl='',lastQr=null;
async function getQrLib(){
  if(qrLibLoaded)return;
  await new Promise((resolve,reject)=>{
    const sc=document.createElement('script');
    sc.src='https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.min.js';
    sc.onload=resolve;sc.onerror=()=>reject(new Error('QRコード生成エンジンの読み込みに失敗しました'));
    document.head.appendChild(sc);
  });
  qrcode.stringToBytes=qrcode.stringToBytesFuncs['UTF-8'];
  qrLibLoaded=true;
}
const escWifi=s=>String(s).replace(/([\\\\;,:"])/g,'\\\\$1');
function buildPayload(){
  const v=id=>document.getElementById(id).value.trim();
  if(qrType==='wifi'){
    if(!v('wifiSsid'))return '';
    const enc=v('wifiEnc');
    return 'WIFI:T:'+enc+';S:'+escWifi(v('wifiSsid'))+';'+(enc==='nopass'?'':'P:'+escWifi(v('wifiPass'))+';')+';';
  }
  if(qrType==='vcard'){
    if(!v('vcName')&&!v('vcTel')&&!v('vcMail'))return '';
    return ['BEGIN:VCARD','VERSION:3.0','FN:'+v('vcName'),'TEL:'+v('vcTel'),'EMAIL:'+v('vcMail'),'END:VCARD'].join('\\n');
  }
  if(qrType==='mail'){
    if(!v('mailAddr'))return '';
    const q=[];
    if(v('mailSubject'))q.push('subject='+encodeURIComponent(v('mailSubject')));
    if(v('mailBody'))q.push('body='+encodeURIComponent(v('mailBody')));
    return 'mailto:'+v('mailAddr')+(q.length?'?'+q.join('&'):'');
  }
  if(qrType==='tel')return v('telNum')?'tel:'+v('telNum').replace(/[\\s-]/g,''):'';
  if(qrType==='sms')return v('smsNum')?'SMSTO:'+v('smsNum').replace(/[\\s-]/g,'')+':'+v('smsBody'):'';
  if(qrType==='geo')return (v('geoLat')&&v('geoLng'))?'geo:'+v('geoLat')+','+v('geoLng'):'';
  return v('qrText');
}
async function makeQr(){
  const text=buildPayload();
  if(!text){toast('内容を入力してください');return}
  try{
    await getQrLib();
    const qr=qrcode(0,$('#qrEcc').value);
    qr.addData(text);
    qr.make();
    lastQr=qr;
    const size=parseInt($('#qrSize').value,10);
    const n=qr.getModuleCount(),margin=Math.round(size*0.04),cell=(size-margin*2)/n;
    const c=$('#qrCanvas');c.width=size;c.height=size;
    const ctx=c.getContext('2d');
    const bgTransparent=$('#qrBgTransparent').value==='transparent';
    c.classList.toggle('checker',bgTransparent);
    if(bgTransparent)ctx.clearRect(0,0,size,size);
    else{ctx.fillStyle=$('#qrBg').value;ctx.fillRect(0,0,size,size)}
    ctx.fillStyle=$('#qrFg').value;
    for(let r=0;r<n;r++)for(let col=0;col<n;col++)
      if(qr.isDark(r,col))ctx.fillRect(margin+col*cell,margin+r*cell,Math.ceil(cell),Math.ceil(cell));
    if(logoImg){
      const ls=Math.round(size*0.22),pad=Math.round(size*0.015);
      const x=(size-ls)/2,y=(size-ls)/2;
      if(bgTransparent)ctx.clearRect(x-pad,y-pad,ls+pad*2,ls+pad*2);
      else{ctx.fillStyle=$('#qrBg').value;
      ctx.beginPath();ctx.roundRect(x-pad,y-pad,ls+pad*2,ls+pad*2,Math.round(size*0.03));ctx.fill()}
      ctx.drawImage(logoImg,x,y,ls,ls);
    }
    qrReady=true;$('#qrDl').disabled=false;$('#qrDlSvg').disabled=false;
    $('#qrStatus').textContent='生成しました。PNG / SVGでダウンロードできます';
    if(window.gtag)gtag('event','qr_create',{qr_type:qrType});
  }catch(e){
    qrReady=false;$('#qrDl').disabled=true;$('#qrDlSvg').disabled=true;
    $('#qrStatus').textContent='生成できませんでした。内容が長すぎる可能性があります';
    toast(e.message||'QRコードの生成に失敗しました');
  }
}
function makeSvg(){
  if(!lastQr)return '';
  const size=parseInt($('#qrSize').value,10);
  const n=lastQr.getModuleCount(),margin=Math.round(size*0.04),cell=(size-margin*2)/n;
  let rects='';
  for(let r=0;r<n;r++)for(let col=0;col<n;col++)
    if(lastQr.isDark(r,col))rects+='<rect x="'+(margin+col*cell).toFixed(2)+'" y="'+(margin+r*cell).toFixed(2)+'" width="'+cell.toFixed(2)+'" height="'+cell.toFixed(2)+'"/>';
  let logo='';
  if(logoDataUrl){
    const ls=Math.round(size*0.22),pad=Math.round(size*0.015),x=(size-ls)/2,y=(size-ls)/2;
    logo=($('#qrBgTransparent').value==='transparent'?'':'<rect x="'+(x-pad)+'" y="'+(y-pad)+'" width="'+(ls+pad*2)+'" height="'+(ls+pad*2)+'" rx="'+Math.round(size*0.03)+'" fill="'+$('#qrBg').value+'"/>')
      +'<image href="'+logoDataUrl+'" x="'+x+'" y="'+y+'" width="'+ls+'" height="'+ls+'"/>';
  }
  return '<svg xmlns="http://www.w3.org/2000/svg" width="'+size+'" height="'+size+'" viewBox="0 0 '+size+' '+size+'">'
    +($('#qrBgTransparent').value==='transparent'?'':'<rect width="'+size+'" height="'+size+'" fill="'+$('#qrBg').value+'"/>')
    +'<g fill="'+$('#qrFg').value+'">'+rects+'</g>'+logo+'</svg>';
}
document.querySelectorAll('#qrTabs button').forEach(b=>b.onclick=()=>{
  qrType=b.dataset.type;
  document.querySelectorAll('#qrTabs button').forEach(x=>x.classList.toggle('on',x===b));
  document.querySelectorAll('.qrPane').forEach(pn=>pn.style.display=pn.dataset.pane===qrType?'':'none');
  if(buildPayload())makeQr();
});
$('#qrLogo').onchange=()=>{
  const f=$('#qrLogo').files[0];
  if(!f){logoImg=null;logoDataUrl='';if(buildPayload())makeQr();return}
  const reader=new FileReader();
  reader.onload=()=>{
    logoDataUrl=reader.result;
    const img=new Image();
    img.onload=()=>{logoImg=img;if($('#qrEcc').value!=='H')toast('ロゴ入りは誤り訂正Hがおすすめです');if(buildPayload())makeQr()};
    img.src=logoDataUrl;
  };
  reader.readAsDataURL(f);
};
$('#geoGet').onclick=()=>{
  const btn=$('#geoGet'),st=$('#geoStatus');
  if(!navigator.geolocation){st.textContent='このブラウザは位置情報に対応していません。緯度・経度を手入力してください。';return}
  btn.disabled=true;btn.textContent='取得中…';
  st.textContent='ブラウザの位置情報の許可を求めています…';
  navigator.geolocation.getCurrentPosition(pos=>{
    $('#geoLat').value=pos.coords.latitude.toFixed(6);
    $('#geoLng').value=pos.coords.longitude.toFixed(6);
    st.textContent='現在地を取得しました。位置情報はQRコードの生成にのみ使い、送信されません。';
    btn.disabled=false;btn.textContent='現在地を取得';
    if(buildPayload())makeQr();
  },err=>{
    st.textContent=err.code===1?'位置情報の利用が許可されませんでした。ブラウザの設定で許可するか、緯度・経度を手入力してください。'
      :err.code===3?'位置情報の取得がタイムアウトしました。もう一度お試しいただくか、手入力してください。'
      :'位置情報を取得できませんでした。緯度・経度を手入力してください。';
    btn.disabled=false;btn.textContent='現在地を取得';
  },{timeout:10000,maximumAge:60000});
};
$('#qrMake').onclick=makeQr;
document.addEventListener('paste',e=>{
  if(e.target.closest&&e.target.closest('.qrForm'))return;
  const fs=[...((e.clipboardData&&e.clipboardData.files)||[])];
  if(fs.length){toast('QRコード作成は入力フォーム専用です');return}
  const t=e.clipboardData&&e.clipboardData.getData('text');
  if(t){e.preventDefault();$('#qrText').value=t;qrType='text';
    document.querySelectorAll('#qrTabs button').forEach(x=>x.classList.toggle('on',x.dataset.type==='text'));
    document.querySelectorAll('.qrPane').forEach(pn=>pn.style.display=pn.dataset.pane==='text'?'':'none');
    makeQr()}
});
let qrTimer=null;
document.querySelector('.qrForm').addEventListener('input',e=>{
  if(e.target.id==='qrLogo')return;
  clearTimeout(qrTimer);qrTimer=setTimeout(()=>{if(buildPayload())makeQr()},600);
});
$('#qrDl').onclick=()=>{if(qrReady)$('#qrCanvas').toBlob(b=>download(b,'qrcode.png'),'image/png')};
$('#qrDlSvg').onclick=()=>{if(qrReady)download(new Blob([makeSvg()],{type:'image/svg+xml'}),'qrcode.svg')};
makeQr();
<\/script>`;
  if(p.tool==='vtrim'||p.tool==='atrim'){
    const isV=p.tool==='vtrim';
    return `
<script type="module">
import {convertFile} from '../assets/engine.js';
${COMMON_JS}
let file=null;
wireDrop($('#drop'),$('#fileInput'),fs=>{
  if(!fs[0])return;
  const ext=(fs[0].name.split('.').pop()||'').toLowerCase();
  const okExt=${isV?"['mp4','mov','webm','mkv','avi','m4v','wmv','flv','mpeg','mpg','3gp']":"['mp3','wav','ogg','m4a','flac','aac','opus','wma','aiff']"};
  if(!okExt.includes(ext)&&!fs[0].type.startsWith('${isV?'video/':'audio/'}')){toast('対応していない形式です: '+fs[0].name);return}
  file=fs[0];
  $('#dropTitle').textContent=file.name+'（'+fmtSize(file.size)+'）';
  $('#go').disabled=false;
  setStatus('開始秒と終了秒を指定して「切り取る」を押してください。');
});
$('#go').onclick=async()=>{if(window.cpAskNotify)cpAskNotify();
  if(!file)return;
  const start=parseFloat($('#startSec').value),end=parseFloat($('#endSec').value);
  if(!(end>start)){toast('終了秒は開始秒より大きくしてください');return}
  const btn=$('#go');btn.disabled=true;$('#results').innerHTML='';
  try{
    setStatus('切り取り中…');
    const out=await convertFile(file,'${p.tool}',{start,end,onProgress:setProgress,onStatus:setStatus});
    hideProgress();
    const r=out[0];
    setStatus('切り取り完了: '+start+'秒 〜 '+end+'秒');
    const row=document.createElement('div');row.className='fileRow';
    row.innerHTML='<span class="name">'+escHtml(r.name)+'</span><span class="sub">'+fmtSize(r.blob.size)+'</span><span class="sp"></span>';
    const b=document.createElement('button');b.className='btn';b.style.padding='9px 18px';b.style.fontSize='14px';
    b.innerHTML='${ICONS.dl}ダウンロード';b.onclick=()=>download(r.blob,r.name);
    row.appendChild(b);$('#results').appendChild(row);
    if(window.cpNotifyDone)cpNotifyDone();if(window.gtag)gtag('event','conversion',{conversion_pair:'${isV?'video':'audio'}>${p.tool}'});
  }catch(e){
    hideProgress();setStatus('エラー: '+(e.message||'切り取りに失敗しました'));toast(e.message||'切り取りに失敗しました');
  }
  btn.disabled=false;
};
<\/script>`;
  }
  if(p.tool==='vrotate')return `
<script type="module">
import {convertFile} from '../assets/engine.js';
${COMMON_JS}
let file=null;
wireDrop($('#drop'),$('#fileInput'),fs=>{
  if(!fs[0])return;
  const ext=(fs[0].name.split('.').pop()||'').toLowerCase();
  if(!['mp4','mov','webm','mkv','avi','m4v','wmv','flv','mpeg','mpg','3gp'].includes(ext)&&!fs[0].type.startsWith('video/')){toast('対応していない形式です: '+fs[0].name);return}
  file=fs[0];
  $('#dropTitle').textContent=file.name+'（'+fmtSize(file.size)+'）';
  $('#go').disabled=false;
  setStatus('回転方向を選んで「回転する」を押してください。');
});
$('#go').onclick=async()=>{if(window.cpAskNotify)cpAskNotify();
  if(!file)return;
  const btn=$('#go');btn.disabled=true;$('#results').innerHTML='';
  const direction=$('#dir').value;
  try{
    setStatus('回転中…');
    const out=await convertFile(file,'vrotate',{direction,onProgress:setProgress,onStatus:setStatus});
    hideProgress();
    const r=out[0];
    setStatus('回転が完了しました（'+(direction==='ccw'?'左回り':'右回り')+'90°）。');
    const row=document.createElement('div');row.className='fileRow';
    row.innerHTML='<span class="name">'+escHtml(r.name)+'</span><span class="sub">'+fmtSize(r.blob.size)+'</span><span class="sp"></span>';
    const b=document.createElement('button');b.className='btn';b.style.padding='9px 18px';b.style.fontSize='14px';
    b.innerHTML='${ICONS.dl}ダウンロード';b.onclick=()=>download(r.blob,r.name);
    row.appendChild(b);$('#results').appendChild(row);
    if(window.cpNotifyDone)cpNotifyDone();if(window.gtag)gtag('event','conversion',{conversion_pair:'video>vrotate'});
  }catch(e){
    hideProgress();setStatus('エラー: '+(e.message||'回転に失敗しました'));toast(e.message||'回転に失敗しました');
  }
  btn.disabled=false;
};
<\/script>`;
  if(p.tool==='amerge')return `
<script type="module">
import {convertFile} from '../assets/engine.js';
${COMMON_JS}
let files=[];
wireDrop($('#drop'),$('#fileInput'),fs=>{
  for(const f of fs){
    const ext=(f.name.split('.').pop()||'').toLowerCase();
    if(!['mp3','wav','ogg','m4a','flac','aac','opus','wma','aiff'].includes(ext)&&!f.type.startsWith('audio/')){toast('音声ファイルを選んでください: '+f.name);continue}
    files.push(f);
  }
  renderFiles();
});
function renderFiles(){
  $('#fileList').innerHTML=files.map((f,i)=>
    '<div class="fileRow"><span class="sub">'+(i+1)+'.</span><span class="name">'+escHtml(f.name)+'</span><span class="sub">'+fmtSize(f.size)+'</span><span class="sp"></span>'+
    '<button class="iconbtn" data-up="'+i+'" title="上へ"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 19V5M5 12l7-7 7 7"/></svg></button>'+
    '<button class="iconbtn" data-down="'+i+'" title="下へ"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 5v14M19 12l-7 7-7-7"/></svg></button>'+
    '<button class="iconbtn" data-del="'+i+'" title="削除"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6L6 18M6 6l12 12"/></svg></button></div>'
  ).join('');
  document.querySelectorAll('[data-del]').forEach(b=>b.onclick=()=>{files.splice(+b.dataset.del,1);renderFiles()});
  document.querySelectorAll('[data-up]').forEach(b=>b.onclick=()=>{const i=+b.dataset.up;if(i>0){[files[i-1],files[i]]=[files[i],files[i-1]];renderFiles()}});
  document.querySelectorAll('[data-down]').forEach(b=>b.onclick=()=>{const i=+b.dataset.down;if(i<files.length-1){[files[i+1],files[i]]=[files[i],files[i+1]];renderFiles()}});
  $('#go').disabled=files.length<2;
  setStatus(files.length>=2?files.length+' 件の音声を選択中。順番を確認して「音声を結合する」を押してください。':'音声を2つ以上選んで「音声を結合する」を押してください。');
}
$('#go').onclick=async()=>{if(window.cpAskNotify)cpAskNotify();
  const btn=$('#go');btn.disabled=true;$('#results').innerHTML='';
  try{
    setStatus('結合中…');
    const out=await convertFile(files[0],'amerge',{mergeFiles:files,onProgress:setProgress,onStatus:setStatus});
    hideProgress();
    const r=out[0];
    setStatus(files.length+' 件の音声を結合しました。');
    const row=document.createElement('div');row.className='fileRow';
    row.innerHTML='<span class="name">'+escHtml(r.name)+'</span><span class="sub">'+fmtSize(r.blob.size)+'</span><span class="sp"></span>';
    const b=document.createElement('button');b.className='btn';b.style.padding='9px 18px';b.style.fontSize='14px';
    b.innerHTML='${ICONS.dl}ダウンロード';b.onclick=()=>download(r.blob,r.name);
    row.appendChild(b);$('#results').appendChild(row);
    if(window.cpNotifyDone)cpNotifyDone();if(window.gtag)gtag('event','conversion',{conversion_pair:'audio>amerge'});
  }catch(e){
    hideProgress();setStatus('エラー: '+(e.message||'結合に失敗しました'));toast(e.message||'結合に失敗しました');
  }
  btn.disabled=false;
};
<\/script>`;
  if(p.tool==='iresize')return `
<script src="https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js"><\/script>
<script src="https://cdn.jsdelivr.net/npm/heic2any@0.0.4/dist/heic2any.min.js"><\/script>
<script type="module">
import {convertFile} from '../assets/engine.js';
${COMMON_JS}
let files=[],results=[];
wireDrop($('#drop'),$('#fileInput'),fs=>{
  for(const f of fs){
    const ext=(f.name.split('.').pop()||'').toLowerCase();
    if(!['png','jpg','jpeg','webp','heic','heif','bmp','gif','svg','avif'].includes(ext)&&!f.type.startsWith('image/')){toast('対応していない形式です: '+f.name);continue}
    files.push(f);
  }
  renderFiles();
});
function renderFiles(){
  $('#fileList').innerHTML=files.map((f,i)=>'<div class="fileRow"><span class="name">'+escHtml(f.name)+'</span><span class="sub">'+fmtSize(f.size)+'</span><span class="sp"></span><button class="iconbtn" data-del="'+i+'" title="削除"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6L6 18M6 6l12 12"/></svg></button></div>').join('');
  document.querySelectorAll('[data-del]').forEach(b=>b.onclick=()=>{files.splice(+b.dataset.del,1);renderFiles()});
  $('#go').disabled=!files.length;
  if(files.length)setStatus(files.length+' 件の画像を選択中。幅と出力形式を指定してください。');
}
$('#go').onclick=async()=>{if(window.cpAskNotify)cpAskNotify();
  const width=parseInt($('#width').value,10);
  if(!(width>=16&&width<=10000)){toast('幅は16〜10000pxで指定してください');return}
  const format=$('#fmt').value;
  const btn=$('#go');btn.disabled=true;results=[];$('#results').innerHTML='';$('#zipAll').disabled=true;
  let ok=0;
  for(let i=0;i<files.length;i++){
    setStatus('リサイズ中… '+(i+1)+' / '+files.length+' 件目');
    try{
      const out=await convertFile(files[i],'iresize',{width,format,onProgress:p=>setProgress((i+p)/files.length),onStatus:setStatus});
      for(const r of out){
        results.push(r);
        const row=document.createElement('div');row.className='fileRow';
        row.innerHTML='<span class="name">'+escHtml(r.name)+'</span><span class="sub">'+fmtSize(r.blob.size)+'</span><span class="sp"></span>';
        const b=document.createElement('button');b.className='btn';b.style.padding='9px 18px';b.style.fontSize='14px';
        b.innerHTML='${ICONS.dl}ダウンロード';b.onclick=()=>download(r.blob,r.name);
        row.appendChild(b);$('#results').appendChild(row);
      }
      ok++;
      if(window.cpNotifyDone)cpNotifyDone();if(window.gtag)gtag('event','conversion',{conversion_pair:'image>iresize'});
    }catch(e){
      setStatus('エラー: '+(e.message||'リサイズに失敗しました'));toast(e.message||'リサイズに失敗しました');
    }
  }
  hideProgress();
  setStatus(ok+' / '+files.length+' 件のリサイズが完了しました（幅 '+width+'px）。');
  $('#zipAll').disabled=!results.length;
  btn.disabled=false;
};
$('#zipAll').onclick=async()=>{
  const zip=new JSZip();
  for(const r of results)zip.file(r.name,r.blob);
  download(await zip.generateAsync({type:'blob'}),'resized.zip');
};
<\/script>`;

  if(p.tool==='icrop')return `
<script src="https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js"><\/script>
<script src="https://cdn.jsdelivr.net/npm/heic2any@0.0.4/dist/heic2any.min.js"><\/script>
<script type="module">
import {convertFile} from '../assets/engine.js';
${COMMON_JS}
let files=[],results=[];
wireDrop($('#drop'),$('#fileInput'),fs=>{
  for(const f of fs){
    const ext=(f.name.split('.').pop()||'').toLowerCase();
    if(!['png','jpg','jpeg','webp','heic','heif','bmp','gif','svg','avif'].includes(ext)&&!f.type.startsWith('image/')){toast('対応していない形式です: '+f.name);continue}
    files.push(f);
  }
  renderFiles();
});
function renderFiles(){
  $('#fileList').innerHTML=files.map((f,i)=>'<div class="fileRow"><span class="name">'+escHtml(f.name)+'</span><span class="sub">'+fmtSize(f.size)+'</span><span class="sp"></span><button class="iconbtn" data-del="'+i+'" title="削除"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6L6 18M6 6l12 12"/></svg></button></div>').join('');
  document.querySelectorAll('[data-del]').forEach(b=>b.onclick=()=>{files.splice(+b.dataset.del,1);renderFiles()});
  $('#go').disabled=!files.length;
  if(files.length)setStatus(files.length+' 件の画像を選択中。比率を指定してください。');
}
$('#ratio').onchange=()=>{
  const custom=$('#ratio').value==='custom';
  $('#ratioWField').style.display=custom?'':'none';
  $('#ratioHField').style.display=custom?'':'none';
};
$('#go').onclick=async()=>{if(window.cpAskNotify)cpAskNotify();
  const ratio=$('#ratio').value;
  const ratioW=parseFloat($('#ratioW').value)||1,ratioH=parseFloat($('#ratioH').value)||1;
  const btn=$('#go');btn.disabled=true;results=[];$('#results').innerHTML='';$('#zipAll').disabled=true;
  let ok=0;
  for(let i=0;i<files.length;i++){
    setStatus('切り抜き中… '+(i+1)+' / '+files.length+' 件目');
    try{
      const out=await convertFile(files[i],'icrop',{ratio,ratioW,ratioH,onProgress:p=>setProgress((i+p)/files.length),onStatus:setStatus});
      for(const r of out){
        results.push(r);
        const row=document.createElement('div');row.className='fileRow';
        row.innerHTML='<span class="name">'+escHtml(r.name)+'</span><span class="sub">'+fmtSize(r.blob.size)+'</span><span class="sp"></span>';
        const b=document.createElement('button');b.className='btn';b.style.padding='9px 18px';b.style.fontSize='14px';
        b.innerHTML='${ICONS.dl}ダウンロード';b.onclick=()=>download(r.blob,r.name);
        row.appendChild(b);$('#results').appendChild(row);
      }
      ok++;
      if(window.cpNotifyDone)cpNotifyDone();if(window.gtag)gtag('event','conversion',{conversion_pair:'image>icrop'});
    }catch(e){
      setStatus('エラー: '+(e.message||'切り抜きに失敗しました'));toast(e.message||'切り抜きに失敗しました');
    }
  }
  hideProgress();
  setStatus(ok+' / '+files.length+' 件の切り抜きが完了しました。');
  $('#zipAll').disabled=!results.length;
  btn.disabled=false;
};
$('#zipAll').onclick=async()=>{
  const zip=new JSZip();
  for(const r of results)zip.file(r.name,r.blob);
  download(await zip.generateAsync({type:'blob'}),'cropped.zip');
};
<\/script>`;
  if(p.tool==='vspeed')return `
<script type="module">
import {convertFile} from '../assets/engine.js';
${COMMON_JS}
let file=null;
wireDrop($('#drop'),$('#fileInput'),fs=>{
  if(!fs[0])return;
  const ext=(fs[0].name.split('.').pop()||'').toLowerCase();
  if(!['mp4','mov','webm','mkv','avi','m4v','wmv','flv','mpeg','mpg','3gp'].includes(ext)&&!fs[0].type.startsWith('video/')){toast('対応していない形式です: '+fs[0].name);return}
  file=fs[0];
  $('#dropTitle').textContent=file.name+'（'+fmtSize(file.size)+'）';
  $('#go').disabled=false;
  setStatus('速度を選んで「速度を変更」を押してください。');
});
$('#go').onclick=async()=>{if(window.cpAskNotify)cpAskNotify();
  if(!file)return;
  const btn=$('#go');btn.disabled=true;$('#results').innerHTML='';
  const rate=parseFloat($('#rate').value);
  try{
    setStatus('速度変更中…');
    const out=await convertFile(file,'vspeed',{rate,onProgress:setProgress,onStatus:setStatus});
    hideProgress();
    const r=out[0];
    setStatus('速度変更が完了しました（'+rate+'倍）。');
    const row=document.createElement('div');row.className='fileRow';
    row.innerHTML='<span class="name">'+escHtml(r.name)+'</span><span class="sub">'+fmtSize(r.blob.size)+'</span><span class="sp"></span>';
    const b=document.createElement('button');b.className='btn';b.style.padding='9px 18px';b.style.fontSize='14px';
    b.innerHTML='${ICONS.dl}ダウンロード';b.onclick=()=>download(r.blob,r.name);
    row.appendChild(b);$('#results').appendChild(row);
    if(window.cpNotifyDone)cpNotifyDone();if(window.gtag)gtag('event','conversion',{conversion_pair:'video>vspeed'});
  }catch(e){
    hideProgress();setStatus('エラー: '+(e.message||'速度変更に失敗しました'));toast(e.message||'速度変更に失敗しました');
  }
  btn.disabled=false;
};
<\/script>`;
  if(p.tool==='pdfcompress')return `
<script type="module">
import {convertFile} from '../assets/engine.js';
${COMMON_JS}
let file=null;
wireDrop($('#drop'),$('#fileInput'),fs=>{
  if(!fs[0])return;
  if(!fs[0].name.toLowerCase().endsWith('.pdf')){toast('PDFファイルを選んでください: '+fs[0].name);return}
  file=fs[0];
  $('#dropTitle').textContent=file.name+'（'+fmtSize(file.size)+'）';
  $('#go').disabled=false;
  setStatus('「PDFを圧縮する」を押してください。');
});
$('#go').onclick=async()=>{if(window.cpAskNotify)cpAskNotify();
  if(!file)return;
  const btn=$('#go');btn.disabled=true;$('#results').innerHTML='';
  try{
    setStatus('圧縮中…');
    const out=await convertFile(file,'pdfcompress',{onProgress:setProgress,onStatus:setStatus});
    hideProgress();
    const r=out[0];
    const ratio=file.size?Math.round((1-r.blob.size/file.size)*100):0;
    setStatus('圧縮完了: '+fmtSize(file.size)+' → '+fmtSize(r.blob.size)+(ratio>0?'（'+ratio+'%削減）':ratio<0?'（このPDFはこれ以上小さくなりませんでした）':'（サイズは変わりませんでした）'));
    const row=document.createElement('div');row.className='fileRow';
    row.innerHTML='<span class="name">'+escHtml(r.name)+'</span><span class="sub">'+fmtSize(r.blob.size)+'</span><span class="sp"></span>';
    const b=document.createElement('button');b.className='btn';b.style.padding='9px 18px';b.style.fontSize='14px';
    b.innerHTML='${ICONS.dl}ダウンロード';b.onclick=()=>download(r.blob,r.name);
    row.appendChild(b);$('#results').appendChild(row);
    if(window.cpNotifyDone)cpNotifyDone();if(window.gtag)gtag('event','conversion',{conversion_pair:'pdf>pdfcompress'});
  }catch(e){
    hideProgress();setStatus('エラー: '+(e.message||'圧縮に失敗しました'));toast(e.message||'圧縮に失敗しました');
  }
  btn.disabled=false;
};
<\/script>`;
  if(p.tool==='imggif')return `
<script src="https://cdn.jsdelivr.net/npm/heic2any@0.0.4/dist/heic2any.min.js"><\/script>
<script type="module">
import {convertFile} from '../assets/engine.js';
${COMMON_JS}
let files=[];
wireDrop($('#drop'),$('#fileInput'),fs=>{
  for(const f of fs){
    const ext=(f.name.split('.').pop()||'').toLowerCase();
    if(!['png','jpg','jpeg','webp','heic','heif','bmp','gif','svg','avif'].includes(ext)&&!f.type.startsWith('image/')){toast('画像ファイルを選んでください: '+f.name);continue}
    files.push(f);
  }
  renderFiles();
});
function renderFiles(){
  $('#fileList').innerHTML=files.map((f,i)=>
    '<div class="fileRow"><span class="sub">'+(i+1)+'.</span><span class="name">'+escHtml(f.name)+'</span><span class="sub">'+fmtSize(f.size)+'</span><span class="sp"></span>'+
    '<button class="iconbtn" data-up="'+i+'" title="上へ"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 19V5M5 12l7-7 7 7"/></svg></button>'+
    '<button class="iconbtn" data-down="'+i+'" title="下へ"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 5v14M19 12l-7 7-7-7"/></svg></button>'+
    '<button class="iconbtn" data-del="'+i+'" title="削除"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6L6 18M6 6l12 12"/></svg></button></div>'
  ).join('');
  document.querySelectorAll('[data-del]').forEach(b=>b.onclick=()=>{files.splice(+b.dataset.del,1);renderFiles()});
  document.querySelectorAll('[data-up]').forEach(b=>b.onclick=()=>{const i=+b.dataset.up;if(i>0){[files[i-1],files[i]]=[files[i],files[i-1]];renderFiles()}});
  document.querySelectorAll('[data-down]').forEach(b=>b.onclick=()=>{const i=+b.dataset.down;if(i<files.length-1){[files[i+1],files[i]]=[files[i],files[i+1]];renderFiles()}});
  $('#go').disabled=files.length<2;
  setStatus(files.length>=2?files.length+' 枚の画像を選択中。表示時間を指定して「GIFを作成する」を押してください。':'画像を2枚以上選んで「GIFを作成する」を押してください。');
}
$('#go').onclick=async()=>{if(window.cpAskNotify)cpAskNotify();
  const interval=parseFloat($('#interval').value)||0.5;
  const btn=$('#go');btn.disabled=true;$('#results').innerHTML='';
  try{
    setStatus('GIFを作成中…');
    const out=await convertFile(files[0],'imggif',{mergeFiles:files,interval,onProgress:setProgress,onStatus:setStatus});
    hideProgress();
    const r=out[0];
    setStatus(files.length+' 枚の画像からGIFアニメーションを作成しました。');
    const row=document.createElement('div');row.className='fileRow';
    row.innerHTML='<span class="name">'+escHtml(r.name)+'</span><span class="sub">'+fmtSize(r.blob.size)+'</span><span class="sp"></span>';
    const b=document.createElement('button');b.className='btn';b.style.padding='9px 18px';b.style.fontSize='14px';
    b.innerHTML='${ICONS.dl}ダウンロード';b.onclick=()=>download(r.blob,r.name);
    row.appendChild(b);$('#results').appendChild(row);
    const prev=document.createElement('img');
    prev.src=URL.createObjectURL(r.blob);prev.alt='作成したGIFアニメーション';
    prev.style.cssText='max-width:320px;border:1px solid var(--line);border-radius:12px;margin-top:6px';
    $('#results').appendChild(prev);
    if(window.cpNotifyDone)cpNotifyDone();if(window.gtag)gtag('event','conversion',{conversion_pair:'image>imggif'});
  }catch(e){
    hideProgress();setStatus('エラー: '+(e.message||'GIFの作成に失敗しました'));toast(e.message||'GIFの作成に失敗しました');
  }
  btn.disabled=false;
};
<\/script>`;
  if(p.tool==='pdfrotate')return `
<script type="module">
import {convertFile} from '../assets/engine.js';
${COMMON_JS}
let file=null;
wireDrop($('#drop'),$('#fileInput'),fs=>{
  if(!fs[0])return;
  if(!fs[0].name.toLowerCase().endsWith('.pdf')){toast('PDFファイルを選んでください: '+fs[0].name);return}
  file=fs[0];
  $('#dropTitle').textContent=file.name+'（'+fmtSize(file.size)+'）';
  $('#go').disabled=false;
  setStatus('回転角度を選んで「PDFを回転する」を押してください。');
});
$('#go').onclick=async()=>{if(window.cpAskNotify)cpAskNotify();
  if(!file)return;
  const btn=$('#go');btn.disabled=true;$('#results').innerHTML='';
  const angle=parseInt($('#angle').value,10);
  try{
    setStatus('回転中…');
    const out=await convertFile(file,'pdfrotate',{angle,onProgress:setProgress,onStatus:setStatus});
    hideProgress();
    const r=out[0];
    setStatus('PDFを'+angle+'度回転しました。');
    const row=document.createElement('div');row.className='fileRow';
    row.innerHTML='<span class="name">'+escHtml(r.name)+'</span><span class="sub">'+fmtSize(r.blob.size)+'</span><span class="sp"></span>';
    const b=document.createElement('button');b.className='btn';b.style.padding='9px 18px';b.style.fontSize='14px';
    b.innerHTML='${ICONS.dl}ダウンロード';b.onclick=()=>download(r.blob,r.name);
    row.appendChild(b);$('#results').appendChild(row);
    if(window.cpNotifyDone)cpNotifyDone();if(window.gtag)gtag('event','conversion',{conversion_pair:'pdf>pdfrotate'});
  }catch(e){
    hideProgress();setStatus('エラー: '+(e.message||'回転に失敗しました'));toast(e.message||'回転に失敗しました');
  }
  btn.disabled=false;
};
<\/script>`;
  if(p.tool==='zipmake')return `
<script src="https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js"><\/script>
<script type="module">
import {convertFile} from '../assets/engine.js';
${COMMON_JS}
let files=[];
wireDrop($('#drop'),$('#fileInput'),fs=>{files.push(...fs);renderFiles();});
function renderFiles(){
  const total=files.reduce((n,f)=>n+f.size,0);
  $('#fileList').innerHTML=files.map((f,i)=>'<div class="fileRow"><span class="name">'+escHtml(f.name)+'</span><span class="sub">'+fmtSize(f.size)+'</span><span class="sp"></span><button class="iconbtn" data-del="'+i+'" title="削除"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6L6 18M6 6l12 12"/></svg></button></div>').join('');
  document.querySelectorAll('[data-del]').forEach(b=>b.onclick=()=>{files.splice(+b.dataset.del,1);renderFiles()});
  $('#go').disabled=!files.length;
  setStatus(files.length?files.length+' 件（合計 '+fmtSize(total)+'）を選択中。「ZIPを作成する」を押してください。':'ファイルを1つ以上選んで「ZIPを作成する」を押してください。');
}
$('#go').onclick=async()=>{if(window.cpAskNotify)cpAskNotify();
  const btn=$('#go');btn.disabled=true;$('#results').innerHTML='';
  try{
    setStatus('ZIPを作成中…');
    const out=await convertFile(files[0],'zipmake',{mergeFiles:files,zipName:$('#zipName').value.trim()||'archive',onProgress:setProgress,onStatus:setStatus});
    hideProgress();
    const r=out[0];
    setStatus(files.length+' 件のファイルをZIPにまとめました。');
    const row=document.createElement('div');row.className='fileRow';
    row.innerHTML='<span class="name">'+escHtml(r.name)+'</span><span class="sub">'+fmtSize(r.blob.size)+'</span><span class="sp"></span>';
    const b=document.createElement('button');b.className='btn';b.style.padding='9px 18px';b.style.fontSize='14px';
    b.innerHTML='${ICONS.dl}ダウンロード';b.onclick=()=>download(r.blob,r.name);
    row.appendChild(b);$('#results').appendChild(row);
    if(window.cpNotifyDone)cpNotifyDone();if(window.gtag)gtag('event','conversion',{conversion_pair:'files>zipmake'});
  }catch(e){
    hideProgress();setStatus('エラー: '+(e.message||'ZIPの作成に失敗しました'));toast(e.message||'ZIPの作成に失敗しました');
  }
  btn.disabled=false;
};
<\/script>`;
  if(p.tool==='audiovideo')return `
<script type="module">
import {convertFile} from '../assets/engine.js';
${COMMON_JS}
let imgFile=null,audFile=null;
function refresh(){
  $('#go').disabled=!(imgFile&&audFile);
  setStatus(imgFile&&audFile?'「MP4動画を作成する」を押してください。':imgFile?'次に音声ファイルを選んでください。':audFile?'次に画像ファイルを選んでください。':'画像と音声の両方を選んでください。ファイルはアップロードされません。');
}
wireDrop($('#dropImg'),$('#imgInput'),fs=>{
  if(!fs[0])return;
  const ext=(fs[0].name.split('.').pop()||'').toLowerCase();
  if(!['png','jpg','jpeg','webp','bmp','gif'].includes(ext)&&!fs[0].type.startsWith('image/')){toast('画像ファイルを選んでください: '+fs[0].name);return}
  imgFile=fs[0];
  $('#dropImgTitle').textContent=imgFile.name+'（'+fmtSize(imgFile.size)+'）';
  refresh();
});
wireDrop($('#dropAud'),$('#audInput'),fs=>{
  if(!fs[0])return;
  const ext=(fs[0].name.split('.').pop()||'').toLowerCase();
  if(!['mp3','wav','ogg','m4a','flac','aac','opus'].includes(ext)&&!fs[0].type.startsWith('audio/')){toast('音声ファイルを選んでください: '+fs[0].name);return}
  audFile=fs[0];
  $('#dropAudTitle').textContent=audFile.name+'（'+fmtSize(audFile.size)+'）';
  refresh();
});
$('#go').onclick=async()=>{if(window.cpAskNotify)cpAskNotify();
  if(!imgFile||!audFile)return;
  const btn=$('#go');btn.disabled=true;$('#results').innerHTML='';
  try{
    setStatus('動画を作成中…');
    const out=await convertFile(audFile,'audiovideo',{imageFile:imgFile,onProgress:setProgress,onStatus:setStatus});
    hideProgress();
    const r=out[0];
    setStatus('MP4動画を作成しました。');
    const row=document.createElement('div');row.className='fileRow';
    row.innerHTML='<span class="name">'+escHtml(r.name)+'</span><span class="sub">'+fmtSize(r.blob.size)+'</span><span class="sp"></span>';
    const b=document.createElement('button');b.className='btn';b.style.padding='9px 18px';b.style.fontSize='14px';
    b.innerHTML='${ICONS.dl}ダウンロード';b.onclick=()=>download(r.blob,r.name);
    row.appendChild(b);$('#results').appendChild(row);
    if(window.cpNotifyDone)cpNotifyDone();if(window.gtag)gtag('event','conversion',{conversion_pair:'audio>audiovideo'});
  }catch(e){
    hideProgress();setStatus('エラー: '+(e.message||'動画の作成に失敗しました'));toast(e.message||'動画の作成に失敗しました');
  }
  btn.disabled=false;
};
<\/script>`;
  if(p.tool==='pdfextract')return `
<script type="module">
import {convertFile} from '../assets/engine.js';
${COMMON_JS}
let file=null;
wireDrop($('#drop'),$('#fileInput'),fs=>{
  if(!fs[0])return;
  if(!fs[0].name.toLowerCase().endsWith('.pdf')){toast('PDFファイルを選んでください: '+fs[0].name);return}
  file=fs[0];
  $('#dropTitle').textContent=file.name+'（'+fmtSize(file.size)+'）';
  $('#go').disabled=false;
  setStatus('抽出したいページを指定して「ページを抽出」を押してください。');
});
$('#go').onclick=async()=>{if(window.cpAskNotify)cpAskNotify();
  if(!file)return;
  const pages=$('#pages').value.trim();
  if(!pages){toast('ページを指定してください（例: 1-3,5）');return}
  const btn=$('#go');btn.disabled=true;$('#results').innerHTML='';
  try{
    setStatus('抽出中…');
    const out=await convertFile(file,'pdfpages',{pages,onProgress:setProgress,onStatus:setStatus});
    hideProgress();
    const r=out[0];
    setStatus('ページ抽出が完了しました。');
    const row=document.createElement('div');row.className='fileRow';
    row.innerHTML='<span class="name">'+escHtml(r.name)+'</span><span class="sub">'+fmtSize(r.blob.size)+'</span><span class="sp"></span>';
    const b=document.createElement('button');b.className='btn';b.style.padding='9px 18px';b.style.fontSize='14px';
    b.innerHTML='${ICONS.dl}ダウンロード';b.onclick=()=>download(r.blob,r.name);
    row.appendChild(b);$('#results').appendChild(row);
    if(window.cpNotifyDone)cpNotifyDone();if(window.gtag)gtag('event','conversion',{conversion_pair:'pdf>pdfpages'});
  }catch(e){
    hideProgress();setStatus('エラー: '+(e.message||'抽出に失敗しました'));toast(e.message||'抽出に失敗しました');
  }
  btn.disabled=false;
};
<\/script>`;

  if(p.tool==='imgtext')return multiImgScript('imgtext',
    "(()=>{const text=$('#text').value.trim();if(!text){toast('入れる文字を入力してください');return null}return{text,textPos:$('#textPos').value,textColor:$('#textColor').value,textSize:$('#textSize').value,textStroke:$('#textStroke').value==='on'}})()",
    'image>imgtext','text-images.zip',['png','jpg','jpeg','webp','heic','heif','bmp','gif','svg','avif']);
  if(p.tool==='imgfilter')return multiImgScript('imgfilter',
    "{filter:$('#filter').value}",'image>imgfilter','filtered-images.zip',['png','jpg','jpeg','webp','heic','heif','bmp','gif','svg','avif']);
  if(p.tool==='watermark')return multiImgScript('watermark',
    "(()=>{const text=$('#text').value.trim();if(!text){toast('透かし文字を入力してください');return null}return{text,opacity:Number($('#opacity').value)/100,textPos:$('#textPos').value,textColor:$('#textColor').value,textSize:$('#textSize').value}})()",
    'image>watermark','watermark-images.zip',['png','jpg','jpeg','webp','heic','heif','bmp','gif','svg','avif']);
  if(p.tool==='imground')return multiImgScript('imground',
    "{shape:$('#shape').value,radius:$('#radius').value}",'image>imground','rounded-images.zip',['png','jpg','jpeg','webp','heic','heif','bmp','gif','svg','avif']);
  if(p.tool==='svgtopng')return multiImgScript('svgtopng',
    "(()=>{const width=parseInt($('#width').value,10);if(!(width>=16&&width<=8000)){toast('幅は16〜8000pxで指定してください');return null}return{width}})()",
    'svg>png','svg-png.zip',['svg']);
  if(p.tool==='normalize')return singleScript('normalize',
    "{bitrate:$('#bitrate').value}",'audio>normalize',
    ['mp3','wav','ogg','m4a','flac','aac','opus','mp4','mov','webm','mkv','avi','m4v'],'対応していない形式です',
    "setStatus('音量正規化が完了しました。');");
  if(p.tool==='fade')return singleScript('fade',
    "(()=>{const fadeIn=parseFloat($('#fadeIn').value)||0,fadeOut=parseFloat($('#fadeOut').value)||0;if(fadeIn<=0&&fadeOut<=0){toast('フェードインかフェードアウトの秒数を指定してください');return null}return{fadeIn,fadeOut,bitrate:$('#bitrate').value}})()",
    'audio>fade',['mp3','wav','ogg','m4a','flac','aac','opus','mp4','mov','webm','mkv','avi','m4v'],'対応していない形式です',
    "setStatus('フェード処理が完了しました。');");
  if(p.tool==='pitch')return singleScript('pitch',
    "{pitch:parseFloat($('#pitch').value),bitrate:$('#bitrate').value}",'audio>pitch',
    ['mp3','wav','ogg','m4a','flac','aac','opus','mp4','mov','webm','mkv','avi','m4v'],'対応していない形式です',
    "setStatus('ピッチ変更が完了しました。');");
  if(p.tool==='vcrop')return singleScript('vcrop',
    "{ratio:$('#ratio').value}",'video>vcrop',
    ['mp4','mov','webm','mkv','avi','m4v','wmv','flv','mpeg','mpg','3gp'],'対応していない形式です',
    "setStatus('動画の切り抜きが完了しました。');");
  if(p.tool==='pdftext')return singleScript('pdftext',
    "{}",'pdf>pdftext',['pdf'],'PDFファイルを選んでください',
    "const txt=await r.blob.text();$('#preview').value=txt;setStatus('テキスト抽出が完了しました（'+txt.length.toLocaleString()+'文字）。');");
  if(p.tool==='upscale')return multiImgScript('upscale',
    "{scale:Number($('#scale').value)}",
    'image>upscale','upscaled.zip',['png','jpg','jpeg','webp','heic','heif','bmp','gif','svg','avif']);
  if(p.tool==='areverse')return singleScript('areverse',
    "{bitrate:$('#bitrate').value}",
    'audio>areverse',['mp3','wav','ogg','m4a','flac','aac','opus','wma','aiff','mp4','mov','webm','mkv','avi','m4v'],'対応していない形式です');
  if(p.tool==='vloop')return singleScript('vloop',
    "{loopCount:Number($('#loopCount').value)}",
    'video>vloop',['mp4','mov','webm','mkv','avi','m4v','wmv','flv','mpeg','mpg','3gp'],'動画ファイルを選んでください');
  if(p.tool==='pdfwm')return singleScript('pdfwm',
    "(()=>{const text=$('#wmText').value.trim();if(!text){toast('透かし文字を入力してください');return null}return{wmText:text,wmOpacity:Number($('#wmOpacity').value),wmColor:$('#wmColor').value}})()",
    'pdf>pdfwm',['pdf'],'PDFファイルを選んでください');
  if(p.tool==='mosaic')return multiImgScript('mosaic',
    "{mosaicMode:$('#mosaicMode').value,mosaicSize:$('#mosaicSize').value}",
    'image>mosaic','mosaic-images.zip',['png','jpg','jpeg','webp','heic','heif','bmp','gif','svg','avif']);
  if(p.tool==='asplit')return `
<script src="https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js"><\/script>
<script type="module">
import {convertFile} from '../assets/engine.js';
${COMMON_JS}
let file=null,results=[];
wireDrop($('#drop'),$('#fileInput'),fs=>{
  if(!fs[0])return;
  const ext=(fs[0].name.split('.').pop()||'').toLowerCase();
  if(!['mp3','wav','ogg','m4a','flac','aac','opus','wma','aiff','mp4','mov','webm','mkv','avi','m4v'].includes(ext)){toast('対応していない形式です: '+fs[0].name);return}
  file=fs[0];
  $('#dropTitle').textContent=file.name+'（'+fmtSize(file.size)+'）';
  $('#go').disabled=false;
  setStatus('分割秒数を指定して実行してください。');
});
$('#go').onclick=async()=>{if(window.cpAskNotify)cpAskNotify();
  if(!file)return;
  const splitSec=parseFloat($('#splitSec').value);
  if(!(splitSec>=1&&splitSec<=3600)){toast('分割秒数は1〜3600秒で指定してください');return}
  const btn=$('#go');btn.disabled=true;$('#results').innerHTML='';results=[];$('#zipAll').disabled=true;
  try{
    setStatus('分割中…');
    const out=await convertFile(file,'asplit',{splitSec,bitrate:$('#bitrate').value,onProgress:setProgress,onStatus:setStatus});
    hideProgress();
    results=out;
    for(const r of out){
      const row=document.createElement('div');row.className='fileRow';
      row.innerHTML='<span class="name">'+escHtml(r.name)+'</span><span class="sub">'+fmtSize(r.blob.size)+'</span><span class="sp"></span>';
      const b=document.createElement('button');b.className='btn';b.style.padding='9px 18px';b.style.fontSize='14px';
      b.innerHTML='${ICONS.dl}ダウンロード';b.onclick=()=>download(r.blob,r.name);
      row.appendChild(b);$('#results').appendChild(row);
    }
    $('#zipAll').disabled=!results.length;
    setStatus(out.length+' 件に分割しました。');
    if(window.cpNotifyDone)cpNotifyDone();if(window.gtag)gtag('event','conversion',{conversion_pair:'audio>asplit'});
  }catch(e){
    hideProgress();setStatus('エラー: '+(e.message||'処理に失敗しました'));toast(e.message||'処理に失敗しました');
  }
  btn.disabled=false;
};
$('#zipAll').onclick=async()=>{
  const zip=new JSZip();
  for(const r of results)zip.file(r.name,r.blob);
  download(await zip.generateAsync({type:'blob'}),'split-audio.zip');
};
<\/script>`;
  if(p.tool==='pdfsign')return `
<script type="module">
import {convertFile} from '../assets/engine.js';
${COMMON_JS}
let file=null,strokes=0;
wireDrop($('#drop'),$('#fileInput'),fs=>{
  if(!fs[0])return;
  const ext=(fs[0].name.split('.').pop()||'').toLowerCase();
  if(ext!=='pdf'){toast('PDFファイルを選んでください: '+fs[0].name);return}
  file=fs[0];
  $('#dropTitle').textContent=file.name+'（'+fmtSize(file.size)+'）';
  $('#go').disabled=false;
  setStatus('署名を描いてから「署名を入れる」を押してください。');
});
const cv=$('#signCanvas'),ctx=cv.getContext('2d');
let drawing=false,last=null;
function pos(e){const r=cv.getBoundingClientRect();return{x:(e.clientX-r.left)*cv.width/r.width,y:(e.clientY-r.top)*cv.height/r.height}}
cv.addEventListener('pointerdown',e=>{e.preventDefault();cv.setPointerCapture(e.pointerId);drawing=true;last=pos(e);strokes++;
  ctx.strokeStyle=$('#signColor').value;ctx.lineWidth=5;ctx.lineCap='round';ctx.lineJoin='round';
  ctx.beginPath();ctx.moveTo(last.x,last.y);ctx.lineTo(last.x+0.1,last.y+0.1);ctx.stroke();});
cv.addEventListener('pointermove',e=>{if(!drawing)return;const p=pos(e);
  ctx.beginPath();ctx.moveTo(last.x,last.y);ctx.lineTo(p.x,p.y);ctx.stroke();last=p;});
['pointerup','pointercancel'].forEach(ev=>cv.addEventListener(ev,()=>{drawing=false}));
$('#signClear').onclick=()=>{ctx.clearRect(0,0,cv.width,cv.height);strokes=0;toast('署名を消しました')};
$('#go').onclick=async()=>{if(window.cpAskNotify)cpAskNotify();
  if(!file)return;
  if(!strokes){toast('署名を描いてください');return}
  const btn=$('#go');btn.disabled=true;$('#results').innerHTML='';
  try{
    setStatus('処理中…');
    const out=await convertFile(file,'pdfsign',{signImage:cv.toDataURL('image/png'),signPos:$('#signPos').value,signSize:$('#signSize').value,onProgress:setProgress,onStatus:setStatus});
    hideProgress();
    const r=out[0];
    const row=document.createElement('div');row.className='fileRow';
    row.innerHTML='<span class="name">'+escHtml(r.name)+'</span><span class="sub">'+fmtSize(r.blob.size)+'</span><span class="sp"></span>';
    const b=document.createElement('button');b.className='btn';b.style.padding='9px 18px';b.style.fontSize='14px';
    b.innerHTML='${ICONS.dl}ダウンロード';b.onclick=()=>download(r.blob,r.name);
    row.appendChild(b);$('#results').appendChild(row);
    setStatus('署名を入れました（最終ページ）。');
    if(window.cpNotifyDone)cpNotifyDone();if(window.gtag)gtag('event','conversion',{conversion_pair:'pdf>pdfsign'});
  }catch(e){
    hideProgress();setStatus('エラー: '+(e.message||'処理に失敗しました'));toast(e.message||'処理に失敗しました');
  }
  btn.disabled=false;
};
<\/script>`;

  if(p.tool==='exif')return `
<script src="https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js"><\/script>
<script src="https://cdn.jsdelivr.net/npm/heic2any@0.0.4/dist/heic2any.min.js"><\/script>
<script type="module">
import {convertFile} from '../assets/engine.js';
${COMMON_JS}
let files=[],results=[];
/* EXIF表示用パーサー（JPEG APP1 / PNG eXIf / WebP EXIF のTIFF構造を読むだけ。送信しない） */
function parseTiff(buf,base){
  const dv=new DataView(buf);
  if(base+8>buf.byteLength)return null;
  const le=dv.getUint16(base)===0x4949;
  if(!le&&dv.getUint16(base)!==0x4d4d)return null;
  const u16=o=>dv.getUint16(base+o,le),u32=o=>dv.getUint32(base+o,le);
  if(u16(2)!==42)return null;
  const typeSize={1:1,2:1,3:2,4:4,5:8,7:1,9:4,10:8};
  function readVal(off,type,count){
    const size=(typeSize[type]||1)*count;
    const p=size<=4?base+off:base+u32(off);
    if(p+size>buf.byteLength)return null;
    if(type===2){let t='';for(let i=0;i<count;i++){const c=dv.getUint8(p+i);if(!c)break;t+=String.fromCharCode(c)}return t.trim()}
    if(type===3)return dv.getUint16(p,le);
    if(type===4||type===9)return dv.getUint32(p,le);
    if(type===5||type===10){const n=dv.getUint32(p,le),d=dv.getUint32(p+4,le);return d?n/d:0}
    return null;
  }
  function readIfd(off){
    const out={};
    if(!off||base+off+2>buf.byteLength)return out;
    const n=u16(off);
    for(let i=0;i<n;i++){
      const e=off+2+i*12;
      if(base+e+12>buf.byteLength)break;
      out[u16(e)]=readVal(e+8,u16(e+2),u32(e+4));
    }
    return out;
  }
  const ifd0=readIfd(u32(4));
  const exif=ifd0[0x8769]?readIfd(ifd0[0x8769]):{};
  const gps=ifd0[0x8825]?readIfd(ifd0[0x8825]):null;
  return{ifd0,exif,gps};
}
async function readExif(file){
  const buf=await file.arrayBuffer();
  const dv=new DataView(buf);
  const u8=new Uint8Array(buf);
  // JPEG: APP1 Exif
  if(buf.byteLength>4&&dv.getUint16(0)===0xffd8){
    let o=2;
    while(o+4<=buf.byteLength){
      if(u8[o]!==0xff)break;
      const marker=u8[o+1],len=dv.getUint16(o+2);
      if(marker===0xe1&&len>8&&String.fromCharCode(...u8.slice(o+4,o+8))==='Exif')return parseTiff(buf,o+10);
      if(marker===0xda)break;
      o+=2+len;
    }
    return null;
  }
  // PNG: eXIfチャンク
  if(buf.byteLength>8&&dv.getUint32(0)===0x89504e47){
    let o=8;
    while(o+12<=buf.byteLength){
      const len=dv.getUint32(o),type=String.fromCharCode(...u8.slice(o+4,o+8));
      if(type==='eXIf')return parseTiff(buf,o+8);
      o+=12+len;
    }
    return null;
  }
  // WebP: EXIFチャンク
  if(buf.byteLength>16&&String.fromCharCode(...u8.slice(0,4))==='RIFF'&&String.fromCharCode(...u8.slice(8,12))==='WEBP'){
    let o=12;
    while(o+8<=buf.byteLength){
      const type=String.fromCharCode(...u8.slice(o,o+4)),len=dv.getUint32(o+4,true);
      if(type==='EXIF')return parseTiff(buf,o+8);
      o+=8+len+(len%2);
    }
    return null;
  }
  return null;
}
function exifRows(info){
  if(!info)return[['EXIF情報','見つかりませんでした（すでに削除済みか、対応外の形式です）'],['GPS位置情報','<span class="gpsNo">なし</span>']];
  const rows=[];
  const dt=info.exif[0x9003]||info.ifd0[0x0132];
  if(dt)rows.push(['撮影日時',escHtml(String(dt).replace(/^(\\d{4}):(\\d{2}):(\\d{2})/,'$1/$2/$3'))]);
  const cam=[info.ifd0[0x010f],info.ifd0[0x0110]].filter(Boolean).join(' ');
  if(cam)rows.push(['カメラ',escHtml(cam)]);
  if(info.ifd0[0x0131])rows.push(['ソフトウェア',escHtml(String(info.ifd0[0x0131]))]);
  if(info.exif[0xa002]&&info.exif[0xa003])rows.push(['画像サイズ',info.exif[0xa002]+' × '+info.exif[0xa003]+' px']);
  const shot=[];
  if(info.exif[0x829d])shot.push('F'+Number(info.exif[0x829d]).toFixed(1));
  if(info.exif[0x829a]){const v=Number(info.exif[0x829a]);shot.push(v>=1?v.toFixed(1)+'秒':'1/'+Math.round(1/v)+'秒')}
  if(info.exif[0x8827])shot.push('ISO '+info.exif[0x8827]);
  if(info.exif[0x920a])shot.push(Math.round(Number(info.exif[0x920a]))+'mm');
  if(shot.length)rows.push(['撮影設定',escHtml(shot.join(' / '))]);
  const hasGps=!!(info.gps&&(info.gps[2]!==undefined||info.gps[4]!==undefined));
  rows.push(['GPS位置情報',hasGps?'<span class="gpsYes">あり（削除されます）</span>':'<span class="gpsNo">なし</span>']);
  if(!rows.length||rows.length===1)rows.unshift(['EXIF情報','主要な情報は見つかりませんでした']);
  return rows;
}
wireDrop($('#drop'),$('#fileInput'),async fs=>{
  for(const f of fs){
    if(!f.type.startsWith('image/')&&!/\.(jpe?g|png|webp|heic|heif|tiff?)$/i.test(f.name)){toast('画像ファイルを選んでください: '+f.name);continue}
    files.push(f);
  }
  await renderInfo();
});
async function renderInfo(){
  const box=$('#exifInfo');box.innerHTML='';
  for(const f of files){
    let info=null;
    try{info=await readExif(f)}catch(e){}
    const card=document.createElement('div');card.className='exifCard';
    card.innerHTML='<h3>'+escHtml(f.name)+' <span class="sub">（'+fmtSize(f.size)+'）</span></h3><table>'+
      exifRows(info).map(r=>'<tr><th>'+r[0]+'</th><td>'+r[1]+'</td></tr>').join('')+'</table>';
    box.appendChild(card);
  }
  $('#go').disabled=!files.length;
  if(files.length)setStatus(files.length+' 件の写真を選択中。内容を確認して「EXIFを削除する」を押してください。');
}
$('#go').onclick=async()=>{if(window.cpAskNotify)cpAskNotify();
  const btn=$('#go');btn.disabled=true;results=[];$('#results').innerHTML='';$('#zipAll').disabled=true;
  let ok=0;
  for(let i=0;i<files.length;i++){
    setStatus('削除中… '+(i+1)+' / '+files.length+' 件目');
    try{
      const out=await convertFile(files[i],'noexif',{format:$('#exifFormat').value,onProgress:p=>setProgress((i+p)/files.length),onStatus:setStatus});
      for(const r of out){
        results.push(r);
        const row=document.createElement('div');row.className='fileRow';
        row.innerHTML='<span class="name">'+escHtml(r.name)+'</span><span class="sub">'+fmtSize(r.blob.size)+' / 位置情報: なし</span><span class="sp"></span>';
        const b=document.createElement('button');b.className='btn';b.style.padding='9px 18px';b.style.fontSize='14px';
        b.innerHTML='${ICONS.dl}ダウンロード';b.onclick=()=>download(r.blob,r.name);
        row.appendChild(b);$('#results').appendChild(row);
      }
      ok++;
      if(window.cpNotifyDone)cpNotifyDone();if(window.gtag)gtag('event','conversion',{conversion_pair:(files[i].name.split('.').pop()||'').toLowerCase()+'>noexif'});
    }catch(e){
      setStatus('エラー: '+(e.message||'処理に失敗しました'));toast(e.message||'処理に失敗しました');
    }
  }
  hideProgress();
  setStatus(ok+' / '+files.length+' 件のEXIF削除が完了しました。位置情報は含まれていません。');
  $('#zipAll').disabled=!results.length;
  btn.disabled=false;
};
$('#zipAll').onclick=async()=>{
  const zip=new JSZip();
  for(const r of results)zip.file(r.name,r.blob);
  download(await zip.generateAsync({type:'blob'}),'exif-removed.zip');
};
<\/script>`;
  if(p.tool==='idphoto')return `
<script src="https://cdn.jsdelivr.net/npm/heic2any@0.0.4/dist/heic2any.min.js"><\/script>
<script type="module">
${COMMON_JS}
const SIZES={resume:[30,40],passport:[35,45],license:[24,30],mynumber:[35,45],large:[40,50]};
const DPI=300,mm2px=mm=>Math.round(mm/25.4*DPI);
let bmp=null,zoom=1,offX=0,offY=0;
function targetPx(){const s=SIZES[$('#idSize').value]||SIZES.resume;return{w:mm2px(s[0]),h:mm2px(s[1]),mm:s}}
function coverScale(tw,th){return Math.max(tw/bmp.width,th/bmp.height)}
function drawTo(ctx,tw,th){
  const bg=$('#idBg').value;
  ctx.fillStyle=bg==='none'?'#ffffff':bg;
  ctx.fillRect(0,0,tw,th);
  const scale=coverScale(tw,th)*zoom;
  const dw=bmp.width*scale,dh=bmp.height*scale;
  const maxX=Math.max(0,(dw-tw)/2),maxY=Math.max(0,(dh-th)/2);
  const dx=(tw-dw)/2+offX/100*maxX*2*0.5,dy=(th-dh)/2+offY/100*maxY*2*0.5;
  if(bg==='none'){
    ctx.drawImage(bmp,dx,dy,dw,dh);
  }else{
    // 単色透過＋置換: 四隅の色を背景として検出し、近似色を透明化して背景色に重ねる
    const tc=document.createElement('canvas');tc.width=tw;tc.height=th;
    const tctx=tc.getContext('2d');
    tctx.drawImage(bmp,dx,dy,dw,dh);
    const img=tctx.getImageData(0,0,tw,th),d=img.data;
    const corners=[[2,2],[tw-3,2],[2,th-3],[tw-3,th-3]].map(([x,y])=>{const i=(y*tw+x)*4;return[d[i],d[i+1],d[i+2]]});
    const bgc=[0,1,2].map(k=>corners.map(c=>c[k]).sort((a,b)=>a-b)[1]);
    const tol=42,feather=36;
    for(let i=0;i<d.length;i+=4){
      const dist=Math.hypot(d[i]-bgc[0],d[i+1]-bgc[1],d[i+2]-bgc[2]);
      if(dist<tol)d[i+3]=0;
      else if(dist<tol+feather)d[i+3]=Math.round(255*(dist-tol)/feather);
    }
    tctx.putImageData(img,0,0);
    ctx.drawImage(tc,0,0);
  }
}
function render(){
  if(!bmp)return;
  const t=targetPx();
  const cv=$('#idCanvas');
  const pw=360,ph=Math.round(pw*t.h/t.w);
  if(cv.width!==pw||cv.height!==ph){cv.width=pw;cv.height=ph}
  drawTo(cv.getContext('2d'),pw,ph);
  $('#idZoomVal').textContent=Math.round(zoom*100)+'%';
  setStatus('サイズ '+t.mm[0]+'×'+t.mm[1]+'mm（'+t.w+'×'+t.h+'px、300dpi）。ドラッグやスライダーで顔の位置を合わせてください。');
}
async function loadPhoto(file){
  if(!file)return;
  try{
    let blob=file;
    if(/\.(heic|heif)$/i.test(file.name)&&window.heic2any){
      setStatus('HEICを変換中…');
      blob=await heic2any({blob:file,toType:'image/jpeg',quality:0.92});
      if(Array.isArray(blob))blob=blob[0];
    }
    bmp=await createImageBitmap(blob);
  }catch(e){
    try{
      const url=URL.createObjectURL(file);
      bmp=await new Promise((res,rej)=>{const im=new Image();im.onload=()=>res(im);im.onerror=rej;im.src=url});
    }catch(e2){toast('この画像は読み込めませんでした');return}
  }
  zoom=1;offX=0;offY=0;
  $('#idZoom').value=100;$('#idX').value=0;$('#idY').value=0;
  $('#dropTitle').textContent=file.name;
  $('#idWrap').style.display='';
  $('#idDl').disabled=false;$('#idSheet').disabled=false;
  render();
}
wireDrop($('#drop'),$('#fileInput'),fs=>loadPhoto(fs[0]));
$('#idSize').onchange=render;
$('#idBg').onchange=render;
$('#idZoom').oninput=e=>{zoom=Number(e.target.value)/100;render()};
$('#idX').oninput=e=>{offX=Number(e.target.value);render()};
$('#idY').oninput=e=>{offY=Number(e.target.value);render()};
const stage=$('#idStage');
let dragging=false,lastPos=null;
stage.addEventListener('pointerdown',e=>{if(!bmp)return;dragging=true;lastPos={x:e.clientX,y:e.clientY};stage.setPointerCapture(e.pointerId)});
stage.addEventListener('pointermove',e=>{
  if(!dragging||!bmp)return;
  const r=stage.getBoundingClientRect();
  offX=Math.max(-100,Math.min(100,offX+(e.clientX-lastPos.x)/r.width*160));
  offY=Math.max(-100,Math.min(100,offY+(e.clientY-lastPos.y)/r.height*160));
  lastPos={x:e.clientX,y:e.clientY};
  $('#idX').value=Math.round(offX);$('#idY').value=Math.round(offY);
  render();
});
['pointerup','pointercancel'].forEach(ev=>stage.addEventListener(ev,()=>{dragging=false}));
function makePhotoCanvas(){
  const t=targetPx();
  const c=document.createElement('canvas');c.width=t.w;c.height=t.h;
  drawTo(c.getContext('2d'),t.w,t.h);
  return c;
}
function canvasBlob(c){
  const fmt=$('#idFormat').value;
  return new Promise(r=>c.toBlob(r,fmt==='png'?'image/png':'image/jpeg',0.95));
}
$('#idDl').onclick=async()=>{
  if(!bmp)return;
  const t=targetPx();
  const blob=await canvasBlob(makePhotoCanvas());
  download(blob,'id-photo_'+t.mm[0]+'x'+t.mm[1]+'mm.'+$('#idFormat').value);
  if(window.cpNotifyDone)cpNotifyDone();
  if(window.gtag)gtag('event','conversion',{conversion_pair:'image>idphoto'});
  setStatus('証明写真（'+t.w+'×'+t.h+'px）をダウンロードしました。');
};
$('#idSheet').onclick=async()=>{
  if(!bmp)return;
  const t=targetPx();
  const sheetW=mm2px(89),sheetH=mm2px(127); // L判 89×127mm
  const margin=mm2px(4),gap=mm2px(3);
  const cols=Math.max(1,Math.floor((sheetW-margin*2+gap)/(t.w+gap)));
  const rows=Math.max(1,Math.floor((sheetH-margin*2+gap)/(t.h+gap)));
  const c=document.createElement('canvas');c.width=sheetW;c.height=sheetH;
  const ctx=c.getContext('2d');
  ctx.fillStyle='#ffffff';ctx.fillRect(0,0,sheetW,sheetH);
  const photo=makePhotoCanvas();
  const totalW=cols*t.w+(cols-1)*gap,totalH=rows*t.h+(rows-1)*gap;
  const ox=Math.round((sheetW-totalW)/2),oy=Math.round((sheetH-totalH)/2);
  ctx.strokeStyle='#cbd5e1';ctx.lineWidth=2;ctx.setLineDash([8,6]);
  for(let r=0;r<rows;r++)for(let col=0;col<cols;col++){
    const x=ox+col*(t.w+gap),y=oy+r*(t.h+gap);
    ctx.drawImage(photo,x,y);
    ctx.strokeRect(x-1,y-1,t.w+2,t.h+2);
  }
  const blob=await canvasBlob(c);
  download(blob,'id-photo_L-sheet_'+cols*rows+'mai.'+$('#idFormat').value);
  if(window.cpNotifyDone)cpNotifyDone();
  if(window.gtag)gtag('event','conversion',{conversion_pair:'image>idphoto-sheet'});
  setStatus('L判シート（'+cols*rows+'枚分、'+sheetW+'×'+sheetH+'px）をダウンロードしました。コンビニでL判写真プリントしてください。');
};
<\/script>`;
  if(p.tool==='facemosaic')return `
<script src="https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js"><\/script>
<script src="https://cdn.jsdelivr.net/npm/heic2any@0.0.4/dist/heic2any.min.js"><\/script>
<script type="module">
import {detectFaces,mosaicFacesBlob} from '../assets/engine.js';
${COMMON_JS}
let files=[],results=[],boxes=[];
wireDrop($('#drop'),$('#fileInput'),async fs=>{
  for(const f of fs){
    const ext=(f.name.split('.').pop()||'').toLowerCase();
    if(!['png','jpg','jpeg','webp','heic','heif','bmp'].includes(ext)&&!f.type.startsWith('image/')){toast('対応していない形式です: '+f.name);continue}
    files.push(f);
  }
  renderFiles();
  if(files.length)await showPreview();
});
function renderFiles(){
  $('#fileList').innerHTML=files.map((f,i)=>'<div class="fileRow"><span class="name">'+escHtml(f.name)+'</span><span class="sub">'+fmtSize(f.size)+'</span><span class="sp"></span><button class="iconbtn" data-del="'+i+'" title="削除"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6L6 18M6 6l12 12"/></svg></button></div>').join('');
  document.querySelectorAll('[data-del]').forEach(b=>b.onclick=async()=>{files.splice(+b.dataset.del,1);renderFiles();if(files.length)await showPreview();else{$('#faceWrap').style.display='none';$('#go').disabled=true}});
  $('#go').disabled=!files.length;
}
async function showPreview(){
  const img=$('#faceImg');
  img.src=URL.createObjectURL(files[0]);
  $('#faceWrap').style.display='';
  await detect();
}
async function detect(){
  setStatus('顔を検出しています…');
  try{
    boxes=await detectFaces(files[0]);
    drawBoxes();
    setStatus(boxes.length?boxes.length+'件の顔を検出しました。漏れがあればプレビューをドラッグして範囲を追加してください。':'顔が検出できませんでした。プレビューをドラッグして、手動で範囲を追加してください。');
  }catch(e){
    boxes=[];drawBoxes();
    setStatus('顔検出モデルを読み込めませんでした。プレビューをドラッグして、手動で範囲を追加してください。');
  }
}
function drawBoxes(){
  $('#faceBoxes').innerHTML=boxes.map((b,i)=>'<div data-box="'+i+'" title="クリックで削除" style="position:absolute;left:'+(b.x*100)+'%;top:'+(b.y*100)+'%;width:'+(b.w*100)+'%;height:'+(b.h*100)+'%;border:2.5px solid #2563eb;background:rgba(37,99,235,.18);border-radius:6px;cursor:pointer"></div>').join('');
  document.querySelectorAll('[data-box]').forEach(el=>el.onclick=e=>{e.stopPropagation();boxes.splice(+el.dataset.box,1);drawBoxes()});
}
$('#faceRedetect').onclick=detect;
$('#faceClear').onclick=()=>{boxes=[];drawBoxes()};
let dragStart=null;
const stage=$('#faceStage');
stage.addEventListener('pointerdown',e=>{
  if(e.target.dataset&&e.target.dataset.box!==undefined)return;
  const r=stage.getBoundingClientRect();
  dragStart={x:(e.clientX-r.left)/r.width,y:(e.clientY-r.top)/r.height};
  stage.setPointerCapture(e.pointerId);
});
stage.addEventListener('pointerup',e=>{
  if(!dragStart)return;
  const r=stage.getBoundingClientRect();
  const ex=(e.clientX-r.left)/r.width,ey=(e.clientY-r.top)/r.height;
  const x=Math.max(0,Math.min(dragStart.x,ex)),y=Math.max(0,Math.min(dragStart.y,ey));
  const w=Math.abs(ex-dragStart.x),h=Math.abs(ey-dragStart.y);
  dragStart=null;
  if(w>0.02&&h>0.02){boxes.push({x,y,w:Math.min(w,1-x),h:Math.min(h,1-y)});drawBoxes();setStatus('範囲を追加しました（合計'+boxes.length+'件）。')}
});
$('#go').onclick=async()=>{if(window.cpAskNotify)cpAskNotify();
  const btn=$('#go');btn.disabled=true;results=[];$('#results').innerHTML='';$('#zipAll').disabled=true;
  let ok=0;
  for(let i=0;i<files.length;i++){
    setStatus('処理中… '+(i+1)+' / '+files.length+' 件目');
    try{
      const bs=i===0?boxes:await detectFaces(files[i]);
      if(!bs.length){toast('顔が検出できませんでした: '+files[i].name);continue}
      const blob=await mosaicFacesBlob(files[i],bs,$('#faceMode').value,$('#faceStrength').value);
      const name=files[i].name.replace(/\\.[^.]+$/,'')+'_face-mosaic.png';
      results.push({blob,name});
      const row=document.createElement('div');row.className='fileRow';
      row.innerHTML='<img class="resultThumb" alt="モザイク結果プレビュー" src="'+URL.createObjectURL(blob)+'"><span class="name">'+escHtml(name)+'</span><span class="sub">'+bs.length+'件の顔・'+fmtSize(blob.size)+'</span><span class="sp"></span>';
      const b=document.createElement('button');b.className='btn';b.style.padding='9px 18px';b.style.fontSize='14px';
      b.innerHTML='${ICONS.dl}ダウンロード';b.onclick=()=>download(blob,name);
      row.appendChild(b);$('#results').appendChild(row);
      ok++;
      if(window.cpNotifyDone)cpNotifyDone();if(window.gtag)gtag('event','conversion',{conversion_pair:'image>facemosaic'});
    }catch(e){
      setStatus('エラー: '+(e.message||'処理に失敗しました'));toast(e.message||'処理に失敗しました');
    }
  }
  setStatus(ok+' / '+files.length+' 件の処理が完了しました。検出漏れがないか結果を確認してください。');
  $('#zipAll').disabled=!results.length;
  btn.disabled=false;
};
$('#zipAll').onclick=async()=>{
  const zip=new JSZip();
  for(const r of results)zip.file(r.name,r.blob);
  download(await zip.generateAsync({type:'blob'}),'face-mosaic.zip');
};
<\/script>`;
  if(p.tool==='transcribe')return `
<script type="module">
import {convertFile} from '../assets/engine.js';
${COMMON_JS}
let file=null;
wireDrop($('#drop'),$('#fileInput'),fs=>{
  if(!fs[0])return;
  file=fs[0];
  $('#dropTitle').textContent=file.name+'（'+fmtSize(file.size)+'）';
  $('#go').disabled=false;
  setStatus('モデルと言語を確認して「文字起こしする」を押してください。初回はモデルのダウンロードに時間がかかります。');
});
$('#go').onclick=async()=>{if(window.cpAskNotify)cpAskNotify();
  if(!file)return;
  const btn=$('#go');btn.disabled=true;$('#results').innerHTML='';$('#asrText').value='';
  try{
    const out=await convertFile(file,'transcribe',{asrModel:$('#asrModel').value,asrLang:$('#asrLang').value,onProgress:setProgress,onStatus:setStatus});
    hideProgress();
    for(const r of out){
      if(r.name.endsWith('.txt'))$('#asrText').value=await r.blob.text();
      const row=document.createElement('div');row.className='fileRow';
      row.innerHTML='<span class="name">'+escHtml(r.name)+'</span><span class="sub">'+fmtSize(r.blob.size)+'</span><span class="sp"></span>';
      const b=document.createElement('button');b.className='btn';b.style.padding='9px 18px';b.style.fontSize='14px';
      b.innerHTML='${ICONS.dl}ダウンロード';b.onclick=()=>download(r.blob,r.name);
      row.appendChild(b);$('#results').appendChild(row);
    }
    setStatus('文字起こしが完了しました。TXTと字幕SRTをダウンロードできます。');
    if(window.cpNotifyDone)cpNotifyDone();if(window.gtag)gtag('event','conversion',{conversion_pair:'audio>transcribe'});
  }catch(e){
    hideProgress();setStatus('エラー: '+(e.message||'文字起こしに失敗しました'));toast(e.message||'文字起こしに失敗しました');
  }
  btn.disabled=false;
};
<\/script>`;
  if(p.tool==='qrreader')return `
<script src="https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.js"><\/script>
<script type="module">
${COMMON_JS}
/* QR読み取り: jsQR (Apache-2.0) / バーコード: BarcodeDetector（対応ブラウザのみ） */
let stream=null,scanning=false,lastText='';
function showResult(text,format){
  if(!text||text===lastText)return;
  lastText=text;
  const isUrl=/^https?:\\/\\//i.test(text);
  const row=document.createElement('div');row.className='fileRow';
  row.innerHTML='<span class="name" style="word-break:break-all">'+escHtml(text)+'</span><span class="sub">'+escHtml(format||'')+'</span><span class="sp"></span>';
  const cp=document.createElement('button');cp.className='btn ghost';cp.style.padding='9px 16px';cp.style.fontSize='14px';cp.textContent='コピー';
  cp.onclick=async()=>{try{await navigator.clipboard.writeText(text);toast('コピーしました')}catch(e){toast('コピーできませんでした')}};
  row.appendChild(cp);
  if(isUrl){
    const op=document.createElement('a');op.className='btn';op.style.padding='9px 16px';op.style.fontSize='14px';
    op.href=text;op.target='_blank';op.rel='noopener noreferrer';op.textContent='リンクを開く';
    row.appendChild(op);
  }
  $('#results').prepend(row);
  setStatus('読み取りました。');
  if(window.gtag)gtag('event','conversion',{conversion_pair:'image>qrreader'});
}
async function decodeCanvas(cv){
  const ctx=cv.getContext('2d',{willReadFrequently:true});
  const img=ctx.getImageData(0,0,cv.width,cv.height);
  if(window.jsQR){
    const code=jsQR(img.data,cv.width,cv.height,{inversionAttempts:'attemptBoth'});
    if(code&&code.data){showResult(code.data,'QRコード');return true}
  }
  if('BarcodeDetector' in window){
    try{
      const det=new BarcodeDetector();
      const codes=await det.detect(cv);
      if(codes.length&&codes[0].rawValue){showResult(codes[0].rawValue,codes[0].format||'バーコード');return true}
    }catch(e){}
  }
  return false;
}
wireDrop($('#drop'),$('#fileInput'),async fs=>{
  const f=fs[0];if(!f)return;
  if(!f.type.startsWith('image/')){toast('画像ファイルを選んでください: '+f.name);return}
  lastText='';
  setStatus('読み取り中…');
  try{
    const bmp=await createImageBitmap(f);
    const scale=Math.min(1,1600/Math.max(bmp.width,bmp.height));
    const cv=document.createElement('canvas');
    cv.width=Math.max(1,Math.round(bmp.width*scale));cv.height=Math.max(1,Math.round(bmp.height*scale));
    cv.getContext('2d').drawImage(bmp,0,0,cv.width,cv.height);
    if(!await decodeCanvas(cv))setStatus('コードが見つかりませんでした。コードが大きく・まっすぐ写った画像をお試しください。バーコードは対応ブラウザ（Chrome系）でのみ読み取れます。');
  }catch(e){setStatus('画像を読み取れませんでした。別の画像をお試しください。')}
});
async function scanLoop(){
  const video=$('#camVideo');
  const cv=document.createElement('canvas');
  while(scanning&&stream){
    if(video.readyState>=2&&video.videoWidth){
      cv.width=video.videoWidth;cv.height=video.videoHeight;
      cv.getContext('2d').drawImage(video,0,0);
      await decodeCanvas(cv);
    }
    await new Promise(r=>setTimeout(r,250));
  }
}
function stopCam(){
  scanning=false;
  if(stream){stream.getTracks().forEach(t=>t.stop());stream=null}
  $('#camVideo').style.display='none';
  $('#camStop').style.display='none';
  $('#camBtn').style.display='';
}
$('#camBtn').onclick=async()=>{
  if(!navigator.mediaDevices||!navigator.mediaDevices.getUserMedia){toast('このブラウザはカメラに対応していません');return}
  try{
    stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:'environment'},audio:false});
  }catch(e){toast('カメラを起動できませんでした。ブラウザのカメラ許可をご確認ください');return}
  const video=$('#camVideo');
  video.srcObject=stream;video.style.display='block';
  await video.play().catch(()=>{});
  $('#camBtn').style.display='none';$('#camStop').style.display='';
  lastText='';scanning=true;
  setStatus('カメラでコードを写してください。読み取ると結果が表示されます。映像は送信されません。');
  scanLoop();
};
$('#camStop').onclick=()=>{stopCam();setStatus('カメラを止めました。')};
window.addEventListener('pagehide',stopCam);
<\/script>`;
  if(p.tool==='pdfpages')return `
<script type="module">
${COMMON_JS}
/* PDFページ編集: サムネイルは pdf.js (Apache-2.0)、保存は pdf-lib (MIT) */
let file=null,pages=[],origCount=0;
async function loadPdfLib(){
  if(window.PDFLib)return window.PDFLib;
  await new Promise((resolve,reject)=>{
    const sc=document.createElement('script');
    sc.src='https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js';
    sc.onload=resolve;sc.onerror=()=>reject(new Error('PDFエンジンの読み込みに失敗しました'));
    document.head.appendChild(sc);
  });
  return window.PDFLib;
}
function renderPages(){
  const grid=$('#pageGrid');
  grid.innerHTML='';
  pages.forEach((pg,i)=>{
    const card=document.createElement('div');card.className='pageCard';
    const img=document.createElement('img');img.src=pg.thumb;img.alt=(pg.srcIndex+1)+'ページ目';
    img.style.transform='rotate('+pg.rotate+'deg)';
    const label=document.createElement('div');label.className='pageLabel';
    label.textContent=(i+1)+' 枚目（元 '+(pg.srcIndex+1)+' ページ'+(pg.rotate?'・'+pg.rotate+'°回転':'')+'）';
    const btns=document.createElement('div');btns.className='pageBtns';
    const mk=(title,path,fn,dis)=>{
      const b=document.createElement('button');b.type='button';b.title=title;b.disabled=!!dis;
      b.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="'+path+'"/></svg>';
      b.onclick=fn;return b;
    };
    btns.appendChild(mk('左へ移動','M15 18l-6-6 6-6',()=>{const t=pages[i-1];pages[i-1]=pages[i];pages[i]=t;renderPages()},i===0));
    btns.appendChild(mk('右へ移動','M9 6l6 6-6 6',()=>{const t=pages[i+1];pages[i+1]=pages[i];pages[i]=t;renderPages()},i===pages.length-1));
    btns.appendChild(mk('90°回転','M21 12a9 9 0 1 1-2.64-6.36M21 3v6h-6',()=>{pg.rotate=(pg.rotate+90)%360;renderPages()}));
    btns.appendChild(mk('このページを削除','M18 6L6 18M6 6l12 12',()=>{pages.splice(i,1);renderPages()}));
    card.appendChild(img);card.appendChild(label);card.appendChild(btns);
    grid.appendChild(card);
  });
  $('#go').disabled=!pages.length;
  $('#resetPages').disabled=!file;
  if(file)setStatus(pages.length+' ページ（元 '+origCount+' ページ）。並べ替え・回転・削除をして「編集したPDFを保存」を押してください。');
}
async function loadPdf(f){
  file=f;pages=[];$('#results').innerHTML='';
  setStatus('ページを読み込んでいます…');
  const pdfjs=await import('https://cdn.jsdelivr.net/npm/pdfjs-dist@4.2.67/build/pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc='https://cdn.jsdelivr.net/npm/pdfjs-dist@4.2.67/build/pdf.worker.min.mjs';
  const doc=await pdfjs.getDocument({data:await f.arrayBuffer()}).promise;
  origCount=doc.numPages;
  for(let i=1;i<=doc.numPages;i++){
    const page=await doc.getPage(i);
    const vp0=page.getViewport({scale:1});
    const scale=220/Math.max(vp0.width,vp0.height);
    const vp=page.getViewport({scale});
    const c=document.createElement('canvas');c.width=Math.ceil(vp.width);c.height=Math.ceil(vp.height);
    const ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);
    await page.render({canvasContext:ctx,viewport:vp}).promise;
    pages.push({srcIndex:i-1,rotate:0,thumb:c.toDataURL('image/jpeg',0.8)});
    setProgress(i/doc.numPages);
  }
  hideProgress();
  $('#dropTitle').textContent=f.name+'（'+fmtSize(f.size)+'・'+origCount+'ページ）';
  renderPages();
}
wireDrop($('#drop'),$('#fileInput'),fs=>{
  if(!fs[0])return;
  const ext=(fs[0].name.split('.').pop()||'').toLowerCase();
  if(ext!=='pdf'){toast('PDFファイルを選んでください: '+fs[0].name);return}
  loadPdf(fs[0]).catch(e=>{hideProgress();setStatus('エラー: '+(e.message||'PDFを読み取れませんでした'))});
});
$('#resetPages').onclick=()=>{if(file)loadPdf(file).catch(e=>setStatus('エラー: '+(e.message||'読み込みに失敗しました')))};
$('#go').onclick=async()=>{if(window.cpAskNotify)cpAskNotify();
  if(!file||!pages.length)return;
  const btn=$('#go');btn.disabled=true;$('#results').innerHTML='';
  try{
    setStatus('保存中…');
    const {PDFDocument,degrees}=await loadPdfLib();
    const src=await PDFDocument.load(await file.arrayBuffer(),{ignoreEncryption:true});
    const out=await PDFDocument.create();
    const copied=await out.copyPages(src,pages.map(pg=>pg.srcIndex));
    copied.forEach((page,i)=>{
      if(pages[i].rotate)page.setRotation(degrees(((page.getRotation().angle||0)+pages[i].rotate)%360));
      out.addPage(page);
    });
    const bytes=await out.save();
    const blob=new Blob([bytes],{type:'application/pdf'});
    const name=file.name.replace(/\\.[^.]+$/,'')+'_edited.pdf';
    const row=document.createElement('div');row.className='fileRow';
    row.innerHTML='<span class="name">'+escHtml(name)+'</span><span class="sub">'+fmtSize(blob.size)+'・'+pages.length+'ページ</span><span class="sp"></span>';
    const b=document.createElement('button');b.className='btn';b.style.padding='9px 18px';b.style.fontSize='14px';
    b.innerHTML='${ICONS.dl}ダウンロード';b.onclick=()=>download(blob,name);
    row.appendChild(b);$('#results').appendChild(row);
    setStatus('編集したPDFを作成しました（'+pages.length+'ページ）。');
    if(window.cpNotifyDone)cpNotifyDone();if(window.gtag)gtag('event','conversion',{conversion_pair:'pdf>pdfedit'});
  }catch(e){
    setStatus('エラー: '+(e.message||'保存に失敗しました'));toast(e.message||'保存に失敗しました');
  }
  btn.disabled=!pages.length;
};
<\/script>`;
  if(p.tool==='imgjoin')return `
<script src="https://cdn.jsdelivr.net/npm/heic2any@0.0.4/dist/heic2any.min.js"><\/script>
<script type="module">
${COMMON_JS}
const EXTS=['png','jpg','jpeg','webp','heic','heif','bmp','gif','svg','avif'];
let files=[];
async function loadBmp(f){
  const ext=(f.name.split('.').pop()||'').toLowerCase();
  if(ext==='heic'||ext==='heif'){
    const out=await heic2any({blob:f,toType:'image/png'});
    return createImageBitmap(Array.isArray(out)?out[0]:out);
  }
  if(ext==='svg'){
    const url=URL.createObjectURL(f);
    try{
      const img=new Image();
      await new Promise((res,rej)=>{img.onload=res;img.onerror=()=>rej(new Error('SVGを読み取れませんでした'));img.src=url});
      if(!img.naturalWidth||!img.naturalHeight){img.width=800;img.height=600}
      return img;
    }finally{setTimeout(()=>URL.revokeObjectURL(url),1000)}
  }
  return createImageBitmap(f);
}
wireDrop($('#drop'),$('#fileInput'),fs=>{
  for(const f of fs){
    const ext=(f.name.split('.').pop()||'').toLowerCase();
    if(!EXTS.includes(ext)&&!f.type.startsWith('image/')){toast('対応していない形式です: '+f.name);continue}
    files.push(f);
  }
  renderFiles();
});
function renderFiles(){
  $('#fileList').innerHTML=files.map((f,i)=>'<div class="fileRow"><span class="name">'+(i+1)+'. '+escHtml(f.name)+'</span><span class="sub">'+fmtSize(f.size)+'</span><span class="sp"></span>'
    +'<button class="iconbtn" data-up="'+i+'" title="上へ" '+(i===0?'disabled':'')+'><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 15l-6-6-6 6"/></svg></button>'
    +'<button class="iconbtn" data-down="'+i+'" title="下へ" '+(i===files.length-1?'disabled':'')+'><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 9l6 6 6-6"/></svg></button>'
    +'<button class="iconbtn" data-del="'+i+'" title="削除"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6L6 18M6 6l12 12"/></svg></button></div>').join('');
  document.querySelectorAll('[data-del]').forEach(b=>b.onclick=()=>{files.splice(+b.dataset.del,1);renderFiles()});
  document.querySelectorAll('[data-up]').forEach(b=>b.onclick=()=>{const i=+b.dataset.up;const t=files[i-1];files[i-1]=files[i];files[i]=t;renderFiles()});
  document.querySelectorAll('[data-down]').forEach(b=>b.onclick=()=>{const i=+b.dataset.down;const t=files[i+1];files[i+1]=files[i];files[i]=t;renderFiles()});
  $('#go').disabled=files.length<2;
  if(files.length)setStatus(files.length+' 枚の画像を選択中。'+(files.length<2?'もう1枚追加してください。':'方向と間隔を確認して「連結する」を押してください。'));
}
$('#go').onclick=async()=>{if(window.cpAskNotify)cpAskNotify();
  if(files.length<2)return;
  const btn=$('#go');btn.disabled=true;$('#results').innerHTML='';
  try{
    setStatus('連結中…');
    const bmps=[];
    for(const f of files)bmps.push(await loadBmp(f));
    const dir=$('#joinDir').value;
    const gap=Math.max(0,Math.min(500,Math.round(Number($('#joinGap').value)||0)));
    const bg=$('#joinBg').value;
    let cw,ch;const dims=[];
    if(dir==='vertical'){
      cw=bmps[0].width;
      ch=gap*(bmps.length-1);
      for(const b of bmps){const h=Math.round(b.height*cw/b.width);dims.push({w:cw,h});ch+=h}
    }else{
      ch=bmps[0].height;
      cw=gap*(bmps.length-1);
      for(const b of bmps){const w=Math.round(b.width*ch/b.height);dims.push({w,h:ch});cw+=w}
    }
    if(cw>30000||ch>30000||cw*ch>120000000)throw new Error('連結後の画像が大きすぎます。枚数を減らすか、先にリサイズしてください');
    const c=document.createElement('canvas');c.width=cw;c.height=ch;
    const ctx=c.getContext('2d');ctx.fillStyle=bg;ctx.fillRect(0,0,cw,ch);
    let x=0,y=0;
    bmps.forEach((b,i)=>{
      ctx.drawImage(b,x,y,dims[i].w,dims[i].h);
      if(dir==='vertical')y+=dims[i].h+gap;else x+=dims[i].w+gap;
    });
    const fmt=$('#joinFmt').value;
    const blob=await new Promise(r=>c.toBlob(r,fmt==='jpg'?'image/jpeg':'image/png',0.92));
    if(!blob)throw new Error('画像の作成に失敗しました');
    const name='joined.'+fmt;
    const row=document.createElement('div');row.className='fileRow';
    row.innerHTML='<img class="resultThumb" alt="連結結果プレビュー" src="'+URL.createObjectURL(blob)+'"><span class="name">'+name+'</span><span class="sub">'+cw+'×'+ch+'px・'+fmtSize(blob.size)+'</span><span class="sp"></span>';
    const b=document.createElement('button');b.className='btn';b.style.padding='9px 18px';b.style.fontSize='14px';
    b.innerHTML='${ICONS.dl}ダウンロード';b.onclick=()=>download(blob,name);
    row.appendChild(b);$('#results').appendChild(row);
    setStatus(files.length+' 枚を連結しました（'+cw+'×'+ch+'px）。');
    if(window.cpNotifyDone)cpNotifyDone();if(window.gtag)gtag('event','conversion',{conversion_pair:'image>imgjoin'});
  }catch(e){
    setStatus('エラー: '+(e.message||'連結に失敗しました'));toast(e.message||'連結に失敗しました');
  }
  btn.disabled=files.length<2;
};
<\/script>`;
  if(p.tool==='palette')return `
<script src="https://cdn.jsdelivr.net/npm/heic2any@0.0.4/dist/heic2any.min.js"><\/script>
<script type="module">
${COMMON_JS}
let file=null,cssText='';
wireDrop($('#drop'),$('#fileInput'),fs=>{
  if(!fs[0])return;
  const ext=(fs[0].name.split('.').pop()||'').toLowerCase();
  if(!['png','jpg','jpeg','webp','heic','heif','bmp','gif','svg','avif'].includes(ext)&&!fs[0].type.startsWith('image/')){toast('画像ファイルを選んでください: '+fs[0].name);return}
  file=fs[0];
  $('#dropTitle').textContent=file.name+'（'+fmtSize(file.size)+'）';
  $('#go').disabled=false;
  setStatus('色数を選んで「色を抽出する」を押してください。');
});
$('#go').onclick=async()=>{
  if(!file)return;
  const btn=$('#go');btn.disabled=true;
  try{
    setStatus('抽出中…');
    let bmp;
    const ext=(file.name.split('.').pop()||'').toLowerCase();
    if(ext==='heic'||ext==='heif'){
      const out=await heic2any({blob:file,toType:'image/png'});
      bmp=await createImageBitmap(Array.isArray(out)?out[0]:out);
    }else bmp=await createImageBitmap(file);
    const scale=Math.min(1,200/Math.max(bmp.width,bmp.height));
    const w=Math.max(1,Math.round(bmp.width*scale)),h=Math.max(1,Math.round(bmp.height*scale));
    const c=document.createElement('canvas');c.width=w;c.height=h;
    const ctx=c.getContext('2d',{willReadFrequently:true});
    ctx.drawImage(bmp,0,0,w,h);
    const data=ctx.getImageData(0,0,w,h).data;
    // 4bit/チャンネルに量子化して頻度集計し、近い色は統合する
    const buckets=new Map();
    let total=0;
    for(let i=0;i<data.length;i+=4){
      if(data[i+3]<128)continue;
      const r=data[i],g=data[i+1],b=data[i+2];
      const key=((r>>4)<<8)|((g>>4)<<4)|(b>>4);
      let bk=buckets.get(key);
      if(!bk){bk={n:0,r:0,g:0,b:0};buckets.set(key,bk)}
      bk.n++;bk.r+=r;bk.g+=g;bk.b+=b;total++;
    }
    if(!total)throw new Error('色を抽出できませんでした（透明な画像の可能性があります）');
    const sorted=[...buckets.values()].map(bk=>({n:bk.n,r:Math.round(bk.r/bk.n),g:Math.round(bk.g/bk.n),b:Math.round(bk.b/bk.n)}))
      .sort((a,b)=>b.n-a.n);
    const want=Number($('#palCount').value)||8;
    const picked=[];
    for(const col of sorted){
      if(picked.length>=want)break;
      const near=picked.some(p=>Math.hypot(p.r-col.r,p.g-col.g,p.b-col.b)<36);
      if(!near)picked.push(col);
    }
    for(const col of sorted){if(picked.length>=want)break;if(!picked.includes(col))picked.push(col)}
    const hex2=v=>v.toString(16).padStart(2,'0');
    const grid=$('#swatches');grid.innerHTML='';
    const lines=[];
    picked.forEach((col,i)=>{
      const hex=('#'+hex2(col.r)+hex2(col.g)+hex2(col.b)).toUpperCase();
      const rgb='rgb('+col.r+', '+col.g+', '+col.b+')';
      const pct=(col.n/total*100).toFixed(1);
      lines.push('  --color-'+(i+1)+': '+hex+';');
      const card=document.createElement('div');card.className='swatch';
      const chip=document.createElement('button');chip.type='button';chip.className='swatchChip';
      chip.style.background=hex;chip.title='HEXをコピー';
      chip.onclick=()=>copyText(hex);
      const info=document.createElement('div');info.className='swatchInfo';
      const hb=document.createElement('button');hb.type='button';hb.textContent=hex;hb.title='HEXをコピー';hb.onclick=()=>copyText(hex);
      const rb=document.createElement('button');rb.type='button';rb.textContent=rgb;rb.title='RGBをコピー';rb.onclick=()=>copyText(rgb);
      const pc=document.createElement('span');pc.textContent=pct+'%';
      info.appendChild(hb);info.appendChild(rb);info.appendChild(pc);
      card.appendChild(chip);card.appendChild(info);
      grid.appendChild(card);
    });
    cssText=':root {\\n'+lines.join('\\n')+'\\n}';
    $('#cssOut').value=cssText;
    $('#copyCss').disabled=false;
    setStatus(picked.length+' 色を抽出しました。色やHEX・RGBをクリックするとコピーできます。');
    if(window.gtag)gtag('event','conversion',{conversion_pair:'image>palette'});
  }catch(e){
    setStatus('エラー: '+(e.message||'抽出に失敗しました'));toast(e.message||'抽出に失敗しました');
  }
  btn.disabled=false;
};
$('#copyCss').onclick=()=>{if(cssText)copyText(cssText,'CSS変数をコピーしました')};
<\/script>`;
  if(p.tool==='pdfpagenum')return singleScript('pdfpagenum',
    "{pageNumPos:$('#pageNumPos').value,pageNumStart:parseInt($('#pageNumStart').value,10)||1,pageNumFormat:$('#pageNumFormat').value}",
    'pdf>pdfpagenum',['pdf'],'PDFファイルを選んでください',
    "setStatus('ページ番号を追加しました。');");
  if(p.tool==='voladj')return singleScript('voladj',
    "{volPercent:Number($('#volPercent').value),bitrate:$('#bitrate').value}",
    'media>voladj',['mp3','wav','ogg','m4a','flac','aac','opus','mp4','mov','webm','mkv','avi','m4v'],'対応していない形式です',
    "setStatus('音量調整が完了しました（'+$('#volPercent').value+'%）。');");
  if(p.tool==='gifspeed')return singleScript('gifspeed',
    "{rate:parseFloat($('#rate').value)}",
    'gif>gifspeed',['gif'],'GIFファイルを選んでください',
    "setStatus('GIFの速度を変更しました（'+$('#rate').value+'倍）。');");
  if(p.tool==='border')return multiImgScript('border',
    "{borderMode:$('#borderMode').value,borderColor:$('#borderColor').value,borderWidth:parseInt($('#borderWidth').value,10)||0}",
    'image>border','border-images.zip',['png','jpg','jpeg','webp','heic','heif','bmp','gif','svg','avif']);
  if(p.tool==='imgadjust')return multiImgScript('imgadjust',
    "{adjBrightness:Number($('#adjBrightness').value),adjContrast:Number($('#adjContrast').value),adjSaturate:Number($('#adjSaturate').value),adjTemp:Number($('#adjTemp').value)}",
    'image>imgadjust','adjusted-images.zip',['png','jpg','jpeg','webp','heic','heif','bmp','gif','svg','avif'])
    .replace(/<\/script>\s*$/, `
(function(){
  var ids=['adjBrightness','adjContrast','adjSaturate','adjTemp'];
  function sync(){
    ids.forEach(function(id){
      var v=document.getElementById(id).value;
      document.getElementById(id+'Val').textContent=id==='adjTemp'?v:v+'%';
    });
    var img=document.getElementById('adjPreview');
    var t=Number(document.getElementById('adjTemp').value);
    img.style.filter='brightness('+document.getElementById('adjBrightness').value+'%) contrast('+document.getElementById('adjContrast').value+'%) saturate('+document.getElementById('adjSaturate').value+'%)'+(t>0?' sepia('+(t*0.35)+'%)':t<0?' hue-rotate('+(t*0.15)+'deg)':'');
  }
  ids.forEach(function(id){document.getElementById(id).addEventListener('input',sync)});
  var lastPreview=null;
  function preview(){
    var img=document.getElementById('adjPreview');
    if(!files.length){img.style.display='none';lastPreview=null;return}
    if(lastPreview===files[0])return;
    lastPreview=files[0];
    img.src=URL.createObjectURL(files[0]);img.style.display='block';sync();
  }
  new MutationObserver(preview).observe(document.getElementById('fileList'),{childList:true});
})();
</script>`);
  if(p.tool==='imgsplit')return multiImgScript('imgsplit',
    "{splitCols:parseInt($('#splitCols').value,10)||3,splitRows:parseInt($('#splitRows').value,10)||3}",
    'image>imgsplit','split-images.zip',['png','jpg','jpeg','webp','heic','heif','bmp','gif','svg','avif']);
  if(p.tool==='collage')return `
<script src="https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js"><\/script>
<script src="https://cdn.jsdelivr.net/npm/heic2any@0.0.4/dist/heic2any.min.js"><\/script>
<script type="module">
import {convertFile} from '../assets/engine.js';
${COMMON_JS}
let files=[];
wireDrop($('#drop'),$('#fileInput'),fs=>{
  for(const f of fs){
    const ext=(f.name.split('.').pop()||'').toLowerCase();
    if(!['png','jpg','jpeg','webp','heic','heif','bmp','gif','svg','avif'].includes(ext)&&!f.type.startsWith('image/')){toast('対応していない形式です: '+f.name);continue}
    files.push(f);
  }
  renderFiles();
});
function renderFiles(){
  $('#fileList').innerHTML=files.map((f,i)=>'<div class="fileRow"><span class="name">'+escHtml(f.name)+'</span><span class="sub">'+fmtSize(f.size)+'</span><span class="sp"></span><button class="iconbtn" data-del="'+i+'" title="削除"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6L6 18M6 6l12 12"/></svg></button></div>').join('');
  document.querySelectorAll('[data-del]').forEach(b=>b.onclick=()=>{files.splice(+b.dataset.del,1);renderFiles()});
  $('#go').disabled=files.length<2;
  if(files.length)setStatus(files.length+' 枚の画像を選択中。'+(files.length<2?'もう1枚追加してください。':'設定を確認して実行してください。'));
}
$('#go').onclick=async()=>{if(window.cpAskNotify)cpAskNotify();
  const btn=$('#go');btn.disabled=true;$('#results').innerHTML='';
  try{
    setStatus('コラージュを作成中…');
    const cols=parseInt($('#collageCols').value,10)||0;
    const out=await convertFile(files[0],'collage',{mergeFiles:files,collageCols:cols>0?cols:undefined,collageGap:parseInt($('#collageGap').value,10)||0,collageBg:$('#collageBg').value,onProgress:setProgress,onStatus:setStatus});
    hideProgress();
    const r=out[0];
    const img=document.createElement('img');img.alt='コラージュ結果';img.src=URL.createObjectURL(r.blob);
    img.style.cssText='max-width:100%;border-radius:14px;margin-top:14px';
    $('#results').appendChild(img);
    const row=document.createElement('div');row.className='fileRow';
    row.innerHTML='<span class="name">'+escHtml(r.name)+'</span><span class="sub">'+fmtSize(r.blob.size)+'</span><span class="sp"></span>';
    const b=document.createElement('button');b.className='btn';b.style.padding='9px 18px';b.style.fontSize='14px';
    b.innerHTML='${ICONS.dl}ダウンロード';b.onclick=()=>download(r.blob,r.name);
    row.appendChild(b);$('#results').appendChild(row);
    setStatus('コラージュが完成しました。');
    if(window.cpNotifyDone)cpNotifyDone();if(window.gtag)gtag('event','conversion',{conversion_pair:'image>collage'});
  }catch(e){
    hideProgress();setStatus('エラー: '+(e.message||'処理に失敗しました'));toast(e.message||'処理に失敗しました');
  }
  btn.disabled=files.length<2;
};
<\/script>`;
  if(p.tool==='vignette')return multiImgScript('vignette',
    "{vigMode:$('#vigMode').value,vigStrength:Number($('#vigStrength').value)}",
    'image>vignette','vignette-images.zip',['png','jpg','jpeg','webp','heic','heif','bmp','gif','svg','avif']);
  if(p.tool==='thumbnail')return `
<script src="https://cdn.jsdelivr.net/npm/heic2any@0.0.4/dist/heic2any.min.js"><\/script>
<script type="module">
import {convertFile} from '../assets/engine.js';
${COMMON_JS}
let file=null;
wireDrop($('#drop'),$('#fileInput'),fs=>{
  if(!fs[0])return;
  file=fs[0];
  $('#dropTitle').textContent=file.name+'（'+fmtSize(file.size)+'）';
  setStatus('背景画像を選択しました。文字を入力して実行してください。');
});
$('#go').onclick=async()=>{if(window.cpAskNotify)cpAskNotify();
  const btn=$('#go');btn.disabled=true;$('#results').innerHTML='';
  try{
    setStatus('サムネイルを作成中…');
    const src=file||new File([new Uint8Array(0)],'blank.png',{type:'image/png'});
    const out=await convertFile(src,'thumbnail',{thumbText:$('#thumbText').value,thumbSize:$('#thumbSize').value,thumbColor:$('#thumbColor').value,thumbBg:$('#thumbBg').value,thumbFont:Number($('#thumbFont').value),thumbPos:$('#thumbPos').value,thumbDim:Number($('#thumbDim').value),onProgress:setProgress,onStatus:setStatus});
    hideProgress();
    const r=out[0];
    const img=document.createElement('img');img.alt='サムネイル結果';img.src=URL.createObjectURL(r.blob);
    img.style.cssText='max-width:100%;border-radius:14px;margin-top:14px';
    $('#results').appendChild(img);
    const row=document.createElement('div');row.className='fileRow';
    row.innerHTML='<span class="name">'+escHtml(r.name)+'</span><span class="sub">'+fmtSize(r.blob.size)+'</span><span class="sp"></span>';
    const b=document.createElement('button');b.className='btn';b.style.padding='9px 18px';b.style.fontSize='14px';
    b.innerHTML='${ICONS.dl}ダウンロード';b.onclick=()=>download(r.blob,r.name);
    row.appendChild(b);$('#results').appendChild(row);
    setStatus('サムネイルが完成しました。');
    if(window.cpNotifyDone)cpNotifyDone();if(window.gtag)gtag('event','conversion',{conversion_pair:'image>thumbnail'});
  }catch(e){
    hideProgress();setStatus('エラー: '+(e.message||'処理に失敗しました'));toast(e.message||'処理に失敗しました');
  }
  btn.disabled=false;
};
<\/script>`;
  if(p.tool==='silence')return singleScript('silence',
    "{silenceDb:Number($('#silenceDb').value),bitrate:$('#bitrate').value}",
    'media>silence',['mp3','wav','ogg','m4a','flac','aac','opus','mp4','mov','webm','mkv','avi','m4v'],'対応していない形式です',
    "setStatus('無音カットが完了しました（'+fmtSize(file.size)+' → '+fmtSize(r.blob.size)+'）。');");
  if(p.tool==='waveform')return singleScript('waveform',
    "{waveSize:$('#waveSize').value,waveColor:$('#waveColor').value,waveBg:$('#waveBg').value}",
    'media>waveform',['mp3','wav','ogg','m4a','flac','aac','opus','mp4','mov','webm','mkv','avi','m4v'],'対応していない形式です',
    "setStatus('波形画像が完成しました。');const im=document.createElement('img');im.alt='波形画像';im.src=URL.createObjectURL(r.blob);im.style.cssText='max-width:100%;border-radius:14px;margin-top:14px';$('#results').appendChild(im);");
  if(p.tool==='subtitle')return `
<script type="module">
import {convertFile} from '../assets/engine.js';
${COMMON_JS}
let file=null,srtFile=null;
function syncGo(){$('#go').disabled=!(file&&srtFile)}
wireDrop($('#drop'),$('#fileInput'),fs=>{
  if(!fs[0])return;
  const ext=(fs[0].name.split('.').pop()||'').toLowerCase();
  if(!['mp4','mov','webm','mkv','avi','m4v'].includes(ext)){toast('動画ファイルを選んでください: '+fs[0].name);return}
  file=fs[0];
  $('#dropTitle').textContent=file.name+'（'+fmtSize(file.size)+'）';
  setStatus(srtFile?'設定を確認して実行してください。':'SRT字幕ファイルも選んでください。');
  syncGo();
});
$('#srtInput').addEventListener('change',e=>{
  srtFile=e.target.files[0]||null;
  if(srtFile)setStatus(file?'設定を確認して実行してください。':'字幕を選択しました。動画も選んでください。');
  syncGo();
});
$('#go').onclick=async()=>{if(window.cpAskNotify)cpAskNotify();
  if(!file||!srtFile)return;
  const btn=$('#go');btn.disabled=true;$('#results').innerHTML='';
  try{
    setStatus('字幕を焼き付け中…動画の長さによって時間がかかります。');
    const out=await convertFile(file,'subtitle',{subtitleFile:srtFile,onProgress:setProgress,onStatus:setStatus});
    hideProgress();
    const r=out[0];
    const row=document.createElement('div');row.className='fileRow';
    row.innerHTML='<span class="name">'+escHtml(r.name)+'</span><span class="sub">'+fmtSize(r.blob.size)+'</span><span class="sp"></span>';
    const b=document.createElement('button');b.className='btn';b.style.padding='9px 18px';b.style.fontSize='14px';
    b.innerHTML='${ICONS.dl}ダウンロード';b.onclick=()=>download(r.blob,r.name);
    row.appendChild(b);$('#results').appendChild(row);
    setStatus('字幕の焼き付けが完了しました。');
    if(window.cpNotifyDone)cpNotifyDone();if(window.gtag)gtag('event','conversion',{conversion_pair:'video>subtitle'});
  }catch(e){
    hideProgress();setStatus('エラー: '+(e.message||'処理に失敗しました'));toast(e.message||'処理に失敗しました');
  }
  btn.disabled=false;
};
<\/script>`;
  if(p.tool==='vreverse')return singleScript('vreverse',"{}",
    'video>vreverse',['mp4','mov','webm','mkv','avi','m4v'],'動画ファイルを選んでください',
    "setStatus('逆再生動画が完成しました。');");
  if(p.tool==='pdfsplit')return `
<script src="https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js"><\/script>
<script type="module">
import {convertFile} from '../assets/engine.js';
${COMMON_JS}
let file=null,results=[];
wireDrop($('#drop'),$('#fileInput'),fs=>{
  if(!fs[0])return;
  const ext=(fs[0].name.split('.').pop()||'').toLowerCase();
  if(ext!=='pdf'){toast('PDFファイルを選んでください: '+fs[0].name);return}
  file=fs[0];
  $('#dropTitle').textContent=file.name+'（'+fmtSize(file.size)+'）';
  $('#go').disabled=false;
  setStatus('設定を確認して実行してください。');
});
$('#go').onclick=async()=>{if(window.cpAskNotify)cpAskNotify();
  if(!file)return;
  const btn=$('#go');btn.disabled=true;results=[];$('#results').innerHTML='';$('#zipAll').disabled=true;
  try{
    setStatus('分割中…');
    const out=await convertFile(file,'pdfsplit',{onProgress:setProgress,onStatus:setStatus});
    hideProgress();
    for(const r of out){
      results.push(r);
      const row=document.createElement('div');row.className='fileRow';
      row.innerHTML='<span class="name">'+escHtml(r.name)+'</span><span class="sub">'+fmtSize(r.blob.size)+'</span><span class="sp"></span>';
      const b=document.createElement('button');b.className='btn';b.style.padding='9px 18px';b.style.fontSize='14px';
      b.innerHTML='${ICONS.dl}ダウンロード';b.onclick=()=>download(r.blob,r.name);
      row.appendChild(b);$('#results').appendChild(row);
    }
    setStatus(out.length+' ページに分割しました。');
    $('#zipAll').disabled=!results.length;
    if(window.cpNotifyDone)cpNotifyDone();if(window.gtag)gtag('event','conversion',{conversion_pair:'pdf>pdfsplit'});
  }catch(e){
    hideProgress();setStatus('エラー: '+(e.message||'処理に失敗しました'));toast(e.message||'処理に失敗しました');
  }
  btn.disabled=false;
};
$('#zipAll').onclick=async()=>{
  const zip=new JSZip();
  for(const r of results)zip.file(r.name,r.blob);
  download(await zip.generateAsync({type:'blob'}),'split-pages.zip');
};
<\/script>`;
  if(p.tool==='pdfmeta')return `
<script type="module">
import {convertFile} from '../assets/engine.js';
${COMMON_JS}
let file=null;
wireDrop($('#drop'),$('#fileInput'),async fs=>{
  if(!fs[0])return;
  const ext=(fs[0].name.split('.').pop()||'').toLowerCase();
  if(ext!=='pdf'){toast('PDFファイルを選んでください: '+fs[0].name);return}
  file=fs[0];
  $('#dropTitle').textContent=file.name+'（'+fmtSize(file.size)+'）';
  $('#go').disabled=true;
  setStatus('現在のメタデータを読み込んでいます…');
  try{
    const out=await convertFile(file,'pdfmeta',{metaReadOnly:true,onProgress:setProgress,onStatus:setStatus});
    hideProgress();
    const info=out[0].meta||{};
    $('#metaTitle').value=info.title||'';
    $('#metaAuthor').value=info.author||'';
    $('#metaSubject').value=info.subject||'';
    $('#metaKeywords').value=info.keywords||'';
    setStatus('全'+(info.pages||'?')+'ページ。現在のメタデータを表示しました。書き換えて保存してください。');
    $('#go').disabled=false;
  }catch(e){
    hideProgress();setStatus('エラー: '+(e.message||'読み込みに失敗しました'));toast(e.message||'読み込みに失敗しました');
  }
});
$('#go').onclick=async()=>{if(window.cpAskNotify)cpAskNotify();
  if(!file)return;
  const btn=$('#go');btn.disabled=true;$('#results').innerHTML='';
  try{
    setStatus('保存中…');
    const out=await convertFile(file,'pdfmeta',{metaTitle:$('#metaTitle').value,metaAuthor:$('#metaAuthor').value,metaSubject:$('#metaSubject').value,metaKeywords:$('#metaKeywords').value,onProgress:setProgress,onStatus:setStatus});
    hideProgress();
    const r=out[0];
    const row=document.createElement('div');row.className='fileRow';
    row.innerHTML='<span class="name">'+escHtml(r.name)+'</span><span class="sub">'+fmtSize(r.blob.size)+'</span><span class="sp"></span>';
    const b=document.createElement('button');b.className='btn';b.style.padding='9px 18px';b.style.fontSize='14px';
    b.innerHTML='${ICONS.dl}ダウンロード';b.onclick=()=>download(r.blob,r.name);
    row.appendChild(b);$('#results').appendChild(row);
    setStatus('メタデータを保存しました。');
    if(window.cpNotifyDone)cpNotifyDone();if(window.gtag)gtag('event','conversion',{conversion_pair:'pdf>pdfmeta'});
  }catch(e){
    hideProgress();setStatus('エラー: '+(e.message||'処理に失敗しました'));toast(e.message||'処理に失敗しました');
  }
  btn.disabled=false;
};
<\/script>`;
  if(p.tool==='gifcompress')return singleScript('gifcompress',
    "{gifFps:Number($('#gifFps').value),gifWidth:Number($('#gifWidth').value)}",'gif>gifcompress',
    ['gif'],'GIFファイルを選んでください',
    "const ratio=file.size?Math.round((1-r.blob.size/file.size)*100):0;setStatus('圧縮完了: '+fmtSize(file.size)+' → '+fmtSize(r.blob.size)+(ratio>0?'（'+ratio+'%削減）':ratio<0?'（このGIFはこれ以上小さくなりませんでした）':'（サイズは変わりませんでした）'));");
  if(p.tool==='sharpen')return multiImgScript('sharpen',
    "{sharpenAmt:Number($('#sharpenAmt').value)}",
    'image>sharpen','sharpen-images.zip',['png','jpg','jpeg','webp','heic','heif','bmp','gif','svg','avif']);
  if(p.tool==='duotone')return multiImgScript('duotone',
    "{duoDark:$('#duoDark').value,duoLight:$('#duoLight').value}",
    'image>duotone','duotone-images.zip',['png','jpg','jpeg','webp','heic','heif','bmp','gif','svg','avif']);
  if(p.tool==='pixel')return multiImgScript('pixel',
    "{pixelDots:parseInt($('#pixelDots').value,10)||64}",
    'image>pixel','pixel-images.zip',['png','jpg','jpeg','webp','heic','heif','bmp','gif','svg','avif']);
  if(p.tool==='ascii')return multiImgScript('ascii',
    "{asciiCols:parseInt($('#asciiCols').value,10)||100,asciiInvert:$('#asciiInvert').value==='1'}",
    'image>ascii','ascii-art.zip',['png','jpg','jpeg','webp','heic','heif','bmp','gif','svg','avif']);
  if(p.tool==='gifhq')return singleScript('gifhq',
    "{gifFps:Number($('#gifFps').value),gifWidth:Number($('#gifWidth').value)}",
    'video>gifhq',['mp4','mov','webm','mkv','avi','m4v'],'動画ファイルを選んでください',
    "setStatus('高画質GIFが完成しました。');");
  if(p.tool==='audioeq')return singleScript('audioeq',
    "{eqPreset:$('#eqPreset').value,bitrate:$('#bitrate').value}",
    'media>audioeq',['mp3','wav','ogg','m4a','flac','aac','opus','mp4','mov','webm','mkv','avi','m4v'],'対応していない形式です',
    "setStatus('イコライザーの適用が完了しました。');");
  if(p.tool==='reverb')return singleScript('reverb',
    "{reverbPreset:$('#reverbPreset').value,bitrate:$('#bitrate').value}",
    'media>reverb',['mp3','wav','ogg','m4a','flac','aac','opus','mp4','mov','webm','mkv','avi','m4v'],'対応していない形式です',
    "setStatus('リバーブの適用が完了しました。');");
  if(p.tool==='videofade')return singleScript('videofade',
    "{fadeIn:parseFloat($('#fadeIn').value)||0,fadeOut:parseFloat($('#fadeOut').value)||0}",
    'video>videofade',['mp4','mov','webm','mkv','avi','m4v'],'動画ファイルを選んでください',
    "setStatus('フェードの適用が完了しました。');");
  if(p.tool==='pdfbooklet')return singleScript('pdfbooklet',
    "{bookletMode:$('#bookletMode').value}",
    'pdf>pdfbooklet',['pdf'],'PDFファイルを選んでください',
    "setStatus('小冊子面付けが完了しました。両面印刷（短辺綴じ）して折ってください。');");
  if(p.tool==='pdfcrop')return singleScript('pdfcrop',
    "{cropL:Number($('#cropL').value),cropR:Number($('#cropR').value),cropT:Number($('#cropT').value),cropB:Number($('#cropB').value)}",
    'pdf>pdfcrop',['pdf'],'PDFファイルを選んでください',
    "setStatus('余白カットが完了しました。');");
  if(p.tool==='texttools')return `
<script type="module">
${COMMON_JS}
function zen2han(s){
  return s.replace(/[！-～]/g,c=>String.fromCharCode(c.charCodeAt(0)-0xFEE0)).replace(/　/g,' ');
}
function han2zen(s){
  return s.replace(/[!-~]/g,c=>String.fromCharCode(c.charCodeAt(0)+0xFEE0)).replace(/ /g,'　');
}
const ops={
  dedupe:ls=>[...new Set(ls)],
  sort:ls=>[...ls].sort((a,b)=>a.localeCompare(b,'ja')),
  sortdesc:ls=>[...ls].sort((a,b)=>b.localeCompare(a,'ja')),
  number:ls=>ls.map((l,i)=>(i+1)+'. '+l),
  nonumber:ls=>ls.map(l=>l.replace(/^\\s*\\d+\\s*[.)、:]\\s*/,'')),
  trim:ls=>ls.map(l=>l.trim()),
  blank:ls=>ls.filter(l=>l.trim()!==''),
  reverse:ls=>[...ls].reverse(),
};
document.querySelectorAll('[data-tt]').forEach(b=>b.onclick=()=>{
  const input=$('#ttIn').value;
  if(!input){toast('テキストを入力してください');return}
  const kind=b.dataset.tt;
  let out;
  if(kind==='zen2han')out=zen2han(input);
  else if(kind==='han2zen')out=han2zen(input);
  else if(kind==='upper')out=input.toUpperCase();
  else if(kind==='lower')out=input.toLowerCase();
  else out=ops[kind](input.replace(/\\r\\n?/g,'\\n').split('\\n')).join('\\n');
  $('#ttOut').value=out;
  setStatus('整形しました（'+out.split('\\n').length+' 行 / '+out.length+' 文字）。');
  if(window.gtag)gtag('event','conversion',{conversion_pair:'text>texttools'});
});
$('#ttCopy').onclick=()=>{if($('#ttOut').value)copyText($('#ttOut').value,'結果をコピーしました')};
$('#ttDl').onclick=()=>{if($('#ttOut').value)download(new Blob([$('#ttOut').value],{type:'text/plain'}),'text-tools.txt')};
$('#ttSwap').onclick=()=>{$('#ttIn').value=$('#ttOut').value;setStatus('結果を入力に戻しました。続けて整形できます。')};
<\/script>`;
  if(p.tool==='rotfree')return multiImgScript('rotfree',
    "{angle:Number($('#rotAngle').value),rotBg:$('#rotBgMode').value==='color'?$('#rotBg').value:'transparent'}",
    'image>rotfree','rotated-images.zip',['png','jpg','jpeg','webp','heic','heif','bmp','gif','svg','avif']);
  if(p.tool==='flip')return multiImgScript('flip',
    "{flipDir:$('#flipDir').value}",
    'image>flip','flipped-images.zip',['png','jpg','jpeg','webp','heic','heif','bmp','gif','svg','avif']);
  if(p.tool==='partcolor')return multiImgScript('partcolor',
    "{partX:Number($('#partX').value),partY:Number($('#partY').value),partR:Number($('#partR').value)}",
    'image>partcolor','partcolor-images.zip',['png','jpg','jpeg','webp','heic','heif','bmp','gif','svg','avif']);
  if(p.tool==='tone')return multiImgScript('tone',
    "{gamma:Number($('#gamma').value)}",
    'image>tone','tone-images.zip',['png','jpg','jpeg','webp','heic','heif','bmp','gif','svg','avif']);
  if(p.tool==='speedpitch')return singleScript('speedpitch',
    "{rate:Number($('#spRate').value),bitrate:$('#bitrate').value}",
    'media>speedpitch',['mp3','wav','ogg','m4a','flac','aac','opus','mp4','mov','webm','mkv','avi','m4v'],'対応していない形式です',
    "setStatus('速度＋ピッチの変更が完了しました。');");
  if(p.tool==='channel')return singleScript('channel',
    "{channelMode:$('#channelMode').value,bitrate:$('#bitrate').value}",
    'media>channel',['mp3','wav','ogg','m4a','flac','aac','opus','mp4','mov','webm','mkv','avi','m4v'],'対応していない形式です',
    "setStatus('チャンネル変換が完了しました。');");
  if(p.tool==='pdfblank')return singleScript('pdfblank',
    "{blankMode:$('#blankMode').value,blankPos:$('#blankPos').value,blankCount:parseInt($('#blankCount').value,10)||1}",
    'pdf>pdfblank',['pdf'],'PDFファイルを選んでください',
    "setStatus('処理が完了しました。');");
  if(p.tool==='snapshot')return `
<script src="https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js"><\/script>
<script type="module">
${COMMON_JS}
let file=null,results=[];
wireDrop($('#drop'),$('#fileInput'),fs=>{
  if(!fs[0])return;
  const ext=(fs[0].name.split('.').pop()||'').toLowerCase();
  if(!['mp4','webm','mov','m4v'].includes(ext)&&!fs[0].type.startsWith('video/')){toast('動画ファイルを選んでください: '+fs[0].name);return}
  file=fs[0];
  $('#dropTitle').textContent=file.name+'（'+fmtSize(file.size)+'）';
  $('#go').disabled=false;
  setStatus('切り出す秒数を指定して実行してください。');
});
$('#go').onclick=async()=>{if(window.cpAskNotify)cpAskNotify();
  if(!file)return;
  const times=$('#snapTimes').value.split(/[,、\\s]+/).map(x=>parseFloat(x)).filter(x=>isFinite(x)&&x>=0);
  if(!times.length){toast('秒数を入力してください（例: 1, 3.5, 10）');return}
  if(times.length>50){toast('一度に指定できるのは50件までです');return}
  const btn=$('#go');btn.disabled=true;$('#zipAll').disabled=true;
  for(const r of results)URL.revokeObjectURL(r.url);
  results=[];$('#snapGrid').innerHTML='';$('#results').innerHTML='';
  const url=URL.createObjectURL(file);
  const video=document.createElement('video');
  video.muted=true;video.playsInline=true;video.preload='auto';video.src=url;
  try{
    await new Promise((resolve,reject)=>{
      video.onloadedmetadata=resolve;
      video.onerror=()=>reject(new Error('この動画はブラウザで再生できませんでした。先にMP4へ変換してからお試しください'));
    });
    const duration=video.duration;
    if(!isFinite(duration)||duration<=0)throw new Error('動画の長さを取得できませんでした');
    const c=document.createElement('canvas');
    c.width=video.videoWidth;c.height=video.videoHeight;
    const ctx=c.getContext('2d');
    const base=file.name.replace(/\\.[^.]+$/,'');
    for(let i=0;i<times.length;i++){
      const t=Math.min(times[i],Math.max(0,duration-0.01));
      await new Promise((resolve,reject)=>{
        const to=setTimeout(()=>reject(new Error('フレームの読み込みがタイムアウトしました')),10000);
        video.onseeked=()=>{clearTimeout(to);resolve()};
        video.currentTime=t;
      });
      ctx.drawImage(video,0,0,c.width,c.height);
      const blob=await new Promise(r=>c.toBlob(r,'image/png'));
      results.push({blob,url:URL.createObjectURL(blob),time:times[i],name:base+'_'+String(times[i]).replace('.','_')+'s.png'});
      setProgress((i+1)/times.length);
      setStatus('切り出し中… '+(i+1)+' / '+times.length+' 枚');
    }
    $('#snapGrid').innerHTML=results.map((r,i)=>
      '<div class="frameItem"><img src="'+r.url+'" alt="スクリーンショット '+(i+1)+'"><div class="fi"><span>'+r.time+'秒</span><button type="button" data-dl="'+i+'" title="この画像を保存">${ICONS.dl}</button></div></div>'
    ).join('');
    document.querySelectorAll('[data-dl]').forEach(b=>b.onclick=()=>{const r=results[+b.dataset.dl];download(r.blob,r.name)});
    hideProgress();
    setStatus(results.length+' 枚のスクリーンショットを切り出しました（動画の長さ '+duration.toFixed(1)+' 秒）。');
    $('#zipAll').disabled=false;
    if(window.cpNotifyDone)cpNotifyDone();if(window.gtag)gtag('event','conversion',{conversion_pair:'video>snapshot'});
  }catch(e){
    hideProgress();setStatus(e.message||'切り出しに失敗しました');toast(e.message||'切り出しに失敗しました');
  }finally{
    URL.revokeObjectURL(url);
    btn.disabled=false;
  }
};
$('#zipAll').onclick=async()=>{
  if(!results.length)return;
  const zip=new JSZip();
  for(const r of results)zip.file(r.name,r.blob);
  download(await zip.generateAsync({type:'blob'}),'snapshots.zip');
};
<\/script>`;
  if(p.tool==='pdfimages')return `
<script src="https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js"><\/script>
<script type="module">
import {convertFile} from '../assets/engine.js';
${COMMON_JS}
let file=null,results=[];
wireDrop($('#drop'),$('#fileInput'),fs=>{
  if(!fs[0])return;
  const ext=(fs[0].name.split('.').pop()||'').toLowerCase();
  if(ext!=='pdf'){toast('PDFファイルを選んでください: '+fs[0].name);return}
  file=fs[0];
  $('#dropTitle').textContent=file.name+'（'+fmtSize(file.size)+'）';
  $('#go').disabled=false;
  setStatus('「画像を抽出する」を押してください。');
});
$('#go').onclick=async()=>{if(window.cpAskNotify)cpAskNotify();
  if(!file)return;
  const btn=$('#go');btn.disabled=true;$('#zipAll').disabled=true;
  for(const r of results)if(r.url)URL.revokeObjectURL(r.url);
  results=[];$('#imgGrid').innerHTML='';$('#results').innerHTML='';
  try{
    setStatus('抽出中…');
    const out=await convertFile(file,'pdfimages',{onProgress:setProgress,onStatus:setStatus});
    hideProgress();
    results=out.map(r=>({...r,url:URL.createObjectURL(r.blob)}));
    $('#imgGrid').innerHTML=results.map((r,i)=>
      '<div class="frameItem"><img src="'+r.url+'" alt="抽出画像 '+(i+1)+'" style="object-fit:contain;background:#fff"><div class="fi"><span>'+escHtml(r.name)+'</span><button type="button" data-dl="'+i+'" title="この画像を保存">${ICONS.dl}</button></div></div>'
    ).join('');
    document.querySelectorAll('[data-dl]').forEach(b=>b.onclick=()=>{const r=results[+b.dataset.dl];download(r.blob,r.name)});
    setStatus(results.length+' 枚の画像を抽出しました。');
    $('#zipAll').disabled=false;
    if(window.cpNotifyDone)cpNotifyDone();if(window.gtag)gtag('event','conversion',{conversion_pair:'pdf>pdfimages'});
  }catch(e){
    hideProgress();setStatus('エラー: '+(e.message||'抽出に失敗しました'));toast(e.message||'抽出に失敗しました');
  }
  btn.disabled=false;
};
$('#zipAll').onclick=async()=>{
  if(!results.length)return;
  const zip=new JSZip();
  for(const r of results)zip.file(r.name,r.blob);
  download(await zip.generateAsync({type:'blob'}),'pdf-images.zip');
};
<\/script>`;
  if(p.tool==='barcode')return `
<script src="https://cdn.jsdelivr.net/npm/jsbarcode@3.12.1/dist/JsBarcode.all.min.js"><\/script>
<script type="module">
${COMMON_JS}
let valid=false;
function janCheckDigit(digits12){
  let sum=0;
  for(let i=0;i<12;i++){const d=+digits12[i];sum+= (i%2===0)? d : d*3}
  return String((10-(sum%10))%10);
}
function render(){
  window.__bcMsg=0;
  let text=$('#bcText').value.trim();
  const format=$('#bcFormat').value;
  valid=false;
  if(!text){setStatus('コードの内容を入力してください。');return}
  if(format==='EAN13'&&/^\\d{12}$/.test(text)){
    text=text+janCheckDigit(text);
    window.__bcMsg=1;setStatus('チェックデジットを自動計算しました: '+text);
  }else if(format==='EAN8'&&/^\\d{7}$/.test(text)){
    let sum=0;for(let i=0;i<7;i++){const d=+text[i];sum+=(i%2===0)?d*3:d}
    text=text+String((10-(sum%10))%10);
    window.__bcMsg=1;setStatus('チェックデジットを自動計算しました: '+text);
  }
  try{
    JsBarcode('#bcSvg',text,{
      format,displayValue:$('#bcShowText').checked,
      height:Number($('#bcHeight').value)||80,width:2,margin:12,
      fontSize:16,background:'#ffffff',lineColor:'#000000',
    });
    valid=true;
    if(!window.__bcMsg)setStatus('生成できました。PNGまたはSVGでダウンロードできます。入力内容は送信されません。');
  }catch(e){
    setStatus('この内容は選択した規格では生成できません。JANは数字12〜13桁、EAN-8は数字7〜8桁、CODE39は英大文字・数字・記号の一部が使えます。');
  }
}
['bcText','bcFormat','bcHeight','bcShowText'].forEach(id=>{
  document.getElementById(id).addEventListener('input',render);
  document.getElementById(id).addEventListener('change',render);
});
render();
$('#bcPng').onclick=()=>{
  if(!valid){toast('先に有効なバーコードを生成してください');return}
  const svg=$('#bcSvg');
  const xml=new XMLSerializer().serializeToString(svg);
  const img=new Image();
  img.onload=()=>{
    const scale=3;
    const c=document.createElement('canvas');
    c.width=img.naturalWidth*scale;c.height=img.naturalHeight*scale;
    const ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);
    ctx.drawImage(img,0,0,c.width,c.height);
    c.toBlob(b=>download(b,'barcode.png'),'image/png');
    if(window.gtag)gtag('event','conversion',{conversion_pair:'text>barcode'});
  };
  img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(xml);
};
$('#bcSvgDl').onclick=()=>{
  if(!valid){toast('先に有効なバーコードを生成してください');return}
  const xml=new XMLSerializer().serializeToString($('#bcSvg'));
  download(new Blob([xml],{type:'image/svg+xml'}),'barcode.svg');
  if(window.gtag)gtag('event','conversion',{conversion_pair:'text>barcode'});
};
<\/script>`;
  if(p.tool==='calendar')return `
<script type="module">
${COMMON_JS}
const now=new Date();
$('#calYear').value=now.getFullYear();
$('#calMonth').value=String(now.getMonth()+1);
function nthMonday(y,m,n){const d=new Date(y,m-1,1);const off=(8-d.getDay())%7;return 1+off+(n-1)*7}
function equinoxDay(y,spring){
  const c=spring?20.8431:23.2488;
  return Math.floor(c+0.242194*(y-1980)-Math.floor((y-1980)/4));
}
function holidaysOf(y){
  const h={};
  const add=(m,d,name)=>{h[m+'-'+d]=name};
  add(1,1,'元日');add(1,nthMonday(y,1,2),'成人の日');add(2,11,'建国記念の日');add(2,23,'天皇誕生日');
  add(3,equinoxDay(y,true),'春分の日');add(4,29,'昭和の日');add(5,3,'憲法記念日');add(5,4,'みどりの日');add(5,5,'こどもの日');
  add(7,nthMonday(y,7,3),'海の日');add(8,11,'山の日');add(9,nthMonday(y,9,3),'敬老の日');
  add(9,equinoxDay(y,false),'秋分の日');add(10,nthMonday(y,10,2),'スポーツの日');
  add(11,3,'文化の日');add(11,23,'勤労感謝の日');
  return h;
}
function render(){
  const y=Math.max(1900,Math.min(2100,parseInt($('#calYear').value,10)||now.getFullYear()));
  const m=parseInt($('#calMonth').value,10)||1;
  const color=$('#calColor').value;
  const monStart=$('#calMonStart').checked;
  const showHol=$('#calHoliday').checked;
  const hol=holidaysOf(y);
  const title=$('#calTitle').value.trim()||(y+'年'+m+'月');
  const W=1200,H=900;
  const c=$('#calCanvas');c.width=W;c.height=H;
  const ctx=c.getContext('2d');
  ctx.fillStyle='#ffffff';ctx.fillRect(0,0,W,H);
  ctx.fillStyle=color;ctx.fillRect(0,0,W,130);
  ctx.fillStyle='#ffffff';ctx.font='800 56px "Hiragino Kaku Gothic ProN","Noto Sans JP",sans-serif';
  ctx.textAlign='center';ctx.textBaseline='middle';
  ctx.fillText(title,W/2,68,W-80);
  const days=monStart?['月','火','水','木','金','土','日']:['日','月','火','水','木','金','土'];
  const gx=50,gy=170,gw=W-100,cellW=gw/7,cellH=104;
  ctx.font='700 30px "Hiragino Kaku Gothic ProN","Noto Sans JP",sans-serif';
  days.forEach((d,i)=>{
    const dow=monStart?(i+1)%7:i;
    ctx.fillStyle=dow===0?'#dc2626':dow===6?'#2563eb':'#475569';
    ctx.fillText(d,gx+cellW*(i+0.5),gy+24);
  });
  const first=new Date(y,m-1,1);
  let startDow=first.getDay();
  if(monStart)startDow=(startDow+6)%7;
  const lastDate=new Date(y,m,0).getDate();
  const today=new Date();
  for(let d=1;d<=lastDate;d++){
    const idx=startDow+d-1,col=idx%7,row=Math.floor(idx/7);
    const x=gx+cellW*col,y2=gy+52+cellH*row;
    const dow=new Date(y,m-1,d).getDay();
    const holName=showHol?hol[m+'-'+d]:null;
    const isToday=today.getFullYear()===y&&today.getMonth()===m-1&&today.getDate()===d;
    if(isToday){ctx.fillStyle=color;ctx.beginPath();ctx.arc(x+cellW/2,y2+34,34,0,Math.PI*2);ctx.fill()}
    ctx.fillStyle=isToday?'#ffffff':(dow===0||holName)?'#dc2626':dow===6?'#2563eb':'#0f172a';
    ctx.font='800 40px "Hiragino Kaku Gothic ProN","Noto Sans JP",sans-serif';
    ctx.fillText(String(d),x+cellW/2,y2+36);
    if(holName){
      ctx.fillStyle='#dc2626';ctx.font='600 17px "Hiragino Kaku Gothic ProN","Noto Sans JP",sans-serif';
      ctx.fillText(holName,x+cellW/2,y2+76,cellW-8);
    }
  }
  ctx.fillStyle='#94a3b8';ctx.font='500 20px sans-serif';ctx.textAlign='right';
  ctx.fillText('変換ポケット',W-50,H-34);
}
['calYear','calMonth','calTitle','calColor','calHoliday','calMonStart'].forEach(id=>{
  document.getElementById(id).addEventListener('input',render);
  document.getElementById(id).addEventListener('change',render);
});
render();
$('#calDl').onclick=()=>{
  const y=$('#calYear').value,m=$('#calMonth').value;
  $('#calCanvas').toBlob(b=>download(b,'calendar-'+y+'-'+String(m).padStart(2,'0')+'.png'),'image/png');
  if(window.gtag)gtag('event','conversion',{conversion_pair:'text>calendar'});
};
<\/script>`;
  if(p.tool==='namecard')return `
<script type="module">
${COMMON_JS}
const CW=1075,CH=650; // 91x55mm @300dpi相当
function drawCard(ctx,ox,oy,scale){
  const name=$('#ncName').value.trim()||'名前';
  const role=$('#ncRole').value.trim();
  const contact=$('#ncContact').value.split(/\\n/).map(x=>x.trim()).filter(Boolean).slice(0,4);
  const tpl=$('#ncTemplate').value;
  const accent=$('#ncColor').value;
  ctx.save();ctx.translate(ox,oy);ctx.scale(scale,scale);
  const dark=tpl==='dark';
  ctx.fillStyle=dark?'#0f172a':'#ffffff';ctx.fillRect(0,0,CW,CH);
  if(tpl==='blue'){ctx.fillStyle=accent;ctx.fillRect(0,0,26,CH)}
  if(tpl==='green'){ctx.fillStyle=accent;ctx.fillRect(0,CH-26,CW,26)}
  if(tpl==='minimal'){ctx.strokeStyle=accent;ctx.lineWidth=3;ctx.strokeRect(28,28,CW-56,CH-56)}
  const ink=dark?'#f8fafc':'#0f172a',sub=dark?'#cbd5e1':'#475569';
  const x0=tpl==='blue'?96:84;
  ctx.textAlign='left';ctx.textBaseline='alphabetic';
  if(role){ctx.fillStyle=accent;ctx.font='700 34px "Hiragino Kaku Gothic ProN","Noto Sans JP",sans-serif';ctx.fillText(role,x0,150,CW-x0-60)}
  ctx.fillStyle=ink;ctx.font='800 84px "Hiragino Kaku Gothic ProN","Noto Sans JP",sans-serif';
  ctx.fillText(name,x0,268,CW-x0-60);
  ctx.fillStyle=accent;ctx.fillRect(x0,302,120,7);
  ctx.fillStyle=sub;ctx.font='500 33px "Hiragino Kaku Gothic ProN","Noto Sans JP",sans-serif';
  contact.forEach((line,i)=>ctx.fillText(line,x0,392+i*52,CW-x0-60));
  ctx.restore();
}
function render(){
  const c=$('#ncCanvas');c.width=CW;c.height=CH;
  const ctx=c.getContext('2d');
  drawCard(ctx,0,0,1);
}
['ncName','ncRole','ncContact','ncTemplate','ncColor'].forEach(id=>{
  document.getElementById(id).addEventListener('input',render);
  document.getElementById(id).addEventListener('change',render);
});
render();
$('#ncDl').onclick=()=>{
  $('#ncCanvas').toBlob(b=>download(b,'name-card.png'),'image/png');
  if(window.gtag)gtag('event','conversion',{conversion_pair:'text>namecard'});
};
$('#ncSheet').onclick=()=>{
  // A4 210x297mm @300dpi = 2480x3508、名刺91x55mmを2列x5行=10枚
  const W=2480,H=3508;
  const c=document.createElement('canvas');c.width=W;c.height=H;
  const ctx=c.getContext('2d');
  ctx.fillStyle='#ffffff';ctx.fillRect(0,0,W,H);
  const mx=Math.round((W-CW*2)/2),my=Math.round((H-CH*5)/2);
  for(let r=0;r<5;r++)for(let col=0;col<2;col++){
    drawCard(ctx,mx+col*CW,my+r*CH,1);
  }
  ctx.strokeStyle='#cbd5e1';ctx.lineWidth=2;ctx.setLineDash([10,8]);
  for(let r=0;r<=5;r++){ctx.beginPath();ctx.moveTo(mx-30,my+r*CH);ctx.lineTo(mx+CW*2+30,my+r*CH);ctx.stroke()}
  for(let col=0;col<=2;col++){ctx.beginPath();ctx.moveTo(mx+col*CW,my-30);ctx.lineTo(mx+col*CW,my+CH*5+30);ctx.stroke()}
  c.toBlob(b=>download(b,'name-card-sheet-a4.png'),'image/png');
  if(window.gtag)gtag('event','conversion',{conversion_pair:'text>namecard'});
};
<\/script>`;
  return pairScript(p);
}

function renderPage(p){
  const url=`${SITE}/${p.slug}/`;
  const title=`${p.title} - 無料・アップロード不要 | 変換ポケット`;
  const desc=pageDesc(p);
  const body=p.kind==='special'?specialBody(p):pairBody(p);
  const script=p.kind==='special'?specialScript(p):pairScript(p);
  const rel=related(p).map(r=>`      <a class="rel" href="../${r.slug}/">${ICONS.arrow}${esc(r.title)}</a>`).join('\n');
  const faq=faqs(p).map(([q,a])=>`    <details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('\n');
  const ld=JSON.stringify({'@context':'https://schema.org','@type':'WebApplication',name:'変換ポケット '+p.title,url,applicationCategory:'UtilitiesApplication',operatingSystem:'Web',inLanguage:'ja',offers:{'@type':'Offer',price:0,priceCurrency:'JPY'},description:desc});
  return `<!DOCTYPE html>
<html lang="ja">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<script>(function(){try{var t=localStorage.getItem('cp-theme');if(t!=='dark'&&t!=='light')t=window.matchMedia&&matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';document.documentElement.dataset.theme=t;}catch(e){}})();</script>
<link rel="manifest" href="../manifest.json">
<meta name="theme-color" content="#2563eb">
<link rel="apple-touch-icon" href="../assets/icon.png">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${url}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="変換ポケット">
<meta property="og:title" content="${esc(p.title)} - 変換ポケット">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${url}">
<meta name="twitter:card" content="summary">
<link rel="icon" href="../favicon.ico" sizes="48x48">
<link rel="icon" type="image/png" href="../favicon-192.png" sizes="192x192">
<link rel="apple-touch-icon" href="../favicon-192.png">
<script type="application/ld+json">${ld}</script>
<style>${CSS}</style>
<!-- Google Analytics (GA4): 変換ペア名のみイベント送信。ファイル名・内容は送らない -->
<script async src="https://www.googletagmanager.com/gtag/js?id=${GA}"></script>
<script>
window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}
gtag('js',new Date());gtag('config','${GA}');
</script>
</head>
<body>
<header><div class="nav">
  <a class="logo" href="../"><svg viewBox="0 0 100 100"><rect width="100" height="100" rx="22" fill="#2563eb"/><path d="M28 38h34l-8-8M72 62H38l8 8" stroke="white" stroke-width="8" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>変換ポケット</a>
  <div class="allTools" id="allTools" onmouseleave="this.classList.remove('suppressed')"><button type="button" aria-haspopup="true" aria-expanded="false" onclick="var p=this.parentElement,o=p.classList.toggle('open');p.classList.toggle('suppressed',!o);this.setAttribute('aria-expanded',o)">すべてのツール<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M6 9l6 6 6-6"/></svg></button><div class="mega" role="menu"><div><h4>動画</h4><a href="../video-compressor/">動画圧縮</a><a href="../video-trimmer/">動画トリミング</a><a href="../video-rotate/">動画回転</a><a href="../video-speed/">動画速度変更</a><a href="../video-crop/">動画切り抜き</a><a href="../video-loop/">動画ループ</a><a href="../video-volume/">音量調整</a><a href="../video-reverse/">動画逆再生</a><a href="../video-gif-quality/">動画→GIF高画質</a><a href="../video-fade/">動画フェード</a><a href="../video-subtitle/">字幕焼き付け</a><a href="../gif-to-mp4/">GIF → MP4</a><a href="../video-to-frames/">フレーム抽出</a><a href="../mp4-to-mp3/">MP4 → MP3</a><a href="../mp4-to-gif/">MP4 → GIF</a><a href="../mov-to-mp4/">MOV → MP4</a><a href="../webm-to-mp4/">WebM → MP4</a><a href="../mp4-to-webm/">MP4 → WebM</a><a href="../avi-to-mp4/">AVI → MP4</a><a href="../video-snapshot/">動画スクリーンショット</a></div><div><h4>画像</h4><a href="../background-removal/">背景透過</a><a href="../ocr/">OCR（文字起こし）</a><a href="../image-compressor/">画像圧縮</a><a href="../image-blur/">画像ぼかし</a><a href="../image-resize/">画像リサイズ</a><a href="../image-upscale/">画像拡大</a><a href="../image-mosaic/">画像モザイク</a><a href="../face-mosaic/">自動顔モザイク</a><a href="../image-compare/">画像比較</a><a href="../exif-remover/">EXIF・位置情報削除</a><a href="../id-photo/">証明写真メーカー</a><a href="../image-crop/">画像切り抜き</a><a href="../image-text/">画像に文字入れ</a><a href="../image-filter/">画像フィルター</a><a href="../image-watermark/">画像に透かし</a><a href="../image-round/">角丸・円形切り抜き</a><a href="../svg-to-png/">SVG → PNG</a><a href="../gif-compressor/">GIF圧縮</a><a href="../images-to-gif/">GIFアニメーション作成</a><a href="../gif-speed/">GIF速度変更</a><a href="../image-join/">画像連結</a><a href="../image-border/">枠・余白追加</a><a href="../color-palette/">カラーパレット抽出</a><a href="../image-adjust/">色調補正</a><a href="../image-split/">画像分割</a><a href="../image-collage/">コラージュ作成</a><a href="../image-vignette/">ビネット・ぼかし背景</a><a href="../thumbnail-maker/">サムネイル作成</a><a href="../image-sharpen/">画像シャープ・鮮明化</a><a href="../image-duotone/">デュオトーン</a><a href="../image-pixel/">ドット絵化</a><a href="../image-ascii/">アスキーアート変換</a><a href="../heic-to-jpg/">HEIC → JPG</a><a href="../png-to-jpg/">PNG → JPG</a><a href="../jpg-to-png/">JPG → PNG</a><a href="../png-to-webp/">PNG → WebP</a><a href="../jpg-to-webp/">JPG → WebP</a><a href="../webp-to-png/">WebP → PNG</a><a href="../webp-to-jpg/">WebP → JPG</a><a href="../image-rotate-free/">画像自由回転</a><a href="../image-flip/">画像反転</a><a href="../image-grayscale-part/">部分カラー</a><a href="../image-tone/">トーンカーブ・ガンマ</a></div><div><h4>音声</h4><a href="../noise-removal/">音声ノイズ除去</a><a href="../transcribe/">音声・動画の文字起こし</a><a href="../audio-trimmer/">音声トリミング</a><a href="../audio-merge/">音声結合</a><a href="../audio-to-video/">音声＋画像→動画</a><a href="../audio-normalize/">音量正規化</a><a href="../audio-fade/">音声フェード</a><a href="../audio-pitch/">音声ピッチ変更</a><a href="../audio-reverse/">音声逆再生</a><a href="../audio-split/">音声分割</a><a href="../audio-silence/">無音カット</a><a href="../audio-waveform/">波形画像生成</a><a href="../audio-eq/">イコライザー</a><a href="../audio-reverb/">リバーブ・エコー</a><a href="../mp3-to-wav/">MP3 → WAV</a><a href="../wav-to-mp3/">WAV → MP3</a><a href="../m4a-to-mp3/">M4A → MP3</a><a href="../flac-to-mp3/">FLAC → MP3</a><a href="../mp3-to-m4a/">MP3 → M4A</a><a href="../mov-to-mp3/">MOV → MP3</a><a href="../audio-speed-pitch/">速度＋ピッチ変更</a><a href="../audio-channel/">モノラル⇔ステレオ</a></div><div><h4>PDF・その他</h4><a href="../pdf-merge/">PDF結合</a><a href="../pdf-extract/">PDFページ抽出</a><a href="../pdf-compress/">PDF圧縮</a><a href="../pdf-rotate/">PDF回転</a><a href="../pdf-to-text/">PDF→テキスト</a><a href="../pdf-watermark/">PDFに透かし</a><a href="../pdf-sign/">PDFに署名</a><a href="../pdf-pages/">PDFページ編集</a><a href="../pdf-pagenum/">PDFページ番号</a><a href="../pdf-split/">PDF分割</a><a href="../pdf-metadata/">PDFメタデータ編集</a><a href="../pdf-booklet/">PDF小冊子面付け</a><a href="../pdf-crop/">PDF余白カット</a><a href="../zip-creator/">ZIP作成</a>
<a href="../image-to-pdf/">画像 → PDF</a><a href="../pdf-to-png/">PDF → PNG</a><a href="../pdf-to-jpg/">PDF → JPG</a><a href="../qr-code/">QRコード作成</a><a href="../qr-reader/">QR・バーコード読み取り</a><a href="../text-tools/">テキスト整形</a><a href="../guide/">使い方ガイド</a><a href="../pdf-images/">PDF内画像抽出</a><a href="../pdf-blank/">PDF白紙追加・空白削除</a><a href="../barcode-maker/">バーコード作成</a><a href="../calendar-maker/">カレンダー作成</a><a href="../name-card/">名刺メーカー</a></div><div><h4>開発者向け</h4><a href="../dev-tools/">開発者向けツール</a></div></div></div>
  <nav><a href="../">トップ</a></nav>
  <div class="sp"></div><span class="badge-free">登録不要・無料</span>
</div></header>
<script>
document.addEventListener('click',function(e){var p=document.getElementById('allTools');if(p&&!p.contains(e.target)){p.classList.remove('open');var b=p.querySelector('button');if(b)b.setAttribute('aria-expanded','false')}});
document.addEventListener('keydown',function(e){if(e.key==='Escape'){var p=document.getElementById('allTools');if(p)p.classList.remove('open')}});
</script>


<div class="hero">
  <h1>${esc(p.h1)}</h1>
  <p>${esc(pageLead(p))}</p>
  <div class="trust">
    <span>${ICONS.check}アップロードなし</span>
    <span>${ICONS.check}回数・容量制限なし</span>
    <span>${ICONS.check}登録不要</span>
    <span>${ICONS.check}法人・商用利用OK</span>
  </div>
</div>

<div class="wrap">
${body}

  <section>
    <h2>使い方</h2>
    <p class="lead">3ステップで完了します。</p>
    <div class="steps">
      <div class="step"><div class="n">1</div><h3>ファイルを選ぶ</h3><p>上のエリアにドラッグ＆ドロップするか、「ファイルを選択」から選びます。</p></div>
      <div class="step"><div class="n">2</div><h3>実行する</h3><p>ボタンを押すとブラウザの中で処理が始まります。動画・音声は初回だけエンジンの読み込みに少し時間がかかります。</p></div>
      <div class="step"><div class="n">3</div><h3>ダウンロード</h3><p>完了したら結果をダウンロードできます。ファイルがサーバーに送られることはありません。</p></div>
    </div>
  </section>

  <section>
    <h2>関連ツール・変換</h2>
    <p class="lead">こちらも無料・アップロード不要で使えます。</p>
    <div class="relGrid">
${rel}
      <a class="rel" href="../">${ICONS.arrow}変換ポケット トップ（全変換）</a>
    </div>
  </section>

  <section>
    <h2>よくある質問</h2>
    <p class="lead"></p>
${faq}
  </section>
</div>

<footer>
  <div class="footGrid">
    <div class="footBrand">
      <a class="logo" href="../"><svg viewBox="0 0 100 100" width="30" height="30"><rect width="100" height="100" rx="22" fill="#2563eb"/><path d="M28 38h34l-8-8M72 62H38l8 8" stroke="white" stroke-width="8" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>変換ポケット</a>
      <p>画像・音声・動画・PDFの変換から背景透過、ノイズ除去まで。すべての処理はブラウザ内で完結するため、アップロード不要でプライバシーも万全です。回数制限なし、登録不要、法人・商用利用OK。</p>
      <p>サポートへのお問い合わせ: <a href="https://docs.google.com/forms/d/e/1FAIpQLScDDalkvH1FcDZu2DPi-yfGaNbGIiXeo7kZzIWjIIwwQTMnCg/viewform" target="_blank" rel="noopener">お問い合わせフォーム</a></p>
    </div>
    <div class="footCol">
      <h4>プロダクト</h4>
      <a href="../video-compressor/">動画圧縮</a>
      <a href="../mp4-to-mp3/">動画をMP3に変換</a>
      <a href="../background-removal/">背景透過</a>
      <a href="../ocr/">OCR（文字起こし）</a>
      <a href="../image-compressor/">画像圧縮</a>
      <a href="../pdf-merge/">PDF結合</a>
      <a href="../qr-code/">QRコード作成</a>
      <a href="../dev-tools/">開発者向けツール</a>
      <a href="../#cats">すべてのツールを見る</a>
    </div>
    <div class="footCol">
      <h4>人気の変換</h4>
      <a href="../heic-to-jpg/">HEICをJPGに変換</a>
      <a href="../png-to-jpg/">PNGをJPGに変換</a>
      <a href="../jpg-to-png/">JPGをPNGに変換</a>
      <a href="../image-to-pdf/">画像をPDFに変換</a>
      <a href="../pdf-to-png/">PDFをPNGに変換</a>
      <a href="../mov-to-mp4/">MOVをMP4に変換</a>
      <a href="../image-compressor/">画像圧縮</a>
    </div>
    <div class="footCol">
      <h4>私たちについて</h4>
      <a href="../terms.html">利用規約</a>
      <a href="../privacy.html">プライバシーポリシー</a>
      <a href="../licenses.html">オープンソースライセンス</a>
      <a href="https://docs.google.com/forms/d/e/1FAIpQLScDDalkvH1FcDZu2DPi-yfGaNbGIiXeo7kZzIWjIIwwQTMnCg/viewform" target="_blank" rel="noopener">お問い合わせ</a>
    </div>
  </div>
  <div class="footBottom"><span>© 2026 変換ポケット</span><a href="https://github.com/convert-pocket/convert-pocket.github.io" target="_blank" rel="noopener" style="color:#cbd5e1;display:inline-flex;align-items:center;gap:6px"><svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12"/></svg>GitHub</a><span>バージョン: v1.1.0</span></div>
</footer>
<div id="cookieBar" role="region" aria-label="Cookieに関するお知らせ">
  <span>当サイトはアクセス解析（Google Analytics）のためCookieを使用します。変換ファイルの内容が送信されることはありません。詳しくは<a href="../privacy.html">プライバシーポリシー</a>をご覧ください。</span>
  <button id="cookieOk" type="button">OK</button>
</div>
<script>
(function(){try{if(!localStorage.getItem('cp-cookie-ok')){var b=document.getElementById('cookieBar');b.classList.add('show');document.getElementById('cookieOk').addEventListener('click',function(){try{localStorage.setItem('cp-cookie-ok','1')}catch(e){}b.classList.remove('show')});}}catch(e){}})();
</script>
<div class="toast" id="toast"></div>
${script}
<script src="../assets/cp-ui.js"></script>
<script src="../assets/i18n.js"></script>
</body>
</html>
`;
}


/* ===== 使い方ガイド（解説記事） =====
   検索から来た人向けの記事型ページ。文章はすべてオリジナル。
   各記事から対応ツールへリンクし、Article構造化データを付ける */
const GUIDES=[
 {slug:'heic-to-jpg-guide',title:'HEICをJPGに変換する方法【iPhone写真が開けないとき】',
  desc:'iPhoneで撮ったHEIC写真をJPGに変換する方法を解説。WindowsやWebサービスで開けない・アップロードできないときの対処、画質や容量の注意点、アップロード不要の無料変換手順まで。',
  tool:['heic-to-jpg','HEIC → JPG 変換ツール'],date:'2026-12-25',
  body:[
   ['HEICとは？なぜ開けないことがあるのか','HEICはiPhoneのカメラで標準採用されている画像形式で、JPGよりも容量が小さいのが特長です。ただしWindowsの古い環境や一部のWebサービス、古いアプリでは対応しておらず、「ファイルが開けない」「アップロードできない」ということが起こります。そんなときは、互換性の高いJPGに変換するのが一番確実です。'],
   ['変換の手順（アップロード不要）','変換ポケットのHEIC → JPG変換ツールを開き、HEICファイルをドラッグ＆ドロップ（またはCtrl+Vで貼り付け）して「変換する」を押すだけです。複数枚まとめて変換でき、ZIPで一括ダウンロードもできます。変換はブラウザの中で行われるため、写真がサーバーに送信されることはありません。家族写真や仕事の写真でも安心して使えます。'],
   ['画質と容量について','HEICからJPGへの変換では、見た目にはほぼ分からない程度の再圧縮がかかります。容量はHEICより大きくなることが多いので、メール添付やWeb掲載で容量が気になる場合は、変換後に画像圧縮ツールで軽量化するのがおすすめです。元のHEICファイルはそのまま残しておくと、後から高画質版が必要になったときに安心です。'],
   ['iPhone側で最初からJPGで撮る設定','今後の写真を最初からJPGにしたい場合は、iPhoneの「設定」→「カメラ」→「フォーマット」で「互換性優先」を選ぶとJPGで撮影されます。ただし容量は増えるため、普段はHEICで撮って、必要なときだけ変換する使い方がおすすめです。'],
   ['位置情報に注意','iPhoneの写真には撮影場所のGPS位置情報が埋め込まれていることがあります。SNSやブログに投稿する前に、EXIF・位置情報削除ツールで位置情報を消しておくとプライバシー面で安心です。'],
  ]},
 {slug:'mp4-to-mp3-guide',title:'MP4をMP3に変換する方法【動画から音声だけ抽出】',
  desc:'MP4動画から音声だけを抜き出してMP3に変換する方法を解説。講義・会議動画の聞き流し、音楽の抽出、ビットレートの選び方、アップロード不要の無料変換手順まで。',
  tool:['mp4-to-mp3','MP4 → MP3 変換ツール'],date:'2026-12-25',
  body:[
   ['動画から音声だけを取り出すメリット','講義やセミナー、会議の録画は、音声だけにすると容量が大幅に小さくなり、スマホで聞き流ししやすくなります。音楽動画から音だけを保存したいときや、文字起こしの前処理としても便利です。'],
   ['変換の手順（アップロード不要）','変換ポケットのMP4 → MP3変換ツールに動画ファイルをドロップして「変換する」を押すと、音声だけのMP3がダウンロードできます。MOVやWebMなど他の動画形式にも対応しています。処理はブラウザの中で完結するため、社内会議の録画のような外部に出せない動画でも使えます。'],
   ['ビットレートの選び方','ビットレートは音質と容量のバランスです。会話中心なら128kbpsで十分、音楽や音質を重視するなら192kbps、こだわるなら320kbpsが目安です。変換ポケットでは変換前にビットレートを選べます。'],
   ['音が小さい・ノイズが気になるとき','録音音量が小さい動画は音量正規化ツールで聞きやすい音量に揃えられます。エアコンやファンの音が入っている場合は、音声ノイズ除去ツールで環境ノイズを減らせます。必要な部分だけ切り取りたいときは音声トリミングが便利です。'],
   ['文字起こしもできます','抽出した音声は、文字起こしツールでテキスト化できます。会議メモや字幕（SRT）の作成にどうぞ。こちらもアップロード不要でブラウザ内処理です。'],
  ]},
 {slug:'background-removal-guide',title:'背景透過（切り抜き）のやり方【写真・QR・ロゴ別】',
  desc:'画像の背景を透明にする方法を解説。人物・商品写真向けのAI切り抜きと、QRコード・ロゴ・イラスト向けの単色透過の使い分け、きれいに仕上げるコツ、アップロード不要の無料手順まで。',
  tool:['background-removal','背景透過ツール'],date:'2026-12-25',
  body:[
   ['背景透過とは','背景透過は、画像の背景部分を透明にして、人物や商品などの被写体だけを残す加工です。透過PNGにしておくと、資料・サムネイル・ECサイトの商品画像など、別の背景の上に自然に重ねられます。'],
   ['写真は「AI切り抜き」','人物や商品などの写真は、背景透過ツールの「AI切り抜き（写真向け）」モードが得意です。画像をドロップして変換すると、被写体を自動で判定して背景を透明化します。標準モデル（small）は速く、高精度モデル（medium・初回約84MB）やormbgモデル（初回約44MB）は切り抜きの精度が上がる場合があります。結果は市松模様の背景でプレビュー表示されるので、透明になっている範囲を確認できます。'],
   ['QRコード・ロゴ・イラストは「単色透過」','背景が単色のQRコードやロゴ、イラストは「単色透過」モードがおすすめです。四隅の色を背景として検出して透明化するため、AI切り抜きで起こりがちな「黒い部分まで半透明になる」問題がありません。許容誤差のスライダーで、どこまでを背景とみなすか調整できます。'],
   ['きれいに仕上げるコツ','AI切り抜きでは、被写体と背景の色が近い部分や、細い毛・半透明の素材が苦手です。「くっきりモード」をオンにすると半透明に残った部分が締まりますが、細い部分が欠ける場合もあるので、結果を見てオン・オフを切り替えてください。被写体がはっきり写った、背景とのコントラストが強い写真ほどきれいに切り抜けます。'],
   ['プライバシー面の安心感','変換ポケットの背景透過はブラウザの中で処理されるため、写真がサーバーにアップロードされません。顔写真や商品の未公開写真でも、外部に送信せずに加工できます。'],
  ]},
 {slug:'qr-code-guide',title:'QRコードの作り方【URL・Wi-Fi・連絡先・位置情報】',
  desc:'QRコードを無料で作る方法を解説。URL・テキストだけでなくWi-Fi接続・連絡先（vCard）・メール・電話・SMS・位置情報のQR、色やロゴ入り・透明背景のカスタマイズ、読み取りやすくするコツまで。',
  tool:['qr-code','QRコード作成ツール'],date:'2026-12-25',
  body:[
   ['基本の作り方','QRコード作成ツールで種類（URL・テキストなど）を選び、内容を入力するとその場でQRコードが生成されます。PNGまたはSVGでダウンロードできます。入力内容はブラウザの中で処理され、サーバーに送信されません。パスワードを含むWi-Fi情報でも安心して作れます。'],
   ['Wi-Fi・連絡先・位置情報のQR','Wi-Fi用QRを作れば、来客が読み取るだけでSSIDとパスワード入力なしに接続できます。連絡先（vCard）用は名刺やプロフィール交換に、位置情報用は待ち合わせ場所や店舗の場所共有に便利です。位置情報は「現在地を取得」ボタンで今いる場所を自動入力することもできます（取得した位置はQR生成にだけ使われ、送信されません）。'],
   ['色・サイズ・ロゴ・透明背景','前景色と背景色の変更、256〜1024pxのサイズ選択、中央へのロゴ埋め込み、透明背景にも対応しています。ロゴ入りや色付きにする場合は、誤り訂正レベルをQまたはHに上げると読み取りやすくなります。印刷物には大きめサイズ（1024px）やSVGがおすすめです。'],
   ['読み取りやすくするコツ','QRコードの周囲には余白（クワイエットゾーン）を残し、前景と背景のコントラストを強くするのが基本です。透明背景の場合は、貼り付ける先の背景色とのコントラストを確認してください。完成したら、実際にスマホで読み取れるかテストするのが確実です。'],
   ['用途の例','店舗のメニュー・レビュー投稿ページへの案内、イベントの受付、資料へのリンク共有、支払い・予約ページへの誘導など。短いURLほどQRの模様が粗くなり読み取りやすくなるため、長いURLは短縮も検討してください。'],
  ]},
 {slug:'photo-location-privacy-guide',title:'写真の位置情報を消す方法【SNS投稿前のプライバシー対策】',
  desc:'スマホ写真に埋め込まれたGPS位置情報（EXIF）を削除する方法を解説。自宅が特定されるリスク、位置情報の確認方法、アップロード不要で安全に削除する手順、顔モザイクとの併用まで。',
  tool:['exif-remover','EXIF・位置情報削除ツール'],date:'2026-12-25',
  body:[
   ['写真には位置情報が埋め込まれている','スマホで撮った写真には、EXIFと呼ばれる情報が埋め込まれていて、撮影日時やカメラ名のほか、GPSによる撮影場所の座標が含まれていることがあります。自宅や職場で撮った写真をそのまま投稿すると、場所が特定されるおそれがあります。多くのSNSは投稿時にEXIFを自動で削除しますが、ブログや掲示板、ファイル共有ではそのまま残る場合があります。'],
   ['位置情報が入っているか確認する方法','EXIF・位置情報削除ツールに写真をドロップすると、撮影日時・カメラ名・GPS位置情報の有無が表示されます。座標そのものは表示されず、「あり／なし」だけが分かる仕様です。確認もブラウザの中で行われ、写真は送信されません。'],
   ['削除の手順（アップロード不要）','同じツールで「EXIFを削除する」を押すと、位置情報を含むEXIFをすべて取り除いた画像がダウンロードできます。複数枚まとめて処理してZIPで保存することもできます。元の写真は変更されないので、投稿・共有用のコピーとして使ってください。'],
   ['顔が写っている写真はモザイクも','位置情報だけでなく、他の人の顔が写った写真を投稿する場合は、自動顔モザイクツールで顔にモザイクやぼかしをかけるのも有効です。顔を自動検出して加工でき、検出漏れは手動で範囲を追加できます。'],
   ['日頃の対策','スマホのカメラ設定で位置情報の記録をオフにしておくのも一つの方法です。ただし旅行写真の整理には位置情報が便利な面もあるため、記録はオンのまま、投稿前に削除する運用がおすすめです。'],
  ]},
];
function guideHeader(prefix){
  return `<header><div class="nav">
  <a class="logo" href="${prefix}"><svg viewBox="0 0 100 100"><rect width="100" height="100" rx="22" fill="#2563eb"/><path d="M28 38h34l-8-8M72 62H38l8 8" stroke="white" stroke-width="8" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>変換ポケット</a>
  <nav><a href="${prefix}">トップ</a><a href="${prefix}guide/">使い方ガイド</a></nav>
  <div class="sp"></div><span class="badge-free">登録不要・無料</span>
</div></header>`;
}
function guideFooter(prefix){
  return `<footer>
  <div class="footGrid">
    <div class="footBrand">
      <a class="logo" href="${prefix}"><svg viewBox="0 0 100 100" width="30" height="30"><rect width="100" height="100" rx="22" fill="#2563eb"/><path d="M28 38h34l-8-8M72 62H38l8 8" stroke="white" stroke-width="8" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>変換ポケット</a>
      <p>画像・音声・動画・PDFの変換から背景透過、ノイズ除去まで。すべての処理はブラウザ内で完結するため、アップロード不要でプライバシーも万全です。回数制限なし、登録不要、法人・商用利用OK。</p>
      <p>サポートへのお問い合わせ: <a href="https://docs.google.com/forms/d/e/1FAIpQLScDDalkvH1FcDZu2DPi-yfGaNbGIiXeo7kZzIWjIIwwQTMnCg/viewform" target="_blank" rel="noopener">お問い合わせフォーム</a></p>
    </div>
    <div class="footCol">
      <h4>プロダクト</h4>
      <a href="${prefix}video-compressor/">動画圧縮</a>
      <a href="${prefix}mp4-to-mp3/">動画をMP3に変換</a>
      <a href="${prefix}background-removal/">背景透過</a>
      <a href="${prefix}ocr/">OCR（文字起こし）</a>
      <a href="${prefix}image-compressor/">画像圧縮</a>
      <a href="${prefix}pdf-merge/">PDF結合</a>
      <a href="${prefix}qr-code/">QRコード作成</a>
      <a href="${prefix}dev-tools/">開発者向けツール</a>
      <a href="${prefix}#cats">すべてのツールを見る</a>
    </div>
    <div class="footCol">
      <h4>使い方ガイド</h4>
${GUIDES.map(g=>`      <a href="${prefix}guide/${g.slug}/">${esc(g.title.split('【')[0])}</a>`).join('\n')}
    </div>
    <div class="footCol">
      <h4>私たちについて</h4>
      <a href="${prefix}terms.html">利用規約</a>
      <a href="${prefix}privacy.html">プライバシーポリシー</a>
      <a href="${prefix}licenses.html">オープンソースライセンス</a>
      <a href="https://docs.google.com/forms/d/e/1FAIpQLScDDalkvH1FcDZu2DPi-yfGaNbGIiXeo7kZzIWjIIwwQTMnCg/viewform" target="_blank" rel="noopener">お問い合わせ</a>
    </div>
  </div>
  <div class="footBottom"><span>© 2026 変換ポケット</span><a href="https://github.com/convert-pocket/convert-pocket.github.io" target="_blank" rel="noopener" style="color:#cbd5e1;display:inline-flex;align-items:center;gap:6px"><svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12"/></svg>GitHub</a><span>バージョン: v1.1.0</span></div>
</footer>
<div id="cookieBar" role="region" aria-label="Cookieに関するお知らせ">
  <span>当サイトはアクセス解析（Google Analytics）のためCookieを使用します。変換ファイルの内容が送信されることはありません。詳しくは<a href="${prefix}privacy.html">プライバシーポリシー</a>をご覧ください。</span>
  <button id="cookieOk" type="button">OK</button>
</div>
<script>
(function(){try{if(!localStorage.getItem('cp-cookie-ok')){var b=document.getElementById('cookieBar');b.classList.add('show');document.getElementById('cookieOk').addEventListener('click',function(){try{localStorage.setItem('cp-cookie-ok','1')}catch(e){}b.classList.remove('show')});}}catch(e){}})();
<\/script>
<div class="toast" id="toast"></div>`;
}
const GUIDE_CSS=`
.article{max-width:820px;margin:auto;padding:36px 20px 8px}
.article h1{font-size:30px;line-height:1.45}
.article .meta{color:var(--sub);font-size:13.5px;margin:10px 0 22px}
.article h2{font-size:21px;margin:34px 0 10px;border-left:4px solid var(--blue);padding-left:12px}
.article p{margin:0 0 14px}
.article .cta{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:22px;text-align:center;margin:30px 0}
.article .cta p{color:var(--sub);font-size:14px}
.guideList{display:grid;gap:14px;max-width:820px;margin:26px auto;padding:0 20px}
.guideCard{display:block;background:var(--card);border:1px solid var(--line);border-radius:16px;padding:20px 22px;color:var(--ink)}
.guideCard h2{font-size:18px;margin:0 0 6px;border:none;padding:0}
.guideCard p{color:var(--sub);font-size:14px;margin:0}
.guideCard:hover{border-color:var(--blue)}
`;
function guideHead(prefix,title,desc,url,ld){
  return `<!DOCTYPE html>
<html lang="ja">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<script>(function(){try{var t=localStorage.getItem('cp-theme');if(t!=='dark'&&t!=='light')t=window.matchMedia&&matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';document.documentElement.dataset.theme=t;}catch(e){}})();<\/script>
<link rel="manifest" href="${prefix}manifest.json">
<meta name="theme-color" content="#2563eb">
<title>${esc(title)} | 変換ポケット</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${url}">
<meta property="og:type" content="article">
<meta property="og:site_name" content="変換ポケット">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${url}">
<meta name="twitter:card" content="summary">
<link rel="icon" href="${prefix}favicon.ico" sizes="48x48">
<link rel="icon" type="image/png" href="${prefix}favicon-192.png" sizes="192x192">
<link rel="apple-touch-icon" href="${prefix}favicon-192.png">
<script type="application/ld+json">${ld}<\/script>
<style>${CSS}${GUIDE_CSS}</style>
<!-- Google Analytics (GA4): 変換ペア名のみイベント送信。ファイル名・内容は送らない -->
<script async src="https://www.googletagmanager.com/gtag/js?id=${GA}"><\/script>
<script>
window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}
gtag('js',new Date());gtag('config','${GA}');
<\/script>
</head>
<body>
${guideHeader(prefix)}`;
}
function renderGuide(g){
  const prefix='../../';
  const url=`${SITE}/guide/${g.slug}/`;
  const ld=JSON.stringify({'@context':'https://schema.org','@type':'Article',headline:g.title,description:g.desc,url,inLanguage:'ja',datePublished:g.date,dateModified:g.date,author:{'@type':'Organization',name:'変換ポケット'},publisher:{'@type':'Organization',name:'変換ポケット',url:SITE+'/'},mainEntityOfPage:url});
  const sections=g.body.map(([h,p])=>`    <h2>${esc(h)}</h2>\n    <p>${esc(p)}</p>`).join('\n');
  const others=GUIDES.filter(x=>x.slug!==g.slug).map(x=>`      <a class="rel" href="../${x.slug}/">${ICONS.arrow}${esc(x.title.split('【')[0])}</a>`).join('\n');
  return `${guideHead(prefix,g.title,g.desc,url,ld)}
<div class="article">
  <h1>${esc(g.title)}</h1>
  <p class="meta">変換ポケット 使い方ガイド ・ ${esc(g.date)} 更新 ・ アップロード不要・無料</p>
${sections}
  <div class="cta">
    <p>この記事で紹介したツールはこちら。ファイルはアップロードされず、ブラウザの中で処理されます。</p>
    <a class="btn" href="${prefix}${g.tool[0]}/">${ICONS.conv}${esc(g.tool[1])}を開く</a>
  </div>
  <section>
    <h2>他のガイド</h2>
    <div class="relGrid">
${others}
      <a class="rel" href="../">${ICONS.arrow}使い方ガイド一覧</a>
    </div>
  </section>
</div>
${guideFooter(prefix)}
<script src="${prefix}assets/cp-ui.js"><\/script>
<script src="${prefix}assets/i18n.js"><\/script>
</body>
</html>
`;
}
function renderGuideIndex(){
  const prefix='../';
  const url=`${SITE}/guide/`;
  const desc='HEICをJPGに変換する方法、MP4からMP3への変換、背景透過のやり方、QRコードの作り方、写真の位置情報を消す方法など、変換ポケットの使い方ガイド一覧。すべてアップロード不要・無料です。';
  const ld=JSON.stringify({'@context':'https://schema.org','@type':'CollectionPage',name:'使い方ガイド',description:desc,url,inLanguage:'ja'});
  const cards=GUIDES.map(g=>`    <a class="guideCard" href="${g.slug}/"><h2>${esc(g.title)}</h2><p>${esc(g.desc)}</p></a>`).join('\n');
  return `${guideHead(prefix,'使い方ガイド',desc,url,ld)}
<div class="hero">
  <h1>使い方ガイド</h1>
  <p>ファイル変換のやり方や、知っておくと便利なコツを解説しています。紹介するツールはすべてアップロード不要・無料・登録不要です。</p>
</div>
<div class="guideList">
${cards}
</div>
${guideFooter(prefix)}
<script src="${prefix}assets/cp-ui.js"><\/script>
<script src="${prefix}assets/i18n.js"><\/script>
</body>
</html>
`;
}

const manifest=[];
for(const p of PAGES){
  mkdirSync(join(ROOT,p.slug),{recursive:true});
  writeFileSync(join(ROOT,p.slug,'index.html'),renderPage(p));
  rmSync(join(ROOT,p.slug+'.html'),{force:true});
  manifest.push({slug:p.slug,path:p.slug+'/index.html',url:`${SITE}/${p.slug}/`,title:p.title,kind:p.kind});
}
mkdirSync(join(ROOT,'guide'),{recursive:true});
writeFileSync(join(ROOT,'guide','index.html'),renderGuideIndex());
manifest.push({slug:'guide',path:'guide/index.html',url:`${SITE}/guide/`,title:'使い方ガイド',kind:'guide'});
for(const g of GUIDES){
  mkdirSync(join(ROOT,'guide',g.slug),{recursive:true});
  writeFileSync(join(ROOT,'guide',g.slug,'index.html'),renderGuide(g));
  manifest.push({slug:'guide/'+g.slug,path:'guide/'+g.slug+'/index.html',url:`${SITE}/guide/${g.slug}/`,title:g.title,kind:'guide'});
}
writeFileSync(join(ROOT,'tools','pages.json'),JSON.stringify(manifest,null,2)+'\n');
console.log(`generated ${manifest.length} pages`);
for(const m of manifest)console.log(' -',m.path);
