/* 変換ポケット「サーバー保存（1時間）」Cloudflare Worker
   - Googleログイン（Firebase Auth）したユーザーの変換ファイルを Filebase (S3互換) に保存
   - 保存から1時間で期限切れ（キーに期限時刻を含め、取得/一覧時に期限チェック＋削除）
   - シークレットは Worker 環境変数のみ: FILEBASE_ACCESS_KEY / FILEBASE_SECRET_KEY
     （コードにもサイト側にもキー類を置かない）
   - Googleログイン（Firebase IDトークン検証）必須のため、ロボット認証は行わない */

const FIREBASE_PROJECT_ID = 'possible-bolt-517211-v7';
const JWKS_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
const S3_HOST = 's3.filebase.io';
const S3_REGION = 'us-east-1';
const BUCKET = 'convert-pocket';
const TTL_MS = 60 * 60 * 1000;            // 1時間
const MAX_FILE_BYTES = 25 * 1024 * 1024;  // 1ファイル 25MB
const MAX_TOTAL_BYTES = 100 * 1024 * 1024; // 1ユーザー合計 100MB
const MAX_FILES = 20;                      // 1ユーザー 20件
const MAX_ICON_BYTES = 512 * 1024;         // プロフィールアイコン 512KB（クライアントで256px PNGに縮小済み）
const ALLOWED_ORIGINS = [
  'https://convert-pocket.github.io',
  'http://localhost:8000',
  'http://127.0.0.1:8000',
];

/* ---------- 小道具 ---------- */
const enc = new TextEncoder();
function b64urlToBytes(s) {
  s = s.replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) s += '=';
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function bytesToHex(buf) {
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}
async function sha256Hex(data) {
  return bytesToHex(await crypto.subtle.digest('SHA-256', data));
}
async function hmac(keyBytes, msg) {
  const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(msg)));
}
function jsonResponse(status, obj, cors) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...cors },
  });
}
function corsHeaders(request) {
  const origin = request.headers.get('Origin') || '';
  const allowed = ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
  return {
    'Access-Control-Allow-Origin': allowed,
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-File-Name',
    'Access-Control-Expose-Headers': 'X-File-Name, Content-Disposition',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin',
  };
}
export function sanitizeName(name) {
  const base = String(name || 'converted').split(/[\\/]/).pop().trim().slice(0, 120);
  return base || 'converted';
}
/* キー形式: u/<uid>/<期限ms>-<ランダム>-<encodeURIComponent(ファイル名)> */
export function makeKey(uid, name, now, rand) {
  const exp = now + TTL_MS;
  return `u/${uid}/${exp}-${rand}-${encodeURIComponent(sanitizeName(name))}`;
}
export function parseKey(key) {
  const m = /^u\/([^/]+)\/(\d+)-([^-]+)-(.+)$/.exec(key || '');
  if (!m) return null;
  let name;
  try { name = decodeURIComponent(m[4]); } catch { name = m[4]; }
  return { uid: m[1], expiresAt: Number(m[2]), id: key, name };
}
/* プロフィールアイコン: p/<uid>/icon.png（期限なし。1時間保存の u/ とは別。
   配信は <img> で読めるよう公開GET。アップロード・削除は本人のみ） */
export function profileIconKey(uid) { return `p/${uid}/icon.png`; }
export function isPng(bytes) {
  return !!bytes && bytes.length > 8 &&
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
    bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a;
}
function randomId() {
  const a = new Uint8Array(9);
  crypto.getRandomValues(a);
  return [...a].map(b => b.toString(36).padStart(2, '0')).join('').slice(0, 12);
}

