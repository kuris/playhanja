import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';
import { createPreviewHandler, orderProof } from '../server/ad-preview.mjs';

const email = 'owner@example.test', order = '12345678901234', time = 1800000000000;
const secret = 'fixture-secret-123456789-fixture-secret-123456789';
const env = { VERCEL_ENV:'preview', HANJA_ADTEST_SECRET:secret,
  HANJA_ADTEST_ORDER_PROOF:orderProof(secret,email,order), HANJA_ADTEST_END:new Date(time+3600000).toISOString() };
const identity = (id, address = email, valid = true) => ({ id, email:address, email_confirmed_at:'2026-01-01',
  identities:[{provider:'google', identity_data:{email:address,email_verified:valid}}] });
const req = async ({ method = 'GET', user = identity('owner'), code = order, cookie, altEnv = env, now = time, origin = 'https://preview.example.test' } = {}) => {
  const out = {headers:{},setHeader(k,v){this.headers[k]=v;},end(body){this.body=JSON.parse(body);}};
  await createPreviewHandler({env:altEnv,now:()=>now,request:async () => new Response(JSON.stringify(user),{status:user?200:401})})({
    method,headers:{host:'preview.example.test',origin,authorization:'Bearer abc.fixture.test','content-type':'application/json',cookie},body:{ order:code }
  }, out);
  return out;
};
test('a verified exact order grants a signed, private, expiring cookie', async () => {
  const claim = await req({method:'POST'});
  assert.equal(claim.statusCode,200);
  assert.equal(claim.body.adFree,true);
  assert.match(claim.headers['Set-Cookie'],/Secure; HttpOnly; SameSite=Strict/);
  assert.equal(claim.headers['Cache-Control'],'private, no-store');
  const cookie = claim.headers['Set-Cookie'].split(';')[0];
  assert.equal((await req({cookie})).body.adFree,true);
  assert.equal((await req({cookie,user:identity('other')})).body.adFree,false);
  assert.equal((await req({cookie:cookie.slice(0,-1)+'q'})).body.adFree,false);
  assert.equal((await req({cookie,now:time+3600001})).body.adFree,false);
});
test('wrong order, email, unverified identity and cross-origin are rejected', async () => {
  for (const bad of [{code:'12345678901235'},{user:identity('owner','other@example.test')},
    {user:identity('owner',email,false)},{user:null},{origin:'https://wrong.example'}]) {
    const result = await req({method:'POST',...bad});
    assert.ok([401,403].includes(result.statusCode));
    assert.equal(result.headers['Set-Cookie'],undefined);
  }
});
test('preview gate never activates in production; unsigned status is free', async () => {
  assert.equal((await req({method:'POST',altEnv:{...env,VERCEL_ENV:'production'}})).statusCode,404);
  assert.equal((await req()).body.adFree,false);
});
test('all previously monetized HTML pages delegate their ad script', () => {
  const files=readdirSync('.').filter(x=>x.endsWith('.html'));
  let gated=0;
  for (const file of files) {
    const html=readFileSync(file,'utf8');
    if (html.includes('name="google-adsense-account"')) {
      assert.match(html,/src="\/js\/ad-access\.js\?v=1"/,file);
      gated++;
    }
    assert.doesNotMatch(html, /src="https:\/\/pagead2\.googlesyndication\.com/,file);
  }
  assert.equal(gated,16);
});
async function simulate(hostname, adFree, loggedIn) {
  const node={dataset:{}}, scripts=[], listeners=[];
  const auth = {getSession:async()=>({data:{session:loggedIn?{access_token:'test'}:null}}),onAuthStateChange:cb=>listeners.push(cb)};
  const window={sb:{auth}};
  let calls=0;
  runInNewContext(readFileSync('js/ad-access.js','utf8'),{
    window,location:{hostname},fetch:async()=>{calls++;return {ok:true,json:async()=>({adFree})};},
    document:{readyState:'complete',documentElement:node,
      querySelector:s=>s.startsWith('meta')?{}:scripts[0],
      createElement:()=>({dataset:{}}),head:{appendChild:script=>scripts.push(script)}},
    AbortSignal,setTimeout
  });
  await new Promise(resolve=>setImmediate(resolve));
  return {state:node.dataset.hanjaAds,scripts,calls};
}
test('browser decision skips all ad requests in preview, distinguishes paid and free, preserves production ad settings', async () => {
  assert.deepEqual(await simulate('preview.vercel.app',true,true),{state:'ad-free',scripts:[],calls:1});
  assert.deepEqual(await simulate('preview.vercel.app',false,true),{state:'ads-eligible',scripts:[],calls:1});
  assert.deepEqual(await simulate('preview.vercel.app',false,false),{state:'ads-eligible',scripts:[],calls:0});
  const production=await simulate('hanja.chatgpts.kr',false,false);
  assert.equal(production.scripts.length,1);
  assert.match(production.scripts[0].src,/tfat=1/);
  assert.equal(production.calls,0);
});
