import test from 'node:test';
import assert from 'node:assert/strict';
import {classifyHexzMarket,hexzMarketCheck} from '../functions/_lib/hexz-diamonds.js';
const catalog={ok:true,data:{items:[]}},balance={ok:true,data:{currency:'USD',available_balance:'15.0000'}};
test('HEXZ stock diagnosis distinguishes provider failures without publishing raw error or balance',()=>{
 assert.equal(classifyHexzMarket({ok:false,error:'timeout'},balance),'provider_timeout');
 assert.equal(classifyHexzMarket({ok:false,error:'network_error'},balance),'provider_unreachable');
 assert.equal(classifyHexzMarket({ok:false,http:401,error:'invalid_api_key'},balance),'provider_connection_unavailable');
 assert.equal(classifyHexzMarket({ok:false,http:429},balance),'provider_busy');
 assert.equal(classifyHexzMarket({ok:false,http:503},balance),'provider_error');
 assert.equal(classifyHexzMarket(catalog,{ok:true,data:{currency:'PEN',available_balance:'15.0000'}}),'provider_invalid_response');
 assert.equal(classifyHexzMarket(catalog,balance),'verified');
});
test('HEXZ missing credentials or failed response never creates a valid market',async()=>{
 let calls=0;
 const noKey=await hexzMarketCheck({},async()=>{calls++;return catalog});
 assert.deepEqual(noKey,{status:'provider_connection_unavailable',market:null});assert.equal(calls,0);
 const key='hxd_live_fake_test_key';
 const broken=await hexzMarketCheck({HEXZ_API_KEY:key},async(_key,path)=>path.endsWith('/balance')?balance:{ok:false,error:'timeout'});
 assert.deepEqual(broken,{status:'provider_timeout',market:null});
 const ready=await hexzMarketCheck({HEXZ_API_KEY:key},async(_key,path)=>path.endsWith('/balance')?balance:catalog);
 assert.equal(ready.status,'verified');assert.equal(ready.market.available,150000);
});
