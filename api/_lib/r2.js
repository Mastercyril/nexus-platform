// Nexus · Cloudflare R2 object storage.
// Credentials may come from the project environment or from the brain store, so the
// bucket can be switched on without a redeploy. Signing is SigV4 over fetch: no SDK.
import crypto from 'node:crypto';
import { kvGet } from './store.js';

export async function r2Creds() {
  const env = {
    endpoint: process.env.R2_ENDPOINT || '',
    keyId: process.env.R2_ACCESS_KEY_ID || process.env.AWS_ACCESS_KEY_ID || '',
    secret: process.env.R2_SECRET_ACCESS_KEY || process.env.AWS_SECRET_ACCESS_KEY || '',
    bucket: process.env.R2_BUCKET || '',
    publicBase: process.env.R2_PUBLIC_BASE || ''
  };
  if (env.endpoint && env.keyId && env.secret && env.bucket) return env;
  const st = await kvGet('r2', {}).catch(() => ({}));
  return {
    endpoint: (st && st.endpoint) || env.endpoint,
    keyId: (st && st.key_id) || env.keyId,
    secret: (st && st.secret) || env.secret,
    bucket: (st && st.bucket) || env.bucket,
    publicBase: (st && st.public_base) || env.publicBase
  };
}

export const r2Configured = async () => {
  const c = await r2Creds();
  return !!(c.endpoint && c.keyId && c.secret && c.bucket);
};

