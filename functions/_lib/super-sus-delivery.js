import {credential,read} from '../api/hexz.js';
import {hexzSettings,hexzCost} from './hexz-diamonds.js';
import {superSusRetail,superSusVerificationProduct,superSusValidationResult} from './super-sus-retail.js';
export const SUS_BASE=900001;
export const isSusId=id=>Number.isSafeInteger(id)&&id>=SUS_BASE&&id<SUS_BASE+12;
export const susProduct=id=>isSusId(id)?superSusRetail([],{includeRetired:true}).find(p=>p.id===id)||null:null;
export function susId(name){return superSusRetail([]).find(p=>p.name===name)?.id??null}
const usd=v=>typeof v==='string'&&/^\d{1,8}\.\d{4}$/.test(v)?Number(v.replace('.','')):null;
// Owner-approved 8% minimum gross margin only on the 7,000 Goldstar package; retain 10% elsewhere.
const susCostLimit=product=>Math.floor(product.cents*(product.id===900006?92:90)/100);
export function susQuote(items,balance,product,rate){
 const pid=superSusVerificationProduct(items,product.name);
 const p=pid&&items.find(x=>x.product_id===pid);
 if(!p||p.currency!=='USD'||p.in_stock!==true||p.min_quantity!==1||p.max_quantity!==1)return null;
 const cost=hexzCost(p.price,rate),units=usd(p.price);
 if(!cost||!units||balance===null||balance<units||cost>susCostLimit(product))return null;
 return {pid,cost,rate};
}
export async function susSchema(db){
 await db.batch([
 db.prepare("CREATE TABLE IF NOT EXISTS super_sus_orders (order_id TEXT PRIMARY KEY REFERENCES yape_orders(id), product_id INTEGER NOT NULL, hexz_product_id TEXT NOT NULL, rate INTEGER NOT NULL, quoted_cent INTEGER NOT NULL)"),
 db.prepare("CREATE TABLE IF NOT EXISTS hexz_order_cost_basis (order_id TEXT PRIMARY KEY,rate INTEGER NOT NULL,quoted_cent INTEGER NOT NULL)")
 ]);
}
// Public checkout for configured products only; keep the explicit emergency stop and payment checks.
export async function susMode(env,owner,productId){
 if(env.YAPE_CHECKOUT_ENABLED!=='true'||env.YAPE_AUTO_ENABLED==='false'||typeof env.YAPE_WEBHOOK_SECRET!=='string'||env.YAPE_WEBHOOK_SECRET.length<32)return false;
 if(env.SUPER_SUS_CHECKOUT_ENABLED==='false')return false;
 return superSusRetail([]).some(p=>p.id===productId);
}
export async function susMarket(env,product,rate){
 const key=credential(env.HEXZ_API_KEY);if(key?.mode!=='live')return null;
 const [catalog,balance]=await Promise.all([read(key,'/api/v1/catalog?q=Super%20Sus&limit=200'),read(key,'/api/v1/balance')]);
 if(!catalog.ok||!Array.isArray(catalog.data?.items)||catalog.data.pagination?.next_cursor||!balance.ok||balance.data?.currency!=='USD')return null;
 const q=susQuote(catalog.data.items,usd(balance.data.available_balance),product,rate);
 return q?{...q,key}:null;
}
export async function susValidate(q,id){
 const result=await read(q.key,'/api/v1/player/validate',{product_id:q.pid,target_payload:{player_id:id}});
 return result.ok?superSusValidationResult(result.data):null;
}
export async function susPreflightDetail(env,product,id,rate=null){
 const settings=await hexzSettings(env.DB);const fx=rate??settings.rate;
 if(!Number.isSafeInteger(fx)||fx<10000||fx>100000)return {error:'RATE'};
 const key=credential(env.HEXZ_API_KEY);if(key?.mode!=='live')return {error:'CONNECTION'};
 const [catalog,balance]=await Promise.all([read(key,'/api/v1/catalog?q=Super%20Sus&limit=200'),read(key,'/api/v1/balance')]);
 if(!catalog.ok||!Array.isArray(catalog.data?.items)||catalog.data.pagination?.next_cursor)return {error:'CATALOG'};
 const pid=superSusVerificationProduct(catalog.data.items,product.name),p=pid&&catalog.data.items.find(x=>x.product_id===pid);
 if(!p||p.currency!=='USD'||p.min_quantity!==1||p.max_quantity!==1)return {error:'OFFER'};
 if(p.in_stock!==true)return {error:'STOCK'};
 if(!balance.ok||balance.data?.currency!=='USD'||usd(balance.data.available_balance)===null)return {error:'BALANCE_CHECK'};
 const cost=hexzCost(p.price,fx),units=usd(p.price);
 if(!cost||!units)return {error:'PRICE'};
 if(usd(balance.data.available_balance)<units)return {error:'BALANCE'};
 if(cost>susCostLimit(product))return {error:'MARGIN'};
 const q=susQuote(catalog.data.items,usd(balance.data.available_balance),product,fx);
 if(!q)return {error:'OFFER'};
 const quote={...q,key};
 let v=await susValidate(quote,id);
 for(let i=0;i<2&&v?.status==='unverified'&&v.reason==='checking'&&v.retryAfter<=5;i++){
  await new Promise(resolve=>setTimeout(resolve,Math.max(1,v.retryAfter)*1000));
  v=await susValidate(quote,id);
 }
 return v?.status==='valid'?{quote:{...quote,name:v.name}}:{error:v?.status==='invalid'?'PLAYER_INVALID':'PLAYER_UNCONFIRMED'};
}
export async function susPreflight(env,product,id,rate=null){
 return (await susPreflightDetail(env,product,id,rate)).quote??null;
}
const reply=(b,status=200)=>Response.json(b,{status,headers:{'Cache-Control':'no-store'}});
export async function dispatchSus(env,o){
 await susSchema(env.DB);
 const snap=await env.DB.prepare('SELECT * FROM super_sus_orders WHERE order_id=? AND product_id=?').bind(o.id,o.product_id).first();
 const product=susProduct(o.product_id);
 if(!snap||!product||o.cents!==product.cents||!/^\d{1,24}$/.test(o.player_id))return reply({error:'Pedido Super Sus no coincide con su registro.'},409);
 const prior=await env.DB.prepare('SELECT state FROM ciru_dispatch WHERE order_id=?').bind(o.id).first();
 if(prior)return reply({ok:true,state:prior.state});
 const q=await susPreflight(env,product,o.player_id,snap.rate);
 if(!q||q.pid!==snap.hexz_product_id||q.cost>snap.quoted_cent)return reply({error:'Hexz sin saldo, stock, nombre o costo confirmado. Pedido conservado.'},409);
 const reference='hexz-'+o.id;
 const [claim]=await env.DB.batch([
 env.DB.prepare("INSERT OR IGNORE INTO ciru_dispatch(order_id,reference,provider_id,quantity,state,updated) SELECT id,?,?,1,'sending',? FROM yape_orders WHERE id=? AND status='paid' AND payment_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM ciru_emergency_pause WHERE id=1 AND paused=1) AND NOT EXISTS(SELECT 1 FROM store_maintenance WHERE id=1 AND enabled=1)").bind(reference,'hexz:'+q.pid,Date.now(),o.id),
 env.DB.prepare("INSERT OR IGNORE INTO hexz_order_cost_basis(order_id,rate,quoted_cent) SELECT order_id,?,? FROM ciru_dispatch WHERE order_id=? AND reference=? AND changes()=1").bind(snap.rate,q.cost,o.id,reference)
 ]);
 if(claim.meta.changes!==1)return reply({error:'Pedido ya reclamado o envíos suspendidos.'},409);
 try{
 const r=await read(q.key,'/api/v1/orders',{items:[{catalog_item_id:q.pid,quantity:1,target_payload:{player_id:o.player_id}}],note:reference,on_failure:'refund'},reference);
 const remote=r.data?.order;
 if(!r.ok||typeof remote?.id!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(remote.id))throw Error('uncertain');
 await env.DB.prepare("UPDATE ciru_dispatch SET state='submitted',remote_id=?,remote_state=?,updated=? WHERE order_id=? AND reference=? AND state='sending'").bind(remote.id,String(remote.status||'confirmed').slice(0,80),Date.now(),o.id,reference).run();
 return reply({ok:true,state:'submitted',id:remote.id,reference});
 }catch{
 await env.DB.prepare("UPDATE ciru_dispatch SET state='needs_review',updated=? WHERE order_id=? AND reference=? AND state='sending'").bind(Date.now(),o.id,reference).run();
 return reply({error:'Resultado Hexz incierto. No repetir sin reconciliar.',reference},502);
 }
}
