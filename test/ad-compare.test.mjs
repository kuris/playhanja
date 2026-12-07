import assert from 'node:assert/strict';
import {test} from 'node:test';
import { compareToken,createHandler } from '../api/ad-compare.mjs';
const time = 1800000000000;
const env = {VERCEL_ENV:'preview',HANJA_ADTEST_SECRET:'x'.repeat(80),
  HANJA_ADTEST_ORDER_PROOF:'a'.repeat(64),HANJA_ADTEST_END:new Date(time+3600000).toISOString()};
const exp = time+10000;
const token = compareToken(env.HANJA_ADTEST_SECRET,env.HANJA_ADTEST_ORDER_PROOF,exp);
function call({altEnv=env, origin='https://test.example', body={exp,token}}={}) {
  const out={headers:{},setHeader(k,v){this.headers[k]=v},end(s){this.body=JSON.parse(s)}};
  createHandler(altEnv,()=>time)({method:'POST',headers:{host:'test.example',origin,'content-type':'application/json'},body},out);
  return out;
}
test('valid proof confirms the visual demonstration without an entitlement',() => {
  const x=call();
  assert.equal(x.statusCode,200);
  assert.deepEqual(x.body,{previewOnly:true,adFree:true});
  assert.equal(x.headers['Set-Cookie'],undefined);
});
test('cross-origin, wrong proof, invalid expiry and production denied',() => {
  assert.equal(call({origin:'https://elsewhere.example'}).statusCode,403);
  assert.equal(call({body:{exp,token:'b'.repeat(64)}}).statusCode,403);
  assert.equal(call({body:{exp:time-1,token}}).statusCode,403);
  assert.equal(call({altEnv:{...env,VERCEL_ENV:'production'}}).statusCode,404);
});

test('the comparison hides the ad slot and shows the notice only on the first activation', async () => {
  const { readFileSync }=await import('node:fs');
  const { runInNewContext }=await import('node:vm');
  const items=Object.fromEntries(['apply','reset','badge','ad-slot','notice','detail'].map(id=>[
    '#'+id,{hidden:['reset','badge','notice'].includes(id),focus(){},addEventListener(_,handler){this.click=handler;}}]));
  const root={dataset:{}};
  runInNewContext(readFileSync('js/ad-compare.js','utf8'),{
    URLSearchParams, AbortSignal, Date,
    location:{pathname:'/ad-compare',search:'',hash:'#until='+(Date.now()+5000)+'&key='+token},
    history:{replaceState(){}},
    document:{querySelector:selector=>items[selector],documentElement:root},
    fetch:async()=>({ok:true,json:async()=>({previewOnly:true,adFree:true})}),
    setTimeout(){return 42;},clearTimeout(){}
  });
  assert.equal(items['#ad-slot'].hidden,false);
  await items['#apply'].click();
  assert.equal(items['#ad-slot'].hidden,true);
  assert.equal(items['#badge'].hidden,false);
  assert.equal(items['#notice'].hidden,false);
  assert.equal(root.dataset.hanjaAds,'ad-free');
  items['#reset'].click();
  assert.equal(items['#ad-slot'].hidden,false);
  await items['#apply'].click();
  assert.equal(items['#notice'].hidden,true);
});
