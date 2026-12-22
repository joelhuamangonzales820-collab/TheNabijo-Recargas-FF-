import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validBloodId,validBloodProduct,selectBloodVerificationOffer,bloodValidationResult} from '../functions/_lib/blood-strike-player.js';
const rows=[
 {
  "family_id": "blood-strike",
  "name": "Blood Strike 100 + 5 Gold",
  "section": "recharge",
  "region": "GLOBAL",
  "sku": "HX-DYJHB4YS",
  "product_id": "prod_105",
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
  ]
 },
 {
  "family_id": "blood-strike",
  "name": "Blood Strike 300 + 20 Gold",
  "section": "recharge",
  "region": "GLOBAL",
  "sku": "HX-FAU7KSC7",
  "product_id": "prod_320",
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
  ]
 },
 {
  "family_id": "blood-strike",
  "name": "Blood Strike 500 + 40 Gold",
  "section": "recharge",
  "region": "GLOBAL",
  "sku": "HX-4GNG3EZ9",
  "product_id": "prod_540",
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
  ]
 },
 {
  "family_id": "blood-strike",
  "name": "Blood Strike 1000 + 100 Gold",
  "section": "recharge",
  "region": "GLOBAL",
  "sku": "HX-7GT73GRG",
  "product_id": "prod_1100",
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
  ]
 },
 {
  "family_id": "blood-strike",
  "name": "Blood Strike 2000 + 260 Gold",
  "section": "recharge",
  "region": "GLOBAL",
  "sku": "HX-8QN3AK54",
  "product_id": "prod_2260",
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
  ]
 },
 {
  "family_id": "blood-strike",
  "name": "Blood Strike 5000 + 800 Gold",
  "section": "recharge",
  "region": "GLOBAL",
  "sku": "HX-SHVGZ98B",
  "product_id": "prod_5800",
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
  ]
 },
 {
  "family_id": "blood-strike",
  "name": "Blood Strike Strike Pass Elite",
  "section": "pass",
  "region": "GLOBAL",
  "sku": "HX-8AEW2R4G",
  "product_id": "prod_elite",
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
  ]
 },
 {
  "family_id": "blood-strike",
  "name": "Blood Strike Strike Pass Premium",
  "section": "pass",
  "region": "GLOBAL",
  "sku": "HX-KBEZYG2G",
  "product_id": "prod_premium",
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
  ]
 }
];
test('all eight exact Global offers and ID formats',()=>{
 for(const p of rows){const product=p.product_id.slice(5);assert.equal(selectBloodVerificationOffer(rows,product,'123456789'),p.product_id)}
 for(const id of ['123','123456789012345678901','x1234','12 34',''])assert.equal(validBloodId(id),false);
 assert.equal(validBloodId('0001'),true);
 assert.equal(validBloodProduct('__proto__'),false);
 assert.equal(selectBloodVerificationOffer([rows[0],rows[0]],'105','1234'),null);
 assert.equal(selectBloodVerificationOffer([{...rows[0],region:'PH'}],'105','1234'),null);
 assert.equal(selectBloodVerificationOffer([{...rows[0],sku:'WRONG'}],'105','1234'),null);
 assert.equal(selectBloodVerificationOffer([{...rows[0],target_fields:['server','player_id']}],'105','1234'),null);
 assert.equal(selectBloodVerificationOffer([{...rows[0],target_schema:[{key:'player_id',type:'text',format:'digits',min_length:6,max_length:20}]}],'105','1234'),null);
});
test('validation requires genuine provider confirmation and name',()=>{
 const r={success:true,product_id:'prod_105',status:'valid',player:{name:'Test Player',avatar_url:'https://example.com'}};
 assert.deepEqual(bloodValidationResult(r,'prod_105'),{status:'valid',name:'Test Player'});
 assert.equal(bloodValidationResult({...r,product_id:'other'},'prod_105').status,'unverified');
 assert.equal(bloodValidationResult({...r,player:{name:'Sandbox Player'}},'prod_105').status,'unverified');
 assert.equal(bloodValidationResult({...r,player:{name:null}},'prod_105').status,'unverified');
 assert.deepEqual(bloodValidationResult({...r,status:'invalid',reason:'wrong_region'},'prod_105'),{status:'invalid',reason:'wrong_region'});
 assert.deepEqual(bloodValidationResult({...r,status:'unverified',reason:'checking',retry_after:4},'prod_105'),{status:'unverified',reason:'checking',retryAfter:4});
});