/* ---------- Firebase IDトークン検証（RS256 / JWKS） ---------- */
let jwksCache = { keys: null, at: 0 };
async function getJwks(fetchFn, now) {
  if (jwksCache.keys && now - jwksCache.at < 60 * 60 * 1000) return jwksCache.keys;
  const res = await fetchFn(JWKS_URL);
  if (!res.ok) throw new Error('jwks-fetch-failed');
  const data = await res.json();
  jwksCache = { keys: data.keys || [], at: now };
  return jwksCache.keys;
}
export async function verifyIdToken(token, fetchFn, now) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) throw new Error('bad-token');
  const header = JSON.parse(new TextDecoder().decode(b64urlToBytes(parts[0])));
  const payload = JSON.parse(new TextDecoder().decode(b64urlToBytes(parts[1])));
  if (header.alg !== 'RS256') throw new Error('bad-alg');
  const keys = await getJwks(fetchFn, now);
  const jwk = keys.find(k => k.kid === header.kid);
  if (!jwk) throw new Error('unknown-kid');
  const key = await crypto.subtle.importKey(
    'jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5', key, b64urlToBytes(parts[2]), enc.encode(parts[0] + '.' + parts[1]));
  if (!ok) throw new Error('bad-signature');
  const nowSec = Math.floor(now / 1000);
  if (payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`) throw new Error('bad-iss');
  if (payload.aud !== FIREBASE_PROJECT_ID) throw new Error('bad-aud');
  if (!payload.exp || payload.exp <= nowSec) throw new Error('expired-token');
  if (!payload.sub) throw new Error('no-sub');
  return { uid: payload.sub, email: payload.email || '', name: payload.name || '' };
}

/* ---------- Filebase S3 SigV4 ---------- */
export async function sigV4Headers({ method, path, query, payloadHash, accessKey, secretKey, now, extraHeaders }) {
  const d = new Date(now);
  const amzDate = d.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const headers = {
    host: S3_HOST,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
    ...(extraHeaders || {}),
  };
  const signedNames = Object.keys(headers).map(h => h.toLowerCase()).sort();
  const canonicalHeaders = signedNames.map(h => `${h}:${String(headers[h]).trim()}\n`).join('');
  const canonicalRequest = [
    method, path, query || '', canonicalHeaders, signedNames.join(';'), payloadHash,
  ].join('\n');
  const scope = `${dateStamp}/${S3_REGION}/s3/aws4_request`;
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope, await sha256Hex(enc.encode(canonicalRequest))].join('\n');
  let k = await hmac(enc.encode('AWS4' + secretKey), dateStamp);
  k = await hmac(k, S3_REGION);
  k = await hmac(k, 's3');
  k = await hmac(k, 'aws4_request');
  const signature = bytesToHex(await hmac(k, stringToSign));
  return {
    ...headers,
    Authorization:
      `AWS4-HMAC-SHA256 Credential=${accessKey}/${scope}, SignedHeaders=${signedNames.join(';')}, Signature=${signature}`,
  };
}
function encodeKeyPath(key) {
  return '/' + BUCKET + '/' + key.split('/').map(encodeURIComponent).join('/');
}
async function s3(env, fetchFn, now, method, key, { body, contentType, query } = {}) {
  const path = key ? encodeKeyPath(key) : '/' + BUCKET;
  const payloadHash = await sha256Hex(body || new Uint8Array(0));
  const headers = await sigV4Headers({
    method, path, query, payloadHash,
    accessKey: env.FILEBASE_ACCESS_KEY, secretKey: env.FILEBASE_SECRET_KEY, now,
    extraHeaders: contentType ? { 'content-type': contentType } : {},
  });
  return fetchFn(`https://${S3_HOST}${path}${query ? '?' + query : ''}`, {
    method, headers, body: body || undefined,
  });
}
function xmlUnescape(s) {
  return s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'").replace(/&amp;/g, '&');
}
export function parseListXml(xml) {
  const items = [];
  const re = /<Contents>([\s\S]*?)<\/Contents>/g;
  let m;
  while ((m = re.exec(xml))) {
    const block = m[1];
    const key = /<Key>([\s\S]*?)<\/Key>/.exec(block);
    const size = /<Size>(\d+)<\/Size>/.exec(block);
    if (key) items.push({ key: xmlUnescape(key[1]), size: size ? Number(size[1]) : 0 });
  }
  return items;
}
async function listUserFiles(env, fetchFn, now, uid) {
  const prefix = `u/${uid}/`;
  const query = `list-type=2&prefix=${encodeURIComponent(prefix)}`;
  const res = await s3(env, fetchFn, now, 'GET', '', { query });
  if (!res.ok) throw new Error('s3-list-failed:' + res.status);
  const items = parseListXml(await res.text());
  const alive = [];
  for (const it of items) {
    const meta = parseKey(it.key);
    if (!meta) continue;
    if (meta.expiresAt <= now) {
      // 期限切れは一覧取得時に削除する
      await s3(env, fetchFn, now, 'DELETE', it.key).catch(() => {});
    } else {
      alive.push({ ...meta, size: it.size });
    }
  }
  return alive.sort((a, b) => b.expiresAt - a.expiresAt);
}

