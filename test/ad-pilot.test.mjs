import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {test} from 'node:test';
import {accountProof,createHandler} from '../server/ad-pilot.mjs';

const at=1800000000000, email='test-user@example.test', uid='confirmed-google-account';
const secret='fixture-value-not-production-123456789-fixture-value';
const until=at+3600000;
const env={VERCEL_ENV:'production',HANJA_ADPILOT_SECRET:secret,HANJA_ADPILOT_ACCOUNT_PROOF:accountProof(secret,uid,email),
  HANJA_ADPILOT_UNTIL:new Date(until).toISOString()};
const token='Bearer valid.token.for.test';
const owner={id:uid,email,email_confirmed_at:'confirmed',identities:[{provider:'google'}]};
async function probe({u=owner,host='hanja.chatgpts.kr',method='GET',auth=token,config=env,now=at,upstreamCode=200}={}) {
  let calls=0;
  const out={heads:{},setHeader(k,v){this.heads[k]=v},end(s){this.body=JSON.parse(s)}};
  await createHandler({env:config,now:()=>now,request:async(url,options)=>{
    calls++; assert.match(url,/^https:\/\/[^/]+\.supabase\.co\/auth\/v1\/user$/);
    assert.equal(options.headers.Authorization,auth);
    return new Response(JSON.stringify(u),{status:upstreamCode});
  }})({method,headers:{host,authorization:auth}},out);
  return {...out,calls};
}
test('confirmed Google pilot account gets only a no-store ad flag',async()=>{
  const x=await probe();
  assert.deepEqual(x.body,{adFree:true,validUntil:until});
  assert.equal(x.calls,1);
  assert.equal(x.heads['Cache-Control'],'private, no-store');
  assert.equal(x.heads['Set-Cookie'],undefined);
});
test('anonymous, other accounts, wrong email, wrong provider and stale login remain free',async()=>{
  for (const variant of [{auth:''},{u:{...owner,id:'somebody-else'}},{u:{...owner,email:'changed@example.test'}},
    {u:{...owner,identities:[]}},{u:{...owner,email_confirmed_at:null}},{upstreamCode:401},{upstreamCode:503}]) {
    assert.deepEqual((await probe(variant)).body,{adFree:false});
  }
});
test('the flag is off outside production, for expired pilots and for writes',async()=>{
  for (const variant of [{config:{...env,VERCEL_ENV:'preview'}},{host:'other.example.test'},{method:'POST'}]) {
    const x=await probe(variant);
    assert.equal(x.calls,0);
    assert.deepEqual(x.body,{adFree:false});
  }
});
test('all previous ad pages use one loader and the legacy Google controls are preserved',()=>{
  const pages=readdirSync('.').filter(x=>x.endsWith('.html'));
  assert.equal(pages.filter(x=>readFileSync(x,'utf8').includes('/js/ad-pilot.js?v=8')).length,16);
  for(const p of pages) assert.doesNotMatch(readFileSync(p,'utf8'),/src="https:\/\/pagead2\.googlesyndication\.com/);
});
async function run({session=null,adFree=false,host='hanja.chatgpts.kr',seenBefore=false,canRequestRefund=false,refundError=false,search=""}={}) {
  const root={dataset:{}}, nodes=[], scripts=[], events=[], ui=[], refundCalls=[];
  let requested=false;
  let assigned=null;
  const logo={after:e=>ui.push(e)};
  function el(tag){
    const node={dataset:{},handlers:{},children:{p:{},a:{},'.hanja-adfree-return':{},'[data-membership-status]':{},
        '[data-membership-refresh]':{handlers:{},addEventListener(k,f){this.handlers[k]=f}},
        '[data-membership-checkout]':{handlers:{},addEventListener(k,f){this.handlers[k]=f}},'.hanja-adfree-refund':{},'[data-refund-status]':{},
        '[data-refund-submit]':{handlers:{},addEventListener(k,fn){this.handlers[k]=fn}}},setAttribute(){},focus(){},
      addEventListener(k,fn){this.handlers[k]=fn},querySelector(s){return this.children[s]},
      showModal(){this.open=true},click(){this.handlers.click?.()},tag};
    return node;
  }
  const browser={adsbygoogle:undefined,SUPABASE_URL:'https://db.example.test',SUPABASE_PUBLISHABLE_KEY:'test-publishable',
    sb:{auth:{getSession:async()=>({data:{session}}),onAuthStateChange:cb=>events.push(cb)}}};
  let calls=0;
  runInNewContext(readFileSync('js/ad-pilot.js','utf8'),{
    window:browser, location:{hostname:host,pathname:'/',search,assign:u=>{assigned=u}},URLSearchParams,
    fetch:async(url,options)=>{
      if(url.endsWith('/rpc/ad_refund_request')){
        refundCalls.push({url,options});
        if (refundError) return {ok:false};
        if (JSON.parse(options.body).p_submit) requested=true;
        return {ok:true,json:async()=>requested?'requested':'eligible'};
      }
      calls++;return {ok:true,json:async()=>({adFree,canRequestRefund,validUntil:Date.now()+3600000})};
    },
    document:{readyState:'complete',documentElement:root,body:{prepend:n=>nodes.push(n),appendChild:n=>nodes.push(n)},
      querySelector:s=>s.startsWith('script')?scripts[0]:s.endsWith('.logo')?logo:null,head:{appendChild:s=>scripts.push(s)},
      createElement:el},
    localStorage:{getItem:()=>seenBefore?'1':null,setItem(){}},sessionStorage:{removeItem(){}},
    requestAnimationFrame:fn=>fn(),AbortSignal,setTimeout:()=>42,clearTimeout
  });
  await new Promise(resolve=>setImmediate(resolve));
  return {root,nodes,scripts,calls,refundCalls,ui,ads:browser.adsbygoogle,get assigned(){return assigned}};
}
test('verified account receives zero ad requests and a one-time toast',async()=>{
  const session={access_token:'valid.token',user:{id:uid}};
  const x=await run({session,adFree:true});
  assert.equal(x.scripts.length,0);
  assert.equal(x.root.dataset.hanjaAds,'ad-free');
  assert.equal(x.ui[0].textContent,'광고 없음');
  assert.deepEqual(x.nodes.map(n=>n.textContent),['광고 없이 이용할 수 있어요.']);
  const y=await run({session,adFree:true,seenBefore:true});
  assert.equal(y.ui[0].textContent,'광고 없음');
  assert.equal(y.nodes.length,0);
});
test('anonymous and other accounts retain the child-directed and non-personalized settings',async()=>{
  const anonymous=await run();
  assert.equal(anonymous.calls,0);
  assert.match(anonymous.scripts[0].src,/tfat=1/);
  assert.equal(anonymous.ads.requestNonPersonalizedAds,1);
  const other=await run({session:{access_token:'valid.other',user:{id:'other'}}});
  assert.equal(other.calls,1);
  assert.equal(other.scripts.length,1);
  assert.equal(other.nodes.length,0);
  const preview=await run({host:'preview.example.test'});
  assert.equal(preview.scripts.length,0);
});

test('advertising button shows checkout only to a signed-in free account',async()=>{
  const guest=await run();
  assert.equal(guest.ui[0].textContent,'광고 제거');
  guest.ui[0].handlers.click();
  const regular=guest.nodes.at(-1);
  assert.equal(regular.open,true);
  assert.match(regular.children.p.textContent,/월 1,000원 정기구독/);
  assert.equal(regular.children.a.hidden,false);
  assert.equal(regular.children['[data-membership-checkout]'].hidden,true);
  const signedIn=await run({session:{access_token:'test-token',user:{id:'other'}}});
  signedIn.ui[0].handlers.click();
  const paidDialog=signedIn.nodes.at(-1);
  assert.equal(paidDialog.children['[data-membership-checkout]'].hidden,false);
  assert.match(paidDialog.innerHTML,/리틀리에서 월 1,000원 구독/);
  assert.doesNotMatch(paidDialog.innerHTML,/autofocus>닫기/);
  assert.match(paidDialog.innerHTML,/https:\/\/litt\.ly\/chatgpts\/sale\/CDi72F8/);
  const member=await run({session:{access_token:'valid.token',user:{id:uid}},adFree:true});
  member.ui[0].handlers.click();
  const active=member.nodes.at(-1);
  assert.match(active.children.p.textContent,/광고 없이 이용/);
  assert.equal(active.children.a.hidden,true);
  assert.equal(active.children['[data-membership-checkout]'].hidden,true);
  assert.equal(member.scripts.length,0);
  assert.equal(active.children['.hanja-adfree-refund'].hidden,true);
});

test('manual grant lookup uses authenticated hanja policy and stops ads only for a valid order',async()=>{
  const customer={...owner,id:'5341f87d-b7fa-4c15-9dd1-2307fbc55776'};
  let responseRows=[{valid_until:new Date(until).toISOString()}];
  const handler=createHandler({env:{VERCEL_ENV:'production'},now:()=>at,request:async (url,options)=>{
    if(url.endsWith('/auth/v1/user'))return new Response(JSON.stringify(customer));
    assert.match(url,/rest\/v1\/ad_access_orders\?/);
    assert.equal(options.headers['Accept-Profile'],'hanja');
    assert.equal(options.headers.Authorization,token);
    return new Response(JSON.stringify(responseRows));
  }});
  const run=async()=>{const out={setHeader(){},end(b){this.body=JSON.parse(b)}}; await handler({method:'GET',headers:{host:'hanja.chatgpts.kr',authorization:token}},out);return out.body;};
  assert.deepEqual(await run(),{adFree:true,validUntil:until,recheckMs:60000,canRequestRefund:true});
  responseRows=[];
  assert.deepEqual(await run(),{adFree:false});
});

test('paid member can submit exactly the authenticated refund request without stopping access',async()=>{
  const session={access_token:'paid.test.token',user:{id:uid}};
  const x=await run({session,adFree:true,canRequestRefund:true});
  x.ui[0].handlers.click();
  await new Promise(resolve=>setImmediate(resolve));
  const {children}=x.nodes.at(-1);
  const button=children['[data-refund-submit]'];
  assert.equal(children['.hanja-adfree-refund'].hidden,false);
  button.handlers.click();
  button.handlers.click();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(x.refundCalls.length,2);
  assert.deepEqual(x.refundCalls.map(c=>JSON.parse(c.options.body)),[{p_submit:false},{p_submit:true}]);
  assert.equal(x.refundCalls[1].options.headers.Authorization,'Bearer paid.test.token');
  assert.match(children['[data-refund-status]'].textContent,/결제 취소 요청을 접수/);
  assert.equal(button.hidden,true);
  assert.equal(x.root.dataset.hanjaAds,'ad-free');
  assert.equal(x.scripts.length,0);
});
test('a failed refund submission remains retryable without falsely showing success',async()=>{
  const x=await run({session:{access_token:'paid.token',user:{id:uid}},adFree:true,canRequestRefund:true,refundError:true});
  x.ui[0].handlers.click();
  await new Promise(resolve=>setImmediate(resolve));
  const {children}=x.nodes.at(-1);
  assert.match(children['[data-refund-status]'].textContent,/확인하지 못했어요/);
  assert.equal(children['[data-refund-submit]'].disabled,false);
});

test('checkout return opens the status dialog and cannot unlock ads',async()=>{
  const session={access_token:'test-token',user:{id:'fixture'}};
  const unpaid=await run({session,search:'?membership=check'});
  const panel=unpaid.nodes.at(-1);
  assert.equal(panel.open,true);
  assert.equal(panel.children['[data-membership-checkout]'].hidden,true);
  assert.match(panel.children['[data-membership-status]'].textContent,/아직 적용되지 않았어요/);
  assert.equal(unpaid.root.dataset.hanjaAds,'ads-eligible');
  panel.children['[data-membership-refresh]'].handlers.click();
  assert.equal(unpaid.assigned,'/?membership=check');
  const paid=await run({session,adFree:true,search:'?membership=check'});
  assert.equal(paid.root.dataset.hanjaAds,'ad-free');
  assert.match(paid.nodes.find(n=>n.tag==='dialog').children['[data-membership-status]'].textContent,/적용됐어요/);
  const guest=await run({search:'?membership=check'});
  assert.match(guest.nodes.at(-1).children['[data-membership-status]'].textContent,/Google 계정으로 로그인/);
});
