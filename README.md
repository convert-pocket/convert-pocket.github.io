# 変換ポケット

ブラウザ内で完結する無料ファイル変換ツール。https://convert-pocket.github.io/

ファイルはサーバーにアップロードされず、すべてブラウザの中で変換されます。
回数制限なし、登録不要、法人・商用利用OK。

## 構成

- `index.html` — トップページ（変換ジョブ、人気の変換、検索、カテゴリ）
- `<slug>/index.html` — 変換ペア・専用ツールの個別ページ（例: `mp4-to-mp3/` → https://convert-pocket.github.io/mp4-to-mp3/ 、`video-compressor/`）
- `assets/engine.js` — 個別ページ共通の変換エンジン
- `dev-tools/index.html` — 開発者向けツール（JSON整形、画像Base64、ハッシュ、UUID等）
- `terms.html` / `privacy.html` / `licenses.html` — 規約・プライバシー・ライセンス表記
- `sitemap.xml` / `robots.txt` — SEO用
- `tools/generate-pages.mjs` — 個別ページ生成スクリプト（`node tools/generate-pages.mjs` で再生成）
- `tools/pages.json` — 生成ページ一覧

## 機能

画像・音声・動画・PDF変換、背景透過、OCR、音声ノイズ除去、動画圧縮、
フレーム抽出、PDF結合、QRコード作成、画像圧縮、EXIF削除など。

## ライセンス

使用ライブラリのライセンスは `licenses.html` を参照してください。
