import {superSusRetail} from './super-sus-retail.js';
// Checkout stays fail-closed until the separate Hexz delivery route is implemented and tested.
// No environment flag alone may turn a preview into a payable order.
export const SUPER_SUS_YAPE_READY=false;
export function superSusYapeQuote(body){
 if(body?.game!=='super-sus'||typeof body.product!=='string'||typeof body.playerId!=='string'||!/^\d{1,24}$/.test(body.playerId))return null;
 const product=superSusRetail([]).find(p=>p.name===body.product);
 if(!product||!Number.isSafeInteger(body.expectedBaseCents)||body.expectedBaseCents!==product.cents)return null;
 return {game:'super-sus',product:product.name,playerId:body.playerId,cents:product.cents,method:'yape',checkoutEnabled:false,preview:true};
}
export function superSusYapeGate(body){
 if(body?.game!=='super-sus')return null;
 if(body.preview!==true)return {status:409,body:{error:'Compras Super Sus todavía desactivadas. No realices transferencias.',code:'SUPER_SUS_DELIVERY_PENDING'}};
 const quote=superSusYapeQuote(body);
 if(!quote)return {status:409,body:{error:'Producto, ID o precio inválido. Actualiza la tienda antes de continuar.',code:'PRICE_CHANGED'}};
 return {status:200,body:quote};
}
