import test from 'node:test';
import assert from 'node:assert/strict';
import {hexzCompletedItemMatches} from '../functions/_lib/hexz-diamonds.js';
const row={remote_id:'order-123',reference:'hexz-local-456',provider_id:'hexz:package-572',quantity:1,state:'needs_review'};
const remote={id:row.remote_id,idempotency_key:row.reference,status:'completed',items:[{product_id:'package-572',quantity:1,status:'completed',delivered_quantity:1}]};
test('a known fully completed Hexz delivery can be reconciled even when its cost is unknown',()=>{
 assert.equal(hexzCompletedItemMatches(remote,row),true);
 assert.equal(hexzCompletedItemMatches({...remote,currency:'USD',total_amount:null},row),true);
});
test('uncertain, partial, mismatched and duplicated items cannot prove completion',()=>{
 for(const value of [
  {...remote,id:'other'}, {...remote,idempotency_key:'other'},
  {...remote,status:'processing'}, {...remote,status:'partially_completed'},
  {...remote,items:[]}, {...remote,items:[remote.items[0],remote.items[0]]},
  {...remote,items:[{...remote.items[0],product_id:'other'}]},
  {...remote,items:[{...remote.items[0],status:'processing'}]},
  {...remote,items:[{...remote.items[0],quantity:2}]},
  {...remote,items:[{...remote.items[0],delivered_quantity:0}]}
 ])assert.equal(hexzCompletedItemMatches(value,row),false);
 assert.equal(hexzCompletedItemMatches(remote,{...row,quantity:2}),false);
 assert.equal(hexzCompletedItemMatches(remote,{...row,provider_id:'unknown'}),false);
});
