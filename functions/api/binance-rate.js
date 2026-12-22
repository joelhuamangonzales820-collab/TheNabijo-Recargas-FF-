import {currentRate,BINANCE_MULTIPLIER} from '../_lib/binance-rate.js';
// Public reference only: no payment order, recipient, transaction or credential data.
export async function onRequestGet(){
 const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
 try{return Response.json({...await currentRate(),multiplier:BINANCE_MULTIPLIER},{headers})}
 catch{return Response.json({error:'Cotización USDT temporalmente no disponible.'},{status:503,headers})}
}
