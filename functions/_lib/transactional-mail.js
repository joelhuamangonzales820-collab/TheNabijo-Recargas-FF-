// Receipts are isolated from payments: read committed ledger entries and reserve
// idempotent mail delivery. No update/trigger on orders or wallet data.
const emailOk=email=>typeof email==='string'&&email.length<=254&&/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(email);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const DAY=86400000,HOUR=3600000,MAX_RECEIPT_BUDGET=65;
const initialized=new WeakSet();
export async function prepareTransactionalMail(env){
 if(!env.DB||!env.RESEND_API_KEY)return false;
 const db=env.DB;if(initialized.has(db))return true;
 await db.batch([
  db.prepare('CREATE TABLE IF NOT EXISTS transaction_mail_settings(id INTEGER PRIMARY KEY CHECK(id=1),activated_at INTEGER NOT NULL,last_sweep INTEGER NOT NULL DEFAULT 0)'),
  db.prepare('INSERT OR IGNORE INTO transaction_mail_settings(id,activated_at) VALUES(1,?)').bind(Date.now()),
  db.prepare("CREATE TABLE IF NOT EXISTS transaction_mail_outbox(event_key TEXT PRIMARY KEY, state TEXT NOT NULL, first_attempt INTEGER NOT NULL, next_attempt INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, sent_at INTEGER, provider_id TEXT)"),
  db.prepare('CREATE TABLE IF NOT EXISTS auth_rate_limits(bucket TEXT PRIMARY KEY,expires_at INTEGER NOT NULL,count INTEGER NOT NULL)')
 ]);
 initialized.add(db);return true;
}
async function candidates(db,now){
 const settings=await db.prepare('SELECT activated_at FROM transaction_mail_settings WHERE id=1').first();
 if(!settings)return [];
 const tables=new Set((await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('yape_orders','wallet_adjustments','customer_emails','closed_customer_accounts')").all()).results.map(x=>x.name));
 if(!tables.has('customer_emails'))return [];
 const since=Math.max(settings.activated_at,now-7*DAY);
 const closed=tables.has('closed_customer_accounts')?" AND NOT EXISTS(SELECT 1 FROM closed_customer_accounts c WHERE c.user_id=e.user_id)":"";
 const eligible=" AND (m.event_key IS NULL OR (m.state IN ('retry','sending') AND m.next_attempt<=? AND m.first_attempt>? AND m.attempts<5))";
 const rows=[];
 if(tables.has('yape_orders')){
  const query="SELECT 'order:'||o.id AS event_key,o.id,o.user_id,o.product_id,o.product_name,o.cents,o.created,o.payment_id,e.email,CASE WHEN o.product_id=0 THEN 'topup' ELSE 'purchase' END AS type FROM yape_orders o JOIN customer_emails e ON e.user_id=o.user_id LEFT JOIN transaction_mail_outbox m ON m.event_key='order:'||o.id WHERE o.created>=? AND o.cents>0 AND o.payment_id IS NOT NULL AND o.payment_id<>'' AND ((o.product_id=0 AND o.status='paid') OR (o.product_id>0 AND o.status IN ('paid','delivered')))"+closed+eligible+" ORDER BY o.created,o.id LIMIT 6";
  rows.push(...(await db.prepare(query).bind(since,now,now-23*HOUR).all()).results);
 }
 if(tables.has('wallet_adjustments')){
  const query="SELECT 'abono:'||w.id AS event_key,w.id,w.user_id,w.delta_cent AS cents,w.created,e.email,'credit' AS type,'Abono de saldo' AS product_name FROM wallet_adjustments w JOIN customer_emails e ON e.user_id=w.user_id LEFT JOIN transaction_mail_outbox m ON m.event_key='abono:'||w.id WHERE w.created>=? AND w.delta_cent>0 AND w.admin_id NOT LIKE 'system:%'"+closed+eligible+" ORDER BY w.created,w.id LIMIT 6";
  rows.push(...(await db.prepare(query).bind(since,now,now-23*HOUR).all()).results);
 }
 return rows.sort((a,b)=>a.created-b.created).slice(0,4);
}
function message(row){
 const purchase=row.type==='purchase',title=purchase?'Compra confirmada':row.type==='topup'?'Recarga de saldo confirmada':'Abono de saldo confirmado';
 const amount='S/ '+(Number(row.cents)/100).toFixed(2),product=purchase?String(row.product_name||'Recarga').slice(0,150):'Billetera TheNabijoStore';
 const url=purchase?'https://thenabijostore.com/mis-pedidos.html':'https://thenabijostore.com/billetera.html';
 const details=purchase?'Tu pago fue confirmado. Consulta el estado del envío en Mis pedidos.':'El saldo fue acreditado a tu billetera.';
 return {subject:title+' · TheNabijoStore',text:title+'\n'+details+'\n'+product+'\nImporte: '+amount+'\nReferencia: '+row.id+'\nConsulta: '+url+'\nSi no reconoces esta operación, contacta a soporte desde la tienda.',html:'<div style="background:#111722;padding:28px;color:#f8f5ed;font:16px Arial,sans-serif;max-width:550px;margin:auto;border-radius:16px"><h2 style="color:#f7d378">TheNabijoStore</h2><h3>'+title+'</h3><p>'+details+'</p><div style="background:#202a38;border:1px solid #b7974c;border-radius:14px;padding:18px"><p>'+esc(product)+'</p><strong style="font-size:27px;color:#f6d078">'+amount+'</strong><p style="font-size:12px">Referencia: '+esc(row.id)+'</p></div><p><a href="'+url+'" style="color:#201708;background:#f6cf64;text-decoration:none;padding:12px 18px;border-radius:9px;display:inline-block">Ver en mi cuenta</a></p><small>Si no reconoces esta operación, contacta a soporte desde la tienda. No compartas tu contraseña ni códigos.</small></div>'};
}
async function budget(db,now){
 const day=Math.floor(now/DAY);
 const result=await db.prepare("INSERT INTO auth_rate_limits(bucket,expires_at,count) VALUES(?,?,1) ON CONFLICT(bucket) DO UPDATE SET count=count+1 WHERE count<?").bind('mail:global:'+day,(day+1)*DAY,MAX_RECEIPT_BUDGET).run();
 return result.meta.changes===1;
}
export async function drainTransactionalMail(env){
 if(!env.DB||!env.RESEND_API_KEY)return;
 const db=env.DB,now=Date.now();
 const lease=await db.prepare('UPDATE transaction_mail_settings SET last_sweep=? WHERE id=1 AND last_sweep<=?').bind(now,now-15000).run();
 if(lease.meta.changes!==1)return;
 const rows=await candidates(db,now);
 for(const row of rows){
  if(!emailOk(row.email))continue;
  const now=Date.now();
  const claim=await db.prepare("INSERT INTO transaction_mail_outbox(event_key,state,first_attempt,next_attempt,attempts) VALUES(?,'sending',?,?,1) ON CONFLICT(event_key) DO UPDATE SET state='sending',next_attempt=excluded.next_attempt,attempts=attempts+1 WHERE state IN ('retry','sending') AND next_attempt<=? AND first_attempt>? AND attempts<5").bind(row.event_key,now,now+120000,now,now-23*HOUR).run();
  if(claim.meta.changes!==1)continue;
  if(!await budget(db,now)){
   // No provider attempt was made. Leave a new event eligible tomorrow.
   await db.prepare("DELETE FROM transaction_mail_outbox WHERE event_key=? AND state='sending' AND attempts=1 AND first_attempt=?").bind(row.event_key,now).run();
   await db.prepare("UPDATE transaction_mail_outbox SET state='retry',attempts=attempts-1,next_attempt=? WHERE event_key=? AND state='sending'").bind((Math.floor(now/DAY)+1)*DAY,row.event_key).run();
   break;
  }
  let response=null;
  try{
   // A stable ID is unique per committed entry; provider deduplication covers
   // ambiguous network responses during the retry window.
   const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(row.event_key))),b=>b.toString(16).padStart(2,'0')).join('');
   response=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+env.RESEND_API_KEY,'Content-Type':'application/json','Idempotency-Key':'tn-receipt-'+digest},body:JSON.stringify({from:'TheNabijoStore <seguridad@thenabijostore.com>',to:[row.email.trim()],...message(row),tags:[{name:'category',value:row.type}]})});
  }catch{}
  if(response?.ok){
   const data=await response.json().catch(()=>({}));await db.prepare("UPDATE transaction_mail_outbox SET state='sent',sent_at=?,provider_id=? WHERE event_key=? AND state='sending'").bind(Date.now(),String(data.id||'').slice(0,80),row.event_key).run();
  }else{
   const transient=!response||response.status===429||response.status>=500;
   await db.prepare("UPDATE transaction_mail_outbox SET state=?,next_attempt=? WHERE event_key=? AND state='sending'").bind(transient?'retry':'failed',Date.now()+600000,row.event_key).run();
  }
 }
}
