import {ownerSession} from './ciru.js';
const ORIGIN='https://thenabijo.pages.dev';
const json=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow'}});
export async function onRequest({request,env}){
 if(new URL(request.url).origin!==ORIGIN||!await ownerSession(request,env))return json({error:'Acceso exclusivo del propietario'},403);
 if(request.method!=='GET')return json({error:'Método no permitido'},405);
 if(!env.BINANCE_API_KEY||!env.BINANCE_API_SECRET)return json({connected:false,error:'Secretos no configurados'},503);
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),8000);
 try{
 const enc=new TextEncoder(),now=Date.now();
 const query=new URLSearchParams({startTime:String(now-86400000),endTime:String(now),limit:'20',recvWindow:'5000',timestamp:String(now)}).toString();
 const key=await crypto.subtle.importKey('raw',enc.encode(env.BINANCE_API_SECRET),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const sig=Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',key,enc.encode(query))),b=>b.toString(16).padStart(2,'0')).join('');
 const res=await fetch('https://api.binance.com/sapi/v1/pay/transactions?'+query+'&signature='+sig,{headers:{'X-MBX-APIKEY':env.BINANCE_API_KEY},redirect:'manual',signal:controller.signal});
 const d=await res.json().catch(()=>null);
 if(!res.ok||d?.code!=='000000'||!Array.isArray(d.data))return json({connected:false,http:res.status,providerCode:typeof d?.code==='number'?d.code:null,error:'Consulta no confirmada',paymentsEnabled:false},502);
 return json({connected:true,paymentsEnabled:false,windowHours:24,records:d.data.length,transactionIdPresent:d.data.some(x=>typeof x.transactionId==='string'),noteFieldPresent:d.data.some(x=>['note','remark','memo'].some(k=>Object.hasOwn(x,k))),receiverIdPresent:d.data.some(x=>typeof x.receiverInfo?.binanceId==='string'),usdtRecords:d.data.filter(x=>x.currency==='USDT').length});
 }catch{return json({connected:false,error:'Consulta no disponible',paymentsEnabled:false},502)}finally{clearTimeout(timer)}
}
