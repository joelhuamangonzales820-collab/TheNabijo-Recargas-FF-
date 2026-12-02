import {dispatchPaidOrder} from '../api/ciru.js';

export async function autoSchema(db){
 await db.batch([
  db.prepare("CREATE TABLE IF NOT EXISTS yape_auto_notice (payment_id TEXT PRIMARY KEY, payer_hash TEXT NOT NULL)"),
  db.prepare("CREATE TABLE IF NOT EXISTS yape_auto_claim (order_id TEXT PRIMARY KEY, payer_hash TEXT NOT NULL)"),
  db.prepare("CREATE TABLE IF NOT EXISTS yape_auto_audit (order_id TEXT PRIMARY KEY, payment_id TEXT NOT NULL UNIQUE, approved_at INTEGER NOT NULL)")
 ]);
}
export function autoEnabled(env){return env.YAPE_CHECKOUT_ENABLED==='true'&&env.YAPE_AUTO_ENABLED!=='false'&&typeof env.YAPE_WEBHOOK_SECRET==='string'&&env.YAPE_WEBHOOK_SECRET.length>=32}
export async function payerHash(env,name){
 if(typeof name!=='string'||!autoEnabled(env))return null;
 const n=name.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().trim().replace(/\s+/g,' ');
 if(n.length<5||n.length>120||! /^[A-ZÑ]+(?:[ '-][A-ZÑ]+)+$/.test(n))return null;
 const enc=new TextEncoder(),key=await crypto.subtle.importKey('raw',enc.encode(env.YAPE_WEBHOOK_SECRET),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 return Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',key,enc.encode('yape-payer:'+n))),x=>x.toString(16).padStart(2,'0')).join('');
}
// Automatic approvals are deliberately limited to isolated, exact matches.
// A three-digit code alone is never sufficient. Old notifications and claims
// without payer identity remain available for manual reconciliation.
export async function tryAutoApprove(env,orderId,paymentId=null){
 if(!autoEnabled(env))return false;
 const db=env.DB;
 const exists=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='yape_orders'").first();
 if(!exists)return false;
 if(!orderId&&paymentId){
  const matches=await db.prepare("SELECT o.id FROM yape_orders o JOIN yape_auto_claim c ON c.order_id=o.id JOIN yape_inbox p ON p.id=? JOIN yape_auto_notice n ON n.payment_id=p.id AND n.payer_hash=c.payer_hash WHERE o.status='review' AND o.cents=p.cents AND o.code=p.code AND p.received BETWEEN o.created AND o.expires LIMIT 2").bind(paymentId).all();
  if(matches.results.length!==1)return false;orderId=matches.results[0].id;
 }
 if(!orderId)return false;
 const match="p.cents=yape_orders.cents AND p.code=yape_orders.code AND p.received BETWEEN yape_orders.created AND yape_orders.expires AND p.status='review' AND EXISTS(SELECT 1 FROM yape_auto_notice n JOIN yape_auto_claim c ON c.payer_hash=n.payer_hash WHERE n.payment_id=p.id AND c.order_id=yape_orders.id) AND NOT EXISTS(SELECT 1 FROM yape_orders used WHERE used.payment_id=p.id)";
 const sql="UPDATE OR IGNORE yape_orders SET status='paid',payment_id=(SELECT p.id FROM yape_inbox p WHERE "+match+") WHERE id=? AND status='review' AND payment_id IS NULL AND bank_ref IS NULL AND submitted BETWEEN created AND expires AND NOT EXISTS(SELECT 1 FROM bank_payment_claims b WHERE b.order_id=yape_orders.id) AND (SELECT COUNT(*) FROM yape_inbox p WHERE "+match+")=1 AND (SELECT COUNT(*) FROM yape_inbox p WHERE p.cents=yape_orders.cents AND p.received BETWEEN yape_orders.created AND yape_orders.expires)=1 AND NOT EXISTS(SELECT 1 FROM yape_orders other WHERE other.id<>yape_orders.id AND other.cents=yape_orders.cents AND other.created<=yape_orders.expires AND other.expires>=yape_orders.created)";
 const out=await db.batch([
  db.prepare(sql).bind(orderId),
  db.prepare("INSERT INTO yape_auto_audit(order_id,payment_id,approved_at) SELECT id,payment_id,? FROM yape_orders WHERE id=? AND status='paid' AND changes()=1").bind(Date.now(),orderId)
 ]);
 if(out[0].meta.changes!==1)return false;
 const order=await db.prepare("SELECT product_id FROM yape_orders WHERE id=?").bind(orderId).first();
 if(order?.product_id>0){try{await dispatchPaidOrder(env,orderId)}catch{}}
 return true;
}
