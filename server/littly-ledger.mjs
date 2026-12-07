import { createSign } from 'node:crypto';

const KST_MS = 9 * 3600000;
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SCOPE = 'https://www.googleapis.com/auth/spreadsheets.readonly';
const emailKey = (value) => typeof value === 'string' ? value.trim().toLowerCase() : '';
const tidy = (value) => String(value ?? '').trim().normalize('NFC');
export function normalizeStatus(value) { return tidy(value).replace(/\s+/g,' ').toLowerCase(); }

function parseLittlyOrder(value) {
  const m = tidy(value).match(/^(\d{10,24})\s+\(?((?:20)?\d{2})[.\/-]\s*(\d{1,2})[.\/-]\s*(\d{1,2})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\)?$/);
  if(!m) return null;
  const [, id, year, month, day, hour, minute, second='0'] = m;
  const y = Number(year.length===2 ? '20'+year : year);
  const parts=[y,Number(month),Number(day),Number(hour),Number(minute),Number(second)];
  const ts=Date.UTC(y,parts[1]-1,...parts.slice(2));
  const d=new Date(ts);
  if([d.getUTCFullYear(),d.getUTCMonth()+1,d.getUTCDate(),d.getUTCHours(),d.getUTCMinutes(),d.getUTCSeconds()].some((n,i)=>n!==parts[i])) return null;
  return {id,at:ts-KST_MS};
}
export function nextMonthKst(at) {
  const date=new Date(at+KST_MS);
  const y=date.getUTCFullYear(), m=date.getUTCMonth();
  const lastDay=new Date(Date.UTC(y,m+2,0)).getUTCDate();
  return Date.UTC(y,m+1,Math.min(lastDay,date.getUTCDate()),date.getUTCHours(),date.getUTCMinutes(),date.getUTCSeconds())-KST_MS;
}
function krw(value) {
  const s=tidy(value);
  return /^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\s*(?:원|KRW))?$/.test(s)
    ? Number(s.replace(/[,\s]|원|KRW/g,'')) : NaN;
}
export function paidThrough(values, email, config, now) {
  const claimEmail=emailKey(email);
  if (!claimEmail || !Array.isArray(values) || values.length===0 || values.length>1000) return 0;
  const header=values[0].map(tidy);
  const names=['주문번호(주문일시)','분류','이메일','상품명','총 결제 금액',config.statusHeader];
  if (names.some(name=>header.filter(h=>h===name).length!==1) || new Set(names).size!==names.length) return 0;
  const [orderCol,categoryCol,emailCol,productCol,amountCol,statusCol]=names.map(n=>header.indexOf(n));
  const records=new Map();
  for(const row of values.slice(1)) {
    if(!Array.isArray(row) || tidy(row[productCol])!==config.product || tidy(row[categoryCol])!==config.category) continue;
    const order=parseLittlyOrder(row[orderCol]);
    if(!order || order.at<config.start || order.at>now) continue;
    const record={...order,email:emailKey(row[emailCol]),amount:krw(row[amountCol]),state:normalizeStatus(row[statusCol])};
    if(!records.has(record.id)) records.set(record.id,[]);
    records.get(record.id).push(record);
  }
  let expiry=0;
  for(const recordsForOrder of records.values()) {
    const first=recordsForOrder[0];
    // Any canceled, mismatched, unknown or malformed sibling vetoes this ID.
    if (!recordsForOrder.every(r=>r.email===claimEmail&&r.amount===100&&r.state===config.paid&&r.at===first.at)) continue;
    expiry=Math.max(expiry,nextMonthKst(first.at));
  }
  return expiry>now?Math.min(expiry,config.end):0;
}
export function testLedgerConfig(env, now) {
  const product=tidy(env.HANJA_LITTLY_TEST_PRODUCT);
  const category=tidy(env.HANJA_LITTLY_TEST_CATEGORY);
  const statusHeader=tidy(env.HANJA_LITTLY_TEST_STATUS_HEADER);
  const testEmail=emailKey(env.HANJA_LITTLY_TEST_ACCOUNT_EMAIL);
  const paid=normalizeStatus(env.HANJA_LITTLY_TEST_PAID_VALUE);
  const refunded=normalizeStatus(env.HANJA_LITTLY_TEST_REFUND_VALUE);
  const start=Date.parse(env.HANJA_LITTLY_TEST_START||'');
  const end=Date.parse(env.HANJA_LITTLY_TEST_END||'');
  if (env.HANJA_LITTLY_TEST_ENABLED!=='true'||!product||!category||!statusHeader||!paid||!refunded||paid===refunded||!/^\S+@\S+\.\S+$/.test(testEmail)||
      !(start<=now&&now<end)||!(end-start<=7*86400000)||
      !/^[\w-]{12,120}$/.test(env.HANJA_LITTLY_SHEET_ID||'')||
      !/^[^\x00-\x1f]{1,80}$/.test(env.HANJA_LITTLY_SHEET_TAB||'')||
      !/^[a-z0-9._-]+@[a-z0-9.-]+\.gserviceaccount\.com$/i.test(env.HANJA_GOOGLE_CLIENT_EMAIL||'')||
      !/^-----BEGIN PRIVATE KEY-----/.test(env.HANJA_GOOGLE_PRIVATE_KEY||'')) return null;
  return {product,category,statusHeader,paid,start,end,testEmail};
}
const encode = obj => Buffer.from(JSON.stringify(obj)).toString('base64url');
export function createReadLedger({ env, request=fetch, clock=Date.now }) {
  let recent, pending, token, tokenUntil=0;
  async function accessToken() {
    const now=clock();
    if(token&&now<tokenUntil) return token;
    const timestamp=Math.floor(now/1000);
    const body=encode({alg:'RS256',typ:'JWT'})+'.'+encode({iss:env.HANJA_GOOGLE_CLIENT_EMAIL,scope:SCOPE,aud:TOKEN_URL,iat:timestamp,exp:timestamp+900});
    const sig=createSign('RSA-SHA256').update(body).end().sign(env.HANJA_GOOGLE_PRIVATE_KEY.replace(/\\n/g,'\n'),'base64url');
    const response=await request(TOKEN_URL,{method:'POST',
      body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion:body+'.'+sig}),
      signal:AbortSignal.timeout(1800)});
    if(!response.ok) throw new Error('ledger_token');
    const raw=await response.json();
    if(!raw.access_token || !Number.isFinite(raw.expires_in)) throw new Error('ledger_token');
    token=raw.access_token;
    tokenUntil=now+(Math.min(raw.expires_in,900)-30)*1000;
    return token;
  }
  return async () => {
    if(recent&&clock()-recent.at<12000) return recent.values;
    if(!pending) pending=(async()=>{
      const a1="'"+env.HANJA_LITTLY_SHEET_TAB.replace(/'/g,"''")+"'!A1:AZ1001";
      const range=encodeURIComponent(a1);
      const response=await request('https://sheets.googleapis.com/v4/spreadsheets/'+env.HANJA_LITTLY_SHEET_ID+'/values/'+range+'?valueRenderOption=FORMATTED_VALUE',
        {headers:{Authorization:'Bearer '+await accessToken()},signal:AbortSignal.timeout(1600)});
      if(!response.ok) throw new Error('ledger_read');
      const raw=await response.json();
      if(!Array.isArray(raw.values)) throw new Error('ledger_read');
      recent={at:clock(),values:raw.values};
      return recent.values;
    })().finally(()=>{pending=null});
    return pending;
  };
}
