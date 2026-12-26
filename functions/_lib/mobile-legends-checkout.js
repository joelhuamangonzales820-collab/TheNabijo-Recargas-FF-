import {validMobileId,validMobileZone,readMobilePurchaseOffer,mobileValidationResult} from './mobile-legends-player.js';

// Owner-approved private pilot. Do not activate any other pack or public sales on this proof alone.
export const ML_PILOT=Object.freeze({id:940001,name:'5 diamantes',amount:5,cents:50});
export const isMobileId=id=>id===ML_PILOT.id;
export const mobileProduct=id=>isMobileId(id)?ML_PILOT:null;
export function mobileMode(env,owner,id){
 return owner===true&&isMobileId(id)&&env.MOBILE_LEGENDS_CHECKOUT_ENABLED!=='false'&&env.YAPE_CHECKOUT_ENABLED==='true'&&env.YAPE_AUTO_ENABLED!=='false'&&typeof env.YAPE_WEBHOOK_SECRET==='string'&&env.YAPE_WEBHOOK_SECRET.length>=32;
}
export function mobileCheckoutInput(body){
 return body?.game==='mobile-legends'&&isMobileId(body.productId)&&body.quantity===1&&body.expectedBaseCents===ML_PILOT.cents&&validMobileId(body.playerId)&&validMobileZone(body.zoneId)&&typeof body.expectedName==='string'&&body.expectedName.trim()===body.expectedName&&body.expectedName.length>0&&body.expectedName.length<=120?ML_PILOT:null;
}
const units=v=>typeof v==='string'&&/^\d{1,8}\.\d{4}$/.test(v)?Number(v.replace('.','')):null;
export function mobileCost(price,rate){
 const amount=units(price);
 if(!amount||!Number.isSafeInteger(rate)||rate<10000||rate>100000)return null;
 return Number((BigInt(amount)*BigInt(rate)+999999n)/1000000n);
}
export async function mobilePilotQuote(lookup,product,id,zone,rate,pause=ms=>new Promise(resolve=>setTimeout(resolve,ms))){
 if(product!==ML_PILOT||!validMobileId(id)||!validMobileZone(zone)||!Number.isSafeInteger(rate)||rate<10000||rate>100000)return null;
 const [offer,balance]=await Promise.all([readMobilePurchaseOffer(lookup,id,zone),lookup('/api/v1/balance')]);
 const funds=balance?.ok&&balance.data?.currency==='USD'?units(balance.data.available_balance):null;
 const needed=units(offer?.price),cost=mobileCost(offer?.price,rate);
 // Keep at least the same 10% margin as Blood Strike; never sell an unknown cost or insufficient supplier funds.
 if(!offer||!needed||!Number.isSafeInteger(funds)||funds<needed||!cost||cost>Math.floor(product.cents*.9))return null;
 async function validate(){const r=await lookup('/api/v1/player/validate',{product_id:offer.pid,target_payload:offer.target});return r?.ok?mobileValidationResult(r.data,offer.pid):null}
 let v=await validate();
 for(let i=0;i<2&&v?.status==='unverified'&&v.reason==='checking'&&v.retryAfter<=5;i++){await pause(Math.max(1,v.retryAfter)*1000);v=await validate()}
 return v?.status==='valid'?{...offer,rate,cost,name:v.name}:null;
}
export function mobileSnapshotMatches(snap,q,product,id,zone){
 return !!(snap&&q&&product===ML_PILOT&&snap.product_id===product.id&&snap.hexz_product_id===q.pid&&snap.player_key===q.playerKey&&snap.zone_key===q.zoneKey&&snap.zone_id===zone&&q.target?.[q.playerKey]===id&&q.target?.[q.zoneKey]===zone&&q.rate===snap.rate&&Number.isSafeInteger(snap.quoted_cent)&&q.cost<=snap.quoted_cent);
}
const noRefund=refund=>refund==null||typeof refund==='object'&&typeof refund.amount==='string'&&/^0+(?:\.0{1,4})?$/.test(refund.amount);
export function mobileCompletion(remote,row,snap,playerId){
 const item=Array.isArray(remote?.items)&&remote.items.length===1?remote.items[0]:null;
 if(!snap||!item||row.reference!=='hexz-'+row.order_id||row.provider_id!=='hexz:'+snap.hexz_product_id||row.quantity!==1||remote.id!==row.remote_id||remote.status!=='completed'||(remote.idempotency_key!=null&&remote.idempotency_key!==row.reference)||item.product_id!==snap.hexz_product_id||item.quantity!==1||item.status!=='completed'||item.delivered_quantity!==1||item.partial_delivery!=null||!noRefund(item.refund)||!noRefund(remote.refund))return false;
 // The immutable remote ID is bound at submission. Any returned target must also match both fields.
 const target=item.target_payload;
 return target==null||typeof target==='object'&&!Array.isArray(target)&&String(target[snap.player_key])===playerId&&String(target[snap.zone_key])===snap.zone_id;
}
