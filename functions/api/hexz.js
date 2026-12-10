import {ownerSession} from './ciru.js';

// Hexz API v1: read-only owner diagnostic. No order creation or routing.
const HOST='https://distribution.hexzrecargas.com';
const ORIGIN='https://thenabijo.pages.dev';
const enc=new TextEncoder();
const hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');
const json=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow'}});
// Prefer the documented signed format; for an otherwise plausible complete key,
// let Hexz validate the documented Bearer format rather than reject locally.
function credential(value){
 let key=typeof value==='string'?value.trim():'';
 if((key.startsWith('"')&&key.endsWith('"'))||(key.startsWith("'")&&key.endsWith("'")))key=key.slice(1,-1).trim();
 key=key.replace(/^Bearer\s+/i,'').trim();
 if(!/^hxd_(live|test)_[A-Za-z0-9_-]+$/.test(key)||key.length>512)return null;
 const mode=key.startsWith('hxd_test_')?'test':'live';
 const prefix=key.slice(0,-44),secret=key.slice(-43);
 if(/^hxd_(live|test)_[A-Za-z0-9_-]+$/.test(prefix)&&key.slice(-44,-43)==='_'&&/^[A-Za-z0-9_-]{43}$/.test(secret))return {prefix,secret,mode,auth:'hmac'};
 return {key,mode,auth:'bearer'};
}
async function read(key,path){
 const headers={Accept:'application/json','Content-Type':'application/json'};
 if(key.auth==='hmac'){
  const timestamp=String(Math.floor(Date.now()/1000));
  const nonce=crypto.randomUUID().replace(/-/g,'');
  const digest=hex(await crypto.subtle.digest('SHA-256',enc.encode('')));
  const signingKey=await crypto.subtle.importKey('raw',enc.encode(key.secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const signature=hex(await crypto.subtle.sign('HMAC',signingKey,enc.encode([timestamp,nonce,'GET',path,digest].join('\n'))));
  Object.assign(headers,{'X-Hexz-Key':key.prefix,'X-Hexz-Timestamp':timestamp,'X-Hexz-Nonce':nonce,'X-Hexz-Signature':signature});
 }else headers.Authorization='Bearer '+key.key;
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),10000);
 try{
  const r=await fetch(HOST+path,{method:'GET',redirect:'manual',signal:controller.signal,headers});
  if(r.status>=300&&r.status<400)return {ok:false,http:r.status,error:'unexpected_redirect'};
  let data;try{data=await r.json()}catch{return {ok:false,http:r.status,error:'non_json_response'}}
  if(!r.ok||data?.error)return {ok:false,http:r.status,error:typeof data?.error?.code==='string'&&/^[a-z0-9_]{1,80}$/.test(data.error.code)?data.error.code:'provider_error'};
  return {ok:true,data};
 }catch{return {ok:false,error:controller.signal.aborted?'timeout':'network_error'}}finally{clearTimeout(timer)}
}
const safePrice=value=>typeof value==='string'&&/^-?\d+\.\d{4}$/.test(value)?value:null;
function summarizeCatalog(result){
 if(!result.ok)return result;
 if(!Array.isArray(result.data?.items))return {ok:false,error:'invalid_catalog_response'};
 return {ok:true,products:result.data.items.map(p=>({product_id:p.product_id,sku:p.sku,name:p.name,family_id:p.family_id,region:p.region,section:p.section,price:safePrice(p.price),currency:p.currency,in_stock:p.in_stock,available_stock:p.available_stock,min_quantity:p.min_quantity,max_quantity:p.max_quantity})),hasMore:!!result.data.pagination?.next_cursor};
}
export async function onRequest({request,env}){
 const url=new URL(request.url);
 if(url.origin!==ORIGIN||!await ownerSession(request,env))return json({error:'Acceso restringido al propietario'},403);
 if(request.method!=='GET')return json({error:'Método no permitido'},405);
 const rawKey=env.HEXZ_API_KEY;
 if(typeof rawKey!=='string'||!rawKey.trim())return json({connected:false,error:'HEXZ_API_KEY no disponible en este despliegue. Revisa el secreto de Producción en Cloudflare.',dispatchEnabled:false},503);
 const key=credential(rawKey);
 if(!key)return json({connected:false,error:'El secreto existe, pero no empieza con hxd_live_ o hxd_test_ en un formato válido. Copia la llave API completa, no su ID ni el secreto de webhook.',dispatchEnabled:false},503);
 try{
  const ping=await read(key,'/api/v1/ping');
  if(!ping.ok||ping.data?.ok!==true)return json({connected:false,mode:key.mode,authentication:key.auth,error:ping.error==='invalid_api_key'?'Hexz rechazó la llave (401). Revisa si está activa, completa y si exige solo solicitudes firmadas.':ping.error||'invalid_ping_response',http:ping.http,dispatchEnabled:false},502);
  const [balance,ff,sus]=await Promise.all([
   read(key,'/api/v1/balance'),
   read(key,'/api/v1/catalog?family=free-fire&region=LATAM&limit=200'),
   read(key,'/api/v1/catalog?q=Super%20Sus&limit=200')
  ]);
  const available=balance.ok&&safePrice(balance.data?.available_balance);
  return json({connected:true,mode:key.mode,authentication:key.auth,dispatchEnabled:false,balance:balance.ok?(available!==false&&available!==null?{ok:true,available_balance:available,held_balance:safePrice(balance.data?.held_balance),currency:balance.data?.currency}:{ok:false,error:'invalid_balance_response'}):balance,freeFire:summarizeCatalog(ff),superSus:summarizeCatalog(sus)});
 }catch{return json({connected:false,dispatchEnabled:false,error:'diagnostic_failed'},502)}
}
