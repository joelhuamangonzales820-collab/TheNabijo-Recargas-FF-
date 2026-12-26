import {validMobileId,validMobileZone,readMobilePurchaseCheck,mobileValidationResult} from './mobile-legends-player.js';

// Owner-approved private pilot. Do not activate any other pack or public sales on this proof alone.
// Retain the former ID only for historical orders and any already-paid fulfillment.
const ML_LEGACY=Object.freeze({id:940001,name:'5 diamantes',amount:5,cents:50});
export const ML_PILOT=Object.freeze({id:940002,name:'55 diamantes',amount:55,cents:360});
export const mobileProduct=id=>id===ML_PILOT.id?ML_PILOT:id===ML_LEGACY.id?ML_LEGACY:null;
export const isMobileId=id=>mobileProduct(id)!==null;
export function mobileMode(env,owner,id){
 return owner===true&&id===ML_PILOT.id&&env.MOBILE_LEGENDS_CHECKOUT_ENABLED!=='false'&&env.YAPE_CHECKOUT_ENABLED==='true'&&env.YAPE_AUTO_ENABLED!=='false'&&typeof env.YAPE_WEBHOOK_SECRET==='string'&&env.YAPE_WEBHOOK_SECRET.length>=32;
}
export function mobileCheckoutInput(body){
 return body?.game==='mobile-legends'&&body.productId===ML_PILOT.id&&body.quantity===1&&body.expectedBaseCents===ML_PILOT.cents&&validMobileId(body.playerId)&&validMobileZone(body.zoneId)&&typeof body.expectedName==='string'&&body.expectedName.trim()===body.expectedName&&body.expectedName.length>0&&body.expectedName.length<=120?ML_PILOT:null;
}
const units=v=>typeof v==='string'&&/^\d{1,8}\.\d{4}$/.test(v)?Number(v.replace('.','')):null;
export function mobileCost(price,rate){
 const amount=units(price);
 if(!amount||!Number.isSafeInteger(rate)||rate<10000||rate>100000)return null;
 return Number((BigInt(amount)*BigInt(rate)+999999n)/1000000n);
}
export async function mobilePilotCheck(lookup,product,id,zone,rate,pause=ms=>new Promise(resolve=>setTimeout(resolve,ms))){
 if(!product||mobileProduct(product.id)!==product||!validMobileId(id)||!validMobileZone(zone))return {error:'PLAYER_INVALID'};
 if(!Number.isSafeInteger(rate)||rate<10000||rate>100000)return {error:'RATE'};
 const [catalog,balance]=await Promise.all([readMobilePurchaseCheck(lookup,id,zone,product.amount),lookup('/api/v1/balance')]);
 const offer=catalog.offer;
 if(!offer)return {error:catalog.error||'CATALOG'};
 const funds=balance?.ok&&balance.data?.currency==='USD'?units(balance.data.available_balance):null;
 if(!Number.isSafeInteger(funds))return {error:'BALANCE_CHECK'};
 const needed=units(offer.price),cost=mobileCost(offer.price,rate);
 if(!needed||!cost)return {error:'PRICE'};
 if(funds<needed)return {error:'BALANCE'};
 // Do not accept a loss or bypass the configured margin.
 if(cost>Math.floor(product.cents*.9))return {error:'MARGIN',costCent:cost,suggestedCent:Math.ceil(cost*100/90)};
 async function validate(){const r=await lookup('/api/v1/player/validate',{product_id:offer.pid,target_payload:offer.target});return r?.ok?mobileValidationResult(r.data,offer.pid):null}
 let v=await validate();
 for(let i=0;i<2&&v?.status==='unverified'&&['checking','busy_try_again'].includes(v.reason)&&v.retryAfter<=5;i++){await pause(Math.max(1,v.retryAfter)*1000);v=await validate()}
 return v?.status==='valid'?{quote:{...offer,rate,cost,name:v.name}}:{error:v?.status==='invalid'?'PLAYER_INVALID':v?.reason==='busy_try_again'||v?.reason==='checking'?'PLAYER_BUSY':'PLAYER_UNCONFIRMED'};
}
export async function mobilePilotQuote(...args){return (await mobilePilotCheck(...args)).quote??null}
export function mobileFailure(check){
 const messages={
  RATE:'El tipo de cambio de HEXZ no está configurado.',
  CONNECTION:'La conexión de HEXZ no está disponible.',
  CATALOG:'HEXZ no devolvió un catálogo completo. Intenta nuevamente.',
  OFFER:'HEXZ no confirmó un paquete Global de exactamente 55 diamantes (50 + 5) compatible con el ID y la zona.',
  AMBIGUOUS:'HEXZ devolvió más de una oferta de 55 diamantes. Es necesario confirmar el producto exacto.',
  STOCK:'Los 55 diamantes están sin stock en HEXZ.',
  QUANTITY:'HEXZ no permite comprar una unidad del paquete de 55 diamantes.',
  BALANCE_CHECK:'No se pudo comprobar el saldo de HEXZ.',
  BALANCE:'El saldo disponible en HEXZ es insuficiente para esta prueba.',
  PRICE:'HEXZ no confirmó el costo del paquete en USD.',
  MARGIN:'El costo de HEXZ supera el margen mínimo de la prueba.',
  PLAYER_INVALID:'HEXZ rechazó el ID o la zona para este paquete.',
  PLAYER_BUSY:'HEXZ todavía está verificando la cuenta. Intenta nuevamente.',
  PLAYER_UNCONFIRMED:'HEXZ no confirmó el jugador para el paquete exacto de 55 diamantes.',
  NAME_MISMATCH:'El nombre verificado por HEXZ cambió. Verifica nuevamente.',
  SNAPSHOT:'Cambió la cotización o el producto del pedido. Cancélalo si aún no has pagado y vuelve a verificar.'
 };
 const error=(messages[check?.error]||'Recarga temporalmente no disponible.');
 // Only called after the owner-only pilot gate. Expose the quoted cost and
 // suggested retail amount to the store owner, not to public visitors.
 const amount=n=>'S/ '+(n/100).toFixed(2);
 const extra=check?.error==='MARGIN'&&Number.isSafeInteger(check.costCent)&&Number.isSafeInteger(check.suggestedCent)?' Costo: '+amount(check.costCent)+'. Precio mínimo con 10% de margen: '+amount(check.suggestedCent)+'.':'';
 return {error:error+extra+' No realices pagos.',code:'ML_'+(Object.hasOwn(messages,check?.error)?check.error:'PREFLIGHT')};
}
export function mobileSnapshotMatches(snap,q,product,id,zone){
 return !!(snap&&q&&product&&mobileProduct(product.id)===product&&snap.product_id===product.id&&snap.hexz_product_id===q.pid&&snap.player_key===q.playerKey&&snap.zone_key===q.zoneKey&&snap.zone_id===zone&&q.target?.[q.playerKey]===id&&q.target?.[q.zoneKey]===zone&&q.rate===snap.rate&&Number.isSafeInteger(snap.quoted_cent)&&q.cost<=snap.quoted_cent);
}
const noRefund=refund=>refund==null||typeof refund==='object'&&typeof refund.amount==='string'&&/^0+(?:\.0{1,4})?$/.test(refund.amount);
export function mobileCompletion(remote,row,snap,playerId){
 const item=Array.isArray(remote?.items)&&remote.items.length===1?remote.items[0]:null;
 if(!snap||!item||row.reference!=='hexz-'+row.order_id||row.provider_id!=='hexz:'+snap.hexz_product_id||row.quantity!==1||remote.id!==row.remote_id||remote.status!=='completed'||(remote.idempotency_key!=null&&remote.idempotency_key!==row.reference)||item.product_id!==snap.hexz_product_id||item.quantity!==1||item.status!=='completed'||item.delivered_quantity!==1||item.partial_delivery!=null||!noRefund(item.refund)||!noRefund(remote.refund))return false;
 // The immutable remote ID is bound at submission. Any returned target must also match both fields.
 const target=item.target_payload;
 return target==null||typeof target==='object'&&!Array.isArray(target)&&String(target[snap.player_key])===playerId&&String(target[snap.zone_key])===snap.zone_id;
}

