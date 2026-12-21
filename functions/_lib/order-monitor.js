// Reporting only: does not modify payments, orders or provider state.
export function pendingPaidFilter(names){
 return "o.status='paid' AND o.product_id>0 AND o.payment_id IS NOT NULL"+(names?.has('royal_test_orders')?" AND NOT EXISTS(SELECT 1 FROM royal_test_orders t WHERE t.order_id=o.id)":"");
}
export function paymentTimeSQL(names){
 const fields=[];
 if(names?.has('yape_auto_audit'))fields.push('aa.approved_at');
 if(names?.has('yape_approval_audit'))fields.push('ma.approved_at');
 // Some wallet-only quotes close their Yape window before payment (created-1).
 // Do not treat that reservation marker as a payment timestamp.
 if(names?.has('yape_closed_windows'))fields.push('CASE WHEN cw.closed_at>=o.created THEN cw.closed_at END');
 return {joins:(names?.has('yape_auto_audit')?' LEFT JOIN yape_auto_audit aa ON aa.order_id=o.id':'')+
  (names?.has('yape_approval_audit')?' LEFT JOIN yape_approval_audit ma ON ma.order_id=o.id':'')+
  (names?.has('yape_closed_windows')?' LEFT JOIN yape_closed_windows cw ON cw.order_id=o.id':''),
  paidAt:'COALESCE('+[...fields,'o.submitted','o.created'].join(',')+')'};
}
