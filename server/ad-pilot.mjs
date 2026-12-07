import { createHmac, timingSafeEqual } from 'node:crypto';

const supabaseUrl = 'https://ybhiznlelnpwaicyoifa.supabase.co';
const publishableKey = 'sb_publishable_H4gFRiLEjE8h8s_EX4tKzg__ZKpsBR1';
const expectedHost = 'hanja.chatgpts.kr';
const hex = /^[0-9a-f]{64}$/;
export function accountProof(secret, id, email) {
  return createHmac('sha256', secret).update('hanja-ad-pilot-v1\0' +
    JSON.stringify([id, email.toLowerCase().trim()])).digest('hex');
}
export function createHandler({env = process.env, request = fetch, now = Date.now} = {}) {
  return async (req,res) => {
    const send = (code, body) => {
      res.statusCode=code;
      res.setHeader('Content-Type','application/json; charset=utf-8');
      res.setHeader('Cache-Control','private, no-store');
      res.setHeader('Vary','Authorization');
      res.setHeader('X-Robots-Tag','noindex, nofollow');
      res.end(JSON.stringify(body));
    };
    if (req.method !== 'GET') return send(405,{adFree:false});
    const host = String(req.headers.host || '').toLowerCase();
    const secret = env.HANJA_ADPILOT_SECRET || '';
    const proof = env.HANJA_ADPILOT_ACCOUNT_PROOF || '';
    const validUntil = Date.parse(env.HANJA_ADPILOT_UNTIL || '');
    if (env.VERCEL_ENV !== 'production' || host !== expectedHost || secret.length < 40 ||
        !hex.test(proof) || !(validUntil > now())) return send(200,{adFree:false});
    const authorization = req.headers.authorization || '';
    if (!/^Bearer [A-Za-z0-9._-]{10,4096}$/.test(authorization)) return send(200,{adFree:false});
    try {
      const response = await request(supabaseUrl+'/auth/v1/user',{
        headers:{apikey:publishableKey,Authorization:authorization},signal:AbortSignal.timeout(2600)
      });
      if (!response.ok) return send(200,{adFree:false});
      const user = await response.json();
      // Only the confirmed user and Google identity linked to the test order.
      // Get User is performed server-side; never use user_metadata or claims supplied by the browser.
      if (typeof user.id !== 'string' || typeof user.email !== 'string' || !user.email_confirmed_at ||
          !user.identities?.some(i => i?.provider === 'google')) return send(200,{adFree:false});
      const allowed = timingSafeEqual(Buffer.from(accountProof(secret,user.id,user.email),'hex'),Buffer.from(proof,'hex'));
      return send(200,allowed?{adFree:true,validUntil}:{adFree:false});
    } catch { return send(200,{adFree:false}); }
  };
}
