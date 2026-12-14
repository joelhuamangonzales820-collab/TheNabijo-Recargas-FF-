import {ownerSession} from './ciru.js';
const ORIGIN='https://thenabijo.pages.dev';
const json=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow'}});

// Preview quotations are owned by the authenticated store customer and locked for the order window.
const un64=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(s.length/4)*4,'=')),c=>c.charCodeAt(0));
async function customerSession(request,env){
 try{
  if(!env.SESSION_SECRET||env.SESSION_SECRET.length<32)return null;
  const token=request.headers.get('Cookie')?.split(';').map(s=>s.trim()).find(s=>s.startsWith('session='))?.slice(8);
  const [p,h,...rest]=token.split('.');
  const enc=new TextEncoder(),key=await crypto.subtle.importKey('raw',enc.encode(env.SESSION_SECRET),{name:'HMAC',hash:'SHA-256'},false,['verify']);
  if(rest.length||!await crypto.subtle.verify('HMAC',key,un64(h),enc.encode(p)))return null;
  const u=JSON.parse(new TextDecoder().decode(un64(p)));
  return typeof u.sub==='string'&&u.sub&&typeof u.email==='string'&&u.exp>Date.now()?u:null;
 }catch{return null}
}
async function previewSchema(db){
 await db.prepare("CREATE TABLE IF NOT EXISTS binance_preview_quotes(order_id TEXT PRIMARY KEY, user_id TEXT NOT NULL, note TEXT NOT NULL UNIQUE, amount_minor INTEGER NOT NULL CHECK(amount_minor>0), rate REAL NOT NULL CHECK(rate>0), rate_date TEXT NOT NULL, created INTEGER NOT NULL, expires INTEGER NOT NULL)").run();
}
async function currentRate(){
 const response=await fetch('https://api.frankfurter.dev/v2/rate/usd/pen',{signal:AbortSignal.timeout(6000),headers:{Accept:'application/json'},cf:{cacheTtl:300,cacheEverything:true}});
 if(!response.ok)throw Error('FX unavailable');
 const x=await response.json(),observed=Date.parse(x.date+'T00:00:00Z');
 if(x.base!=='USD'||x.quote!=='PEN'||!Number.isFinite(x.rate)||x.rate<1||x.rate>10||!/^\d{4}-\d{2}-\d{2}$/.test(x.date)||!Number.isFinite(observed)||observed>Date.now()+86400000||Date.now()-observed>7*86400000)throw Error('Invalid or stale FX');
 return {rate:x.rate,date:x.date};
}
async function preview(request,env){
 if(!env.DB)return json({error:'Cotización no disponible.'},503);
 const u=await customerSession(request,env);
 if(!u)return json({error:'Inicia sesión para continuar.'},401);
 const id=new URL(request.url).searchParams.get('orderId');
 if(!/^[a-f0-9-]{36}$/i.test(id||''))return json({error:'Pedido inválido.'},400);
 const now=Date.now();
 const order=await env.DB.prepare("SELECT id,cents,expires FROM yape_orders WHERE id=? AND user_id=? AND status='awaiting' AND expires>? AND product_id>0 AND payment_id IS NULL").bind(id,u.sub,now).first();
 if(!order||!Number.isSafeInteger(order.cents)||order.cents<=0)return json({error:'Pedido vencido o no disponible.'},409);
 await previewSchema(env.DB);
 let q=await env.DB.prepare('SELECT * FROM binance_preview_quotes WHERE order_id=? AND user_id=?').bind(id,u.sub).first();
 if(!q){
  const fx=await currentRate();
  // The store catalogue is in PEN; use USD/PEN as a USDT reference, plus the existing 2% margin.
  const amount=Math.ceil(order.cents*1.02/fx.rate);
  const note='Nat_'+crypto.randomUUID().replace(/-/g,'').slice(0,16).toUpperCase();
  await env.DB.prepare('INSERT OR IGNORE INTO binance_preview_quotes(order_id,user_id,note,amount_minor,rate,rate_date,created,expires) VALUES(?,?,?,?,?,?,?,?)').bind(id,u.sub,note,amount,fx.rate,fx.date,now,order.expires).run();
  q=await env.DB.prepare('SELECT * FROM binance_preview_quotes WHERE order_id=? AND user_id=?').bind(id,u.sub).first();
 }
 if(!q||q.expires<=Date.now())return json({error:'Cotización vencida. No realices pagos.'},409);
 return json({mode:'preview',paymentsEnabled:false,note:q.note,amount:(q.amount_minor/100).toFixed(2),rate:q.rate,rateDate:q.rate_date,expires:q.expires,receiver:{id:'1035725945',name:'TheNabijo'}});
}

