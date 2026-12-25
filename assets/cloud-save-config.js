// クラウド保存（Google Drive / Dropbox / OneDrive）の設定
// ここに入れるのは公開してよい識別子だけ（OAuthクライアントID / App key）。
// クライアントシークレット / App secret は絶対に入れない。
// 値が空文字のサービスは保存ボタンが表示されない。
window.CP_CLOUD_SAVE_CONFIG = {
  google: {
    clientId: "100286845875-nub8d2anuph3o4mi7ok39sal4umftsto.apps.googleusercontent.com",
    // アプリが作成したファイルのみにアクセスする最小スコープ
    scope: "https://www.googleapis.com/auth/drive.file",
  },
  dropbox: {
    appKey: "r8cu7t3i0j1t6sr",
    redirectUri: "https://convert-pocket.github.io/cloud-auth/dropbox.html",
    scopes: ["files.content.write", "files.metadata.read"],
  },
  onedrive: {
    clientId: "",
    redirectUri: "https://convert-pocket.github.io/cloud-auth/onedrive.html",
    authority: "https://login.microsoftonline.com/common",
    scopes: ["Files.ReadWrite"],
  },
};
