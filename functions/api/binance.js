import {currentRate,binanceMinor} from '../_lib/binance-rate.js';
import {binanceSchemaStatements,binanceSelected,markBinanceDeclared} from '../_lib/binance-state.js';
import {isRdId,rdOrderSnapshot,rdSnapshotMatches} from '../_lib/ff-rd.js';
import {ownerSession,dispatchPaidOrder,emergencyPaused,supplierSalesOpen,manualSalesPaused} from './ciru.js';
import {maintenanceEnabled} from '../_lib/maintenance.js';
const ALLOWED_ORIGINS=new Set(['https://thenabijo.pages.dev','https://thenabijostore.com']);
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

// Public method status exposes no receiver, credentials, order information or bridge timestamps.
// The real quote still repeats all checks, including the live supplier check.
async function publicAvailability(env){
 if(!env.DB||env.BINANCE_PUBLIC_ENABLED!=='true')return json({available:false});
 try{
  const [bridge,short,paused,emergency,maintenance]=await Promise.all([
   env.DB.prepare('SELECT reported_at FROM binance_bridge_state WHERE id=1').first(),
   env.DB.prepare('SELECT reported_at FROM binance_short_note_bridge WHERE id=1').first(),
   env.DB.prepare('SELECT paused FROM store_sales_pause WHERE id=1').first(),
   env.DB.prepare('SELECT paused FROM ciru_emergency_pause WHERE id=1').first(),
   env.DB.prepare('SELECT enabled FROM store_maintenance WHERE id=1').first()
  ]);
  const now=Date.now();
  return json({available:!!(bridge&&short&&now-bridge.reported_at<90000&&now-short.reported_at<90000&&paused?.paused!==1&&emergency?.paused!==1&&maintenance?.enabled!==1)});
 }catch{return json({available:false});}
}
async function preview(request,env){
 if(!env.DB)return json({error:'Cotización no disponible.'},503);
 const u=await customerSession(request,env);
 if(!u)return json({error:'Inicia sesión para continuar.'},401);
 const id=new URL(request.url).searchParams.get('orderId');
 if(!/^[a-f0-9-]{36}$/i.test(id||''))return json({error:'Pedido inválido.'},400);
 const now=Date.now();
 const order=await env.DB.prepare("SELECT id,cents,expires,product_id,player_id FROM yape_orders WHERE id=? AND user_id=? AND status='awaiting' AND expires>? AND product_id>0 AND payment_id IS NULL AND bank_ref IS NULL AND submitted IS NULL AND code IS NULL AND NOT EXISTS(SELECT 1 FROM yape_closed_windows w WHERE w.order_id=yape_orders.id AND w.closed_at<yape_orders.created)").bind(id,u.sub,now).first();
 if(!order||!Number.isSafeInteger(order.cents)||order.cents<=0)return json({error:'Pedido vencido o no disponible.'},409);
 await paymentSchema(env.DB);
 const ownerPilot=env.BINANCE_OWNER_PILOT==='true'&&await ownerSession(request,env);
 const bridge=await env.DB.prepare('SELECT reported_at FROM binance_bridge_state WHERE id=1').first();
 const fresh=!!bridge&&Date.now()-bridge.reported_at<90000;
 const shortBridge=await env.DB.prepare('SELECT reported_at FROM binance_short_note_bridge WHERE id=1').first();
 const shortFresh=!!shortBridge&&Date.now()-shortBridge.reported_at<90000;
 const publicEnabled=env.BINANCE_PUBLIC_ENABLED==='true';
 const manual=isRdId(order.product_id);
 const supplyReady=manual?(!await manualSalesPaused(env.DB)&&rdSnapshotMatches(order,await rdOrderSnapshot(env.DB,id))):await supplierSalesOpen(env);
 const ready=!!((publicEnabled||ownerPilot)&&fresh&&shortFresh&&supplyReady&&!await maintenanceEnabled(env.DB)&&!await emergencyPaused(env.DB));
 const eligible=ownerPilot&&ready&&order.cents<=500;
 const publicEligible=publicEnabled&&ready;
 if(!publicEligible&&!eligible)return json({error:'Binance no disponible temporalmente. No realices pagos.'},503);
 let q=await env.DB.prepare('SELECT * FROM binance_preview_quotes WHERE order_id=? AND user_id=?').bind(id,u.sub).first();
 if(!q){
  const fx=await currentRate();
  // The store catalogue is in PEN; use USD/PEN as a USDT reference, plus the existing 2% margin.
  const amount=binanceMinor(order.cents,fx.rate);
  // Four digits, reserved permanently by the unique database constraint. Retry collisions; fail closed.
  for(let attempt=0;attempt<40&&!q;attempt++){
   const note='NAT-'+String(crypto.getRandomValues(new Uint32Array(1))[0]%10000).padStart(4,'0');
   const inserted=await env.DB.prepare('INSERT OR IGNORE INTO binance_preview_quotes(order_id,user_id,note,amount_minor,rate,rate_date,created,expires) VALUES(?,?,?,?,?,?,?,?)').bind(id,u.sub,note,amount,fx.rate,fx.date,now,order.expires).run();
   if(!publicEligible&&eligible&&shortFresh&&inserted.meta.changes===1)await env.DB.prepare('INSERT OR IGNORE INTO binance_owner_pilot(id,order_id,created) VALUES(1,?,?)').bind(id,now).run();
   q=await env.DB.prepare('SELECT * FROM binance_preview_quotes WHERE order_id=? AND user_id=?').bind(id,u.sub).first();
  }
 }
 if(!q||q.expires<=Date.now())return json({error:'Cotización vencida. No realices pagos.'},409);
 const pilot=await env.DB.prepare('SELECT order_id FROM binance_owner_pilot WHERE id=1').first();
 const privateLive=!!(eligible&&pilot?.order_id===id&&(!q.note.startsWith('NAT-')||shortFresh));
 const publicLive=!!(publicEligible&&q.note.startsWith('NAT-'));
 if(publicLive){
  await env.DB.prepare("INSERT OR IGNORE INTO binance_public_orders(order_id,created) SELECT q.order_id,? FROM binance_preview_quotes q JOIN yape_orders o ON o.id=q.order_id AND o.user_id=q.user_id WHERE q.order_id=? AND q.user_id=? AND o.status='awaiting' AND o.payment_id IS NULL AND o.bank_ref IS NULL AND o.submitted IS NULL AND o.code IS NULL AND q.expires>? AND NOT EXISTS(SELECT 1 FROM binance_payment_evidence e WHERE e.order_id=q.order_id)").bind(Date.now(),id,u.sub,Date.now()).run();
 }
 const authorized=await env.DB.prepare('SELECT order_id FROM binance_public_orders WHERE order_id=?').bind(id).first();
 const live=privateLive||!!(publicLive&&authorized);
 if(!live)return json({error:'Binance no disponible temporalmente. No realices pagos.'},503);
 const declared=await env.DB.prepare('SELECT order_id FROM binance_declared_orders WHERE order_id=? UNION SELECT order_id FROM binance_payment_evidence WHERE order_id=? UNION SELECT order_id FROM binance_payment_observations WHERE order_id=? LIMIT 1').bind(id,id,id).first();
 return json({mode:publicLive&&authorized?'public':'owner-pilot',paymentsEnabled:live,paymentDeclared:!!declared,note:q.note,amount:(q.amount_minor/100).toFixed(2),rate:q.rate,rateDate:q.rate_date,expires:q.expires,receiver:{id:'1035725945',name:'TheNabijo'}});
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


// Signed snapshots contain only transfers bearing a store-generated note.
// Public quotes require explicit server opt-in and persistent per-order authorization.
const recipientId='1035725945';
const validRef=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
function exactMinor(x){
 if(typeof x!=='string'||!/^\d{1,10}(?:\.\d{1,18})?$/.test(x))return null;
 const [whole,fraction='']=x.split('.');
 if(/[1-9]/.test(fraction.slice(2)))return null;
 const n=Number(whole)*100+Number((fraction+'00').slice(0,2));
 return Number.isSafeInteger(n)&&n>0?n:null;
}
async function paymentSchema(db){await db.batch(binanceSchemaStatements(db));}
async function paymentSnapshot(request,env,key,ts,sig){
 if(!env.DB)return json({error:'Base de datos no disponible'},503);
 const raw=await request.text();
 if(raw.length>65536)return json({error:'Informe demasiado grande'},413);
 const valid=await crypto.subtle.verify('HMAC',key,Uint8Array.from(sig.match(/../g),x=>parseInt(x,16)),new TextEncoder().encode('binance-payments-v1\n'+ts+'\n'+raw));
 if(!valid)return json({error:'Autenticacion invalida'},403);
 let x;try{x=JSON.parse(raw)}catch{return json({error:'Informe invalido'},400)}
 if(!Array.isArray(x.payments)||x.payments.length>100)return json({error:'Informe invalido'},400);
 await paymentSchema(env.DB);
 const now=Date.now(),seen=new Set(),statements=[],observations=[];
 for(const p of x.payments){
  if(!p||!validRef(p.transactionId)||!validRef(p.orderId)||p.receiverId!==recipientId||p.currency!=='USDT'||!/^(?:Nat_[A-F0-9]{16}|NAT-[0-9]{4})$/.test(p.note||'')||!Number.isSafeInteger(p.transactionTime)||p.transactionTime>now||p.transactionTime<now-86400000)continue;
  if(typeof p.amount!=='string'||!/^\d{1,10}(?:\.\d{1,18})?$/.test(p.amount)||seen.has(p.transactionId))continue;
  seen.add(p.transactionId);
  // Retain signed receipts even when an order was cancelled or the received amount differs.
  observations.push(env.DB.prepare("INSERT OR IGNORE INTO binance_payment_observations(transaction_id,order_id,provider_order_id,amount,received,observed) SELECT ?,q.order_id,?,?,?,? FROM binance_preview_quotes q JOIN yape_orders o ON o.id=q.order_id AND o.user_id=q.user_id WHERE q.note=? AND ?>=q.created AND "+binanceSelected('o')).bind(p.transactionId,p.orderId,p.amount,p.transactionTime,now,p.note,p.transactionTime));
  const minor=exactMinor(p.amount);
  if(minor===null)continue;
  statements.push(env.DB.prepare("INSERT OR IGNORE INTO binance_payment_evidence(transaction_id,provider_order_id,order_id,note,amount_minor,received,observed) SELECT ?,?,q.order_id,q.note,?,?,? FROM binance_preview_quotes q JOIN yape_orders o ON o.id=q.order_id AND o.user_id=q.user_id WHERE q.note=? AND q.amount_minor=? AND ? BETWEEN q.created AND q.expires AND o.product_id>0 AND o.status='awaiting' AND o.payment_id IS NULL").bind(p.transactionId,p.orderId,minor,p.transactionTime,now,p.note,minor,p.transactionTime));
 }
 const old=await env.DB.prepare("SELECT reported_at FROM binance_bridge_state WHERE id=1").first();
 if(old&&old.reported_at>=Number(ts))return json({error:'Informe repetido o anterior'},409);
 const all=[...observations,...statements],saved=all.length?await env.DB.batch(all):[];
 const matched=saved.slice(observations.length).reduce((n,z)=>n+(z.meta?.changes||0),0);
 await env.DB.prepare("INSERT INTO binance_bridge_state(id,reported_at,matched) VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET reported_at=excluded.reported_at,matched=excluded.matched WHERE excluded.reported_at>binance_bridge_state.reported_at").bind(Number(ts),matched).run();
 if(x.noteFormat==='NAT-v2')await env.DB.prepare('INSERT INTO binance_short_note_bridge(id,reported_at) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET reported_at=excluded.reported_at WHERE excluded.reported_at>binance_short_note_bridge.reported_at').bind(Number(ts)).run();
 return json({ok:true,bridge:'authenticated',matched,paymentsEnabled:false});
}
async function checkPreview(request,env){
 const u=await customerSession(request,env);
 if(!u)return json({error:'Inicia sesión'},401);
 if(!env.DB)return json({error:'Base de datos no disponible'},503);
 let x;try{x=await request.json()}catch{return json({error:'Solicitud invalida'},400)}
 if(!/^[a-f0-9-]{36}$/i.test(x?.orderId||'')||!validRef(x?.providerOrderId))return json({error:'ID de orden inválido'},400);
 await paymentSchema(env.DB);
 const q=await env.DB.prepare("SELECT q.order_id,q.expires,q.note,o.status,o.payment_id,o.cents,o.product_id FROM binance_preview_quotes q JOIN yape_orders o ON o.id=q.order_id AND o.user_id=q.user_id WHERE q.order_id=? AND q.user_id=?").bind(x.orderId,u.sub).first();
 if(!q)return json({error:'Pedido no autorizado para Binance. No realices pagos.'},403);
 const pilot=await env.DB.prepare('SELECT order_id FROM binance_owner_pilot WHERE id=1').first();
 const authorized=await env.DB.prepare('SELECT order_id FROM binance_public_orders WHERE order_id=?').bind(x.orderId).first();
 const ownerPilot=!!(pilot?.order_id===x.orderId&&q?.cents<=500&&await ownerSession(request,env));
 const live=!!authorized||(env.BINANCE_OWNER_PILOT==='true'&&ownerPilot);
 if(q&&(authorized||ownerPilot)&&['paid','delivered'].includes(q.status)&&q.payment_id?.startsWith('binance:')){
  const prior=await env.DB.prepare('SELECT transaction_id FROM binance_payment_evidence WHERE order_id=? AND provider_order_id=?').bind(x.orderId,x.providerOrderId).first();
  if(prior&&q.payment_id==='binance:'+prior.transaction_id)return json({ok:true,matched:true,status:q.status,message:'Pago ya confirmado; consulta Mis pedidos.'});
 }
 if(!live)return json({error:'Pedido no autorizado para Binance. No realices pagos.'},403);
 if(!q||q.expires<Date.now()||q.status!=='awaiting'||q.payment_id)return json({error:'Pedido vencido o no disponible'},409);
 if(!await markBinanceDeclared(env.DB,x.orderId,u.sub,Date.now()))return json({error:'Pedido no disponible. Si ya pagaste, consulta soporte.'},409);
 const state=await env.DB.prepare("SELECT reported_at FROM binance_bridge_state WHERE id=1").first();
 if(!state||Date.now()-state.reported_at>90000)return json({ok:true,matched:false,reason:'BRIDGE_OFFLINE',message:'Puente sin conexión reciente. No realices pagos.',paymentsEnabled:false});
 if(q.note.startsWith('NAT-')){const short=await env.DB.prepare('SELECT reported_at FROM binance_short_note_bridge WHERE id=1').first();if(!short||Date.now()-short.reported_at>90000)return json({ok:true,matched:false,reason:'BRIDGE_UPDATE_REQUIRED',message:'Actualiza el puente de notas cortas. No repitas el pago.',paymentsEnabled:false});}
 const payment=await env.DB.prepare("SELECT transaction_id,provider_order_id FROM binance_payment_evidence WHERE order_id=? AND provider_order_id=?").bind(x.orderId,x.providerOrderId).first();
 if(!payment)return json({ok:true,matched:false,reason:'NO_MATCH',message:live?'Aún no aparece una coincidencia exacta. Reintenta la verificación; no vuelvas a pagar.':'No existe coincidencia exacta en el historial. No realices pagos.',paymentsEnabled:false});
 await env.DB.prepare("INSERT OR IGNORE INTO binance_preview_checks(order_id,transaction_id,provider_order_id,checked_at) VALUES(?,?,?,?)").bind(x.orderId,payment.transaction_id,payment.provider_order_id,Date.now()).run();
 const checked=await env.DB.prepare("SELECT order_id FROM binance_preview_checks WHERE order_id=? AND transaction_id=? AND provider_order_id=?").bind(x.orderId,payment.transaction_id,payment.provider_order_id).first();
 if(live&&checked){
  if(!isRdId(q.product_id)&&(await maintenanceEnabled(env.DB)||await emergencyPaused(env.DB)||!await supplierSalesOpen(env)))return json({ok:true,matched:true,message:'Pago localizado, pero los envíos están suspendidos. No vuelvas a pagar.',paymentsEnabled:true});
  // A single atomic payment claim, guarded by existing unique payment_id and bank_ref.
  const claim=await env.DB.prepare("UPDATE OR IGNORE yape_orders SET status='paid',payment_id=?,bank_ref=? WHERE id=? AND user_id=? AND status='awaiting' AND payment_id IS NULL AND bank_ref IS NULL AND submitted IS NULL AND code IS NULL AND product_id>0 AND expires>=? AND EXISTS(SELECT 1 FROM binance_payment_evidence e JOIN binance_preview_quotes q ON q.order_id=e.order_id WHERE e.order_id=yape_orders.id AND q.user_id=yape_orders.user_id AND e.transaction_id=? AND e.provider_order_id=? AND e.note=q.note AND e.amount_minor=q.amount_minor AND e.received BETWEEN q.created AND q.expires AND (EXISTS(SELECT 1 FROM binance_public_orders a WHERE a.order_id=q.order_id AND e.received>=a.created) OR (yape_orders.cents<=500 AND EXISTS(SELECT 1 FROM binance_owner_pilot p WHERE p.id=1 AND p.order_id=q.order_id AND e.received>=p.created))))").bind('binance:'+payment.transaction_id,'binance:'+payment.provider_order_id,x.orderId,u.sub,Date.now(),payment.transaction_id,payment.provider_order_id).run();
  if(claim.meta.changes!==1){const current=await env.DB.prepare('SELECT status,payment_id,bank_ref FROM yape_orders WHERE id=? AND user_id=?').bind(x.orderId,u.sub).first();if(current&&['paid','delivered'].includes(current.status)&&current.payment_id==='binance:'+payment.transaction_id&&current.bank_ref==='binance:'+payment.provider_order_id)return json({ok:true,matched:true,status:current.status,message:current.status==='delivered'?'Recarga enviada correctamente.':'Pago confirmado; entrega en proceso.'});return json({error:'El pedido cambió o el pago ya fue utilizado. Consulta Mis pedidos; no vuelvas a pagar.'},409);}
  if(isRdId(q.product_id))return json({ok:true,matched:true,status:'paid',dispatch:'manual_pending',message:'Pago confirmado. Tu promoción está pendiente de entrega manual.'});
  try{const d=await dispatchPaidOrder(env,x.orderId);return json({ok:true,matched:true,status:'paid',message:d.ok?'Pago confirmado; envío solicitado.':'Pago confirmado; entrega pendiente de revisión. No vuelvas a pagar.'})}
  catch{return json({ok:true,matched:true,status:'paid',message:'Pago confirmado; entrega pendiente de revisión. No vuelvas a pagar.'})}
 }
 return json({ok:true,matched:!!checked,reason:checked?'MATCHED_PREVIEW':'DUPLICATE',message:checked?'Coincidencia validada en prueba; no se ha aprobado ni enviado el pedido.':'Operación ya vinculada.',paymentsEnabled:false});
}
async function declarePayment(request,env){
 const u=await customerSession(request,env);
 if(!u)return json({error:'Inicia sesión'},401);
 if(!env.DB)return json({error:'Base de datos no disponible'},503);
 let data;try{data=await request.json()}catch{return json({error:'Solicitud inválida'},400)}
 if(!/^[a-f0-9-]{36}$/i.test(data?.orderId||''))return json({error:'Pedido inválido'},400);
 await paymentSchema(env.DB);
 if(!await markBinanceDeclared(env.DB,data.orderId,u.sub,Date.now()))return json({error:'Pedido no disponible. Si ya pagaste, consulta a soporte.'},409);
 return json({ok:true,paymentDeclared:true});
}
async function pilotStatus(env){
 if(!env.DB)return json({error:'Base de datos no disponible'},503);
 await paymentSchema(env.DB);
 const state=await env.DB.prepare("SELECT reported_at,matched FROM binance_bridge_state WHERE id=1").first();
 const pilot=await env.DB.prepare('SELECT order_id FROM binance_owner_pilot WHERE id=1').first();
 const short=await env.DB.prepare('SELECT reported_at FROM binance_short_note_bridge WHERE id=1').first();
 return json({mode:'payment-pilot',shortNoteBridgeOnline:!!short&&Date.now()-short.reported_at<90000,bridgeOnline:!!state&&Date.now()-state.reported_at<90000,lastSeen:state?.reported_at||null,matched:state?.matched||0,paymentsEnabled:false,publicEnabled:env.BINANCE_PUBLIC_ENABLED==='true',ownerPilotEnabled:env.BINANCE_OWNER_PILOT==='true',pilotReserved:!!pilot,maxPilotPen:5});
}

export async function onRequest({request,env}){
 if(!ALLOWED_ORIGINS.has(new URL(request.url).origin))return json({error:'Origen no autorizado'},403);
 if(request.method==='GET'&&new URL(request.url).searchParams.get('view')==='availability')return publicAvailability(env);
 if(request.method==='GET'&&new URL(request.url).searchParams.get('view')==='quote'){
  try{return await preview(request,env)}catch{return json({error:'No se pudo obtener una cotización vigente. No realices pagos.'},503)}
 }
 if(request.method==='GET'){
  if(!await ownerSession(request,env))return json({error:'Acceso exclusivo del propietario'},403);
  if(new URL(request.url).searchParams.get('view')==='read-test')return readDiagnostic(env);
  if(new URL(request.url).searchParams.get('view')==='bridge-status')return bridgeStatus(env);
  if(new URL(request.url).searchParams.get('view')==='pilot-status')return pilotStatus(env);
  return json({mode:'bridge-diagnostic',configured:/^[a-f0-9]{64}$/i.test(env.BINANCE_BRIDGE_SECRET||''),paymentsEnabled:false});
 }
 if(request.method!=='POST')return json({error:'Metodo no permitido'},405);
 if(['declare','check-preview'].includes(new URL(request.url).searchParams.get('view'))&&request.headers.get('Origin')!==new URL(request.url).origin)return json({error:'Origen no autorizado'},403);
 if(new URL(request.url).searchParams.get('view')==='declare'){try{return await declarePayment(request,env)}catch{return json({error:'No se pudo guardar la declaración. No repitas el pago.'},503)}}
 if(new URL(request.url).searchParams.get('view')==='check-preview'){try{return await checkPreview(request,env)}catch{return json({error:'No se pudo comprobar la operación. Si ya pagaste, no repitas el pago y consulta soporte.'},503)}}
 const secret=env.BINANCE_BRIDGE_SECRET||'';
 if(!/^[a-f0-9]{64}$/i.test(secret))return json({error:'Puente no configurado'},503);
 const ts=request.headers.get('X-Bridge-Timestamp')||'',sig=request.headers.get('X-Bridge-Signature')||'';
 if(!/^\d{13}$/.test(ts)||Math.abs(Date.now()-Number(ts))>60000||!/^[a-f0-9]{64}$/.test(sig))return json({error:'Autenticacion invalida'},403);
 try{
  const enc=new TextEncoder();
  const key=await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['verify']);
  if(new URL(request.url).searchParams.get('view')==='bridge-report')return await bridgeReport(request,env,key,ts,sig);
  if(new URL(request.url).searchParams.get('view')==='payment-snapshot')return await paymentSnapshot(request,env,key,ts,sig);
  const valid=await crypto.subtle.verify('HMAC',key,Uint8Array.from(sig.match(/../g),x=>parseInt(x,16)),enc.encode('binance-health-v1\n'+ts));
  if(!valid)return json({error:'Autenticacion invalida'},403);
  return json({ok:true,bridge:'authenticated',paymentsEnabled:false});
 }catch{return json({error:'Diagnostico no disponible'},503)}
}
