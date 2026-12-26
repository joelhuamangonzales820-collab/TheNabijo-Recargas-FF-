import {credential,read} from '../api/hexz.js';
import {hexzSettings,hexzCost} from './hexz-diamonds.js';
import {settleReferralRewards} from './referrals.js';
import {validMobileId,validMobileZone} from './mobile-legends-player.js';
import {mobileProduct,mobilePilotCheck,mobileSnapshotMatches,mobileCompletion} from './mobile-legends-checkout.js';

const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
export async function mobileSchema(db){
 await db.batch([
  db.prepare("CREATE TABLE IF NOT EXISTS mobile_legends_orders (order_id TEXT PRIMARY KEY REFERENCES yape_orders(id),product_id INTEGER NOT NULL,hexz_product_id TEXT NOT NULL,zone_id TEXT NOT NULL,player_key TEXT NOT NULL,zone_key TEXT NOT NULL,rate INTEGER NOT NULL,quoted_cent INTEGER NOT NULL CHECK(quoted_cent>0))"),
  db.prepare("CREATE TABLE IF NOT EXISTS hexz_order_cost_basis (order_id TEXT PRIMARY KEY,rate INTEGER NOT NULL,quoted_cent INTEGER NOT NULL)"),
  db.prepare("CREATE TABLE IF NOT EXISTS order_supplier_costs (order_id TEXT PRIMARY KEY,cost_cent INTEGER NOT NULL CHECK(cost_cent>0),recorded_at INTEGER NOT NULL)")
 ]);
}
export async function mobilePreflightCheck(env,product,id,zone,rate=null){
 const key=credential(env.HEXZ_API_KEY);
 if(key?.mode!=='live')return {error:'CONNECTION'};
 const fx=rate??(await hexzSettings(env.DB)).rate;
 const check=await mobilePilotCheck((path,body)=>read(key,path,body),product,id,zone,fx);
 return check.quote?{quote:{...check.quote,key}}:check;
}
export async function mobilePreflight(...args){return (await mobilePreflightCheck(...args)).quote??null}
export async function dispatchMobile(env,o){
 const db=env.DB,product=mobileProduct(o.product_id);
 await mobileSchema(db);
 const snap=await db.prepare('SELECT * FROM mobile_legends_orders WHERE order_id=? AND product_id=?').bind(o.id,o.product_id).first();
 if(!product||product.cents!==o.cents||!snap||!validMobileId(o.player_id)||!validMobileZone(snap.zone_id))return reply({error:'Pedido piloto no coincide con su registro.'},409);
 const prior=await db.prepare('SELECT state FROM ciru_dispatch WHERE order_id=?').bind(o.id).first();
 if(prior)return reply({ok:true,state:prior.state});
 const q=await mobilePreflight(env,product,o.player_id,snap.zone_id,snap.rate);
 if(!mobileSnapshotMatches(snap,q,product,o.player_id,snap.zone_id))return reply({error:'Proveedor, stock, cuenta o costo no confirmado. El pedido pagado queda para revisión.'},409);
 const reference='hexz-'+o.id;
 // Claim the paid order exactly once; use the same remote idempotency key.
 const [claim]=await db.batch([
  db.prepare("INSERT OR IGNORE INTO ciru_dispatch(order_id,reference,provider_id,quantity,state,updated) SELECT id,?,?,1,'sending',? FROM yape_orders WHERE id=? AND product_id=? AND cents=? AND player_id=? AND status='paid' AND payment_id IS NOT NULL AND EXISTS(SELECT 1 FROM mobile_legends_orders m WHERE m.order_id=yape_orders.id AND m.product_id=yape_orders.product_id AND m.hexz_product_id=? AND m.zone_id=? AND m.player_key=? AND m.zone_key=?) AND NOT EXISTS(SELECT 1 FROM ciru_emergency_pause WHERE id=1 AND paused=1) AND NOT EXISTS(SELECT 1 FROM store_maintenance WHERE id=1 AND enabled=1)").bind(reference,'hexz:'+q.pid,Date.now(),o.id,o.product_id,o.cents,o.player_id,q.pid,snap.zone_id,snap.player_key,snap.zone_key),
  db.prepare("INSERT OR IGNORE INTO hexz_order_cost_basis(order_id,rate,quoted_cent) SELECT order_id,?,? FROM ciru_dispatch WHERE order_id=? AND reference=? AND changes()=1").bind(snap.rate,q.cost,o.id,reference)
 ]);
 if(claim.meta.changes!==1)return reply({error:'Pedido ya reclamado o envíos suspendidos.'},409);
 try{
  const r=await read(q.key,'/api/v1/orders',{items:[{catalog_item_id:q.pid,quantity:1,target_payload:{[snap.player_key]:o.player_id,[snap.zone_key]:snap.zone_id}}],note:reference,on_failure:'refund'},reference);
  const remote=r.data?.order;
  if(!r.ok||typeof remote?.id!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(remote.id)||(remote.idempotency_key!=null&&remote.idempotency_key!==reference))throw Error('uncertain');
  await db.prepare("UPDATE ciru_dispatch SET state='submitted',remote_id=?,remote_state=?,updated=? WHERE order_id=? AND reference=? AND state='sending'").bind(remote.id,String(remote.status||'confirmed').slice(0,80),Date.now(),o.id,reference).run();
  return reply({ok:true,state:'submitted',id:remote.id,reference});
 }catch{
  await db.prepare("UPDATE ciru_dispatch SET state='needs_review',updated=? WHERE order_id=? AND reference=? AND state='sending'").bind(Date.now(),o.id,reference).run();
  return reply({error:'Resultado incierto. No repetir sin reconciliar.',reference},502);
 }
}

