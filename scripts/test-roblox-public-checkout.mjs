import test from 'node:test';
import assert from 'node:assert/strict';
import {robloxPilotEnabled} from '../functions/_lib/roblox-pilot-proof.js';
import {robloxValidationMatches,robloxProduct,robloxId} from '../functions/_lib/roblox-delivery.js';
test('all six configured denominations, no unknown IDs, explicit stop honored',()=>{
 const env={YAPE_CHECKOUT_ENABLED:'true',YAPE_WEBHOOK_SECRET:'x'.repeat(32)};
 for(const amount of [100,400,800,1500,2500,4500]){const id=robloxId(amount);assert.equal(robloxProduct(id).amount,amount);assert.equal(robloxPilotEnabled(env,false,id),true);assert.equal(robloxPilotEnabled({...env,ROBLOX_CHECKOUT_ENABLED:'false'},false,id),false);}
 for(const id of [1,910000,910007,'910001'])assert.equal(robloxPilotEnabled(env,false,id),false);
});
test('supplier unsupported, invalid, mismatch and sandbox responses never authorize new sales',()=>{
 const profile={id:123,username:'RealUser',identityConfirmed:true};
 const response=player=>({ok:true,data:{status:'valid',player}});
 assert.equal(robloxValidationMatches(response({username:'realuser',id:'123'}),profile),true);
 assert.equal(robloxValidationMatches(response({username:'other'}),profile),false);
 assert.equal(robloxValidationMatches(response({id:456}),profile),false);
 assert.equal(robloxValidationMatches(response({name:'Sandbox Player'}),profile),false);
 assert.equal(robloxValidationMatches(response({}),{...profile,identityConfirmed:false}),false);
 for(const status of ['unverified','invalid'])assert.equal(robloxValidationMatches({ok:true,data:{status,reason:'not_supported'}},profile),false);
});
