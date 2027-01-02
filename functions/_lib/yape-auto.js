import {isRdId} from './ff-rd.js';
import {dispatchPaidOrder,recoverySchema} from '../api/ciru.js';

export async function autoSchema(db){
 await recoverySchema(db);
 await db.batch([
  db.prepare("CREATE TABLE IF NOT EXISTS yape_auto_audit (order_id TEXT PRIMARY KEY, payment_id TEXT NOT NULL UNIQUE, approved_at INTEGER NOT NULL)")
 ]);
 // The webhook can run before the first checkout has initialized the orders table.
 const orders=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='yape_orders'").first();
 if(!orders)return;
 const clock="(CAST(strftime('%s','now') AS INTEGER)*1000+CAST(substr(strftime('%f','now'),4,3) AS INTEGER))";
 await db.batch([
  db.prepare("CREATE TABLE IF NOT EXISTS yape_security_migrations (name TEXT PRIMARY KEY)"),
  db.prepare("CREATE TABLE IF NOT EXISTS yape_closed_windows (order_id TEXT PRIMARY KEY, closed_at INTEGER NOT NULL)"),
  db.prepare("CREATE TRIGGER IF NOT EXISTS yape_close_paid_window AFTER UPDATE OF payment_id ON yape_orders WHEN OLD.payment_id IS NULL AND NEW.payment_id IS NOT NULL AND NEW.status IN ('paid','delivered') BEGIN INSERT OR IGNORE INTO yape_closed_windows(order_id,closed_at) VALUES(NEW.id,MAX(NEW.created,"+clock+")); END"),
  db.prepare("INSERT OR IGNORE INTO yape_closed_windows(order_id,closed_at) SELECT o.id,MAX(o.created,COALESCE(a.approved_at,m.approved_at,"+clock+")) FROM yape_orders o LEFT JOIN yape_auto_audit a ON a.order_id=o.id LEFT JOIN yape_approval_audit m ON m.order_id=o.id WHERE o.status IN ('paid','delivered') AND o.payment_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM yape_security_migrations WHERE name='close-paid-window-v1')"),
  db.prepare("INSERT OR IGNORE INTO yape_security_migrations(name) VALUES('close-paid-window-v1')"),
  db.prepare("CREATE INDEX IF NOT EXISTS yape_orders_user_code_submitted ON yape_orders(user_id,code,submitted)"),
  db.prepare("CREATE TRIGGER IF NOT EXISTS yape_payment_consume AFTER UPDATE OF payment_id ON yape_orders WHEN OLD.payment_id IS NULL AND NEW.payment_id IS NOT NULL BEGIN UPDATE yape_inbox SET status='used' WHERE id=NEW.payment_id AND status='review'; END"),
  db.prepare("CREATE TRIGGER IF NOT EXISTS yape_payment_immutable BEFORE UPDATE OF payment_id ON yape_orders WHEN OLD.payment_id IS NOT NULL AND NEW.payment_id IS NOT OLD.payment_id BEGIN SELECT RAISE(ABORT,'El pago ya fue asignado'); END"),
  db.prepare("UPDATE yape_inbox SET status='used' WHERE status='review' AND NOT EXISTS(SELECT 1 FROM yape_security_migrations WHERE name='consume-payments-v1') AND EXISTS(SELECT 1 FROM yape_orders o WHERE o.payment_id=yape_inbox.id)"),
  db.prepare("INSERT OR IGNORE INTO yape_security_migrations(name) VALUES('consume-payments-v1')")
 ]);
}
export function autoEnabled(env){return env.YAPE_CHECKOUT_ENABLED==='true'&&env.YAPE_AUTO_ENABLED!=='false'&&typeof env.YAPE_WEBHOOK_SECRET==='string'&&env.YAPE_WEBHOOK_SECRET.length>=32}
// A direct Yape notification is authenticated by the webhook. Exact amount,
// code, time and a single possible checkout are required; ambiguity goes to review.
const match="p.cents=yape_orders.cents AND p.code=yape_orders.code AND p.received BETWEEN yape_orders.created AND yape_orders.expires AND p.status='review' AND NOT EXISTS(SELECT 1 FROM yape_orders used WHERE used.payment_id=p.id)";
const overlap="other.id<>yape_orders.id AND other.cents=p.cents AND p.received BETWEEN other.created AND other.expires AND NOT EXISTS(SELECT 1 FROM yape_cancel_audit ca WHERE ca.order_id=other.id AND ca.cancelled_at<p.received) AND NOT EXISTS(SELECT 1 FROM yape_closed_windows cw WHERE cw.order_id=other.id AND cw.closed_at<p.received)";
export async function autoDiagnostics(env,orderId){
 const db=env.DB;
 const o=await db.prepare("SELECT id,status,cents,code,created,expires,submitted,payment_id,bank_ref FROM yape_orders WHERE id=?").bind(orderId).first();
 if(!o)return null;
 const stats=await db.prepare("SELECT COUNT(*) AS amount_count,COALESCE(SUM(CASE WHEN p.code=? AND p.status='review' AND NOT EXISTS(SELECT 1 FROM yape_orders used WHERE used.payment_id=p.id) THEN 1 ELSE 0 END),0) AS candidates,COALESCE(SUM(CASE WHEN EXISTS(SELECT 1 FROM yape_orders other WHERE other.id<>? AND other.cents=p.cents AND p.received BETWEEN other.created AND other.expires AND NOT EXISTS(SELECT 1 FROM yape_cancel_audit ca WHERE ca.order_id=other.id AND ca.cancelled_at<p.received) AND NOT EXISTS(SELECT 1 FROM yape_closed_windows cw WHERE cw.order_id=other.id AND cw.closed_at<p.received)) THEN 1 ELSE 0 END),0) AS ambiguous FROM yape_inbox p WHERE p.cents=? AND p.received BETWEEN ? AND ?").bind(o.code,o.id,o.cents,o.created,o.expires).first();
 const bank=await db.prepare("SELECT 1 AS found FROM bank_payment_claims WHERE order_id=?").bind(orderId).first();
 const enabled=autoEnabled(env),submittedInTime=o.submitted!=null&&o.submitted>=o.created&&o.submitted<=o.expires;
 const blockers=[];if(!enabled)blockers.push('Modo automático deshabilitado');if(o.status!=='review')blockers.push('Pedido no está en revisión');if(!o.code||!submittedInTime)blockers.push('Código ausente o fuera del plazo');if(bank||o.bank_ref||o.payment_id)blockers.push('Pago previamente vinculado o interbancario');if(stats.candidates!==1)blockers.push('No hay una única notificación válida');if(stats.amount_count!==1)blockers.push('El importe no identifica un único abono dentro del plazo');if(stats.ambiguous!==0)blockers.push('Otros pedidos del mismo importe coincidieron en el tiempo');
 return {enabled,status:o.status,codeSubmitted:!!o.code,submittedInTime,bank:!!bank,amountCount:stats.amount_count,candidates:stats.candidates,ambiguous:stats.ambiguous,blockers};
}
// Cancel only a uniquely attributable wrong-amount notification, never consume the
// notification or touch a paid order. A three-digit code alone is not proof of identity.
export async function rejectAmountMismatch(db,orderId,code){
 if(typeof code!=='string'||!/^\d{3}$/.test(code))return false;
 const reason='El importe recibido por Yape no coincide con el total del pedido. Contacta a soporte si ya realizaste un pago. No vuelvas a pagar.';
 const now=Date.now();
 const eligible="p.code=? AND p.received BETWEEN o.created AND o.expires AND p.status='review' AND NOT EXISTS(SELECT 1 FROM yape_orders used WHERE used.payment_id=p.id)";
 const sql="UPDATE yape_orders AS o SET status='cancelled' WHERE o.id=? AND o.status IN ('awaiting','review') AND o.payment_id IS NULL AND o.bank_ref IS NULL AND o.expires>=? AND NOT EXISTS(SELECT 1 FROM bank_payment_claims b WHERE b.order_id=o.id) AND NOT EXISTS(SELECT 1 FROM yape_inbox exact WHERE exact.cents=o.cents AND exact.received BETWEEN o.created AND o.expires) AND (SELECT COUNT(*) FROM yape_inbox p WHERE "+eligible+")=1 AND EXISTS(SELECT 1 FROM yape_inbox p WHERE "+eligible+" AND p.cents<>o.cents AND NOT EXISTS(SELECT 1 FROM yape_orders other WHERE other.id<>o.id AND other.status IN ('awaiting','review') AND other.payment_id IS NULL AND p.received BETWEEN other.created AND other.expires AND (other.cents=p.cents OR other.code=p.code)))";
 const out=await db.batch([
  db.prepare(sql).bind(orderId,now,code,code),
  db.prepare("INSERT INTO yape_cancel_audit(order_id,admin_id,reason,cancelled_at) SELECT id,'system:amount-mismatch',?,? FROM yape_orders WHERE id=? AND status='cancelled' AND changes()=1").bind(reason,now,orderId)
 ]);
 return out[0].meta.changes===1;
}
// Old three-digit codes can recur on real new payments. Allow a brief notification
// grace period, and never cancel if a fresh notification matches the amount OR code.
// Unmatched expired orders are also closed, without allocating any payment.
const staleReviewCondition="o.status='review' AND o.payment_id IS NULL AND o.bank_ref IS NULL AND o.submitted IS NOT NULL AND length(o.code)=3 AND NOT EXISTS(SELECT 1 FROM bank_payment_claims b WHERE b.order_id=o.id) AND NOT EXISTS(SELECT 1 FROM yape_inbox fresh WHERE fresh.received>=o.created AND (fresh.code=o.code OR fresh.cents=o.cents)) AND (o.expires<=? OR (o.submitted<=? AND EXISTS(SELECT 1 FROM yape_orders prior WHERE prior.id<>o.id AND prior.code=o.code AND prior.submitted<o.created AND prior.submitted>=o.created-86400000 AND (prior.payment_id IS NOT NULL OR EXISTS(SELECT 1 FROM yape_cancel_audit ca WHERE ca.order_id=prior.id AND ca.admin_id='system:amount-mismatch')))))";
export async function cancelUnmatchedReview(db,orderId){
 const now=Date.now(),reason='No se encontró un pago nuevo válido para este pedido. Pedido cancelado automáticamente. Si ya pagaste, contacta a soporte y no vuelvas a pagar.';
 const result=await db.batch([
  db.prepare("UPDATE yape_orders AS o SET status='cancelled' WHERE o.id=? AND "+staleReviewCondition).bind(orderId,now,now-90000),
  db.prepare("INSERT INTO yape_cancel_audit(order_id,admin_id,reason,cancelled_at) SELECT id,'system:unmatched-payment',?,? FROM yape_orders WHERE id=? AND status='cancelled' AND changes()=1").bind(reason,now,orderId)
 ]);
 return result[0].meta.changes===1;
}
export async function sweepUnmatchedReviews(env){
 if(!autoEnabled(env)||!env.DB)return;
 const db=env.DB;
 const tables=await db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table' AND name IN ('yape_orders','yape_inbox','yape_cancel_audit','bank_payment_claims')").first();
 if(tables?.n!==4)return;
 const now=Date.now(),rows=(await db.prepare("SELECT o.id FROM yape_orders o WHERE "+staleReviewCondition+" ORDER BY o.submitted LIMIT 20").bind(now,now-90000).all()).results;
 for(const row of rows)await cancelUnmatchedReview(db,row.id);
}
// Recover only review orders backed by an authenticated matching notification.
// The normal approval transaction rechecks every antifraud condition and queues the send.
export async function sweepVerifiedPayments(env,waitUntil=null){
 if(!autoEnabled(env)||!env.DB)return 0;
 const db=env.DB;
 const tables=await db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table' AND name IN ('yape_orders','yape_inbox','yape_cancel_audit','bank_payment_claims')").first();
 if(tables?.n!==4)return 0;
 await autoSchema(db);
 const rows=(await db.prepare("SELECT yape_orders.id FROM yape_orders WHERE status='review' AND payment_id IS NULL AND bank_ref IS NULL AND submitted BETWEEN created AND expires AND NOT EXISTS(SELECT 1 FROM bank_payment_claims b WHERE b.order_id=yape_orders.id) AND (SELECT COUNT(*) FROM yape_inbox p WHERE "+match+")=1 AND (SELECT COUNT(*) FROM yape_inbox p WHERE p.cents=yape_orders.cents AND p.received BETWEEN yape_orders.created AND yape_orders.expires)=1 AND NOT EXISTS(SELECT 1 FROM yape_inbox p WHERE "+match+" AND EXISTS(SELECT 1 FROM yape_orders other WHERE "+overlap+")) ORDER BY submitted LIMIT 3").all()).results;
 let approved=0;
 for(const row of rows){if(await tryAutoApprove(env,row.id,null,waitUntil))approved++;}
 return approved;
}
export async function tryAutoApprove(env,orderId,paymentId=null,waitUntil=null){
 if(!autoEnabled(env))return false;
 const db=env.DB;
 const exists=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='yape_orders'").first();
 if(!exists)return false;
 if(!orderId&&paymentId){
  const matches=await db.prepare("SELECT o.id FROM yape_orders o JOIN yape_inbox p ON p.id=? WHERE o.status='review' AND o.cents=p.cents AND o.code=p.code AND p.received BETWEEN o.created AND o.expires LIMIT 2").bind(paymentId).all();
  if(matches.results.length!==1){
   if(matches.results.length===0){
    const candidates=await db.prepare("SELECT o.id,o.code FROM yape_orders o JOIN yape_inbox p ON p.id=? WHERE o.status='review' AND o.code=p.code AND o.cents<>p.cents AND p.received BETWEEN o.created AND o.expires LIMIT 2").bind(paymentId).all();
    if(candidates.results.length===1)await rejectAmountMismatch(db,candidates.results[0].id,candidates.results[0].code);
   }
   return false;
  }orderId=matches.results[0].id;
 }
 if(!orderId)return false;
 const sql="UPDATE OR IGNORE yape_orders SET status='paid',payment_id=(SELECT p.id FROM yape_inbox p WHERE "+match+") WHERE id=? AND status='review' AND payment_id IS NULL AND bank_ref IS NULL AND submitted BETWEEN created AND expires AND NOT EXISTS(SELECT 1 FROM bank_payment_claims b WHERE b.order_id=yape_orders.id) AND (SELECT COUNT(*) FROM yape_inbox p WHERE "+match+")=1 AND (SELECT COUNT(*) FROM yape_inbox p WHERE p.cents=yape_orders.cents AND p.received BETWEEN yape_orders.created AND yape_orders.expires)=1 AND NOT EXISTS(SELECT 1 FROM yape_inbox p WHERE "+match+" AND EXISTS(SELECT 1 FROM yape_orders other WHERE "+overlap+"))";
 const out=await db.batch([
  db.prepare(sql).bind(orderId),
  db.prepare("INSERT INTO yape_auto_audit(order_id,payment_id,approved_at) SELECT id,payment_id,? FROM yape_orders WHERE id=? AND status='paid' AND changes()=1").bind(Date.now(),orderId),
  db.prepare("INSERT OR IGNORE INTO ciru_recovery(order_id,attempted,error) SELECT id,?,? FROM yape_orders WHERE id=? AND status='paid' AND product_id>0 AND product_id NOT BETWEEN 950001 AND 950006 AND changes()=1").bind(Date.now(),'Pago confirmado; envío automático en cola.',orderId)
 ]);
 if(out[0].meta.changes!==1){await cancelUnmatchedReview(db,orderId);return false;}
 const order=await db.prepare("SELECT product_id FROM yape_orders WHERE id=?").bind(orderId).first();
 if(order?.product_id>0&&!isRdId(order.product_id)){
  const work=dispatchPaidOrder(env,orderId).catch(e=>console.error('Ciru automatic dispatch failed',e?.name));
  if(waitUntil){waitUntil(work);}else{await work;}
 }
 return true;
}