// Owner-only read test. Never return credentials, raw payments or personal details.
// Use manual redirects for compatibility with older Workers runtime dates. Never forward credentials.
async function diagnosticFetch(url,headers,timeout=12000){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeout);
 try{return await fetch(url,{method:'GET',headers,redirect:'manual',signal:controller.signal})}
 finally{clearTimeout(timer)}
}
function diagnosticError(e){
 const name=String(e?.name||'Error');
 return ['TypeError','AbortError','TimeoutError','NotSupportedError','DataError','OperationError','InvalidAccessError'].includes(name)?name:'Error';
}
async function readDiagnostic(env){
 const configured=Boolean(env.BINANCE_API_KEY&&env.BINANCE_API_SECRET);
 const base={mode:'read-diagnostic',version:2,configured,paymentsEnabled:false};
 if(!configured)return json({...base,connected:false,reason:'MISSING_SECRETS'},503);
 let stage='public-ping',pingStatus=null;
 try{
  const ping=await diagnosticFetch('https://api.binance.com/api/v3/ping',{Accept:'application/json'});
  pingStatus=ping.status;
  if(!ping.ok)return json({...base,connected:false,stage,pingStatus,reason:pingStatus===451?'REGION_RESTRICTED':'PUBLIC_ENDPOINT_REJECTED'},502);
  stage='sign-request';
  const params=new URLSearchParams({limit:'20',recvWindow:'10000',timestamp:String(Date.now())});
  const enc=new TextEncoder(),key=await crypto.subtle.importKey('raw',enc.encode(env.BINANCE_API_SECRET),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const sig=Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',key,enc.encode(params.toString()))),b=>b.toString(16).padStart(2,'0')).join('');
  stage='signed-request';
  const response=await diagnosticFetch('https://api.binance.com/sapi/v1/pay/transactions?'+params.toString()+'&signature='+sig,{'X-MBX-APIKEY':env.BINANCE_API_KEY,Accept:'application/json'});
  stage='decode-response';
  let result;try{result=await response.json()}catch{}
  const code=String(result?.code??'');
  if(!response.ok||code!=='000000'||result?.success!==true||!Array.isArray(result.data)){
   return json({...base,connected:false,stage,pingStatus,upstreamStatus:response.status,upstreamCode:/^-?\d{1,10}$/.test(code)?code:null,reason:'BINANCE_REJECTED_OR_UNAVAILABLE'},502);
  }
  const rows=result.data.filter(x=>x&&typeof x==='object');
  const incoming=rows.filter(x=>String(x.receiverInfo?.binanceId??'')==='1035725945');
  const present=(x,k)=>Object.prototype.hasOwnProperty.call(x,k)&&x[k]!=null;
  const count=k=>incoming.filter(x=>present(x,k)).length;
  return json({...base,connected:true,pingStatus,transactions:rows.length,matchingRecipient:incoming.length,fields:{transactionId:count('transactionId'),amount:count('amount'),currency:count('currency'),transactionTime:count('transactionTime'),note:count('note'),remark:count('remark'),memo:count('memo')},reason:incoming.length?'SCHEMA_CHECK_REQUIRED':'NO_MATCHING_INCOMING_SAMPLE'});
 }catch(e){return json({...base,connected:false,stage,pingStatus,errorType:diagnosticError(e),reason:'DIAGNOSTIC_REQUEST_FAILED'},502)}
}

// Diagnostic bridge only: accept signed aggregate counts, not payment claims.
const reportFields=['transactionId','orderId','amount','currency','transactionTime','note','remark','memo','receiverId','receiverName'];
async function bridgeSchema(db){
 await db.prepare("CREATE TABLE IF NOT EXISTS binance_bridge_report (id INTEGER PRIMARY KEY CHECK(id=1), reported_at INTEGER NOT NULL, report TEXT NOT NULL)").run();
}
async function bridgeReport(request,env,key,ts,sig){
 if(!env.DB)return json({error:'Base de datos no disponible'},503);
 const size=Number(request.headers.get('Content-Length')||0);
 if(size>4096)return json({error:'Informe demasiado grande'},413);
 const raw=await request.text();
 if(raw.length>4096)return json({error:'Informe demasiado grande'},413);
 const valid=await crypto.subtle.verify('HMAC',key,Uint8Array.from(sig.match(/../g),x=>parseInt(x,16)),new TextEncoder().encode('binance-report-v1\n'+ts+'\n'+raw));
 if(!valid)return json({error:'Autenticacion invalida'},403);
 let x;try{x=JSON.parse(raw)}catch{return json({error:'Informe invalido'},400)}
 const bounded=(n,max)=>Number.isInteger(n)&&n>=0&&n<=max;
 if(!x||!bounded(x.transactions,100)||!bounded(x.matchingRecipient,x.transactions)||!x.fields||reportFields.some(k=>!bounded(x.fields[k],x.matchingRecipient)))return json({error:'Informe invalido'},400);
 const report={transactions:x.transactions,matchingRecipient:x.matchingRecipient,fields:Object.fromEntries(reportFields.map(k=>[k,x.fields[k]]))};
 await bridgeSchema(env.DB);
 const saved=await env.DB.prepare("INSERT INTO binance_bridge_report(id,reported_at,report) VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET reported_at=excluded.reported_at,report=excluded.report WHERE excluded.reported_at>binance_bridge_report.reported_at").bind(Number(ts),JSON.stringify(report)).run();
 if(saved.meta.changes!==1)return json({error:'Informe repetido o anterior'},409);
 return json({ok:true,bridge:'authenticated',reportAccepted:true,paymentsEnabled:false});
}
async function bridgeStatus(env){
 if(!env.DB)return json({error:'Base de datos no disponible'},503);
 await bridgeSchema(env.DB);
 const row=await env.DB.prepare('SELECT reported_at,report FROM binance_bridge_report WHERE id=1').first();
 return json({mode:'bridge-report',configured:/^[a-f0-9]{64}$/i.test(env.BINANCE_BRIDGE_SECRET||''),reportReceived:!!row,reportedAt:row?.reported_at||null,report:row?JSON.parse(row.report):null,paymentsEnabled:false});
}

export async function onRequest({request,env}){
 if(new URL(request.url).origin!==ORIGIN)return json({error:'Origen no autorizado'},403);
 if(request.method==='GET'&&new URL(request.url).searchParams.get('view')==='quote'){
  try{return await preview(request,env)}catch{return json({error:'No se pudo obtener una cotización vigente. No realices pagos.'},503)}
 }
 if(request.method==='GET'){
  if(!await ownerSession(request,env))return json({error:'Acceso exclusivo del propietario'},403);
  if(new URL(request.url).searchParams.get('view')==='read-test')return readDiagnostic(env);
  if(new URL(request.url).searchParams.get('view')==='bridge-status')return bridgeStatus(env);
  return json({mode:'bridge-diagnostic',configured:/^[a-f0-9]{64}$/i.test(env.BINANCE_BRIDGE_SECRET||''),paymentsEnabled:false});
 }
 if(request.method!=='POST')return json({error:'Metodo no permitido'},405);
 const secret=env.BINANCE_BRIDGE_SECRET||'';
 if(!/^[a-f0-9]{64}$/i.test(secret))return json({error:'Puente no configurado'},503);
 const ts=request.headers.get('X-Bridge-Timestamp')||'',sig=request.headers.get('X-Bridge-Signature')||'';
 if(!/^\d{13}$/.test(ts)||Math.abs(Date.now()-Number(ts))>60000||!/^[a-f0-9]{64}$/.test(sig))return json({error:'Autenticacion invalida'},403);
 try{
  const enc=new TextEncoder();
  const key=await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['verify']);
  if(new URL(request.url).searchParams.get('view')==='bridge-report')return await bridgeReport(request,env,key,ts,sig);
  const valid=await crypto.subtle.verify('HMAC',key,Uint8Array.from(sig.match(/../g),x=>parseInt(x,16)),enc.encode('binance-health-v1\n'+ts));
  if(!valid)return json({error:'Autenticacion invalida'},403);
  return json({ok:true,bridge:'authenticated',paymentsEnabled:false});
 }catch{return json({error:'Diagnostico no disponible'},503)}
}
