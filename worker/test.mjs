/* Worker単体テスト: node worker/test.mjs
   SigV4署名・Firebase IDトークン検証・1時間期限・所有者チェックをモックで実測 */
import { createHandler, sigV4Headers, makeKey, parseKey, parseListXml, validateFetchUrl, fetchFileName } from './src/index.js';

let pass = 0, fail = 0;
function ok(cond, label) {
  if (cond) { pass++; console.log('PASS', label); }
  else { fail++; console.log('FAIL', label); }
}
const b64url = buf => Buffer.from(buf).toString('base64url');

/* --- 鍵ペアとIDトークン --- */
const kp = await crypto.subtle.generateKey(
  { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
  true, ['sign', 'verify']);
const pubJwk = await crypto.subtle.exportKey('jwk', kp.publicKey);
pubJwk.kid = 'test-kid'; pubJwk.alg = 'RS256'; pubJwk.use = 'sig';

let NOW = Date.UTC(2026, 11, 26, 7, 0, 0);
async function makeToken(uid, expOffsetSec = 3600) {
  const header = b64url(JSON.stringify({ alg: 'RS256', kid: 'test-kid', typ: 'JWT' }));
  const payload = b64url(JSON.stringify({
    iss: 'https://securetoken.google.com/possible-bolt-517211-v7',
    aud: 'possible-bolt-517211-v7',
    sub: uid, email: uid + '@example.com',
    iat: Math.floor(NOW / 1000), exp: Math.floor(NOW / 1000) + expOffsetSec,
  }));
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', kp.privateKey,
    new TextEncoder().encode(header + '.' + payload));
  return header + '.' + payload + '.' + b64url(sig);
}

/* --- S3 / JWKS モック --- */
const store = new Map(); // key -> {body, type}
let lastAuth = '';
async function mockFetch(url, opts = {}) {
  url = String(url);
  if (url.includes('service_accounts/v1/jwk')) {
    return new Response(JSON.stringify({ keys: [pubJwk] }), { status: 200 });
  }
  if (url.startsWith('https://s3.filebase.io/')) {
    lastAuth = (opts.headers && opts.headers.Authorization) || '';
    const u = new URL(url);
    const path = decodeURIComponent(u.pathname).replace(/^\/convert-pocket\/?/, '');
    const method = opts.method || 'GET';
    if (method === 'PUT') {
      store.set(path, { body: new Uint8Array(opts.body), type: opts.headers['content-type'] });
      return new Response(null, { status: 200 });
    }
    if (method === 'DELETE') { store.delete(path); return new Response(null, { status: 204 }); }
    if (method === 'GET' && u.searchParams.get('list-type') === '2') {
      const prefix = u.searchParams.get('prefix') || '';
      const items = [...store.entries()].filter(([k]) => k.startsWith(prefix))
        .map(([k, v]) => `<Contents><Key>${k}</Key><Size>${v.body.length}</Size></Contents>`).join('');
      return new Response(`<?xml version="1.0"?><ListBucketResult>${items}</ListBucketResult>`, { status: 200 });
    }
    if (method === 'GET') {
      const hit = store.get(path);
      if (!hit) return new Response('NoSuchKey', { status: 404 });
      return new Response(hit.body, { status: 200, headers: { 'Content-Type': hit.type } });
    }
  }
  if (url === 'https://example.com/photo.png') {
    return new Response(new Uint8Array([137, 80, 78, 71]), { status: 200, headers: { 'Content-Type': 'image/png' } });
  }
  if (url === 'https://example.com/redir') {
    return new Response(null, { status: 302, headers: { Location: 'http://127.0.0.1/admin' } });
  }
  if (url === 'https://example.com/redir-ok') {
    return new Response(null, { status: 302, headers: { Location: 'https://example.com/photo.png' } });
  }
  if (url === 'https://example.com/big.bin') {
    return new Response(new Uint8Array(10), { status: 200, headers: { 'Content-Length': String(26 * 1024 * 1024) } });
  }
  if (url === 'https://example.com/missing.png') return new Response('nf', { status: 404 });
  return new Response('unexpected ' + url, { status: 500 });
}

const env = { FILEBASE_ACCESS_KEY: 'AKTEST', FILEBASE_SECRET_KEY: 'secret-test' };
const handle = createHandler({ fetch: mockFetch, now: () => NOW });
const ORIGIN = { Origin: 'https://convert-pocket.github.io' };
async function call(method, path, { uid, body, headers } = {}) {
  const h = { ...ORIGIN, ...(headers || {}) };
  if (uid) h.Authorization = 'Bearer ' + await makeToken(uid);
  return handle(new Request('https://worker.example' + path, { method, headers: h, body }), env);
}

