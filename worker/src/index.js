/* 変換ポケット「サーバー保存（1時間）」Cloudflare Worker
   - Googleログイン（Firebase Auth）したユーザーの変換ファイルを Filebase (S3互換) に保存
   - 保存から1時間で期限切れ（キーに期限時刻を含め、取得/一覧時に期限チェック＋削除）
   - シークレットは Worker 環境変数のみ: FILEBASE_ACCESS_KEY / FILEBASE_SECRET_KEY / TURNSTILE_SECRET
     （コードにもサイト側にもキー類を置かない）
   - アップロード前には Turnstile トークンをサーバー側で検証する（siteverify） */

const FIREBASE_PROJECT_ID = 'possible-bolt-517211-v7';
const JWKS_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
const S3_HOST = 's3.filebase.io';
const S3_REGION = 'us-east-1';
const BUCKET = 'convert-pocket';
const TTL_MS = 60 * 60 * 1000;            // 1時間
const MAX_FILE_BYTES = 25 * 1024 * 1024;  // 1ファイル 25MB
const MAX_TOTAL_BYTES = 100 * 1024 * 1024; // 1ユーザー合計 100MB
const MAX_FILES = 20;                      // 1ユーザー 20件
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
    'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Turnstile-Token, X-File-Name',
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

/* ---------- Turnstile サーバー検証 ---------- */
export async function verifyTurnstile(secret, token, ip, fetchFn) {
  if (!secret) return true; // 未設定時は検証を省略（デプロイ時に必ず設定すること）
  if (!token) return false;
  const body = new URLSearchParams({ secret, response: token });
  if (ip) body.set('remoteip', ip);
  const res = await fetchFn('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST', body,
  });
  if (!res.ok) return false;
  const data = await res.json().catch(() => ({}));
  return data.success === true;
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
      const auth = request.headers.get('Authorization') || '';
      const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
      let user;
      try {
        user = await verifyIdToken(token, fetchFn, now);
      } catch {
        return jsonResponse(401, { error: 'ログインが必要です' }, cors);
      }

      if (url.pathname === '/upload' && request.method === 'POST') {
        const tsToken = request.headers.get('X-Turnstile-Token') || '';
        const ip = request.headers.get('CF-Connecting-IP') || '';
        if (!(await verifyTurnstile(env.TURNSTILE_SECRET, tsToken, ip, fetchFn))) {
          return jsonResponse(403, { error: 'ロボット認証に失敗しました' }, cors);
        }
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
        const name = sanitizeName(request.headers.get('X-File-Name') || 'converted');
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
