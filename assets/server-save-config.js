// サーバー保存（1時間）の設定
// workerUrl: Cloudflare Worker をデプロイしたら、そのURL（例: https://convert-pocket-server-save.<アカウント>.workers.dev）を入れる。
// 空の間は「準備中」表示になり、保存ボタンは無効。
// ここに入れるのは公開してよい識別子だけ。Filebase/Turnstile のシークレットは Worker 側の環境変数のみ。
window.CP_SERVER_SAVE_CONFIG = {
  workerUrl: 'https://convert-pocket-save.convert-pocket.workers.dev',
  firebase: {
    apiKey: "AIzaSyB2i1-zMK1S9kXHbCxgkZ35ZX8iz1Iy_1o",
    authDomain: "possible-bolt-517211-v7.firebaseapp.com",
    projectId: "possible-bolt-517211-v7",
  },
  turnstileSiteKey: "0x4AAAAAAHCJtxAaGYZoloI-",
};
