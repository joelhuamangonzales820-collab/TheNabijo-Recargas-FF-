// Hexz represents no refund as null or an object with a zero decimal amount.
export function noRobloxRefund(refund){
 return refund==null||(typeof refund==='object'&&typeof refund.amount==='string'&&/^0+(?:\.0{1,4})?$/.test(refund.amount));
}
// The authenticated GET uses the exact immutable remote ID saved from the successful POST.
 // Some order responses do not expose the request's idempotency key. Missing is not a conflict.
 // A nonempty, different key is always a conflict; never approve it.
export function robloxReferenceStatus(o,reference){
 const key=o?.idempotency_key;
 return key==null?'not_returned':key===reference?'matched':'mismatch';
}
export function robloxReferenceOK(o,reference){return robloxReferenceStatus(o,reference)!=='mismatch'}
export function robloxCompletionChecks(o,id,pid,reference){
 const item=Array.isArray(o?.items)&&o.items.length===1?o.items[0]:null;
 return {orderIdMatches:o?.id===id,referenceMatches:robloxReferenceOK(o,reference),orderCompleted:o?.status==='completed',singleLine:!!item,productMatches:!!item&&item.product_id===pid,quantityMatches:item?.quantity===1,lineCompleted:item?.status==='completed',quantityDelivered:item?.delivered_quantity===1,noPartial:!!item&&item.partial_delivery==null,noRefund:!!item&&noRobloxRefund(item.refund)};
}
