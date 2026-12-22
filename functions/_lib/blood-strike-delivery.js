import {credential,read} from '../api/hexz.js';
import {hexzSettings,hexzCost} from './hexz-diamonds.js';
import {BLOOD_CATALOG_PATH} from './blood-strike-catalog.js';
import {validBloodId,selectBloodVerificationOffer,bloodValidationResult} from './blood-strike-player.js';
// Stable product IDs, integer PEN cents, exact eight owner-approved offers.
const entries=Object.freeze([
 {id:930001,key:'105',name:'105 Gold',cents:280},
 {id:930002,key:'320',name:'320 Gold',cents:835},
 {id:930003,key:'540',name:'540 Gold',cents:1390},
 {id:930004,key:'1100',name:'1100 Gold',cents:2780},
 {id:930005,key:'2260',name:'2260 Gold',cents:5550},
 {id:930006,key:'5800',name:'5800 Gold',cents:13850},
 {id:930007,key:'elite',name:'Strike Pass Elite',cents:1200},
 {id:930008,key:'premium',name:'Strike Pass Premium',cents:2730}
].map(Object.freeze));
export const bloodRetail=()=>entries;
export const bloodProduct=id=>entries.find(p=>p.id===id)||null;
// Existing orders keep the exact previously accepted price; new checkout uses only bloodProduct.
const previousEntries=Object.freeze(entries.map((p,i)=>Object.freeze({...p,cents:[280,860,1430,2850,5720,14300,1200,2730][i]})));
export function bloodOrderProduct(id,cents){
 const p=bloodProduct(id);
 return p?.cents===cents?p:previousEntries.find(x=>x.id===id&&x.cents===cents)||null;
}
export const isBloodId=id=>bloodProduct(id)!==null;
// The owner confirmed a real completed 105 Gold delivery and authorized public sales.
// The environment kill switch and payment/provider guards still apply.
const publicSales=true;
export function bloodMode(env,owner,productId){
 return !!bloodProduct(productId)&&(publicSales||owner===true)&&
  env.BLOOD_STRIKE_CHECKOUT_ENABLED!=='false'&&env.YAPE_CHECKOUT_ENABLED==='true'&&env.YAPE_AUTO_ENABLED!=='false'&&typeof env.YAPE_WEBHOOK_SECRET==='string'&&env.YAPE_WEBHOOK_SECRET.length>=32;
}
export function bloodCheckoutInput(body){
 const p=bloodProduct(body?.productId);
 return p&&body.game==='blood-strike'&&body.quantity===1&&validBloodId(body.playerId)&&body.expectedBaseCents===p.cents?p:null;
}
const usd=v=>typeof v==='string'&&/^\d{1,8}\.\d{4}$/.test(v)?Number(v.replace('.','')):null;
export function bloodQuote(items,balance,product,id,rate){
 if(!product||bloodOrderProduct(product.id,product.cents)!==product||!validBloodId(id))return null;
 const pid=selectBloodVerificationOffer(items,product.key,id),p=pid&&items.find(x=>x.product_id===pid);
 if(!p||p.currency!=='USD'||p.in_stock!==true||p.min_quantity!==1||p.max_quantity!==1)return null;
 const cost=hexzCost(p.price,rate),units=usd(p.price);
 // Reject a changed or unprofitable quote; never accept a client-provided cost.
 if(!cost||!units||!Number.isSafeInteger(balance)||balance<units||cost>Math.floor(product.cents*.9))return null;
 return {pid,cost,rate};
}
export async function bloodPreflight(env,product,id,rate=null){
 const settings=await hexzSettings(env.DB),fx=rate??settings.rate;
 if(!Number.isSafeInteger(fx)||fx<10000||fx>100000)return null;
 const key=credential(env.HEXZ_API_KEY);if(key?.mode!=='live')return null;
 const [catalog,balance]=await Promise.all([read(key,BLOOD_CATALOG_PATH),read(key,'/api/v1/balance')]);
 if(!catalog.ok||!Array.isArray(catalog.data?.items)||catalog.data.pagination?.next_cursor||!balance.ok||balance.data?.currency!=='USD')return null;
 const q=bloodQuote(catalog.data.items,usd(balance.data.available_balance),product,id,fx);
 if(!q)return null;
 async function validate(){
  const r=await read(key,'/api/v1/player/validate',{product_id:q.pid,target_payload:{player_id:id}});
  return r.ok?bloodValidationResult(r.data,q.pid):null;
 }
 let v=await validate();
 for(let i=0;i<2&&v?.status==='unverified'&&v.reason==='checking'&&v.retryAfter<=5;i++){
  await new Promise(resolve=>setTimeout(resolve,Math.max(1,v.retryAfter)*1000));v=await validate();
 }
 return v?.status==='valid'?{...q,key,name:v.name}:null;
}
export async function bloodSchema(db){
 await db.batch([
  db.prepare("CREATE TABLE IF NOT EXISTS blood_strike_orders (order_id TEXT PRIMARY KEY REFERENCES yape_orders(id), product_id INTEGER NOT NULL, hexz_product_id TEXT NOT NULL, rate INTEGER NOT NULL, quoted_cent INTEGER NOT NULL)"),
  db.prepare("CREATE TABLE IF NOT EXISTS hexz_order_cost_basis (order_id TEXT PRIMARY KEY,rate INTEGER NOT NULL,quoted_cent INTEGER NOT NULL)")
 ]);
}
const reply=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
export async function dispatchBlood(env,o){
 await bloodSchema(env.DB);
 const snap=await env.DB.prepare('SELECT * FROM blood_strike_orders WHERE order_id=? AND product_id=?').bind(o.id,o.product_id).first();
 const product=bloodOrderProduct(o.product_id,o.cents);
 if(!snap||!product||!validBloodId(o.player_id))return reply({error:'Pedido Blood Strike no coincide con su registro.'},409);
 const prior=await env.DB.prepare('SELECT state FROM ciru_dispatch WHERE order_id=?').bind(o.id).first();
 if(prior)return reply({ok:true,state:prior.state});
 const q=await bloodPreflight(env,product,o.player_id,snap.rate);
 if(!q||q.pid!==snap.hexz_product_id||q.cost>snap.quoted_cent)return reply({error:'Proveedor sin saldo, stock, nombre o costo confirmado. Pedido conservado.'},409);
 const reference='hexz-'+o.id;
 // Atomically claim exactly one paid, already reconciled local order. The remote
 // idempotency key is stable and uncertain submissions are never sent twice.
 const [claim]=await env.DB.batch([
  env.DB.prepare("INSERT OR IGNORE INTO ciru_dispatch(order_id,reference,provider_id,quantity,state,updated) SELECT id,?,?,1,'sending',? FROM yape_orders WHERE id=? AND product_id=? AND cents=? AND player_id=? AND status='paid' AND payment_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM ciru_emergency_pause WHERE id=1 AND paused=1) AND NOT EXISTS(SELECT 1 FROM store_maintenance WHERE id=1 AND enabled=1)").bind(reference,'hexz:'+q.pid,Date.now(),o.id,o.product_id,o.cents,o.player_id),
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
  return reply({error:'Resultado incierto. No repetir sin reconciliar.',reference},502);
 }
}
