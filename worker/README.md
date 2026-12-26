# サーバー保存（1時間）Worker デプロイ手順

Googleログイン（Firebase Auth）したユーザーの変換ファイルを、Cloudflare Worker 経由で
Filebase（S3互換、バケット `convert-pocket`）に1時間だけ保存する。
キー類はサイトに置かず、Worker の環境変数（シークレット）のみで保持する。

## 前提

- Filebase アカウント有効化済み、バケット `convert-pocket` 作成済み、アクセスキー取得済み
- Cloudflare アカウント（Turnstile と同じアカウントでよい。Workers 無料枠はカード不要）
- Firebase プロジェクト `possible-bolt-517211-v7` で Google ログイン有効化済み
  - Firebase コンソール → Authentication → 設定 → 承認済みドメインに
    `convert-pocket.github.io` を追加すること（未追加だとログインが弾かれる）

## デプロイ（wrangler）

```sh
cd worker
npx wrangler login
npx wrangler secret put FILEBASE_ACCESS_KEY   # Filebase の Access Key
npx wrangler secret put FILEBASE_SECRET_KEY   # Filebase の Secret Key
npx wrangler secret put TURNSTILE_SECRET      # Turnstile ウィジェットのシークレットキー
npx wrangler deploy
```

デプロイ後に表示される URL（例: `https://convert-pocket-server-save.<アカウント>.workers.dev`）を
`assets/server-save-config.js` の `workerUrl` に入れてサイトを公開する。
空の間はサイト側が「準備中」表示になる。

ダッシュボードから作る場合は、Workers & Pages → Create Worker → `src/index.js` を貼り付け →
Settings → Variables and Secrets に上記3つを Secret として登録する。

## API

すべて `Authorization: Bearer <Firebase IDトークン>` 必須。CORS は
`https://convert-pocket.github.io`（＋ローカル確認用 localhost:8000）のみ許可。

| メソッド | パス | 説明 |
|---|---|---|
| POST | `/upload` | 本文=ファイル。ヘッダ `X-File-Name` / `Content-Type` / `X-Turnstile-Token`（Workerがsiteverifyで検証）。25MBまで |
| GET | `/list` | 自分の保存ファイル一覧（期限切れは削除して除外） |
| GET | `/download?id=<キー>` | 本人のみ。期限切れは410＋削除 |
| DELETE | `/file?id=<キー>` | 本人のみ削除 |
| DELETE | `/all` | 自分の保存ファイルを全削除 |

上限: 1ファイル25MB / 1ユーザー20件・合計100MB / 保存1時間。
キー形式: `u/<uid>/<期限ms>-<ランダム>-<ファイル名>`（期限はキーに含め、取得・一覧時に判定）。

## テスト

```sh
node worker/test.mjs   # SigV4・IDトークン検証・Turnstile・期限・所有者チェック（モック）
```
