import {internationalRates,EXCHANGE_MARGIN} from '../_lib/international-prices.js';
export async function onRequestGet(){
 const headers={'Cache-Control':'public, max-age=60','X-Content-Type-Options':'nosniff'};
 try{return Response.json({base:'PEN',margin:EXCHANGE_MARGIN,rates:await internationalRates()},{headers})}
 catch{return Response.json({error:'Cotización internacional no disponible'},{status:503,headers:{'Cache-Control':'no-store'}})}
}
