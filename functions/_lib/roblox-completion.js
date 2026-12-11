// Hexz represents no refund as null or an object with a zero decimal amount.
export function noRobloxRefund(refund){
 return refund==null||(typeof refund==='object'&&typeof refund.amount==='string'&&/^0+(?:\.0{1,4})?$/.test(refund.amount));
}
export function robloxCompletionChecks(o,id,pid,reference){
 const item=Array.isArray(o?.items)&&o.items.length===1?o.items[0]:null;
 return {orderIdMatches:o?.id===id,referenceMatches:o?.idempotency_key===reference,orderCompleted:o?.status==='completed',singleLine:!!item,productMatches:!!item&&item.product_id===pid,quantityMatches:item?.quantity===1,lineCompleted:item?.status==='completed',quantityDelivered:item?.delivered_quantity===1,noPartial:!!item&&item.partial_delivery==null,noRefund:!!item&&noRobloxRefund(item.refund)};
}