/* --- SigV4 / キー単体 --- */
const hdrs = await sigV4Headers({
  method: 'PUT', path: '/convert-pocket/u/x/1-a-f.txt', query: '',
  payloadHash: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
  accessKey: 'AKTEST', secretKey: 'secret-test', now: NOW, extraHeaders: { 'content-type': 'text/plain' },
});
ok(/^AWS4-HMAC-SHA256 Credential=AKTEST\/20261226\/us-east-1\/s3\/aws4_request, SignedHeaders=content-type;host;x-amz-content-sha256;x-amz-date, Signature=[0-9a-f]{64}$/.test(hdrs.Authorization), 'SigV4 Authorization形式');
const key = makeKey('uid1', 'テスト ファイル.png', NOW, 'abc123');
const meta = parseKey(key);
ok(meta.uid === 'uid1' && meta.name === 'テスト ファイル.png' && meta.expiresAt === NOW + 3600000, 'キー生成/解析（期限+1時間・日本語名）');
ok(parseListXml('<ListBucketResult><Contents><Key>a&amp;b</Key><Size>12</Size></Contents></ListBucketResult>')[0].key === 'a&b', '一覧XML解析');

/* --- 認証なし / 期限切れトークン --- */
let res = await call('GET', '/list');
ok(res.status === 401, '未ログインは401');
res = await handle(new Request('https://worker.example/list', {
  headers: { ...ORIGIN, Authorization: 'Bearer ' + await makeToken('uid1', -10) },
}), env);
ok(res.status === 401, '期限切れIDトークンは401');

/* --- アップロード（Googleログインのみ・ロボット認証なし） --- */
res = await call('POST', '/upload', { uid: 'uid1', body: new Uint8Array([1, 2, 3]),
  headers: { 'Content-Type': 'image/png', 'X-File-Name': 'out.png' } });
const up = await res.json();
ok(res.status === 200 && up.name === 'out.png' && up.size === 3 && up.expiresAt === NOW + 3600000, 'アップロード成功');
ok(lastAuth.startsWith('AWS4-HMAC-SHA256 Credential=AKTEST/'), 'FilebaseへSigV4署名付きPUT');
ok(store.size === 1, 'S3モックに1件保存');

/* --- 一覧・ダウンロード・所有者チェック --- */
res = await call('GET', '/list', { uid: 'uid1' });
let list = await res.json();
ok(list.files.length === 1 && list.files[0].name === 'out.png', '一覧に表示');
res = await call('GET', '/list', { uid: 'uid2' });
ok((await res.json()).files.length === 0, '他人の一覧には出ない');
res = await call('GET', '/download?id=' + encodeURIComponent(up.id), { uid: 'uid2' });
ok(res.status === 404, '他人のダウンロードは404');
res = await call('GET', '/download?id=' + encodeURIComponent(up.id), { uid: 'uid1' });
const dl = new Uint8Array(await res.arrayBuffer());
ok(res.status === 200 && dl.length === 3 && dl[0] === 1, '本人はダウンロード可');

/* --- 25MB上限 --- */
res = await call('POST', '/upload', { uid: 'uid1', body: new Uint8Array(25 * 1024 * 1024 + 1),
  headers: { 'Content-Type': 'application/octet-stream', 'X-File-Name': 'big.bin' } });
ok(res.status === 413, '25MB超は413');

/* --- 1時間経過で期限切れ削除 --- */
NOW += 61 * 60 * 1000;
res = await call('GET', '/download?id=' + encodeURIComponent(up.id), { uid: 'uid1' });
ok(res.status === 410 && store.size === 0, '1時間後は410＋削除');
res = await call('GET', '/list', { uid: 'uid1' });
ok((await res.json()).files.length === 0, '期限切れは一覧から消える');

/* --- 削除 / 全削除 --- */
res = await call('POST', '/upload', { uid: 'uid1', body: new Uint8Array([9]),
  headers: { 'Content-Type': 'text/plain', 'X-File-Name': encodeURIComponent('テスト.txt') } });
const up2 = await res.json();
res = await call('DELETE', '/file?id=' + encodeURIComponent(up2.id), { uid: 'uid1' });
ok(up2.name === 'テスト.txt', '日本語ファイル名（URLエンコード）復元');
ok(res.status === 200 && store.size === 0, '個別削除');
await call('POST', '/upload', { uid: 'uid1', body: new Uint8Array([9]),
  headers: { 'Content-Type': 'text/plain', 'X-File-Name': 'b.txt' } });
res = await call('DELETE', '/all', { uid: 'uid1' });
ok(res.status === 200 && store.size === 0, '全削除');

