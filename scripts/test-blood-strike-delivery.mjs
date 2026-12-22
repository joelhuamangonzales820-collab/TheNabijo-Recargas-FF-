import {test} from 'node:test';
import assert from 'node:assert/strict';
import {bloodRetail,bloodProduct,bloodOrderProduct,bloodCheckoutInput,bloodQuote,bloodMode} from '../functions/_lib/blood-strike-delivery.js';
import {onRequestGet} from '../functions/api/blood-strike-catalog.js';
import {bloodPublicCatalog} from '../functions/_lib/blood-strike-catalog.js';
const rows=[
 {
  "name": "Blood Strike 100 + 5 Gold",
  "sku": "HX-DYJHB4YS",
  "product_id": "test_105",
  "price": "0.7031",
  "currency": "USD",
  "region": "GLOBAL",
  "family_id": "blood-strike",
  "section": "recharge",
  "requires_target": true,
  "target_fields": [
   "player_id"
  ],
  "target_schema": [
   {
    "key": "player_id",
    "type": "text",
    "format": "digits",
    "min_length": 4,
    "max_length": 20
   }
  ],
  "in_stock": true,
  "min_quantity": 1,
  "max_quantity": 1
 },
 {
  "name": "Blood Strike 300 + 20 Gold",
  "sku": "HX-FAU7KSC7",
  "product_id": "test_320",
  "price": "2.1251",
  "currency": "USD",
  "region": "GLOBAL",
  "family_id": "blood-strike",
  "section": "recharge",
  "requires_target": true,
  "target_fields": [
   "player_id"
  ],
  "target_schema": [
   {
    "key": "player_id",
    "type": "text",
    "format": "digits",
    "min_length": 4,
    "max_length": 20
   }
  ],
  "in_stock": true,
  "min_quantity": 1,
  "max_quantity": 1
 },
 {
  "name": "Blood Strike 500 + 40 Gold",
  "sku": "HX-4GNG3EZ9",
  "product_id": "test_540",
  "price": "3.5270",
  "currency": "USD",
  "region": "GLOBAL",
  "family_id": "blood-strike",
  "section": "recharge",
  "requires_target": true,
  "target_fields": [
   "player_id"
  ],
  "target_schema": [
   {
    "key": "player_id",
    "type": "text",
    "format": "digits",
    "min_length": 4,
    "max_length": 20
   }
  ],
  "in_stock": true,
  "min_quantity": 1,
  "max_quantity": 1
 },
 {
  "name": "Blood Strike 1000 + 100 Gold",
  "sku": "HX-7GT73GRG",
  "product_id": "test_1100",
  "price": "7.0529",
  "currency": "USD",
  "region": "GLOBAL",
  "family_id": "blood-strike",
  "section": "recharge",
  "requires_target": true,
  "target_fields": [
   "player_id"
  ],
  "target_schema": [
   {
    "key": "player_id",
    "type": "text",
    "format": "digits",
    "min_length": 4,
    "max_length": 20
   }
  ],
  "in_stock": true,
  "min_quantity": 1,
  "max_quantity": 1
 },
 {
  "name": "Blood Strike 2000 + 260 Gold",
  "sku": "HX-8QN3AK54",
  "product_id": "test_2260",
  "price": "14.1042",
  "currency": "USD",
  "region": "GLOBAL",
  "family_id": "blood-strike",
  "section": "recharge",
  "requires_target": true,
  "target_fields": [
   "player_id"
  ],
  "target_schema": [
   {
    "key": "player_id",
    "type": "text",
    "format": "digits",
    "min_length": 4,
    "max_length": 20
   }
  ],
  "in_stock": true,
  "min_quantity": 1,
  "max_quantity": 1
 },
 {
  "name": "Blood Strike 5000 + 800 Gold",
  "sku": "HX-SHVGZ98B",
  "product_id": "test_5800",
  "price": "35.2494",
  "currency": "USD",
  "region": "GLOBAL",
  "family_id": "blood-strike",
  "section": "recharge",
  "requires_target": true,
  "target_fields": [
   "player_id"
  ],
  "target_schema": [
   {
    "key": "player_id",
    "type": "text",
    "format": "digits",
    "min_length": 4,
    "max_length": 20
   }
  ],
  "in_stock": true,
  "min_quantity": 1,
  "max_quantity": 1
 },
 {
  "name": "Blood Strike Strike Pass Elite",
  "sku": "HX-8AEW2R4G",
  "product_id": "test_elite",
  "price": "3.0507",
  "currency": "USD",
  "region": "GLOBAL",
  "family_id": "blood-strike",
  "section": "pass",
  "requires_target": true,
  "target_fields": [
   "player_id"
  ],
  "target_schema": [
   {
    "key": "player_id",
    "type": "text",
    "format": "digits",
    "min_length": 4,
    "max_length": 20
   }
  ],
  "in_stock": true,
  "min_quantity": 1,
  "max_quantity": 1
 },
 {
  "name": "Blood Strike Strike Pass Premium",
  "sku": "HX-KBEZYG2G",
  "product_id": "test_premium",
  "price": "6.8824",
  "currency": "USD",
  "region": "GLOBAL",
  "family_id": "blood-strike",
  "section": "pass",
  "requires_target": true,
  "target_fields": [
   "player_id"
  ],
  "target_schema": [
   {
    "key": "player_id",
    "type": "text",
    "format": "digits",
    "min_length": 4,
    "max_length": 20
   }
  ],
  "in_stock": true,
  "min_quantity": 1,
  "max_quantity": 1
 }
];
const env={YAPE_CHECKOUT_ENABLED:'true',YAPE_AUTO_ENABLED:'true',YAPE_WEBHOOK_SECRET:'x'.repeat(32)};
test('eight exact retail prices and public checkout with configuration gates',()=>{
 assert.deepEqual(bloodRetail().map(p=>p.cents),[280,835,1390,2780,5550,13850,1200,2730]);
 for(const p of bloodRetail()){
  assert.equal(bloodMode(env,true,p.id),true);
  assert.equal(bloodMode(env,false,p.id),true);
  assert.equal(bloodMode({...env,BLOOD_STRIKE_CHECKOUT_ENABLED:'false'},false,p.id),false);
  assert.equal(bloodMode({...env,YAPE_CHECKOUT_ENABLED:'false'},false,p.id),false);
  assert.equal(bloodMode({...env,YAPE_AUTO_ENABLED:'false'},false,p.id),false);
  assert.equal(bloodMode({...env,YAPE_WEBHOOK_SECRET:'short'},false,p.id),false);
  assert.equal(bloodMode({...env,BLOOD_STRIKE_CHECKOUT_ENABLED:'false'},true,p.id),false);
  const input={game:'blood-strike',productId:p.id,quantity:1,expectedBaseCents:p.cents,playerId:'12345678'};
  assert.equal(bloodCheckoutInput(input),p);
  assert.equal(bloodCheckoutInput({...input,expectedBaseCents:1}),null);
  assert.equal(bloodCheckoutInput({...input,quantity:2}),null);
  assert.equal(bloodCheckoutInput({...input,playerId:'wrong'}),null);
 }
 assert.equal(bloodProduct(1),null);
 assert.equal(bloodMode(env,false,1),false);
});
test('preflight quotes reject insufficient stock, balance and margin',()=>{
 for(const p of bloodRetail()){
  const q=bloodQuote(rows,1000000,p,'12345678',34800);
  assert.equal(q?.pid,'test_'+p.key);assert.ok(q.cost>0);
  assert.equal(bloodQuote(rows,0,p,'12345678',34800),null);
  assert.equal(bloodQuote(rows.map(r=>({...r,in_stock:false})),1000000,p,'12345678',34800),null);
  assert.equal(bloodQuote(rows.map(r=>({...r,price:'999.0000'})),100000000,p,'12345678',34800),null);
  assert.equal(bloodQuote(rows,1000000,p,'12345678',null),null);
 }
});

