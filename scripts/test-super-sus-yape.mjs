import test from 'node:test';
import assert from 'node:assert/strict';
import {superSusYapeGate,superSusYapeQuote,SUPER_SUS_YAPE_READY} from '../functions/_lib/super-sus-yape.js';
const body={game:'super-sus',product:'128 Goldstar',playerId:'186287734',expectedBaseCents:280};
test('preview is a canonical server quote without payable data',()=>{const r=superSusYapeGate({...body,preview:true});assert.equal(r.status,200);assert.equal(r.body.cents,280);assert.equal(r.body.checkoutEnabled,false);assert.equal(r.body.preview,true);for(const k of ['receiver','orderId','qr','code','expires'])assert.equal(Object.hasOwn(r.body,k),false)});
test('live start is always blocked pending delivery',()=>{assert.equal(SUPER_SUS_YAPE_READY,false);for(const extra of [{},{preview:false},{preview:'true'},{checkoutEnabled:true}])assert.equal(superSusYapeGate({...body,...extra}).status,409)});
test('reject wrong price or unconfigured product',()=>{for(const extra of [{expectedBaseCents:1},{expectedBaseCents:'280'},{product:'Free Fire'},{playerId:'abc'}])assert.equal(superSusYapeQuote({...body,...extra}),null)});
test('Free Fire remains outside Super Sus gate',()=>{assert.equal(superSusYapeGate({game:'free-fire'}),null)});
