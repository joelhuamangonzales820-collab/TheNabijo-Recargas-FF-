import {credential,read} from '../api/hexz.js';
import {hexzSettings,hexzCost} from './hexz-diamonds.js';
import {ffCard,normalizeCardName} from './ff-card-products.js';
import {maintenanceEnabled} from './maintenance.js';
// Unlike diamonds, memberships must retain >=15% gross margin at live USD cost.
const MARGIN=15;
const catalogPath='/api/v1/catalog?family=free-fire&region=LATAM&section=pass&limit=200';
const validId=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(value);
const units=value=>typeof value==='string'&&/^\d{1,8}\.\d{4}$/.test(value)?Number(value.replace('.','')):null;
export function cardQuote(market,local,rate,sale=local?.cents){
 const card=ffCard(local);if(!card||!market||!Array.isArray(market.products)||!Number.isSafeInteger(market.available)||market.available<0||!Number.isSafeInteger(sale)||sale<=0)return null;
 const matches=market.products.filter(p=>{
  const name=normalizeCardName(p.name).replace(/^free fire\s*(?:[:-]\s*)?/,'');
  return name===normalizeCardName(card.name)&&p.family_id==='free-fire'&&p.region==='LATAM'&&p.section==='pass'&&p.currency==='USD'&&p.min_quantity===1&&p.max_quantity===1;
 });
 if(matches.length!==1)return null;
 const p=matches[0],usd=units(p.price),cost=hexzCost(p.price,rate);
 if(!validId(p.product_id)||p.in_stock!==true||p.available_stock===0||p.available_stock==='0'||!usd||!cost||market.available<usd||cost>Math.floor(sale*(100-MARGIN)/100))return null;
 return {pid:p.product_id,key:card.key,cost,rate,sale};
}
async function cardMarket(env,reader=read){
 const key=credential(env.HEXZ_API_KEY);if(key?.mode!=='live')return null;
 const [cat,bal]=await Promise.all([reader(key,catalogPath),reader(key,'/api/v1/balance')]);
 const available=units(bal.data?.available_balance);
 if(!cat.ok||!bal.ok||bal.data?.currency!=='USD'||available===null||!Array.isArray(cat.data?.items)||cat.data?.pagination?.next_cursor)return null;
 return {key,products:cat.data.items,available};
}
export async function cardAvailability(env,items,reader=read){
 const result=new Map();if(env.YAPE_CHECKOUT_ENABLED!=='true'||!items.some(ffCard))return result;
 try{
  const settings=await hexzSettings(env.DB);
  if(settings.mode!=='all'||await maintenanceEnabled(env.DB))return result;
  const market=await cardMarket(env,reader);
  for(const p of items){const q=cardQuote(market,p,settings.rate);if(q)result.set(p.id,q)}
 }catch{}
 return result;
}
// Use exactly the same live offer for customer verification, checkout and delivery.
export async function cardPlayerCheck(env,local,playerId,sale=local?.cents,reader=read){
 if(!ffCard(local)||typeof playerId!=='string'||!/^\d{6,14}$/.test(playerId)||sale!==local.cents)return {status:'invalid'};
 const settings=await hexzSettings(env.DB);if(settings.mode!=='all'||env.YAPE_CHECKOUT_ENABLED!=='true'||await maintenanceEnabled(env.DB))return {status:'unavailable'};
 const market=await cardMarket(env,reader),quote=cardQuote(market,local,settings.rate,sale);
 if(!quote)return {status:'unavailable'};
 const check=await reader(market.key,'/api/v1/player/validate',{product_id:quote.pid,target_payload:{player_id:playerId}});
 if(!check.ok)return {status:check.http===429?'busy':'unverified'};
 const data=check.data;
 if(!data||data.success===false||(data.product_id!=null&&data.product_id!==quote.pid))return {status:'unverified'};
 if(data.status==='invalid')return {status:'invalid'};
 if(data.status!=='valid')return {status:'unverified'};
 return {status:'valid',quote:{...quote,providerKey:market.key},player:data.player||null};
}
export async function cardCheckout(env,local,playerId,sale,reader=read){
 const check=await cardPlayerCheck(env,local,playerId,sale,reader);
 return check.status==='valid'?check.quote:null;
}
export const cardSnapshotSchema="CREATE TABLE IF NOT EXISTS hexz_ff_card_orders (order_id TEXT PRIMARY KEY REFERENCES yape_orders(id), product_id INTEGER NOT NULL, card_key TEXT NOT NULL, hexz_product_id TEXT NOT NULL, sale_cent INTEGER NOT NULL CHECK(sale_cent>0), quoted_cent INTEGER NOT NULL CHECK(quoted_cent>0), rate INTEGER NOT NULL)";
export function cardSnapshotMatches(snap,local,q){
 return !!(snap&&q&&local&&snap.product_id===local.id&&snap.card_key===q.key&&snap.hexz_product_id===q.pid&&snap.sale_cent===q.sale);
}
const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
export async function dispatchHexzCard(env,o,local,reader=read){
 if(!ffCard(local)||!o||o.product_id!==local.id||!/^\d{6,14}$/.test(o.player_id||''))return reply({error:'Tarjeta o jugador inválido.'},409);
 const db=env.DB;
 await db.prepare(cardSnapshotSchema).run();
 const snap=await db.prepare('SELECT * FROM hexz_ff_card_orders WHERE order_id=?').bind(o.id).first();
 if(!snap||snap.sale_cent!==o.cents||snap.card_key!==ffCard(local).key)return reply({error:'Pedido de tarjeta sin vínculo autorizado. Revisión necesaria.'},409);
 if(await maintenanceEnabled(db))return reply({error:'Envíos suspendidos por mantenimiento.'},409);
 const q=await cardCheckout(env,{...local,cents:o.cents},o.player_id,o.cents,reader);
 if(!cardSnapshotMatches(snap,local,q))return reply({error:'HEXZ sin saldo, stock, jugador confirmado o precio rentable. Pedido pagado conservado.'},409);
 await db.batch([
  db.prepare("CREATE TABLE IF NOT EXISTS hexz_order_cost_basis (order_id TEXT PRIMARY KEY,rate INTEGER NOT NULL,quoted_cent INTEGER NOT NULL)"),
  db.prepare("CREATE TABLE IF NOT EXISTS order_supplier_costs (order_id TEXT PRIMARY KEY,cost_cent INTEGER NOT NULL CHECK(cost_cent>0),recorded_at INTEGER NOT NULL)")
 ]);
 const reference='hexz-'+o.id,pid='hexz:'+q.pid;
 // The same exclusive provider claim and reconciliation as the existing FF diamonds.
 const [claim]=await db.batch([
  db.prepare("INSERT OR IGNORE INTO ciru_dispatch(order_id,reference,provider_id,quantity,state,updated) SELECT id,?,?,1,'sending',? FROM yape_orders WHERE id=? AND product_id=? AND cents=? AND status='paid' AND payment_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM ciru_emergency_pause WHERE id=1 AND paused=1) AND NOT EXISTS(SELECT 1 FROM store_maintenance WHERE id=1 AND enabled=1) AND EXISTS(SELECT 1 FROM hexz_diamond_settings WHERE id=1 AND rate=? AND mode='all') AND EXISTS(SELECT 1 FROM hexz_ff_card_orders s WHERE s.order_id=yape_orders.id AND s.product_id=yape_orders.product_id AND s.card_key=? AND s.hexz_product_id=? AND s.sale_cent=yape_orders.cents)").bind(reference,pid,Date.now(),o.id,local.id,o.cents,q.rate,q.key,q.pid),
  db.prepare("INSERT OR IGNORE INTO hexz_order_cost_basis(order_id,rate,quoted_cent) SELECT order_id,?,? FROM ciru_dispatch WHERE order_id=? AND reference=? AND changes()=1").bind(q.rate,q.cost,o.id,reference)
 ]);
 if(claim.meta.changes!==1)return reply({error:'Pedido ya reclamado o envíos suspendidos.'},409);
 try{
  const res=await reader(q.providerKey,'/api/v1/orders',{items:[{catalog_item_id:q.pid,quantity:1,target_payload:{player_id:o.player_id}}],note:reference,on_failure:'refund'},reference);
  const remote=res.data?.order;
  if(!res.ok||!validId(remote?.id))throw Error('Resultado incierto');
  await db.prepare("UPDATE ciru_dispatch SET state='submitted',remote_id=?,remote_state=?,updated=? WHERE order_id=? AND reference=? AND state='sending'").bind(remote.id,String(remote.status||'confirmed').slice(0,80),Date.now(),o.id,reference).run();
  return reply({ok:true,state:'submitted',id:remote.id,reference});
 }catch{
  await db.prepare("UPDATE ciru_dispatch SET state='needs_review',updated=? WHERE order_id=? AND reference=? AND state='sending'").bind(Date.now(),o.id,reference).run();
  return reply({error:'Resultado HEXZ incierto. No repetir sin reconciliar.',reference},502);
 }
}
