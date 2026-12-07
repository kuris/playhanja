import { createHmac, timingSafeEqual } from 'node:crypto';

const BASE = 'https://ybhiznlelnpwaicyoifa.supabase.co';
const PUBLIC_KEY = 'sb_publishable_H4gFRiLEjE8h8s_EX4tKzg__ZKpsBR1';
const COOKIE = '__Host-playhanja_adtest';
const PERIOD_MS = 24 * 60 * 60 * 1000;

function mac(secret, purpose, value) {
  return createHmac('sha256', secret).update(purpose + '\0' + value).digest('hex');
}
function equal(a, b) {
  return /^[a-f\d]{64}$/.test(a) && /^[a-f\d]{64}$/.test(b) &&
    timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
}
export function orderProof(secret, email, order) {
  return mac(secret, 'littly-zero-order-v1', JSON.stringify([email.trim().toLowerCase(), order]));
}
function verifiedAddress(user) {
  const email = user?.email?.trim().toLowerCase();
  if (!user?.id || !email || !user.email_confirmed_at) return '';
  return user.identities?.some(identity =>
    identity.provider === 'google' && identity.identity_data?.email_verified === true &&
    identity.identity_data?.email?.trim().toLowerCase() === email
  ) ? email : '';
}
async function getVerifiedUser(req, request) {
  const auth = req.headers.authorization ?? '';
  if (!/^Bearer [A-Za-z0-9._-]{10,4096}$/.test(auth)) return null;
  const resp = await request(BASE + '/auth/v1/user', {
    headers: { apikey: PUBLIC_KEY, Authorization: auth },
    signal: AbortSignal.timeout(5500)
  });
  if (resp.status === 401 || resp.status === 403) return null;
  if (!resp.ok) throw new Error('identity_unavailable');
  const user = await resp.json();
  return verifiedAddress(user) ? user : null;
}
function cookieValue(req) {
  return String(req.headers.cookie ?? '').split(';').map(v => v.trim())
    .find(v => v.startsWith(COOKIE + '='))?.slice(COOKIE.length + 1) ?? '';
}
function readGrant(req, secret, user, now, limit) {
  const cookie = cookieValue(req);
  if (cookie.length > 1024) return 0;
  const [encoded, signature, extra] = cookie.split('.');
  if (!signature || extra !== undefined || !equal(mac(secret, 'session-v1', encoded), signature)) return 0;
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString());
    return payload.uid === user.id && Number.isSafeInteger(payload.until) &&
      payload.until > now && payload.until <= limit ? payload.until : 0;
  } catch { return 0; }
}
function finish(res, status, payload) {
  res.statusCode = status;
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Vary', 'Cookie, Authorization');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}
export function createPreviewHandler({ env = process.env, request = fetch, now = Date.now } = {}) {
  return async function handler(req, res) {
    const secret = env.HANJA_ADTEST_SECRET || '';
    const proof = env.HANJA_ADTEST_ORDER_PROOF || '';
    const limit = Date.parse(env.HANJA_ADTEST_END || '');
    if (env.VERCEL_ENV !== 'preview' || secret.length < 40 || !/^[a-f\d]{64}$/.test(proof)) {
      return finish(res, 404, { enabled: false, adFree: false });
    }
    const time = now();
    if (!(limit > time) || limit > time + 14 * PERIOD_MS) {
      return finish(res, 404, { enabled: false, adFree: false });
    }
    if (req.method !== 'GET' && req.method !== 'POST') return finish(res, 405, { enabled: true });
    if (req.method === 'GET' && !cookieValue(req)) return finish(res, 200, { enabled: true, adFree: false });
    try {
      if (req.method === 'POST') {
        const host = req.headers.host;
        if (typeof host !== 'string' || req.headers.origin !== 'https://' + host ||
            !String(req.headers['content-type'] ?? '').startsWith('application/json')) {
          return finish(res, 403, { error: 'invalid_request' });
        }
      }
      const user = await getVerifiedUser(req, request);
      if (!user) return finish(res, req.method === 'GET' ? 200 : 401, { enabled: true, adFree: false });
      if (req.method === 'GET') {
        const until = readGrant(req, secret, user, time, limit);
        return finish(res, 200, { enabled: true, adFree: !!until, ...(until ? { until } : {}) });
      }
      const order = req.body?.order?.trim?.() ?? '';
      if (!/^\d{10,24}$/.test(order) || !equal(orderProof(secret, verifiedAddress(user), order), proof)) {
        return finish(res, 403, { error: 'order_not_verified' });
      }
      const until = Math.min(limit, time + PERIOD_MS);
      const data = Buffer.from(JSON.stringify({ uid: user.id, until })).toString('base64url');
      res.setHeader('Set-Cookie', COOKIE + '=' + data + '.' + mac(secret, 'session-v1', data) +
        '; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=' + Math.floor((until - time) / 1000));
      return finish(res, 200, { enabled: true, adFree: true, until });
    } catch {
      return finish(res, 503, { enabled: true, adFree: false, error: 'temporarily_unavailable' });
    }
  };
}
