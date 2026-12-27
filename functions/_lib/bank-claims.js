// Interbank claims are untrusted customer declarations. Only the recipient's
// verified movement (admin approval) may transition the order to paid.
const BANKS=new Set(['Plin','BCP','BBVA','Interbank','Scotiabank','Otro banco']);
export function bankClaimInput(body){
 const sender=typeof body.sender==='string'?body.sender.normalize('NFC').trim().replace(/\s+/g,' '):'';
 const reference=typeof body.reference==='string'?body.reference.trim().toUpperCase().replace(/[\s-]/g,''):'';
 if(body.confirmed!==true||typeof body.orderId!=='string'||!/^[a-f0-9-]{36}$/i.test(body.orderId)||!Number.isSafeInteger(body.expectedCents)||body.expectedCents<1||!BANKS.has(body.bankName)||sender.length<3||sender.length>120||!/^[\p{L}\p{M} .'-]+$/u.test(sender)||!/^[A-Z0-9]{6,64}$/.test(reference))return null;
 return {id:body.orderId,cents:body.expectedCents,sender,reference,bankName:body.bankName,method:body.bankName==='Plin'?'plin':'bank'};
}
export const INSERT_CLAIM="INSERT OR IGNORE INTO bank_payment_claims(order_id,method,sender,reference,bank_name) SELECT o.id,?,?,?,? FROM yape_orders o WHERE o.id=? AND o.user_id=? AND o.product_id>0 AND o.cents=? AND o.status='awaiting' AND o.created<=? AND o.expires>=? AND o.payment_id IS NULL AND o.bank_ref IS NULL AND o.code IS NULL AND o.submitted IS NULL AND NOT EXISTS(SELECT 1 FROM yape_closed_windows cw WHERE cw.order_id=o.id AND cw.closed_at<o.created) AND NOT EXISTS(SELECT 1 FROM binance_public_orders bp WHERE bp.order_id=o.id) AND NOT EXISTS(SELECT 1 FROM binance_owner_pilot bo WHERE bo.order_id=o.id) AND NOT EXISTS(SELECT 1 FROM bank_payment_claims b JOIN yape_orders prior ON prior.id=b.order_id WHERE b.bank_name=? AND b.reference=? AND prior.status<>'cancelled') AND NOT EXISTS(SELECT 1 FROM yape_security_lock l WHERE l.user_id=o.user_id AND l.blocked_until>?)";
export const REVIEW_CLAIM="UPDATE yape_orders SET status='review',submitted=? WHERE id=? AND user_id=? AND status='awaiting' AND payment_id IS NULL AND bank_ref IS NULL AND changes()=1 AND EXISTS(SELECT 1 FROM bank_payment_claims b WHERE b.order_id=yape_orders.id)";
export async function submitBankClaim(db,userId,claim,now){
 const [insert,review]=await db.batch([
  db.prepare(INSERT_CLAIM).bind(claim.method,claim.sender,claim.reference,claim.bankName,claim.id,userId,claim.cents,now,now,claim.bankName,claim.reference,now),
  db.prepare(REVIEW_CLAIM).bind(now,claim.id,userId)
 ]);
 if(insert.meta.changes===1&&review.meta.changes===1)return {status:'review'};
 const row=await db.prepare("SELECT o.status,b.sender,b.reference,b.bank_name,o.cents FROM yape_orders o JOIN bank_payment_claims b ON b.order_id=o.id WHERE o.id=? AND o.user_id=?").bind(claim.id,userId).first();
 if(row&&row.cents===claim.cents&&row.sender===claim.sender&&row.reference===claim.reference&&row.bank_name===claim.bankName&&['review','paid','delivered'].includes(row.status))return {status:row.status};
 return null;
}