/* --- CORS --- */
res = await handle(new Request('https://worker.example/list', { method: 'OPTIONS', headers: ORIGIN }), env);
ok(res.status === 204 && res.headers.get('Access-Control-Allow-Origin') === 'https://convert-pocket.github.io', 'CORSプリフライト');

/* --- URL取り込みプロキシ /fetch --- */
const fetchCall = (uid, url) => call('POST', '/fetch', { uid, body: JSON.stringify({ url }),
  headers: { 'Content-Type': 'application/json' } });
res = await fetchCall(null, 'https://example.com/photo.png');
ok(res.status === 401, '/fetch 未ログインは401');
res = await fetchCall('uid1', 'https://example.com/photo.png');
const fetched = new Uint8Array(await res.arrayBuffer());
ok(res.status === 200 && fetched.length === 4 && decodeURIComponent(res.headers.get('X-File-Name')) === 'photo.png', '/fetch 取得成功＋ファイル名');
res = await fetchCall('uid1', 'https://example.com/redir-ok');
ok(res.status === 200, '/fetch 正当なリダイレクト追従');
for (const bad of ['http://127.0.0.1/admin', 'http://10.0.0.5/', 'http://192.168.1.1/', 'http://169.254.169.254/latest/meta-data/',
                   'http://[::1]/', 'http://localhost:8000/', 'https://foo.local/', 'https://metadata/', 'ftp://example.com/x',
                   'https://example.com:8080/x', 'https://user:pass@example.com/x']) {
  res = await fetchCall('uid1', bad);
  ok(res.status === 400, '/fetch 拒否: ' + bad);
}
res = await fetchCall('uid1', 'https://example.com/redir');
ok(res.status === 400, '/fetch 内部へのリダイレクト拒否');
res = await fetchCall('uid1', 'https://example.com/big.bin');
ok(res.status === 413, '/fetch 25MB超は413');
res = await fetchCall('uid1', 'https://example.com/missing.png');
ok(res.status === 502 && (await res.json()).error.includes('HTTP 404'), '/fetch 404は日本語案内');
ok(fetchFileName('https://x.example/a/', "attachment; filename*=UTF-8''%E3%83%86%E3%82%B9%E3%83%88.pdf", 'application/pdf') === 'テスト.pdf', 'Content-Disposition日本語名');
try { validateFetchUrl('https://8.8.8.8/x.png'); ok(true, '公開IPは許可'); } catch { ok(false, '公開IPは許可'); }

/* --- プロフィールアイコン --- */
const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
res = await call('POST', '/profile-icon', { body: pngBytes, headers: { 'Content-Type': 'image/png' } });
ok(res.status === 401, 'アイコン未ログインは401');
res = await call('POST', '/profile-icon', { uid: 'uid1', body: new Uint8Array([1, 2, 3]),
  headers: { 'Content-Type': 'image/png' } });
ok(res.status === 400, 'アイコンPNG以外は400');
res = await call('POST', '/profile-icon', { uid: 'uid1',
  body: new Uint8Array(512 * 1024 + 1).fill(0), headers: { 'Content-Type': 'image/png' } });
ok(res.status === 413, 'アイコン512KB超は413');
res = await call('POST', '/profile-icon', { uid: 'uid1', body: pngBytes,
  headers: { 'Content-Type': 'image/png' } });
const iconUp = await res.json();
ok(res.status === 200 && iconUp.url.startsWith('https://worker.example/profile-icon/uid1.png?v='),
  'アイコンアップロード成功＋URL');
res = await handle(new Request('https://worker.example/profile-icon/uid1.png', { headers: ORIGIN }), env);
const iconDl = new Uint8Array(await res.arrayBuffer());
ok(res.status === 200 && res.headers.get('Content-Type') === 'image/png' &&
  iconDl.length === pngBytes.length && iconDl[0] === 0x89, 'アイコン公開GET（認証なし）');
res = await handle(new Request('https://worker.example/profile-icon/uid9.png', { headers: ORIGIN }), env);
ok(res.status === 404, '無いアイコンは404');
res = await call('GET', '/list', { uid: 'uid1' });
ok((await res.json()).files.length === 0, 'アイコンは1時間保存の一覧に出ない');
res = await call('DELETE', '/profile-icon', { uid: 'uid2' });
res = await handle(new Request('https://worker.example/profile-icon/uid1.png', { headers: ORIGIN }), env);
ok(res.status === 200, '他人のアイコン削除は効かない');
res = await call('DELETE', '/all', { uid: 'uid1' });
res = await handle(new Request('https://worker.example/profile-icon/uid1.png', { headers: ORIGIN }), env);
ok(res.status === 404, '全削除でアイコンも消える');

console.log(`\n${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
