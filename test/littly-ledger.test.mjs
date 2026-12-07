import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import {createHandler} from '../server/ad-pilot.mjs';
import {createReadLedger,nextMonthKst,paidThrough,testLedgerConfig} from '../server/littly-ledger.mjs';

const clock=Date.parse('2026-12-07T02:00:00Z'), day=86400000;
const email='tester@example.test', product='플레이한자 100원 검증용';
const header=['번호','주문번호(주문일시)','분류','주문자','이메일','상품명','총 결제 금액','테스트 결제상태'];
const config={product,category:'멤버십',statusHeader:'테스트 결제상태',paid:'결제완료',start:clock-day,end:clock+6*day};
const row=(options={})=>{
  const {order='123456789012 (26.12.07 10:42)',category='멤버십',address=email,name=product,amount='100원',status='결제완료'}=options;
  return ['1',order,category,'',address,name,amount,status];
};
test('only the exact paid test subscription for the verified account opens access',()=>{
  assert.equal(paidThrough([header,row()],email,config,clock),config.end);
  for(const opts of [{amount:'0'},{amount:'1000'},{category:'판매'},{name:'기타 상품'},{status:'결제실패'},{status:''},
    {status:'결제취소'},{order:'123456789012 (26.02.31 10:42)'},{order:'123456789012'},{address:'another@example.test'},
    {order:'123456789012 (26.12.08 10:42)'}]) assert.equal(paidThrough([header,row(opts)],email,config,clock),0);
  assert.equal(paidThrough([header,row()],'another@example.test',config,clock),0);
});
test('refund vetoes duplicate order rows without invalidating a distinct paid renewal',()=>{
  assert.equal(paidThrough([header,row(),row({status:'결제취소'})],email,config,clock),0);
  assert.equal(paidThrough([header,row(),row({address:'other@example.test'})],email,config,clock),0);
  assert.equal(paidThrough([header,row({status:'결제취소'}),row({order:'123456789013 (26.12.07 10:45)'})],email,config,clock),config.end);
});
test('a calendar month clamps end-of-month and ambiguous source schemas are denied',()=>{
  assert.equal(new Date(nextMonthKst(Date.parse('2027-01-31T01:00:00Z'))).toISOString(),'2027-02-28T01:00:00.000Z');
  assert.equal(paidThrough([header.slice(0,-1),row()],email,config,clock),0);
  assert.equal(paidThrough([[...header,'이메일'],row()],email,config,clock),0);
});
const env={VERCEL_ENV:'production',HANJA_LITTLY_TEST_ENABLED:'true',HANJA_LITTLY_TEST_PRODUCT:product,
  HANJA_LITTLY_TEST_CATEGORY:'멤버십',HANJA_LITTLY_TEST_STATUS_HEADER:'테스트 결제상태',
  HANJA_LITTLY_TEST_PAID_VALUE:'결제완료',HANJA_LITTLY_TEST_REFUND_VALUE:'결제취소',
  HANJA_LITTLY_TEST_ACCOUNT_EMAIL:email,HANJA_LITTLY_TEST_START:new Date(config.start).toISOString(),
  HANJA_LITTLY_TEST_END:new Date(config.end).toISOString(),HANJA_LITTLY_SHEET_ID:'fake-sheet-id-123',
  HANJA_LITTLY_SHEET_TAB:'시트1',HANJA_GOOGLE_CLIENT_EMAIL:'test@project.iam.gserviceaccount.com',
  HANJA_GOOGLE_PRIVATE_KEY:'-----BEGIN PRIVATE KEY-----'};
test('live feature is off until explicit configuration including a single account and confirmed statuses',()=>{
  assert.ok(testLedgerConfig(env,clock));
  for(const change of [{HANJA_LITTLY_TEST_ENABLED:''},{HANJA_LITTLY_TEST_ACCOUNT_EMAIL:''},{HANJA_LITTLY_TEST_REFUND_VALUE:''},
    {HANJA_LITTLY_TEST_STATUS_HEADER:''},{HANJA_LITTLY_TEST_END:new Date(clock+7*day).toISOString()}]) {
    assert.equal(testLedgerConfig({...env,...change},clock),null);
  }
});
test('interface switches from ads to ad-free to ads after a refund, and never requests ledgers for other accounts',async()=>{
  let values=[header], lookupCount=0, address=email;
  const handler=createHandler({env,now:()=>clock,
    readLedger:async()=>{lookupCount++;return values;},
    request:async()=>new Response(JSON.stringify({id:'bound-google-account',email:address,email_confirmed_at:'yes',identities:[{provider:'google'}]}))});
  const call=async()=>{const response={setHeader(){},end(s){this.json=JSON.parse(s)}};await handler({method:'GET',
    headers:{host:'hanja.chatgpts.kr',authorization:'Bearer signed.test.value'}},response);return response.json;};
  assert.deepEqual(await call(),{adFree:false});
  values=[header,row()];
  assert.deepEqual(await call(),{adFree:true,validUntil:config.end,recheckMs:60000});
  values=[header,row({status:'결제취소'})];
  assert.deepEqual(await call(),{adFree:false});
  address='other@example.test';
  assert.deepEqual(await call(),{adFree:false});
  assert.equal(lookupCount,3);
});
test('the Google adapter uses readonly OAuth and reuses only a short-lived snapshot',async()=>{
  const {privateKey}=generateKeyPairSync('rsa',{modulusLength:2048,privateKeyEncoding:{type:'pkcs8',format:'pem'},publicKeyEncoding:{type:'spki',format:'pem'}});
  let time=clock, reads=0, auths=0;
  const reader=createReadLedger({env:{...env,HANJA_GOOGLE_PRIVATE_KEY:privateKey},clock:()=>time,request:async(url,options)=>{
    if(url==='https://oauth2.googleapis.com/token'){
      auths++;
      const [,payload]=options.body.get('assertion').split('.');
      assert.equal(JSON.parse(Buffer.from(payload,'base64url')).scope,'https://www.googleapis.com/auth/spreadsheets.readonly');
      return new Response(JSON.stringify({access_token:'fixture-token',expires_in:900}));
    }
    reads++; assert.equal(options.headers.Authorization,'Bearer fixture-token');
    assert.match(decodeURIComponent(url),/시트1'!A1:AZ1001/);
    return new Response(JSON.stringify({values:[header,row({status:reads===1?'결제완료':'결제취소'})]}));
  }});
  assert.equal((await reader())[1].at(-1),'결제완료');
  assert.equal((await reader())[1].at(-1),'결제완료');
  time+=13000;
  assert.equal((await reader())[1].at(-1),'결제취소');
  assert.equal(auths,1); assert.equal(reads,2);
});
