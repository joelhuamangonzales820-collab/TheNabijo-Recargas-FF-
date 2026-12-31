import {robloxAgeGroup,robuxAmount} from '../_lib/roblox-age.js';
import {ownerSession} from './ciru.js';
import {BLOOD_CATALOG_PATH,bloodOwnerCatalog} from '../_lib/blood-strike-catalog.js';

// Hexz API v1: owner diagnostic and strictly sandbox-only order test. No live routing.
const HOST='https://distribution.hexzrecargas.com';
const ALLOWED_ORIGINS=new Set(['https://thenabijo.pages.dev','https://thenabijostore.com']);
const enc=new TextEncoder();
const hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');
const json=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow'}});
// Prefer the documented signed format; for an otherwise plausible complete key,
// let Hexz validate the documented Bearer format rather than reject locally.
export function credential(value){
 let key=typeof value==='string'?value.trim():'';
 if((key.startsWith('"')&&key.endsWith('"'))||(key.startsWith("'")&&key.endsWith("'")))key=key.slice(1,-1).trim();
 key=key.replace(/^Bearer\s+/i,'').trim();
 if(!/^hxd_(live|test)_[A-Za-z0-9_-]+$/.test(key)||key.length>512)return null;
 const mode=key.startsWith('hxd_test_')?'test':'live';
 const prefix=key.slice(0,-44),secret=key.slice(-43);
 if(/^hxd_(live|test)_[A-Za-z0-9_-]+$/.test(prefix)&&key.slice(-44,-43)==='_'&&/^[A-Za-z0-9_-]{43}$/.test(secret))return {prefix,secret,mode,auth:'hmac'};
 return {key,mode,auth:'bearer'};
}
export async function read(key,path,body,idem){
 const method=body===undefined?'GET':'POST',raw=body===undefined?'':JSON.stringify(body);
 const headers={Accept:'application/json','Content-Type':'application/json'};
 if(idem)headers['Idempotency-Key']=idem;
 if(key.auth==='hmac'){
  const timestamp=String(Math.floor(Date.now()/1000));
  const nonce=crypto.randomUUID().replace(/-/g,'');
  const digest=hex(await crypto.subtle.digest('SHA-256',enc.encode(raw)));
  const signingKey=await crypto.subtle.importKey('raw',enc.encode(key.secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const signature=hex(await crypto.subtle.sign('HMAC',signingKey,enc.encode([timestamp,nonce,method,path,digest].join('\n'))));
  Object.assign(headers,{'X-Hexz-Key':key.prefix,'X-Hexz-Timestamp':timestamp,'X-Hexz-Nonce':nonce,'X-Hexz-Signature':signature});
 }else headers.Authorization='Bearer '+key.key;
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),10000);
 try{
  const r=await fetch(HOST+path,{method,body:body===undefined?undefined:raw,redirect:'manual',signal:controller.signal,headers});
  if(r.status>=300&&r.status<400)return {ok:false,http:r.status,error:'unexpected_redirect'};
  let data;try{data=await r.json()}catch{return {ok:false,http:r.status,error:'non_json_response'}}
  if(!r.ok||data?.error)return {ok:false,http:r.status,error:typeof data?.error?.code==='string'&&/^[a-z0-9_]{1,80}$/.test(data.error.code)?data.error.code:'provider_error',requestId:typeof data?.error?.request_id==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(data.error.request_id)?data.error.request_id:undefined};
  return {ok:true,data};
 }catch{return {ok:false,error:controller.signal.aborted?'timeout':'network_error'}}finally{clearTimeout(timer)}
}
const safePrice=value=>typeof value==='string'&&/^-?\d+\.\d{4}$/.test(value)?value:null;
function summarizeCatalog(result){
 if(!result.ok)return result;
 if(!Array.isArray(result.data?.items))return {ok:false,error:'invalid_catalog_response'};
 return {ok:true,products:result.data.items.map(p=>({product_id:p.product_id,sku:p.sku,name:p.name,family_id:p.family_id,region:p.region,section:p.section,price:safePrice(p.price),currency:p.currency,in_stock:p.in_stock,available_stock:p.available_stock,min_quantity:p.min_quantity,max_quantity:p.max_quantity,requires_target:p.requires_target===true,target_fields:Array.isArray(p.target_fields)?p.target_fields.slice(0,8).map(f=>typeof f==='string'?f.slice(0,80):{key:String(f?.key??f?.name??'').slice(0,80),label:String(f?.label??'').slice(0,80)}):[]})),hasMore:!!result.data.pagination?.next_cursor};
}
// Explicit SKUs from the owner's Hexz portal. No automatic substitution of duplicate offers.
export const DIAMOND_PORTAL_SKUS=[[110,'HX-UFSNHD3F'],[341,'HX-KNP9EVXR'],[572,'HX-5HU3ZF5N'],[1166,'HX-BCVYNZD3'],[2398,'HX-NVMGP872'],[6160,'HX-UJX3MDN5']];
function diamondPlan(result){
 const products=Array.isArray(result.data?.items)&&result.ok?result.data.items:[];
 return DIAMOND_PORTAL_SKUS.map(([diamonds,sku])=>{
  const matches=products.filter(p=>p.sku===sku&&p.family_id==='free-fire'&&p.region==='LATAM'&&p.section==='recharge'&&p.min_quantity===1&&p.max_quantity===1);
  const p=matches.length===1?matches[0]:null;
  return {diamonds,sku,mapped:!!p,price:p?safePrice(p.price):null,currency:p?.currency??null,in_stock:p?.in_stock===true};
 });
}
export async function onRequest({request,env}){
 const url=new URL(request.url);
 if(!ALLOWED_ORIGINS.has(url.origin)||!await ownerSession(request,env))return json({error:'Acceso restringido al propietario'},403);
 if(!['GET','POST'].includes(request.method))return json({error:'Método no permitido'},405);
 if(request.method==='POST'&&request.headers.get('Origin')!==new URL(request.url).origin)return json({error:'Origen no autorizado'},403);
 const rawKey=env.HEXZ_API_KEY;
 if(typeof rawKey!=='string'||!rawKey.trim())return json({connected:false,error:'HEXZ_API_KEY no disponible en este despliegue. Revisa el secreto de Producción en Cloudflare.',dispatchEnabled:false},503);
 const key=credential(rawKey);
 if(!key)return json({connected:false,error:'El secreto existe, pero no empieza con hxd_live_ o hxd_test_ en un formato válido. Copia la llave API completa, no su ID ni el secreto de webhook.',dispatchEnabled:false},503);
 try{
  const {hexzSettings,setHexzSettings,hexzMarket,hexzQuote}=await import('../_lib/hexz-diamonds.js');
  // Owner-only read-only profile diagnostics, no orders or payments.
  if(request.method==='GET'&&url.searchParams.has('profileProbe')){
   const playerId=url.searchParams.get('profileProbe');
   if(key.mode!=='live'||!/^\d{5,20}$/.test(playerId||''))return json({error:'ID inválido'},400);
   const cat=await read(key,'/api/v1/catalog?family=free-fire&region=LATAM&limit=200');
   const matches=cat.ok&&Array.isArray(cat.data?.items)?cat.data.items.filter(p=>p.sku===DIAMOND_PORTAL_SKUS[2][1]&&p.family_id==='free-fire'&&p.region==='LATAM'&&p.section==='recharge'&&p.min_quantity===1&&p.max_quantity===1):[];
   if(matches.length!==1)return json({error:'No se confirmó el paquete',catalogOk:cat.ok,matching:matches.length});
   const v=await read(key,'/api/v1/player/validate',{product_id:matches[0].product_id,target_payload:{player_id:playerId}});
   const profile=await import('./player.js');
   const fields=[];
   function inspect(value,path='',depth=0){if(depth>6||fields.length>=100)return;
    if(value&&typeof value==='object'){for(const [k,x] of Object.entries(value).slice(0,40)){if(!/key|token|secret|authorization|credential|password|session/i.test(k))inspect(x,path?path+'.'+k:k,depth+1)}return}
    if(typeof value==='string'){let sample=typeof value==='string'&&value.length<250?value:'[long string]';if(/^https?:/i.test(sample)){try{const u=new URL(sample);sample=u.origin+u.pathname}catch{sample='[url]'}}fields.push({path,type:'string',sample});}else fields.push({path,type:typeof value,sample:value});
   }
   inspect(v.data);
   const extra=profile.playerExtras(v.data);const helper=await profile.hexzVerifyProfile(env,{id:3,category:'diamonds',name:'572 diamantes'},playerId);
   let cached=null;try{const row=await env.DB.prepare('SELECT data FROM player_cache WHERE id=?').bind(playerId).first();if(row){const x=JSON.parse(row.data);cached={source:x.source,region:x.region,avatarCount:x.avatarUrls?.length,bannerCount:x.bannerUrls?.length}}}catch{}
   return json({ok:v.ok,error:v.error,helperStatus:helper.status,paginated:!!cat.data?.pagination?.next_cursor,fields,normalized:{avatarCount:extra.avatarUrls.length,bannerCount:extra.bannerUrls.length},cached});
  }

  if(request.method==='POST'&&url.searchParams.get('settings')==='1'){
   let b;try{const raw=await request.text();if(raw.length>256)return json({error:'Solicitud demasiado larga'},400);b=JSON.parse(raw)}catch{return json({error:'Solicitud inválida'},400)}
   if(b?.confirmed!==true||!['off','pilot','all'].includes(b.mode)||!Number.isSafeInteger(b.rate)||b.rate<10000||b.rate>100000)return json({error:'Confirma el modo y la tasa real de soles por USD.'},400);
   if(b.mode!=='off'){
    if(key.mode!=='live'||env.YAPE_CHECKOUT_ENABLED!=='true')return json({error:'Requiere llave real y pagos habilitados.'},409);
    const market=await hexzMarket(env);
    if(!market||market.available<=0)return json({error:'Hexz sin conexión o saldo disponible.'},409);
    if(b.mode==='all'){
     const done=await env.DB.prepare("SELECT 1 FROM ciru_dispatch d JOIN ciru_diamond_orders s ON s.order_id=d.order_id JOIN yape_orders o ON o.id=d.order_id WHERE d.reference LIKE 'hexz-%' AND s.diamond_amount=110 AND d.state='delivered' AND o.status='delivered' LIMIT 1").first();
     if(!done)return json({error:'Primero completa una recarga real de 110 diamantes.'},409);
    }
    const {catalog,stockState}=await import('./catalog.js');
    const products=await catalog(env.DB),p=products.find(x=>x.id===1&&x.active===1&&x.category==='diamonds'&&x.name==='110 diamantes');
    if(!p||(await stockState(env.DB)).has('diamonds'))return json({error:'Paquete piloto o categoría de diamantes desactivado.'},409);
    await env.DB.prepare('CREATE TABLE IF NOT EXISTS ciru_price_settings (category TEXT PRIMARY KEY, margin INTEGER NOT NULL)').run();
    const row=await env.DB.prepare("SELECT margin FROM ciru_price_settings WHERE category='diamonds'").first();
    if(!hexzQuote(market,110,b.rate,p.cents,row?.margin??10))return json({error:'El paquete piloto no tiene saldo, stock o un precio dentro del límite de US$3.'},409);
   }
   await setHexzSettings(env.DB,b.mode,b.rate);
   return json({ok:true,settings:await hexzSettings(env.DB)});
  }
  if(request.method==='POST'||url.searchParams.has('sandboxOrder')){
   // Fail closed before any sandbox order action when a live key is configured.
   if(key.mode!=='test')return json({error:'Pruebas bloqueadas: se requiere una llave hxd_test_.'},403);
   if(request.method==='GET'){
    const id=url.searchParams.get('sandboxOrder');
    if(!/^[A-Za-z0-9_-]{1,128}$/.test(id||''))return json({error:'ID inválido'},400);
    const result=await read(key,'/api/v1/orders/'+encodeURIComponent(id));
    return result.ok&&result.data?.order?json({ok:true,order:result.data.order}):json({error:result.error||'Respuesta inválida'},502);
   }
   let payload;try{const raw=await request.text();if(raw.length>512)return json({error:'Solicitud demasiado larga'},400);payload=JSON.parse(raw)}catch{return json({error:'Solicitud inválida'},400)}
   if(payload?.action!=='sandbox-test'||payload.confirmed!==true||typeof payload.productId!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(payload.productId))return json({error:'Selecciona un producto y confirma la prueba.'},400);
   const catalog=await read(key,'/api/v1/catalog?family=free-fire&region=LATAM&limit=200');
   const p=catalog.ok&&catalog.data?.items?.find(x=>x.product_id===payload.productId&&x.family_id==='free-fire'&&x.region==='LATAM'&&x.section==='recharge'&&x.in_stock===true&&x.min_quantity===1&&x.max_quantity===1);
   if(!p)return json({error:catalog.error||'Producto de prueba no disponible'},409);
   const target={player_id:'123456789'};
   const validation=await read(key,'/api/v1/player/validate',{product_id:p.product_id,target_payload:target});
   if(!validation.ok||validation.data?.status!=='valid')return json({error:validation.error||'Validación de jugador simulado no completada'},502);
   // A fixed key per product makes button retries safe even after a timeout.
   const idem='thenabijo-sandbox-v1-'+hex(await crypto.subtle.digest('SHA-256',enc.encode(p.product_id))).slice(0,40);
   const result=await read(key,'/api/v1/orders',{items:[{catalog_item_id:p.product_id,quantity:1,target_payload:target}],note:'TheNabijo sandbox test',on_failure:'refund'},idem);
   if(!result.ok||!result.data?.order)return json({error:result.error||'Respuesta inválida; repite el mismo producto para recuperar el pedido.'},502);
   return json({ok:true,sandbox:true,validation:{status:validation.data.status,player:validation.data.player?.name||null},order:result.data.order});
  }
  const ping=await read(key,'/api/v1/ping');
  if(!ping.ok||ping.data?.ok!==true)return json({connected:false,mode:key.mode,authentication:key.auth,error:ping.error==='invalid_api_key'?'Hexz rechazó la llave (401). Revisa si está activa, completa y si exige solo solicitudes firmadas.':ping.error||'invalid_ping_response',http:ping.http,requestId:ping.requestId,dispatchEnabled:false},502);
  const [balance,ff,sus,roblox,blood]=await Promise.all([
   read(key,'/api/v1/balance'),
   read(key,'/api/v1/catalog?family=free-fire&region=LATAM&limit=200'),
   read(key,'/api/v1/catalog?q=Super%20Sus&limit=200'),
   read(key,'/api/v1/catalog?q=Roblox&region=GLOBAL&limit=200'),
   read(key,BLOOD_CATALOG_PATH)
  ]);
  const available=balance.ok&&safePrice(balance.data?.available_balance);
  const settings=await hexzSettings(env.DB);
  return json({connected:true,mode:key.mode,authentication:key.auth,dispatchEnabled:key.mode==='live'&&settings.mode!=='off',settings,balance:balance.ok?(available!==false&&available!==null?{ok:true,available_balance:available,held_balance:safePrice(balance.data?.held_balance),currency:balance.data?.currency}:{ok:false,error:'invalid_balance_response'}):balance,freeFire:summarizeCatalog(ff),superSus:summarizeCatalog(sus),roblox:summarizeCatalog(roblox.ok&&Array.isArray(roblox.data?.items)?{...roblox,data:{...roblox.data,items:roblox.data.items.filter(p=>p.region==='GLOBAL'&&robloxAgeGroup(p.name,p.section)==='18plus'&&robuxAmount(p.name)!==null&&(String(p.family_id||'').toLowerCase()==='roblox'||String(p.family_name||'').trim().toLowerCase()==='roblox'))}}:roblox),bloodStrike:summarizeCatalog(bloodOwnerCatalog(blood)),diamondPlan:diamondPlan(ff)});
 }catch{return json({connected:false,dispatchEnabled:false,error:'diagnostic_failed'},502)}
}