const enc = (p) => String(p).split('/').map((s) => encodeURIComponent(s).replace(/[!'()*]/g, (ch) => '%' + ch.charCodeAt(0).toString(16).toUpperCase())).join('/');
const hmac = (key, data) => crypto.createHmac('sha256', key).update(data, 'utf8').digest();
const sha256hex = (data) => crypto.createHash('sha256').update(data).digest('hex');

/* SigV4 for one S3 request. R2 uses region "auto" and the s3 service. */
async function s3(creds, { method = 'GET', key = '', query = '', body = null, contentType = '', expires = 0 }) {
  const url = new URL(creds.endpoint.replace(/\/+$/, '') + '/' + (key ? enc(key) : ''));
  const host = url.host;
  const now = new Date();
  const amz = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const date = amz.slice(0, 8);
  const region = 'auto', service = 's3';
  const payloadHash = body ? sha256hex(body) : sha256hex('');
  const headers = { host, 'x-amz-content-sha256': payloadHash, 'x-amz-date': amz };
  if (contentType) headers['content-type'] = contentType;
  if (expires) headers['x-amz-expires'] = String(expires);

  const signedHeaders = Object.keys(headers).sort().join(';');
  const canonicalHeaders = Object.keys(headers).sort().map((h) => `${h}:${headers[h]}\n`).join('');
  const canonicalRequest = [method, url.pathname, query, canonicalHeaders, signedHeaders, payloadHash].join('\n');
  const scope = `${date}/${region}/${service}/aws4_request`;
  const stringToSign = ['AWS4-HMAC-SHA256', amz, scope, sha256hex(canonicalRequest)].join('\n');
  let k = hmac('AWS4' + creds.secret, date);
  k = hmac(k, region); k = hmac(k, service); k = hmac(k, 'aws4_request');
  const signature = crypto.createHmac('sha256', k).update(stringToSign, 'utf8').digest('hex');
  headers.authorization = `AWS4-HMAC-SHA256 Credential=${creds.keyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
  for (const h of ['host', 'x-amz-content-sha256', 'x-amz-date', 'x-amz-expires']) delete headers[h];
  try {
    return await fetch(url.toString() + (query ? '?' + query : ''), { method, headers, body });
  } catch (e) {
    const why = (e && e.cause && (e.cause.message || e.cause.code)) || (e && e.message) || String(e);
    throw new Error('storage unreachable (' + url.host + '): ' + why);
  }
}

export async function putObject(key, buffer, contentType = 'application/octet-stream') {
  const creds = await r2Creds();
  if (!creds.endpoint || !creds.keyId || !creds.secret || !creds.bucket) throw new Error('object storage is not configured');
  const full = creds.bucket + '/' + key;
  const r = await s3(creds, { method: 'PUT', key: full, body: buffer, contentType });
  if (!r.ok) {
    const t = await r.text().catch(() => '');
    throw new Error('R2 PUT ' + r.status + (t ? ': ' + t.slice(0, 160) : ''));
  }
  if (creds.publicBase) return creds.publicBase.replace(/\/+$/, '') + '/' + key;
  return await presign(key, 604800);
}

/* Time limited read link for buckets that are not public. */
export async function presign(key, expires = 3600) {
  const creds = await r2Creds();
  const full = creds.bucket + '/' + key;
  const region = 'auto', service = 's3';
  const now = new Date();
  const amz = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const date = amz.slice(0, 8);
  const url = new URL(creds.endpoint.replace(/\/+$/, '') + '/' + enc(full));
  const scope = `${date}/${region}/${service}/aws4_request`;
  const q = new URLSearchParams({
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Credential': `${creds.keyId}/${scope}`,
    'X-Amz-Date': amz,
    'X-Amz-Expires': String(Math.min(604800, Math.max(60, expires))),
    'X-Amz-SignedHeaders': 'host'
  });
  const canonicalQuery = [...q.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');
  const canonicalRequest = ['GET', url.pathname, canonicalQuery, `host:${url.host}\n`, 'host', 'UNSIGNED-PAYLOAD'].join('\n');
  const stringToSign = ['AWS4-HMAC-SHA256', amz, scope, sha256hex(canonicalRequest)].join('\n');
  let k = hmac('AWS4' + creds.secret, date);
  k = hmac(k, region); k = hmac(k, service); k = hmac(k, 'aws4_request');
  q.set('X-Amz-Signature', crypto.createHmac('sha256', k).update(stringToSign, 'utf8').digest('hex'));
  return url.toString() + '?' + q.toString();
}

export async function listBuckets() {
  const creds = await r2Creds();
  if (!creds.endpoint || !creds.keyId || !creds.secret) throw new Error('storage is not configured');
  const res = await s3(creds, { method: 'GET', key: '' });
  const text = await res.text();
  if (!res.ok) throw new Error('R2 ' + res.status + ': ' + text.slice(0, 200));
  return [...text.matchAll(/<Name>([^<]+)<\/Name>/g)].map((m) => m[1]);
}

export async function listObjects(prefix = '', limit = 20) {
  const creds = await r2Creds();
  const query = `list-type=2&max-keys=${limit}${prefix ? '&prefix=' + encodeURIComponent(prefix) : ''}`;
  const r = await s3(creds, { method: 'GET', key: creds.bucket, query });
  const text = await r.text();
  if (!r.ok) throw new Error('R2 LIST ' + r.status + ': ' + text.slice(0, 160));
  const keys = [...text.matchAll(/<Key>([^<]+)<\/Key>/g)].map((m) => m[1]);
  return keys;
}

/* Generated images land here so Nexus can hand back a lasting link, not a megabyte of base64. */
export async function storeImage(dataUrl, prefix = 'nexus/images') {
  const m = /^data:(image\/[a-z+]+);base64,(.*)$/s.exec(String(dataUrl || ''));
  if (!m) throw new Error('not an image data url');
  const buf = Buffer.from(m[2], 'base64');
  if (!buf.length) throw new Error('empty image');
  const ext = m[1].includes('png') ? 'png' : m[1].includes('webp') ? 'webp' : 'jpg';
  const key = `${prefix}/${new Date().toISOString().slice(0, 10)}/${crypto.randomBytes(8).toString('hex')}.${ext}`;
  const url = await putObject(key, buf, m[1]);
  return { url, key, bytes: buf.length };
}

/* If the bucket is unreachable, the site's own Blob store keeps the picture anyway,
 * so an image still comes back as a lasting link instead of a wall of base64. */
export async function storeImageBlob(dataUrl, prefix = 'nexus/images') {
  const m = /^data:(image\/[a-z+]+);base64,(.*)$/s.exec(String(dataUrl || ''));
  if (!m) throw new Error('not an image data url');
  const buf = Buffer.from(m[2], 'base64');
  const ext = m[1].includes('png') ? 'png' : m[1].includes('webp') ? 'webp' : 'jpg';
  const name = `${prefix}/${new Date().toISOString().slice(0, 10)}/${crypto.randomBytes(8).toString('hex')}.${ext}`;
  const { put } = await import('@vercel/blob');
  const out = await put(name, buf, { access: 'public', contentType: m[1], addRandomSuffix: false });
  return { url: out.url, key: name, bytes: buf.length, where: 'blob' };
}