/* ---------- URL取り込みプロキシ（/fetch）SSRF対策 ----------
   - Googleログイン必須（ハンドラ冒頭の認証を通過したもののみ）
   - http/https・標準ポート（80/443）のみ、認証情報付きURL不可
   - プライベート/ループバック/リンクローカル/予約IP・内部ホスト名を拒否
   - リダイレクトは手動で最大4回、各遷移先も同じ検証を通す
   - 25MB上限（Content-Length事前チェック＋ストリーム計測）、20秒タイムアウト
   ※ ホスト名のDNS解決先までは固定できないため、IPリテラル・内部名の遮断と
      ログイン必須・サイズ/時間上限で被害範囲を抑える */
const FETCH_MAX_BYTES = 25 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 20000;
const FETCH_MAX_REDIRECTS = 4;

function isPrivateIPv4(ip) {
  const p = ip.split('.').map(Number);
  if (p.length !== 4 || p.some(n => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b] = p;
  return a === 0 || a === 10 || a === 127 ||                 // 自分自身/プライベート/ループバック
    (a === 169 && b === 254) ||                              // リンクローカル（クラウドメタデータ含む）
    (a === 172 && b >= 16 && b <= 31) ||                     // プライベート
    (a === 192 && b === 168) ||                              // プライベート
    (a === 100 && b >= 64 && b <= 127) ||                    // CGNAT
    (a === 198 && (b === 18 || b === 19)) ||                 // ベンチマーク用
    (a === 192 && b === 0) || (a === 198 && b === 51) || (a === 203 && b === 0) || // 文書用TEST-NET等
    a >= 224;                                                // マルチキャスト/予約
}
function isPrivateIPv6(host) {
  const h = host.toLowerCase().replace(/^\[|\]$/g, '');
  if (h === '::1' || h === '::') return true;
  if (/^fe[89ab]/.test(h)) return true;                      // fe80::/10 リンクローカル
  if (/^f[cd]/.test(h)) return true;                         // fc00::/7 ユニークローカル
  if (/^ff/.test(h)) return true;                            // マルチキャスト
  if (h.startsWith('2001:db8')) return true;                 // 文書用
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(h);    // IPv4射影
  if (mapped) return isPrivateIPv4(mapped[1]);
  return false;
}
export function validateFetchUrl(raw, selfHost) {
  let u;
  try { u = new URL(String(raw || '')); } catch { throw new Error('bad-url'); }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('bad-scheme');
  if (u.username || u.password) throw new Error('bad-url');
  if (u.port && u.port !== '80' && u.port !== '443') throw new Error('bad-port');
  const host = u.hostname.toLowerCase().replace(/\.$/, '');
  if (!host) throw new Error('bad-url');
  if (selfHost && host === String(selfHost).toLowerCase()) throw new Error('blocked-host');
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') ||
      host.endsWith('.internal') || host.endsWith('.home.arpa') || host.endsWith('.lan') ||
      host.endsWith('.intranet') || host.endsWith('.corp')) throw new Error('blocked-host');
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) {
    if (isPrivateIPv4(host)) throw new Error('blocked-host');
  } else if (host.includes(':')) {
    if (isPrivateIPv6(host)) throw new Error('blocked-host');
  } else if (!host.includes('.')) {
    throw new Error('blocked-host'); // ドットのない単一ラベルは内部名の可能性
  }
  return u;
}
const EXT_BY_TYPE = {
  'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif', 'image/webp': '.webp',
  'image/svg+xml': '.svg', 'application/pdf': '.pdf', 'audio/mpeg': '.mp3', 'audio/wav': '.wav',
  'audio/ogg': '.ogg', 'video/mp4': '.mp4', 'video/webm': '.webm', 'application/zip': '.zip',
  'text/plain': '.txt', 'text/csv': '.csv', 'application/json': '.json',
};
export function fetchFileName(finalUrl, disposition, contentType) {
  const cd = String(disposition || '');
  let m = /filename\*\s*=\s*UTF-8''([^;]+)/i.exec(cd);
  if (m) { try { return sanitizeName(decodeURIComponent(m[1].trim().replace(/^"|"$/g, ''))); } catch {} }
  m = /filename\s*=\s*"([^"]+)"/i.exec(cd) || /filename\s*=\s*([^;]+)/i.exec(cd);
  if (m) return sanitizeName(m[1].trim());
  try {
    const base = decodeURIComponent(new URL(finalUrl).pathname.split('/').filter(Boolean).pop() || '');
    if (base && /\.[A-Za-z0-9]{1,10}$/.test(base)) return sanitizeName(base);
    if (base) return sanitizeName(base + (EXT_BY_TYPE[String(contentType || '').split(';')[0].trim()] || ''));
  } catch {}
  return 'download' + (EXT_BY_TYPE[String(contentType || '').split(';')[0].trim()] || '.bin');
}
async function handleFetchProxy(request, fetchFn, cors) {
  let body;
  try { body = await request.json(); } catch { return jsonResponse(400, { error: 'URLを指定してください' }, cors); }
  const selfHost = new URL(request.url).hostname;
  let target;
  try { target = validateFetchUrl(body && body.url, selfHost); }
  catch (e) {
    const msg = e.message === 'blocked-host'
      ? 'このURL先は安全のため取得できません（内部ネットワーク等のアドレスです）'
      : e.message === 'bad-port'
        ? '標準ポート（80/443）のURLだけ取得できます'
        : 'http:// または https:// で始まる正しいURLを入力してください';
    return jsonResponse(400, { error: msg }, cors);
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
  try {
    let res = null;
    for (let hop = 0; hop <= FETCH_MAX_REDIRECTS; hop++) {
      res = await fetchFn(target.href, {
        method: 'GET', redirect: 'manual', signal: ctrl.signal,
        headers: {
          'User-Agent': 'ConvertPocket/1.0 (+https://convert-pocket.github.io/)',
          'Accept': '*/*',
        },
      });
      if (res.status >= 300 && res.status < 400 && res.headers.get('Location')) {
        if (hop === FETCH_MAX_REDIRECTS) return jsonResponse(502, { error: 'リダイレクトが多すぎて取得できませんでした' }, cors);
        try { target = validateFetchUrl(new URL(res.headers.get('Location'), target).href, selfHost); }
        catch { return jsonResponse(400, { error: 'リダイレクト先が安全でないため取得を中止しました' }, cors); }
        continue;
      }
      break;
    }
    if (!res.ok) {
      return jsonResponse(502, { error: `URL先から取得できませんでした（HTTP ${res.status}）。URLが正しいか、ログインが必要なページでないか確認してください` }, cors);
    }
    const declared = Number(res.headers.get('Content-Length') || 0);
    if (declared > FETCH_MAX_BYTES) {
      return jsonResponse(413, { error: '25MBを超えるファイルはURLから取り込めません。ダウンロードしてからファイル選択で追加してください' }, cors);
    }
    const chunks = [];
    let total = 0;
    if (res.body && res.body.getReader) {
      const reader = res.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.length;
        if (total > FETCH_MAX_BYTES) {
          try { await reader.cancel(); } catch {}
          return jsonResponse(413, { error: '25MBを超えるファイルはURLから取り込めません。ダウンロードしてからファイル選択で追加してください' }, cors);
        }
        chunks.push(value);
      }
    } else {
      const buf = new Uint8Array(await res.arrayBuffer());
      if (buf.length > FETCH_MAX_BYTES) {
        return jsonResponse(413, { error: '25MBを超えるファイルはURLから取り込めません。ダウンロードしてからファイル選択で追加してください' }, cors);
      }
      chunks.push(buf); total = buf.length;
    }
    if (!total) return jsonResponse(502, { error: 'URL先のファイルが空でした' }, cors);
    const out = new Uint8Array(total);
    let off = 0;
    for (const c of chunks) { out.set(c, off); off += c.length; }
    const type = res.headers.get('Content-Type') || 'application/octet-stream';
    const name = fetchFileName(target.href, res.headers.get('Content-Disposition'), type);
    return new Response(out, {
      status: 200,
      headers: {
        ...cors,
        'Content-Type': type,
        'X-File-Name': encodeURIComponent(name),
        'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(name)}`,
      },
    });
  } catch (e) {
    if (e && e.name === 'AbortError') {
      return jsonResponse(504, { error: 'URL先の応答が遅く、時間切れになりました。時間をおいて再度お試しください' }, cors);
    }
    return jsonResponse(502, { error: 'URL先に接続できませんでした。URLが正しいか確認してください' }, cors);
  } finally {
    clearTimeout(timer);
  }
}