test('larger Gold bundles cost less per Gold and individual repeats',()=>{
 const packs=bloodRetail().slice(0,6);
 for(let i=1;i<packs.length;i++){
  assert.ok(packs[i].cents*Number(packs[i-1].key)<packs[i-1].cents*Number(packs[i].key));
 }
 for(const [i,m] of [[1,3],[2,5],[3,10],[4,20],[5,50]]){
  assert.ok(packs[i].cents<packs[0].cents*m);
 }
});
test('prior server-accepted prices remain valid for existing orders only',()=>{
 const old=[280,860,1430,2850,5720,14300,1200,2730];
 for(const [i,p] of bloodRetail().entries()){
  const legacy=bloodOrderProduct(p.id,old[i]);
  assert.equal(legacy?.cents,old[i]);
  assert.equal(bloodOrderProduct(p.id,p.cents),p);
  assert.equal(bloodOrderProduct(p.id,1),null);
  assert.equal(bloodQuote(rows,1000000,legacy,'12345678',34800)?.pid,'test_'+p.key);
  if(old[i]!==p.cents)assert.equal(bloodCheckoutInput({game:'blood-strike',productId:p.id,quantity:1,expectedBaseCents:old[i],playerId:'12345678'}),null);
 }
});

test('public catalog exposes current sale permission without caching the payment switch or revealing supplier costs',async()=>{
 const original=globalThis.caches;
 const cached=bloodPublicCatalog({ok:true,data:{items:rows,pagination:{next_cursor:null}}});
 const request=new Request('https://thenabijo.pages.dev/api/blood-strike-catalog');
 const live={...env,HEXZ_API_KEY:'hxd_live_mock_for_test'};
 try{
  globalThis.caches={default:{match:async()=>Response.json(cached)}};
  const yes=await (await onRequestGet({request,env:live})).json();
  assert.equal(yes.salesEnabled,true);assert.equal(yes.products.length,8);
  assert.ok(yes.products.every(p=>!('price' in p)&&!('product_id' in p)&&!('sku' in p)));
  const no=await (await onRequestGet({request,env:{...live,BLOOD_STRIKE_CHECKOUT_ENABLED:'false'}})).json();
  assert.equal(no.salesEnabled,false);
  globalThis.caches={default:{match:async()=>Response.json({...cached,complete:false})}};
  assert.equal((await (await onRequestGet({request,env:live})).json()).salesEnabled,false);
 }finally{if(original===undefined)delete globalThis.caches;else globalThis.caches=original;}
});
