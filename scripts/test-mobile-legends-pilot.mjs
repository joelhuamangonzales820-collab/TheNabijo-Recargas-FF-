import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ML_PILOT,mobileProduct,isMobileId,mobileMode,mobileCheckoutInput,mobilePilotQuote,mobilePilotCheck,mobileFailure,mobileSnapshotMatches,mobileCompletion} from '../functions/_lib/mobile-legends-checkout.js';
import {MOBILE_55_PATH,MOBILE_55_SKU,MOBILE_55_ID,selectMobilePurchaseOffer,readMobilePurchaseOffer,inspectMobilePurchaseOffer,readMobileCatalogReport} from '../functions/_lib/mobile-legends-player.js';
const offer={product_id:MOBILE_55_ID,sku:MOBILE_55_SKU,name:'Mobile Legends 55 Diamantes',family_id:'mobile-legends',region:'GLOBAL',section:'recharge',requires_target:true,in_stock:true,currency:'USD',price:'0.9081',min_quantity:1,max_quantity:1,target_fields:['player_id','zona'],target_schema:[{key:'player_id',type:'text',format:'digits',min_length:4,max_length:20},{key:'zona',type:'text',format:'text',min_length:1,max_length:40}]};
const id='12345678',zone='0012',rate=34000;
const env={YAPE_CHECKOUT_ENABLED:'true',YAPE_WEBHOOK_SECRET:'x'.repeat(32)};
const body={game:'mobile-legends',productId:940002,quantity:1,expectedBaseCents:360,playerId:id,zoneId:zone,expectedName:'Jugador confirmado'};
test('only owner fifty-five-diamond pilot at the approved price, never other packs, fail closed on configuration',()=>{
 assert.equal(mobileMode(env,true,940002),true);
 assert.equal(mobileMode(env,false,940002),false);
 assert.equal(mobileMode(env,true,940001),false);
 assert.equal(mobileMode({...env,MOBILE_LEGENDS_CHECKOUT_ENABLED:'false'},true,940002),false);
 assert.equal(mobileMode({...env,YAPE_CHECKOUT_ENABLED:'false'},true,940002),false);
 assert.equal(mobileMode({...env,YAPE_WEBHOOK_SECRET:''},true,940002),false);
 assert.equal(mobileCheckoutInput(body),ML_PILOT);
 for(const changed of [{productId:940001},{expectedBaseCents:359},{quantity:2},{zoneId:'x'},{zoneId:12},{playerId:'bad'},{expectedName:''},{game:'free-fire'}])assert.equal(mobileCheckoutInput({...body,...changed}),null);
});
test('purchase offer is exact, Global, in stock, unique, compatible with both fields',()=>{
 assert.deepEqual(selectMobilePurchaseOffer([offer],id,zone),{pid:MOBILE_55_ID,target:{player_id:id,zona:zone},price:'0.9081',playerKey:'player_id',zoneKey:'zona'});
 for(const bad of [{name:'50 Diamonds'},{region:'LATAM'},{in_stock:false},{currency:'PEN'},{min_quantity:2},{max_quantity:0},{target_fields:['player_id','email']},{family_id:'free-fire'},{sku:'wrong'},{product_id:'wrong'},{target_schema:[offer.target_schema[0],{key:'zona',type:'text',format:'email'}]}])assert.equal(selectMobilePurchaseOffer([{...offer,...bad}],id,zone),null);
 assert.equal(selectMobilePurchaseOffer([offer,{...offer,product_id:'other'}],id,zone),null);
 for(const name of ['55 Diamantes','50 + 5 Diamonds','50 Diamonds + 5 Bonus','Mobile Legends: Bang Bang 50 + 5 Diamonds (Global)','Mobile Legends (Global) - 55 Diamantes','MLBB · 55 Diamonds [Global]'])assert.ok(selectMobilePurchaseOffer([{...offer,name}],id,zone),name);
 for(const name of ['5 Diamantes','50 Diamantes','50 + 50 Diamonds','500 + 5 Diamonds'])assert.equal(selectMobilePurchaseOffer([{...offer,name}],id,zone),null,name);
 assert.equal(selectMobilePurchaseOffer([offer],id,'x12'),null);assert.ok(isMobileId(940001));assert.equal(mobileProduct(940001).amount,5);assert.equal(mobileProduct(940002).amount,55);
});
test('buy quote requires complete catalogue, supplier balance, safe margin and exact verified recipient',async()=>{
 const calls=[];const lookup=async(path,payload)=>{
  calls.push([path,payload]);
  if(path==='/api/v1/balance')return {ok:true,data:{currency:'USD',available_balance:'1.0000'}};
  if(path===MOBILE_55_PATH)return {ok:true,data:{items:[offer]}};
  assert.equal(path,'/api/v1/player/validate');assert.deepEqual(payload,{product_id:MOBILE_55_ID,target_payload:{player_id:id,zona:zone}});
  return {ok:true,data:{status:'valid',product_id:MOBILE_55_ID,player:{name:'Jugador confirmado'}}};
 };
 const quote=await mobilePilotQuote(lookup,ML_PILOT,id,zone,rate);
 assert.equal(quote.cost,309);assert.equal(quote.name,'Jugador confirmado');assert.equal(quote.target.zona,'0012');
 assert.ok(!calls.some(([p])=>p.includes('/orders')));assert.deepEqual(calls.filter(([p])=>p.includes('/catalog')).map(([p])=>p),[MOBILE_55_PATH]);
 const snap={product_id:940002,hexz_product_id:quote.pid,player_key:quote.playerKey,zone_key:quote.zoneKey,zone_id:zone,rate,quoted_cent:309};
 assert.equal(mobileSnapshotMatches(snap,quote,ML_PILOT,id,zone),true);
 assert.equal(mobileSnapshotMatches(snap,quote,ML_PILOT,id,'12'),false);
 assert.equal(mobileSnapshotMatches(snap,{...quote,cost:310},ML_PILOT,id,zone),false);
 assert.equal(mobileSnapshotMatches(snap,{...quote,pid:'other'},ML_PILOT,id,zone),false);
 const incomplete=await readMobilePurchaseOffer(async()=>({ok:true,data:{items:[offer],pagination:{next_cursor:'same'}}}),id,zone);assert.equal(incomplete,null);
 assert.equal(await mobilePilotQuote(async(path)=>path==='/api/v1/balance'?{ok:true,data:{currency:'USD',available_balance:'0.0001'}}:{ok:true,data:{items:[offer]}},ML_PILOT,id,zone,rate),null);
 assert.equal(await mobilePilotQuote(async(path)=>path==='/api/v1/balance'?{ok:true,data:{currency:'USD',available_balance:'1.0000'}}:{ok:true,data:{items:[{...offer,price:'1.1000'}]}},ML_PILOT,id,zone,rate),null);
});
test('only exact completed remote item counts as delivered; mismatched zone, refunds and partial delivery are rejected',()=>{
 const orderId='local',row={order_id:orderId,remote_id:'remote',reference:'hexz-'+orderId,provider_id:'hexz:'+MOBILE_55_ID,quantity:1},snap={hexz_product_id:MOBILE_55_ID,player_key:'player_id',zone_key:'zona',zone_id:zone};
 const line={product_id:MOBILE_55_ID,quantity:1,status:'completed',delivered_quantity:1,target_payload:{player_id:id,zona:zone}};
 const remote={id:'remote',idempotency_key:row.reference,status:'completed',items:[line]};
 assert.equal(mobileCompletion(remote,row,snap,id),true);
 for(const bad of [{target_payload:{player_id:id,zona:'12'}},{quantity:2},{delivered_quantity:0},{status:'processing'},{refund:{amount:'0.1000'}},{product_id:'other'},{partial_delivery:{}}])assert.equal(mobileCompletion({...remote,items:[{...line,...bad}]},row,snap,id),false);
 assert.equal(mobileCompletion({...remote,id:'different'},row,snap,id),false);
 assert.equal(mobileCompletion({...remote,status:'processing'},row,snap,id),false);
});
test('checkout and delivery branches use the private snapshot and atomic claim, with no public activation',()=>{
 const orders=readFileSync(new URL('../functions/api/yape/orders.js',import.meta.url),'utf8'),delivery=readFileSync(new URL('../functions/_lib/mobile-legends-delivery.js',import.meta.url),'utf8'),ciru=readFileSync(new URL('../functions/api/ciru.js',import.meta.url),'utf8');
 assert.match(orders,/body.game==='mobile-legends'/);assert.match(orders,/mobileMode\(env,owner,p.id\)/);assert.match(orders,/INSERT INTO mobile_legends_orders/);
 assert.match(orders,/mobileSnapshotMatches\(snap,q,p,o.player_id,snap\?\.zone_id\)/);
 assert.match(delivery,/INSERT OR IGNORE INTO ciru_dispatch/);assert.match(delivery,/\[snap.zone_key\]:snap.zone_id/);assert.match(delivery,/state='needs_review'/);assert.match(ciru,/dispatchMobile\(env,o\)/);assert.match(ciru,/syncMobile\(env,row,now\)/);
});