/* ---------- ハンドラ ---------- */
export function createHandler(deps = {}) {
  const fetchFn = deps.fetch || ((...a) => fetch(...a));
  const nowFn = deps.now || (() => Date.now());
  return async function handle(request, env) {
    const cors = corsHeaders(request);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    const url = new URL(request.url);
    const now = nowFn();
    try {
      /* プロフィールアイコン配信（公開・認証なし。<img>表示用） */
      const iconMatch = /^\/profile-icon\/([A-Za-z0-9_-]{1,128})\.png$/.exec(url.pathname);
      if (iconMatch && request.method === 'GET') {
        const res = await s3(env, fetchFn, now, 'GET', profileIconKey(iconMatch[1]));
        if (!res.ok) return jsonResponse(404, { error: 'アイコンが見つかりません' }, cors);
        return new Response(res.body, {
          status: 200,
          headers: {
            ...cors,
            'Content-Type': 'image/png',
            'Cache-Control': 'public, max-age=86400',
            'X-Content-Type-Options': 'nosniff',
          },
        });
      }
      const auth = request.headers.get('Authorization') || '';
      const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
      let user;
      try {
        user = await verifyIdToken(token, fetchFn, now);
      } catch {
        return jsonResponse(401, { error: 'ログインが必要です' }, cors);
      }

      if (url.pathname === '/profile-icon' && request.method === 'POST') {
        const body = new Uint8Array(await request.arrayBuffer());
        if (!body.length) return jsonResponse(400, { error: '画像が空です' }, cors);
        if (body.length > MAX_ICON_BYTES) {
          return jsonResponse(413, { error: 'アイコン画像が大きすぎます' }, cors);
        }
        if (!isPng(body)) return jsonResponse(400, { error: 'PNG画像を選んでください' }, cors);
        const res = await s3(env, fetchFn, now, 'PUT', profileIconKey(user.uid),
          { body, contentType: 'image/png' });
        if (!res.ok) return jsonResponse(502, { error: 'アイコンの保存に失敗しました' }, cors);
        return jsonResponse(200, {
          ok: true,
          url: `${url.origin}/profile-icon/${user.uid}.png?v=${now}`,
        }, cors);
      }

      if (url.pathname === '/profile-icon' && request.method === 'DELETE') {
        await s3(env, fetchFn, now, 'DELETE', profileIconKey(user.uid)).catch(() => {});
        return jsonResponse(200, { ok: true }, cors);
      }

      if (url.pathname === '/fetch' && request.method === 'POST') {
        return handleFetchProxy(request, fetchFn, cors);
      }

      if (url.pathname === '/upload' && request.method === 'POST') {
        const body = new Uint8Array(await request.arrayBuffer());
        if (!body.length) return jsonResponse(400, { error: 'ファイルが空です' }, cors);
        if (body.length > MAX_FILE_BYTES) {
          return jsonResponse(413, { error: '25MBを超えるファイルはサーバー保存できません' }, cors);
        }
        const existing = await listUserFiles(env, fetchFn, now, user.uid);
        const total = existing.reduce((s, x) => s + x.size, 0);
        if (existing.length >= MAX_FILES || total + body.length > MAX_TOTAL_BYTES) {
          return jsonResponse(409, { error: '保存上限（20件・合計100MB）に達しています。不要なファイルを削除してください' }, cors);
        }
        let rawName = request.headers.get('X-File-Name') || 'converted';
        try { rawName = decodeURIComponent(rawName); } catch {}
        const name = sanitizeName(rawName);
        const type = request.headers.get('Content-Type') || 'application/octet-stream';
        const key = makeKey(user.uid, name, now, randomId());
        const res = await s3(env, fetchFn, now, 'PUT', key, { body, contentType: type });
        if (!res.ok) return jsonResponse(502, { error: '保存に失敗しました' }, cors);
        const meta = parseKey(key);
        return jsonResponse(200, { id: key, name, size: body.length, expiresAt: meta.expiresAt }, cors);
      }

      if (url.pathname === '/list' && request.method === 'GET') {
        const files = await listUserFiles(env, fetchFn, now, user.uid);
        return jsonResponse(200, {
          files: files.map(f => ({ id: f.id, name: f.name, size: f.size, expiresAt: f.expiresAt })),
        }, cors);
      }

      if (url.pathname === '/download' && request.method === 'GET') {
        const id = url.searchParams.get('id') || '';
        const meta = parseKey(id);
        if (!meta || meta.uid !== user.uid) return jsonResponse(404, { error: 'ファイルが見つかりません' }, cors);
        if (meta.expiresAt <= now) {
          await s3(env, fetchFn, now, 'DELETE', id).catch(() => {});
          return jsonResponse(410, { error: '保存期限（1時間）が過ぎたため削除されました' }, cors);
        }
        const res = await s3(env, fetchFn, now, 'GET', id);
        if (!res.ok) return jsonResponse(404, { error: 'ファイルが見つかりません' }, cors);
        return new Response(res.body, {
          status: 200,
          headers: {
            ...cors,
            'Content-Type': res.headers.get('Content-Type') || 'application/octet-stream',
            'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(meta.name)}`,
          },
        });
      }

      if (url.pathname === '/file' && request.method === 'DELETE') {
        const id = url.searchParams.get('id') || '';
        const meta = parseKey(id);
        if (!meta || meta.uid !== user.uid) return jsonResponse(404, { error: 'ファイルが見つかりません' }, cors);
        await s3(env, fetchFn, now, 'DELETE', id);
        return jsonResponse(200, { ok: true }, cors);
      }

      if (url.pathname === '/all' && request.method === 'DELETE') {
        const files = await listUserFiles(env, fetchFn, now, user.uid);
        for (const f of files) await s3(env, fetchFn, now, 'DELETE', f.id).catch(() => {});
        await s3(env, fetchFn, now, 'DELETE', profileIconKey(user.uid)).catch(() => {});
        return jsonResponse(200, { ok: true, deleted: files.length }, cors);
      }

      return jsonResponse(404, { error: 'not found' }, cors);
    } catch (e) {
      return jsonResponse(500, { error: 'サーバーエラーが発生しました' }, cors);
    }
  };
}

const handler = createHandler();
export default {
  fetch(request, env) { return handler(request, env); },
};
