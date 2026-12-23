import {robloxCompletionChecks,robloxReferenceOK,robloxReferenceStatus} from '../_lib/roblox-completion.js';
import {ownerSession,emergencyPaused} from './ciru.js';
import {maintenanceEnabled} from '../_lib/maintenance.js';
import {credential,read} from './hexz.js';
import {selectRobloxOffer,lookupRoblox} from './roblox-player.js';
const USER='Nathanael_2203',REF='roblox-owner-pilot-100-v1',MAX_USD=9000;
const reply=(b,status=200)=>Response.json(b,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
const units=s=>typeof s==='string'&&/^\d{1,8}\.\d{4}$/.test(s)?Number(s.replace('.','')):null;
export function pilotOutcome(o,id,pid){
 if(!o||o.id!==id||!robloxReferenceOK(o,REF))return 'needs_review';
 if(['confirmed','processing'].includes(o.status))return o.status;
 if(['failed','cancelled','partially_completed'].includes(o.status))return o.status;
 const item=Array.isArray(o.items)&&o.items.length===1?o.items[0]:null;
 if(Object.values(robloxCompletionChecks(o,id,pid,REF)).every(Boolean))return 'completed';
 return 'needs_review';
}
export async function onRequestPost({request,env}){
 if(!['https://thenabijo.pages.dev','https://thenabijostore.com'].includes(new URL(request.url).origin)||(!['https://thenabijo.pages.dev','https://thenabijostore.com'].includes(new URL(request.url).origin)||request.headers.get('Origin')!==new URL(request.url).origin)||!await ownerSession(request,env))return reply({error:'Acceso restringido.'},403);
 if(!env.DB)return reply({error:'Base de datos no disponible.'},503);
 let b;try{const raw=await request.text();if(raw.length>700)throw Error();b=JSON.parse(raw)}catch{return reply({error:'Solicitud inválida.'},400)}
 if(!['status','prepare','send'].includes(b?.action))return reply({error:'Acción inválida.'},400);
 try{
  const db=env.DB;
  await db.prepare("CREATE TABLE IF NOT EXISTS roblox_owner_pilot (id TEXT PRIMARY KEY, product_id TEXT NOT NULL, account_id INTEGER NOT NULL, price TEXT NOT NULL, state TEXT NOT NULL, remote_id TEXT, created INTEGER NOT NULL)").run();
  const prior=await db.prepare('SELECT * FROM roblox_owner_pilot WHERE id=?').bind(REF).first();
  const key=credential(env.HEXZ_API_KEY);
  if(b.action==='status'||prior){
   if(!prior)return reply({state:'not_started'});
   if(!prior.remote_id||key?.mode!=='live')return reply({state:prior.state,reference:REF,remoteId:prior.remote_id,price:prior.price,message:'No repitas la compra. Si el resultado es incierto, revisa el registro privado de la API con esta referencia.'});
   const r=await read(key,'/api/v1/orders/'+encodeURIComponent(prior.remote_id));
   if(!r.ok)return reply({state:prior.state,remoteId:prior.remote_id,reference:REF,message:'No se pudo consultar el estado actual. No repitas.'});
   const o=r.data?.order,state=pilotOutcome(o,prior.remote_id,prior.product_id);
   await db.prepare('UPDATE roblox_owner_pilot SET state=? WHERE id=?').bind(state,REF).run();
   return reply({state,reference:REF,remoteId:prior.remote_id,quotedPrice:prior.price,total:o?.total_amount??null,partial:o?.items?.[0]?.partial_delivery??null,refund:o?.items?.[0]?.refund?.amount??null,providerStatus:o?.status??null,providerReferenceCode:o?.reference_code??null,referenceCheck:robloxReferenceStatus(o,REF),lineStatus:o?.items?.[0]?.status??null,deliveredQuantity:o?.items?.[0]?.delivered_quantity??null,completionChecks:robloxCompletionChecks(o,prior.remote_id,prior.product_id,REF),failureCode:o?.items?.[0]?.failure?.code??null,statusReason:o?.status_reason?.code??null});
  }
  if(env.ROBLOX_CHECKOUT_ENABLED==='false'||await emergencyPaused(db)||await maintenanceEnabled(db))return reply({error:'Prueba bloqueada por mantenimiento o pausa de seguridad.'},409);
  if(key?.mode!=='live')return reply({error:'Conexión real no disponible.'},409);
  const [cat,bal,profile]=await Promise.all([read(key,'/api/v1/catalog?q=Roblox&region=GLOBAL&limit=200'),read(key,'/api/v1/balance'),lookupRoblox(USER).catch(()=>null)]);
  if(!cat.ok||!Array.isArray(cat.data?.items)||cat.data.pagination?.next_cursor||!bal.ok||bal.data?.currency!=='USD')return reply({error:'Catálogo o saldo no confirmado.'},409);
  const offer=selectRobloxOffer(cat.data.items,100),p=offer&&cat.data.items.find(x=>x.product_id===offer.id),price=units(p?.price),available=units(bal.data.available_balance);
  const details={product:p?.name??null,sku:p?.sku??null,price:p?.price??null,currency:p?.currency??null,availableBalance:bal.data.available_balance??null,inStock:p?.in_stock??null,availableStock:p?.available_stock??null,minQuantity:p?.min_quantity??null,maxQuantity:p?.max_quantity??null,limitUSD:'0.9000'};
  const reject=(code,error)=>reply({state:'blocked',code,error,details,charged:false},409);
  if(!p)return reject('PRODUCT_NOT_MAPPED','El paquete exacto de 100 Robux no coincide con el catálogo.');
  if(p.currency!=='USD')return reject('CURRENCY','Moneda del proveedor no confirmada.');
  if(p.in_stock!==true)return reject('OUT_OF_STOCK','El paquete no está disponible en este momento.');
  if(!Number.isSafeInteger(p.min_quantity)||!Number.isSafeInteger(p.max_quantity)||p.min_quantity!==1||p.max_quantity<1)return reject('QUANTITY','El proveedor no confirma que se pueda comprar una unidad.');
  if(!price)return reject('PRICE_FORMAT','No se pudo interpretar el precio del proveedor.');
  if(price>MAX_USD)return reject('PRICE_LIMIT','El precio actual supera el límite de prueba de USD 0.90.');
  if(available===null)return reject('BALANCE_FORMAT','No se pudo interpretar el saldo disponible.');
  if(available<price)return reject('INSUFFICIENT_BALANCE','El saldo disponible es inferior al costo del paquete.');
  if(!profile||!Number.isSafeInteger(profile.id)||profile.id<=0||profile.username?.toLowerCase()!==USER.toLowerCase())return reply({error:'No se pudo localizar el perfil oficial de la cuenta de prueba.'},409);
  const v=await read(key,'/api/v1/player/validate',{product_id:p.product_id,target_payload:{[offer.field]:USER}});
  const validation=v.data;
  if(!v.ok||!(validation?.status==='valid'||validation?.status==='unverified'&&validation.reason==='not_supported'))return reply({error:'La comprobación del proveedor no permite realizar esta prueba.'},409);
  const profileUrl='https://www.roblox.com/users/'+profile.id+'/profile';
  if(b.action==='prepare')return reply({state:'ready',username:USER,name:profile.identityConfirmed?profile.name:null,profileUrl,accountId:profile.id,price:p.price,providerValidated:validation.status==='valid',identityConfirmed:profile.identityConfirmed===true});
  if(b.confirmed!==true||b.eligible!==true||b.accountId!==profile.id||b.expectedPrice!==p.price||b.username!==USER)return reply({error:'Revisa el perfil, precio y requisitos antes de confirmar.'},409);
  // Only one real supplier submission, even on concurrent requests. No customer funds.
  const claim=await db.prepare("INSERT OR IGNORE INTO roblox_owner_pilot(id,product_id,account_id,price,state,created) VALUES(?,?,?,?,'sending',?)").bind(REF,p.product_id,profile.id,p.price,Date.now()).run();
  if(claim.meta.changes!==1)return reply({error:'Prueba ya iniciada. Consulta su estado.'},409);
  try{
   const r=await read(key,'/api/v1/orders',{items:[{catalog_item_id:p.product_id,quantity:1,target_payload:{[offer.field]:USER}}],note:REF,on_failure:'refund'},REF);
   const o=r.data?.order;
   if(!r.ok||typeof o?.id!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(o.id))throw Error('uncertain');
   await db.prepare("UPDATE roblox_owner_pilot SET state='submitted',remote_id=? WHERE id=? AND state='sending'").bind(o.id,REF).run();
   return reply({state:'submitted',remoteId:o.id,reference:REF,quotedPrice:p.price,message:'Pedido recibido por el proveedor. Consulta el estado; no lo repitas.'});
  }catch{
   await db.prepare("UPDATE roblox_owner_pilot SET state='needs_review' WHERE id=? AND state='sending'").bind(REF).run();
   return reply({state:'needs_review',reference:REF,message:'Resultado incierto. No repitas la compra; consulta el registro privado del proveedor.'},502);
  }
 }catch{return reply({error:'No se pudo completar la prueba. Consulta el estado antes de repetir.'},503)}
}