export async function syncMobile(env,row,leaseTime){
 const db=env.DB;
 const key=credential(env.HEXZ_API_KEY);
 if(key?.mode!=='live')throw Error('Proveedor no disponible');
 await mobileSchema(db);
 const snap=await db.prepare('SELECT m.*,o.player_id,o.cents FROM mobile_legends_orders m JOIN yape_orders o ON o.id=m.order_id AND o.product_id=m.product_id WHERE m.order_id=?').bind(row.order_id).first();
 if(!snap||mobileProduct(snap.product_id)?.cents!==snap.cents||!validMobileId(snap.player_id)||!validMobileZone(snap.zone_id)||row.reference!=='hexz-'+row.order_id||row.provider_id!=='hexz:'+snap.hexz_product_id)throw Error('Registro de Mobile Legends no coincide');
 const result=await read(key,'/api/v1/orders/'+encodeURIComponent(row.remote_id)),remote=result.data?.order;
 if(!result.ok||!remote||remote.id!==row.remote_id||(remote.idempotency_key!=null&&remote.idempotency_key!==row.reference))throw Error('Pedido remoto no confirmado');
 const status=String(remote.status||'');
 if(!['confirmed','processing','completed','partially_completed','failed','cancelled'].includes(status))throw Error('Estado remoto desconocido');
 let next=status==='completed'?(mobileCompletion(remote,row,snap,snap.player_id)?'delivered':'needs_review'):status==='failed'?'failed':status==='cancelled'?'cancelled':status==='partially_completed'?'needs_review':'submitted';
 if(row.state==='needs_review'&&status!=='completed')next='needs_review';
 const statements=[db.prepare("UPDATE ciru_dispatch SET state=?,remote_state=?,updated=? WHERE order_id=? AND reference=? AND remote_id=? AND updated=?").bind(next,status,Date.now(),row.order_id,row.reference,row.remote_id,leaseTime)];
 if(next==='delivered'){
  const cost=remote.currency==='USD'?hexzCost(remote.total_amount,snap.rate):null;
  if(cost)statements.push(db.prepare("INSERT OR IGNORE INTO order_supplier_costs(order_id,cost_cent,recorded_at) SELECT order_id,?,? FROM ciru_dispatch WHERE order_id=? AND reference=? AND state='delivered' AND changes()=1").bind(cost,Date.now(),row.order_id,row.reference));
  statements.push(db.prepare("UPDATE yape_orders SET status='delivered' WHERE id=? AND product_id=? AND status='paid' AND payment_id IS NOT NULL AND EXISTS(SELECT 1 FROM ciru_dispatch WHERE order_id=? AND reference=? AND remote_id=? AND state='delivered')").bind(row.order_id,snap.product_id,row.order_id,row.reference,row.remote_id));
 }
 const [updated]=await db.batch(statements);
 if(next==='delivered'&&updated.meta.changes===1)await settleReferralRewards(db,row.order_id);
 return {state:next,remoteState:status,checked:updated.meta.changes===1};
}