test('owner pilot explains each safe failure without creating or charging an order',async()=>{
 const get=({rows=[offer],balance='1.0000',balanceOk=true,catalogOk=true,validation={status:'valid',player:{name:'Jugador confirmado'}}}={})=>async(path,payload)=>{
  assert.ok(!path.includes('/orders'));
  if(path==='/api/v1/balance')return {ok:balanceOk,data:{currency:'USD',available_balance:balance}};
  if(path==='/api/v1/player/validate')return {ok:true,data:validation};
  return {ok:catalogOk,data:{items:rows}};
 };
 const check=opts=>mobilePilotCheck(get(opts),ML_PILOT,id,zone,rate,async()=>{});
 const scenarios=[
  [{catalogOk:false},'CATALOG'],
  [{rows:[]},'OFFER'],
  [{rows:[offer,{...offer,product_id:'other'}]},'AMBIGUOUS'],
  [{rows:[{...offer,in_stock:false}]},'STOCK'],
  [{rows:[{...offer,min_quantity:2}]},'QUANTITY'],
  [{balanceOk:false},'BALANCE_CHECK'],
  [{balance:'0.0001'},'BALANCE'],
  [{rows:[{...offer,price:'unknown'}]},'PRICE'],
  [{validation:{status:'invalid',reason:'wrong_region'}},'PLAYER_INVALID'],
  [{validation:{status:'unverified',reason:'checking',retry_after:10}},'PLAYER_BUSY'],
  [{validation:{status:'unverified',reason:'not_supported'}},'PLAYER_UNCONFIRMED']
 ];
 for(const [opts,expected] of scenarios){
  const result=await check(opts);assert.equal(result.error,expected);assert.equal(result.quote,undefined);
  assert.equal(mobileFailure(result).code,'ML_'+expected);
  assert.match(mobileFailure(result).error,/No realices pagos/);
 }
 const margin=await check({rows:[{...offer,price:'1.0000'}]});
 assert.deepEqual(margin,{error:'MARGIN',costCent:340,suggestedCent:378});
 assert.match(mobileFailure(margin).error,/S\/ 3\.40.*S\/ 3\.78/);
 assert.ok((await check({rows:[{...offer,min_quantity:'1',max_quantity:'1'}]})).quote);
 assert.equal((await mobilePilotCheck(get(),ML_PILOT,id,zone,null)).error,'RATE');
 let validations=0;const read=get();
 const retry=await mobilePilotCheck(async(path,body)=>{
  if(path==='/api/v1/player/validate'&&++validations===1)return {ok:true,data:{status:'unverified',reason:'busy_try_again',retry_after:1}};
  return read(path,body);
 },ML_PILOT,id,zone,rate,async()=>{});
 assert.ok(retry.quote);assert.equal(validations,2);
 assert.equal(inspectMobilePurchaseOffer([{...offer,name:'5 diamantes'}],id,zone).error,'OFFER');
});

test('catalogue diagnostic is read-only, prioritizes 55 and excludes arbitrary provider response fields',async()=>{
 const calls=[],candidate={...offer,name:'55 Diamantes',secret:'do not return this',rawPayload:{player_id:'private-player'}};
 const report=await readMobileCatalogReport(async path=>{calls.push(path);return {ok:true,data:{items:[{...candidate,product_id:'other',name:'172 Diamantes'},candidate]}}});
 assert.equal(calls.length,1);assert.ok(calls.every(path=>path.startsWith('/api/v1/catalog?')));
 assert.equal(report.total,1);assert.equal(report.products[0].name,'55 Diamantes');assert.equal(report.products[0].sku,MOBILE_55_SKU);assert.equal(report.products[0].compatible,true);
 assert.doesNotMatch(JSON.stringify(report),/do not return this|private-player|rawPayload/);
 const api=readFileSync(new URL('../functions/api/mobile-legends-catalog.js',import.meta.url),'utf8');
 assert.match(api,/await ownerSession\(request,env\)/);assert.match(api,/readMobileCatalogReport\(path=>read\(key,path\)\)/);
});
