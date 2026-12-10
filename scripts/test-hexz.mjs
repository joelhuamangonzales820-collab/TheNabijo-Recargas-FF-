import test from 'node:test';
import assert from 'node:assert/strict';
import {hexzConfigured,hexzMatch,usdUnits,usdToPenCent,hexzRequest,hexzCreate} from '../functions/_lib/hexz.js';
const env={HEXZ_API_KEY:'hxd_live_example_'+('a'.repeat(43)),HEXZ_DIAMONDS_ENABLED:'true',HEXZ_PEN_CENTS_PER_USD:'350'};
const product={family_id:'free-fire',region:'LATAM',section:'recharge',type:'recharge',currency:'USD',in_stock:true,status:'active',min_quantity:1,max_quantity:1,requires_target:true,target_fields:['player_id'],product_id:'id-110',name:'Free Fire 110 Diamantes',price:'0.9500'};
test('live opt-in, never sandbox checkout',()=>{
 assert.equal(hexzConfigured(env),true);
 assert.equal(hexzConfigured({...env,HEXZ_API_KEY:env.HEXZ_API_KEY.replace('live','test')}),false);
 assert.equal(hexzConfigured({...env,HEXZ_DIAMONDS_ENABLED:'false'}),false);
});
test('exact decimal and conservative conversion',()=>{
 assert.equal(usdUnits('0.9500'),9500n);
 assert.equal(usdToPenCent('0.9500',350),333);
 assert.throws(()=>usdUnits('0.95'));
});
test('exact unambiguous LATAM package only',()=>{
 assert.equal(hexzMatch([product],110),product);
 assert.equal(hexzMatch([product,product],110),null);
 assert.equal(hexzMatch([{...product,region:'BR'}],110),null);
 assert.equal(hexzMatch([{...product,in_stock:false}],110),null);
 assert.equal(hexzMatch([product],341),null);
});
test('request signing, same idempotency key after server error',async()=>{
 const original=globalThis.fetch,requests=[];
 globalThis.fetch=async(url,options)=>{
 requests.push({url,options});
 if(requests.length===1)return Response.json({error:{code:'internal_error'}},{status:500});
 return Response.json({order:{id:'remote',status:'confirmed'}},{status:201});
 };
 try{
 assert.equal((await hexzCreate(env,'id-110','123456789','hexz-example')).id,'remote');
 assert.equal(requests.length,2);
 assert.equal(requests[0].options.headers['Idempotency-Key'],requests[1].options.headers['Idempotency-Key']);
 assert.equal(requests[0].options.body,requests[1].options.body);
 assert.notEqual(requests[0].options.headers['X-Hexz-Nonce'],requests[1].options.headers['X-Hexz-Nonce']);
 assert.equal(requests[0].options.headers['X-Hexz-Key'],'hxd_live_example');
 assert.match(requests[0].options.headers['X-Hexz-Signature'],/^[a-f0-9]{64}$/);
 }finally{globalThis.fetch=original}
});
