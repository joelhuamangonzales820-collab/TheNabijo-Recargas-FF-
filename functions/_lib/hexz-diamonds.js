import {promoOrder,matchesPromoOrder} from './newyear-diamond-promo.js';
import {credential,read,DIAMOND_PORTAL_SKUS} from '../api/hexz.js';
import {settleReferralRewards} from './referrals.js';
const PREFIX='hexz:';
export const isHexzDiamond=id=>typeof id==='string'&&id.startsWith(PREFIX);
export async function hexzSettings(db){
 await db.prepare("CREATE TABLE IF NOT EXISTS hexz_diamond_settings (id INTEGER PRIMARY KEY CHECK(id=1), mode TEXT NOT NULL CHECK(mode IN ('off','pilot','all')), rate INTEGER NOT NULL CHECK(rate>=10000 AND rate<=100000))").run();
 // Owner explicitly requested all six diamond packages on Dec 11.
 // Promote an already enabled pilot once; never override an off mode or later admin edits.
 await db.prepare("CREATE TABLE IF NOT EXISTS catalog_migrations (name TEXT PRIMARY KEY)").run();
 if(!await db.prepare("SELECT 1 FROM catalog_migrations WHERE name='hexz-all-diamonds-dec11-v1'").first()){
  await db.batch([
   db.prepare("UPDATE hexz_diamond_settings SET mode='all' WHERE id=1 AND mode='pilot' AND NOT EXISTS(SELECT 1 FROM catalog_migrations WHERE name='hexz-all-diamonds-dec11-v1')"),
   db.prepare("INSERT OR IGNORE INTO catalog_migrations(name) VALUES('hexz-all-diamonds-dec11-v1')")
  ]);
 }
 const row=await db.prepare('SELECT mode,rate FROM hexz_diamond_settings WHERE id=1').first();
 return row||{mode:'off',rate:null};
}
export async function setHexzSettings(db,mode,rate){
 if(!['off','pilot','all'].includes(mode)||!Number.isSafeInteger(rate)||rate<10000||rate>100000)throw Error('Configuración inválida');
 await hexzSettings(db);
 await db.prepare('INSERT INTO hexz_diamond_settings(id,mode,rate) VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET mode=excluded.mode,rate=excluded.rate').bind(mode,rate).run();
}
export const routesHexz=(settings,amount)=>settings.mode==='all'&&DIAMOND_PORTAL_SKUS.some(x=>x[0]===amount)||settings.mode==='pilot'&&amount===110;
function usdUnits(value){
 if(typeof value!=='string'||!/^\d{1,8}\.\d{4}$/.test(value))return null;
 return Number(value.replace('.',''));
}
export function hexzCost(value,rate){
 const units=usdUnits(value);if(!units||!Number.isSafeInteger(rate)||rate<10000||rate>100000)return null;
 return Number((BigInt(units)*BigInt(rate)+999999n)/1000000n);
}
function liveKey(env){const key=credential(env.HEXZ_API_KEY);return key?.mode==='live'?key:null}
// Return a coarse availability diagnosis, never a key, supplier balance or private raw error.
export function classifyHexzMarket(catalog,balance){
 const failed=[catalog,balance].filter(r=>!r?.ok);
 if(failed.length){
  if(failed.some(r=>r?.error==='timeout'))return 'provider_timeout';
  if(failed.some(r=>r?.error==='network_error'))return 'provider_unreachable';
  if(failed.some(r=>r?.http===429))return 'provider_busy';
  if(failed.some(r=>[401,403].includes(r?.http)))return 'provider_connection_unavailable';
  return 'provider_error';
 }
 if(balance.data?.currency!=='USD'||!Array.isArray(catalog.data?.items)||usdUnits(balance.data.available_balance)===null)return 'provider_invalid_response';
 return 'verified';
}
export async function hexzMarketCheck(env,reader=read){
 const key=liveKey(env);if(!key)return {status:'provider_connection_unavailable',market:null};
 const [catalog,balance]=await Promise.all([reader(key,'/api/v1/catalog?family=free-fire&region=LATAM&limit=200'),reader(key,'/api/v1/balance')]);
 const status=classifyHexzMarket(catalog,balance);
 if(status!=='verified')return {status,market:null};
 return {status,market:{key,products:catalog.data.items,available:usdUnits(balance.data.available_balance)}};
}
export async function hexzMarket(env){return (await hexzMarketCheck(env)).market;}
// Owner-approved supplier reference prices (USD, four decimal places, Dec 10).
// Do not move the reference on each poll: gradual increases must also be caught.
const DIAMOND_REFERENCE_USD_UNITS=Object.freeze({110:7078,341:21185,572:34652,1166:66315,2398:131185,6160:334121});
const MAX_INCREASE_USD_UNITS=30000;
function matchingDiamond(market,amount){
 const sku=DIAMOND_PORTAL_SKUS.find(x=>x[0]===amount)?.[1];
 if(!market||!sku)return null;
 const matches=market.products.filter(p=>{const m=/^Free Fire ([\d.]+) Diamantes \+ ([\d.]+) Bono$/i.exec(String(p.name||'').trim());return !!m&&Number(m[1].replace(/\./g,''))+Number(m[2].replace(/\./g,''))===amount&&p.sku===sku&&p.family_id==='free-fire'&&p.region==='LATAM'&&p.section==='recharge'&&p.currency==='USD'&&p.min_quantity===1&&p.max_quantity===1});
 return matches.length===1?matches[0]:null;
}
export function hexzDiamondPriceExceeded(market,amount){
 const p=matchingDiamond(market,amount),units=usdUnits(p?.price),base=DIAMOND_REFERENCE_USD_UNITS[amount];
 return Number.isSafeInteger(units)&&Number.isSafeInteger(base)&&units-base>MAX_INCREASE_USD_UNITS;
}
// Read-only operational summary: never returns credentials or provider product IDs.
export function hexzHealthSummary(market){
 if(!market||!Number.isSafeInteger(market.available)||market.available<0||!Array.isArray(market.products))return {ok:false};
 const packages=DIAMOND_PORTAL_SKUS.map(([amount])=>{
  const p=matchingDiamond(market,amount),units=usdUnits(p?.price);
  return {amount,known:!!p&&Number.isSafeInteger(units)&&units>0,
   available:!!p&&p.in_stock===true&&p.available_stock!==0&&Number.isSafeInteger(units)&&units>0&&market.available>=units&&!hexzDiamondPriceExceeded(market,amount),
   priceExceeded:hexzDiamondPriceExceeded(market,amount)};
 });
 return {ok:true,balanceUnits:market.available,packages};
}
export async function operationsHexzStatus(env){
 if(!liveKey(env))return {ok:false,configured:false};
 try{return {...hexzHealthSummary(await hexzMarket(env)),configured:true}}
 catch{return {ok:false,configured:true}}
}
export function hexzQuote(market,amount,rate,sale,margin){
 if(!Number.isSafeInteger(sale)||sale<=0)return null;
 const p=matchingDiamond(market,amount);
 if(!p||p.in_stock!==true||p.available_stock===0||hexzDiamondPriceExceeded(market,amount))return null;
 const cost=hexzCost(p.price,rate),units=usdUnits(p.price);
 // Hexz diamonds use the owner's USD increase limit, not the retail-margin gate.
 if(!cost||!units||market.available<units||typeof p.product_id!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(p.product_id))return null;
 return {id:PREFIX+p.product_id,precioCent:cost,product:p,rate};
}
async function ensureCosts(db){
 await db.batch([
 db.prepare("CREATE TABLE IF NOT EXISTS hexz_order_cost_basis (order_id TEXT PRIMARY KEY,rate INTEGER NOT NULL,quoted_cent INTEGER NOT NULL)"),
 db.prepare("CREATE TABLE IF NOT EXISTS order_supplier_costs (order_id TEXT PRIMARY KEY,cost_cent INTEGER NOT NULL CHECK(cost_cent>0),recorded_at INTEGER NOT NULL)")
 ]);
}
const reply=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
export async function dispatchHexzDiamond(env,o,snap,localAmount,margin){
 if(!isHexzDiamond(snap.provider_id)||snap.diamond_amount!==localAmount||!/^[0-9]{6,14}$/.test(o.player_id))return reply({error:'Paquete o jugador Hexz inválido.'},409);
 const settings=await hexzSettings(env.DB);
 // Switching off stops new submissions but does not prevent reconciliation.
 if(!routesHexz(settings,localAmount))return reply({error:'Envíos Hexz pausados. Pedido pagado conservado.'},409);
 const market=await hexzMarket(env),quote=hexzQuote(market,localAmount,settings.rate,Math.min(o.cents,snap.max_cost),margin);
 const marked=matchesPromoOrder(await promoOrder(env.DB,o.id),o.product_id,o.cents);
 if(marked&&quote&&quote.precioCent>=o.cents)return reply({error:'Costo actual no cubierto por la promoción. Pedido conservado para revisión.'},409);
 if(!quote||quote.id!==snap.provider_id)return reply({error:'Hexz sin saldo, stock o precio dentro del límite de US$3. Pedido conservado.'},409);
 const validation=await read(market.key,'/api/v1/player/validate',{product_id:quote.product.product_id,target_payload:{player_id:o.player_id}});
 if(!validation.ok||validation.data?.status!=='valid')return reply({error:'Hexz no confirmó el jugador o región. Pedido conservado.'},409);
 await ensureCosts(env.DB);
 const reference='hexz-'+o.id;
 const [claim]=await env.DB.batch([
 env.DB.prepare("INSERT OR IGNORE INTO ciru_dispatch(order_id,reference,provider_id,quantity,state,updated) SELECT id,?,?,1,'sending',? FROM yape_orders WHERE id=? AND status='paid' AND payment_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM ciru_emergency_pause WHERE id=1 AND paused=1) AND NOT EXISTS(SELECT 1 FROM store_maintenance WHERE id=1 AND enabled=1) AND EXISTS(SELECT 1 FROM hexz_diamond_settings WHERE id=1 AND rate=? AND (mode='all' OR (mode='pilot' AND ?=110)))").bind(reference,quote.id,Date.now(),o.id,settings.rate,localAmount),
 env.DB.prepare("INSERT OR IGNORE INTO hexz_order_cost_basis(order_id,rate,quoted_cent) SELECT order_id,?,? FROM ciru_dispatch WHERE order_id=? AND reference=? AND changes()=1").bind(settings.rate,quote.precioCent,o.id,reference)
 ]);
 if(claim.meta.changes!==1)return reply({error:'Pedido ya reclamado o envíos suspendidos.'},409);
 try{
  const result=await read(market.key,'/api/v1/orders',{items:[{catalog_item_id:quote.product.product_id,quantity:1,target_payload:{player_id:o.player_id}}],note:reference,on_failure:'refund'},reference);
  const remote=result.data?.order;
  if(!result.ok||typeof remote?.id!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(remote.id))throw Error(result.error||'Respuesta incierta');
  await env.DB.prepare("UPDATE ciru_dispatch SET state='submitted',remote_id=?,remote_state=?,updated=? WHERE order_id=? AND reference=? AND state='sending'").bind(remote.id,String(remote.status||'confirmed').slice(0,80),Date.now(),o.id,reference).run();
  return reply({ok:true,state:'submitted',id:remote.id,reference});
 }catch{
  await env.DB.prepare("UPDATE ciru_dispatch SET state='needs_review',updated=? WHERE order_id=? AND reference=? AND state='sending'").bind(Date.now(),o.id,reference).run();
  return reply({error:'Resultado Hexz incierto o rechazado. No repetir ni enviar por otro proveedor sin reconciliar.',reference},502);
 }
}
// Delivery evidence is independent of the cost audit. Never infer completion
// from the provider's top-level status alone.
export function hexzCompletedItemMatches(remote,row){
 const item=Array.isArray(remote?.items)&&remote.items.length===1?remote.items[0]:null;
 return !!(remote?.id===row.remote_id&&remote.status==='completed'&&
  (remote.idempotency_key==null||remote.idempotency_key===row.reference)&&
  isHexzDiamond(row.provider_id)&&row.quantity===1&&item&&
  item.product_id===row.provider_id.slice(PREFIX.length)&&item.quantity===1&&
  item.status==='completed'&&(item.delivered_quantity==null||item.delivered_quantity===1));
}
export async function syncHexzDiamond(env,row,leaseTime){
 const key=liveKey(env);if(!key)throw Error('Llave real Hexz no disponible');
 const result=await read(key,'/api/v1/orders/'+encodeURIComponent(row.remote_id)),o=result.data?.order;
 if(!result.ok||!o||o.id!==row.remote_id||(o.idempotency_key!=null&&o.idempotency_key!==row.reference))throw Error('Pedido Hexz no confirmado');
 const remote=String(o.status||'');
 if(!['confirmed','processing','completed','partially_completed','failed','cancelled'].includes(remote))throw Error('Estado Hexz desconocido');
 let next=remote==='completed'?'delivered':remote==='failed'?'failed':remote==='cancelled'?'cancelled':remote==='partially_completed'?'needs_review':'submitted';
 if(row.state==='needs_review'&&remote!=='completed')next='needs_review';
 await ensureCosts(env.DB);
 const basis=await env.DB.prepare('SELECT rate FROM hexz_order_cost_basis WHERE order_id=?').bind(row.order_id).first();
 const cost=o.currency==='USD'?hexzCost(o.total_amount,basis?.rate):null;
 if(next==='delivered'){
  if(!hexzCompletedItemMatches(o,row))next='needs_review';
 }
 const statements=[env.DB.prepare("UPDATE ciru_dispatch SET state=?,remote_state=?,updated=? WHERE order_id=? AND reference=? AND remote_id=? AND updated=?").bind(next,remote,Date.now(),row.order_id,row.reference,row.remote_id,leaseTime)];
 if(next==='delivered'){
  // A missing cost is explicitly unknown in the CEO dashboard; do not invent it.
  if(cost)statements.push(env.DB.prepare("INSERT OR IGNORE INTO order_supplier_costs(order_id,cost_cent,recorded_at) SELECT order_id,?,? FROM ciru_dispatch WHERE order_id=? AND reference=? AND state='delivered' AND changes()=1").bind(cost,Date.now(),row.order_id,row.reference));
  statements.push(env.DB.prepare("UPDATE yape_orders SET status='delivered' WHERE id=? AND status='paid' AND payment_id IS NOT NULL AND EXISTS(SELECT 1 FROM ciru_dispatch d WHERE d.order_id=? AND d.reference=? AND d.remote_id=? AND d.state='delivered')").bind(row.order_id,row.order_id,row.reference,row.remote_id));
 }
 const [updated]=await env.DB.batch(statements);
 if(next==='delivered'&&updated.meta.changes===1)await settleReferralRewards(env.DB,row.order_id);
 return {state:next,remoteState:remote,checked:updated.meta.changes===1};
}

