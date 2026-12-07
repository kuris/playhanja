import { createHmac, timingSafeEqual } from 'node:crypto';
export function compareToken(secret, proof, exp) {
  return createHmac('sha256', secret).update('visual-only-v1\0'+proof+'\0'+exp).digest('hex');
}
export function createHandler(env = process.env, now = Date.now) {
  return (req, res) => {
    const finish = (code, body) => {
      res.statusCode = code;
      res.setHeader('Content-Type','application/json; charset=utf-8');
      res.setHeader('Cache-Control','private, no-store');
      res.setHeader('X-Robots-Tag','noindex, nofollow');
      res.end(JSON.stringify(body));
    };
    const secret = env.HANJA_ADTEST_SECRET || '';
    const proof = env.HANJA_ADTEST_ORDER_PROOF || '';
    const end = Date.parse(env.HANJA_ADTEST_END || '');
    if (env.VERCEL_ENV !== 'preview' || secret.length < 40 || !/^[a-f0-9]{64}$/.test(proof) || !(end > now())) return finish(404,{});
    if (req.method !== 'POST') return finish(405,{});
    if (typeof req.headers.host !== 'string' || req.headers.origin !== 'https://' + req.headers.host ||
        !String(req.headers['content-type'] || '').startsWith('application/json')) return finish(403,{});
    const { exp, token } = req.body || {};
    const time = now();
    if (!Number.isSafeInteger(exp) || exp <= time || exp > end ||
        exp > time + 2 * 60 * 60 * 1000 || typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token) ||
        !timingSafeEqual(Buffer.from(token,'hex'), Buffer.from(compareToken(secret,proof,exp),'hex'))) return finish(403,{});
    // Only a visual confirmation: no cookie, account grant, or payment mutation.
    return finish(200,{ previewOnly:true, adFree:true });
  };
}
export default createHandler();
