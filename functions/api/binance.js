import {ownerSession} from './ciru.js';
const ORIGIN='https://thenabijo.pages.dev';
const json=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow'}});
export async function onRequest({request,env}){
 if(new URL(request.url).origin!==ORIGIN)return json({error:'Origen no autorizado'},403);
 if(request.method==='GET'){
  if(!await ownerSession(request,env))return json({error:'Acceso exclusivo del propietario'},403);
  return json({mode:'bridge-diagnostic',configured:/^[a-f0-9]{64}$/i.test(env.BINANCE_BRIDGE_SECRET||''),paymentsEnabled:false});
 }
 if(request.method!=='POST')return json({error:'Metodo no permitido'},405);
 const secret=env.BINANCE_BRIDGE_SECRET||'';
 if(!/^[a-f0-9]{64}$/i.test(secret))return json({error:'Puente no configurado'},503);
 const ts=request.headers.get('X-Bridge-Timestamp')||'',sig=request.headers.get('X-Bridge-Signature')||'';
 if(!/^\d{13}$/.test(ts)||Math.abs(Date.now()-Number(ts))>60000||!/^[a-f0-9]{64}$/.test(sig))return json({error:'Autenticacion invalida'},403);
 try{
  const enc=new TextEncoder();
  const key=await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['verify']);
  const valid=await crypto.subtle.verify('HMAC',key,Uint8Array.from(sig.match(/../g),x=>parseInt(x,16)),enc.encode('binance-health-v1\n'+ts));
  if(!valid)return json({error:'Autenticacion invalida'},403);
  return json({ok:true,bridge:'authenticated',paymentsEnabled:false});
 }catch{return json({error:'Diagnostico no disponible'},503)}
}
