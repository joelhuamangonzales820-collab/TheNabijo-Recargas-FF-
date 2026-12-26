import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {attachTrackingDelivery} from '../functions/_lib/order-tracking-snapshot.js';

function dbWith(rows,exists=true){
 const queries=[];
 const db={prepare(sql){queries.push({sql});return {first:async()=>exists?{name:'ciru_dispatch'}:null,bind(...args){queries.at(-1).args=args;return {all:async()=>({results:rows})}}}}};
 return {db,queries};
}
test('tracking reads cached delivery metadata scoped to authenticated user and paid order IDs',async()=>{
 const {db,queries}=dbWith([{order_id:'failed',state:'failed',remote_state:'failed'},{order_id:'inflight',state:'submitted',remote_state:'processing'},{order_id:'other',state:'delivered',remote_state:'completed'},{order_id:'unknown',state:'unexpected',remote_state:'unknown'}]);
 const orders=[{id:'failed',status:'paid'},{id:'inflight',status:'paid'},{id:'unknown',status:'paid'},{id:'other',status:'awaiting'},{id:'done',status:'delivered'}];
 await attachTrackingDelivery(db,'authenticated-user',orders);
 assert.deepEqual(orders[0].delivery,{providerState:'failed',remoteState:'failed'});
 assert.deepEqual(orders[1].delivery,{providerState:'submitted',remoteState:'processing'});
 assert.deepEqual(orders[2].delivery,{providerState:null,remoteState:null});
 assert.equal(orders[3].delivery,undefined);assert.equal(orders[4].delivery,undefined);
 assert.deepEqual(queries[1].args,['authenticated-user','failed','inflight','unknown']);
 assert.match(queries[1].sql,/o\.user_id=\? AND o\.status='paid'/);
 assert.ok(queries.every(q=>q.sql.startsWith('SELECT ')));
 assert.equal(orders[0].status,'paid'); // Delivered is never inferred from remote metadata.
});
test('missing optional dispatch table or read error never breaks history or changes order status',async()=>{
 const orders=[{id:'paid',status:'paid'}];
 const {db,queries}=dbWith([],false);
 await attachTrackingDelivery(db,'user',orders);
 assert.equal(queries.length,1);assert.deepEqual(orders,[{id:'paid',status:'paid'}]);
 await attachTrackingDelivery({prepare(){throw Error('offline')}},'user',orders);
 assert.deepEqual(orders,[{id:'paid',status:'paid'}]);
 const unpaid=dbWith([]);await attachTrackingDelivery(unpaid.db,'user',[{id:'x',status:'review'}]);assert.equal(unpaid.queries.length,0);
});
test('all three customer views supply real initial delivery state to timeline and status label',()=>{
 const api=readFileSync(new URL('../functions/api/yape/orders.js',import.meta.url),'utf8');
 assert.match(api,/attachTrackingDelivery\(env\.DB,u\.sub,orders\)/);
 assert.match(api,/attachTrackingDelivery\(env\.DB,u\.sub,\[order\]\)/);
 assert.match(api,/attachTrackingDelivery\(env\.DB,u\.sub,items\)/);
 const search=readFileSync(new URL('../assets/order-tracking-games.js',import.meta.url),'utf8');
 const history=readFileSync(new URL('../mis-pedidos.html',import.meta.url),'utf8');
 assert.match(search,/delivery=delivery\?\?o\.delivery/);
 assert.match(search,/Pago confirmado · requiere revisión/);
 assert.match(history,/updateOrderTimeline\(article,o\.status,o\.delivery\?\.providerState,o\.delivery\?\.remoteState\)/);
 assert.match(history,/Pago confirmado · requiere revisión/);
});
