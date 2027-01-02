// Presentation-only delivery metadata. Never dispatch, reconcile, modify balances or
// mark an order delivered here. Only read the authenticated user's paid orders.
import {isRdId} from './ff-rd.js';
const states=new Set(['sending','submitted','confirmed','processing','procesando','delivered','completed','failed','cancelled','needs_review','needs_attention','error','partially_completed']);
const safe=v=>states.has(v)?v:null;
export async function attachTrackingDelivery(db,userId,orders){
 for(const order of orders)if(order.status==='paid'&&isRdId(order.product_id))order.delivery={providerState:'manual_pending',remoteState:null};
 const ids=[...new Set(orders.filter(o=>o.status==='paid'&&!isRdId(o.product_id)&&typeof o.id==='string').map(o=>o.id))].slice(0,30);
 if(!ids.length)return;
 try{
  const table=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='ciru_dispatch'").first();
  if(!table)return;
  const rows=await db.prepare("SELECT d.order_id,d.state,d.remote_state FROM ciru_dispatch d JOIN yape_orders o ON o.id=d.order_id WHERE o.user_id=? AND o.status='paid' AND d.order_id IN ("+ids.map(()=>'?').join(',')+")").bind(userId,...ids).all();
  const byId=new Map(rows.results.map(row=>[row.order_id,{providerState:safe(row.state),remoteState:safe(row.remote_state)}]));
  for(const order of orders)if(order.status==='paid'&&byId.has(order.id))order.delivery=byId.get(order.id);
 }catch{/* A failed optional read must not break the user's order history. */}
}
