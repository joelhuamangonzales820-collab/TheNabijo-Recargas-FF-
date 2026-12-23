import test from 'node:test';
import assert from 'node:assert/strict';
import {superSusYapeGate,superSusYapeQuote,SUPER_SUS_YAPE_READY} from '../functions/_lib/super-sus-yape.js';
const body={game:'super-sus',product:'128 Goldstar',playerId:'186287734',expectedBaseCents:280};
test('preview is a canonical server quote without payable data',()=>{const r=superSusYapeGate({...body,preview:true});assert.equal(r.status,200);assert.equal(r.body.cents,280);assert.equal(r.body.checkoutEnabled,false);assert.equal(r.body.preview,true);for(const k of ['receiver','orderId','qr','code','expires'])assert.equal(Object.hasOwn(r.body,k),false)});
test('live start is always blocked pending delivery',()=>{assert.equal(SUPER_SUS_YAPE_READY,false);for(const extra of [{},{preview:false},{preview:'true'},{checkoutEnabled:true}])assert.equal(superSusYapeGate({...body,...extra}).status,409)});
test('reject wrong price or unconfigured product',()=>{for(const extra of [{expectedBaseCents:1},{expectedBaseCents:'280'},{product:'Free Fire'},{playerId:'abc'}])assert.equal(superSusYapeQuote({...body,...extra}),null)});
test('Free Fire remains outside Super Sus gate',()=>{assert.equal(superSusYapeGate({game:'free-fire'}),null)});

import {susId,susProduct,isSusId,susQuote} from '../functions/_lib/super-sus-delivery.js';
test('Super Sus uses distinct fixed positive order IDs',()=>{assert.equal(susId('128 Goldstar'),900001);assert.equal(susProduct(900001).cents,280);assert.equal(isSusId(1),false);assert.equal(susId('unknown'),null)});
test('quote rejects no stock, insufficient balance, ambiguous products and losses',()=>{const p=susProduct(900001),item={name:'Super Sus 128 Goldstar',family_id:'super-sus',region:'GLOBAL',requires_target:true,target_fields:['player_id'],product_id:'sus-test',currency:'USD',in_stock:true,min_quantity:1,max_quantity:1,price:'0.5000'};assert.equal(susQuote([item],10000,p,35000).cost,175);assert.equal(susQuote([item],1,p,35000),null);assert.equal(susQuote([item,item],10000,p,35000),null);assert.equal(susQuote([{...item,price:'1.0000'}],10000,p,35000),null);assert.equal(susQuote([{...item,in_stock:false}],10000,p,35000),null)});

import {susMode} from '../functions/_lib/super-sus-delivery.js';
test('all current Super Sus products support checkout; existing Yape and explicit stop still required',async()=>{
 const env={YAPE_CHECKOUT_ENABLED:'true',YAPE_WEBHOOK_SECRET:'x'.repeat(32)};
 assert.equal(await susMode(env,true,900001),true);
 assert.equal(await susMode(env,false,900001),true);
 assert.equal(await susMode({...env,SUPER_SUS_CHECKOUT_ENABLED:'true'},false,900001),true);
 for(const id of [900001,900002,900003,900004,900005,900006,900007,900008,900010,900011,900012]){assert.equal(await susMode(env,true,id),true);assert.equal(await susMode(env,false,id),true);}
 for(const id of [1,900000,900009,900013])assert.equal(await susMode(env,false,id),false);
 for(const patch of [{SUPER_SUS_CHECKOUT_ENABLED:'false'},{YAPE_AUTO_ENABLED:'false'},{YAPE_CHECKOUT_ENABLED:'false'},{YAPE_WEBHOOK_SECRET:''}]){assert.equal(await susMode({...env,...patch},true,900001),false);assert.equal(await susMode({...env,...patch},false,900001),false);}
});

import {superSusRetail} from '../functions/_lib/super-sus-retail.js';
test('gift pack retired without renumbering any other package',()=>{
 const products=superSusRetail([]);
 assert.equal(products.length,11);
 assert.equal(products.some(p=>p.name==='Paquete regalo 1+1'),false);
 assert.equal(susId('Paquete regalo 1+1'),null);
 assert.equal(superSusYapeQuote({...body,product:'Paquete regalo 1+1',expectedBaseCents:1100}),null);
 assert.equal(susId('SuperPass'),900010);
 assert.equal(susId('SuperVIP'),900012);
 assert.equal(susProduct(900009).name,'Paquete regalo 1+1');
 assert.equal(susProduct(900010).name,'SuperPass');
 assert.equal(new Set(products.map(p=>p.id)).size,11);
});


test("7000 Goldstar is S/127 with an 8% minimum margin; other packages keep 10%",()=>{
 const p=susProduct(900006), item={name:"Super Sus 7000 Goldstar",family_id:"super-sus",region:"GLOBAL",requires_target:true,target_fields:["player_id"],product_id:"sus-7000",currency:"USD",in_stock:true,min_quantity:1,max_quantity:1,price:"33.1657"};
 assert.equal(p.cents,12700);
 assert.equal(susQuote([item],500000,p,35000).cost,11608);
 assert.equal(susQuote([{...item,price:"33.4000"}],500000,p,35000),null);
 const small=susProduct(900001);
 assert.equal(susQuote([{...item,name:"Super Sus 128 Goldstar",price:"0.7500"}],500000,small,35000),null);
});
