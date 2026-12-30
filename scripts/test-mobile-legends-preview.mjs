import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {MOBILE_CATALOG_PATH,MOBILE_SEARCH_PATH,MOBILE_55_PATH,validMobileId,validMobileZone,selectMobileVerificationOffer,mobileValidationResult,verifyMobilePlayer} from '../functions/_lib/mobile-legends-player.js';
const page=readFileSync(new URL('../mobile-legends.html',import.meta.url),'utf8');
const home=readFileSync(new URL('../index.html',import.meta.url),'utf8');
test('Mobile Legends: los 10 montos y los 4 pases tienen los precios aprobados',()=>{
 const diamonds=[...page.matchAll(/data-kind="diamonds" data-amount="(\d+)" data-price-cents="(\d+)"/g)].map(m=>[+m[1],+m[2]]);
 assert.deepEqual(diamonds,[[55,360],[172,990],[275,1590],[565,3300],[1222,6990],[1842,10500],[2453,13790],[2987,16800],[4910,27400],[6048,33900]]);
 assert.deepEqual([...page.matchAll(/data-kind="pass" data-pass="\d+" data-price-cents="(\d+)"/g)].map(m=>+m[1]),[650,350,1690,3400]);
 assert.equal((page.match(/class="buy" type="button">VERIFICAR CUENTA/g)||[]).length,14);
});
test('Mobile Legends: verificación pública con checkout restringido a piloto privado',()=>{
 const mobileCard=home.match(/<a href="\/mobile-legends\.html" class="tn-game-card tn-game-mobile-legends"[^>]*>[\s\S]*?<\/a>/)?.[0];
 assert.ok(mobileCard);
 assert.match(mobileCard,/<span class="tn-game-cta">Seleccionar juego/);
 assert.doesNotMatch(mobileCard,/Próximamente|Ver catálogo|tn-game-coming/);
 assert.match(home,/<div class="tn-game-card tn-game-coming tn-game-ea-fc">/);
 assert.match(page,/prueba de 55 diamantes reservada al propietario/);
 assert.match(page,/<form class="verify-form" id="ml-form">/);
 assert.match(page,/id="ml-id"[^>]+required/);
 assert.match(page,/id="ml-zone"[^>]+required/);
 assert.match(page,/id="ml-submit" disabled>Verificar cuenta/);
 assert.match(page,/id="ml-payment" type="button" disabled hidden>REALIZAR PAGO/);
 assert.doesNotMatch(page,/Resumen de la recarga|ml-order-preview|ml-order-summary|ml-payment-info/);
 assert.doesNotMatch(page,/SIMULAR CONFIRMACIÓN|Modo de demostración/);
 assert.match(page,/MOBA · 5 vs 5/);
 assert.deepEqual([...page.matchAll(/<script\b[^>]*src="([^"]+)"[^>]*>/g)].map(m=>m[1]),['/assets/store-fast.js?v=20261230-shell','/assets/store-shell.js?v=20261230-shell','/assets/usdt-prices-v3.js?v=20261230-shell','/assets/mobile-legends-player.js?v=10-pilot55','/assets/order-progress.js?v=20261226-progress','/assets/yape-checkout.js?v=20261230-shell']);
 assert.equal((page.match(/<script\b/g)||[]).length,6);
 assert.equal((page.match(/<img\b/g)||[]).length,16);
});

test('Mobile Legends: las ilustraciones PNG y los valores USDT corresponden a cada precio aprobado',()=>{
 const cards=[...page.matchAll(/<article\b[^>]*data-kind="(diamonds|pass)" data-(?:amount|pass)="(\d+)" data-price-cents="(\d+)">([\s\S]*?)<\/article>/g)];
 const passNames=['pase-semanal','elite-semanal','elite-mensual','pase-crepuscular'];
 assert.equal(cards.length,14);
 for(const [,kind,n,cents,body] of cards){
   const name=kind==='diamonds'?'ML-'+n+'-diamantes.png':'ML-'+passNames[+n-1]+'.png';
   assert.ok(body.includes('src="/assets/ml-products/'+name+'"'));
   assert.ok(body.includes('data-usdt-cents="'+cents+'"'));
   assert.ok(body.includes('S/ '+(+cents/100).toFixed(2)));
   const bytes=readFileSync(new URL('../assets/ml-products/'+name,import.meta.url));
   assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
 }
 assert.match(page,/data-usdt-note/);
});

const offer={product_id:'ml-verifier',name:'50+5 Diamonds',family_id:'mobile-legends',region:'GLOBAL',section:'recharge',requires_target:true,in_stock:true,target_fields:['player_id','zone_id'],target_schema:[{key:'player_id',type:'text',format:'digits',min_length:4,max_length:20},{key:'zone_id',type:'text',format:'digits',max_length:10}]};
test('Valida ambos números sin perder ceros y usa exclusivamente los campos del catálogo Global',()=>{
 assert.ok(validMobileId('12345678'));assert.ok(validMobileZone('0012'));assert.ok(!validMobileId('12x'));assert.ok(!validMobileZone('1e4'));
 const wrong={...offer,product_id:'wrong',region:'LATAM'};
 const wrongFamily={...offer,product_id:'wrong-family',family_id:'free-fire'};
 const wrongFields={...offer,product_id:'wrong-fields',target_fields:['player_id','email']};
 assert.equal(selectMobileVerificationOffer([wrong,wrongFamily,wrongFields],'12345678','0012'),null);
 assert.deepEqual(selectMobileVerificationOffer([offer],'12345678','0012'),{productId:'ml-verifier',target:{player_id:'12345678',zone_id:'0012'}});
 const server={...offer,target_fields:['user_id','server_id'],target_schema:[{key:'user_id',type:'text'},{key:'server_id',type:'text'}]};
 assert.deepEqual(selectMobileVerificationOffer([server],'12345678','0012').target,{user_id:'12345678',server_id:'0012'});
 assert.equal(selectMobileVerificationOffer([{...offer,target_schema:[{key:'player_id',type:'text',min_length:15},{key:'zone_id',type:'text'}]}],'12345678','0012'),null);
});
test('No confirma una cuenta sin nombre real, respuesta válida y el mismo producto',()=>{
 const good={success:true,product_id:'ml-verifier',status:'valid',player:{name:'Jugador de prueba'}};
 assert.deepEqual(mobileValidationResult(good,'ml-verifier'),{status:'valid',name:'Jugador de prueba'});
 assert.deepEqual(mobileValidationResult({status:'valid',player:{name:'Jugador de prueba'}},'ml-verifier'),{status:'valid',name:'Jugador de prueba'});
 assert.equal(mobileValidationResult({...good,success:false},'ml-verifier').status,'unverified');
 assert.equal(mobileValidationResult({...good,product_id:'other'},'ml-verifier').status,'unverified');
 assert.equal(mobileValidationResult({...good,player:{name:'Sandbox Player'}},'ml-verifier').status,'unverified');
 assert.equal(mobileValidationResult({...good,player:{}},'ml-verifier').status,'unverified');
 assert.equal(mobileValidationResult({...good,status:'invalid',reason:'player_not_found'},'ml-verifier').status,'invalid');
});
test('Consulta catálogo y verificación, nunca crea ni cobra pedidos',async()=>{
 const calls=[];
 const response=await verifyMobilePlayer(async(path,body)=>{
  calls.push([path,body]);
  if(path===MOBILE_55_PATH)return {ok:true,data:{items:[offer]}};
  assert.equal(path,'/api/v1/player/validate');
  return {ok:true,data:{success:true,product_id:'ml-verifier',status:'valid',player:{name:'Jugador de prueba'}}};
 },'12345678','0012');
 assert.deepEqual(calls,[[MOBILE_55_PATH,undefined],['/api/v1/player/validate',{product_id:'ml-verifier',target_payload:{player_id:'12345678',zone_id:'0012'}}]]);
 assert.deepEqual(response,{http:200,body:{status:'valid',name:'Jugador de prueba'}});
 const failed=await verifyMobilePlayer(async()=>({ok:true,data:{items:[]}}),'12345678','0012');
 assert.deepEqual(failed,{http:200,body:{status:'unverified',reason:'no_compatible_offer'}});
});

test('Si una opción no admite verificación consulta una segunda oferta sin crear pedidos',async()=>{
 const paths=[];
 const second={...offer,product_id:'ml-verifier-second',name:'150 Diamonds'};
 const response=await verifyMobilePlayer(async(path,body)=>{
  paths.push([path,body]);
  if(path===MOBILE_55_PATH)return {ok:true,data:{items:[offer,second]}};
  if(body.product_id===offer.product_id)return {ok:true,data:{status:'unverified',reason:'not_supported'}};
  return {ok:true,data:{status:'valid',player:{name:'Jugador de prueba'}}};
 },'12345678','0012');
 assert.equal(paths.length,3);
 assert.deepEqual(response,{http:200,body:{status:'valid',name:'Jugador de prueba'}});
});

test('Prioriza exactamente 55 diamantes Global sin confundir otros montos',()=>{
 const five={...offer,product_id:'five',name:'Mobile Legends 5 Diamantes',in_stock:true};
 const wrong={...five,product_id:'wrong',region:'LATAM'};
 const more={...offer,product_id:'more',name:'Mobile Legends 500 + 5 Diamantes'};
 assert.equal(selectMobileVerificationOffer([wrong,offer,more,five],'12345678','0012').productId,'ml-verifier');
});
test('Recurre a la búsqueda por nombre si la familia no devuelve ofertas compatibles',async()=>{
 const five={...offer,product_id:'five',name:'5 Diamantes'};
 const paths=[];
 const r=await verifyMobilePlayer(async(path,body)=>{
  paths.push(path);
  if(path===MOBILE_55_PATH||path===MOBILE_CATALOG_PATH)return {ok:true,data:{items:[]}};
  if(path===MOBILE_SEARCH_PATH)return {ok:true,data:{items:[five]}};
  assert.equal(body.product_id,'five');
  return {ok:true,data:{status:'valid',player:{name:'Jugador de prueba'}}};
 },'12345678','0012');
 assert.deepEqual(paths,[MOBILE_55_PATH,MOBILE_CATALOG_PATH,MOBILE_SEARCH_PATH,'/api/v1/player/validate']);
 assert.equal(r.body.status,'valid');
});

test('Usa el producto de 55 diamantes aunque la página tenga un cursor posterior',async()=>{
 const five={...offer,name:'55 Diamantes',product_id:'five'};
 const paths=[];
 const r=await verifyMobilePlayer(async(path,body)=>{
  paths.push(path);
  if(path===MOBILE_55_PATH)return {ok:true,data:{data:{products:[five],pagination:{next_cursor:'next'}}}};
  assert.equal(body.product_id,'five');
  return {ok:true,data:{status:'valid',player:{name:'Jugador de prueba'}}};
 },'12345678','0012');
 assert.deepEqual(paths,[MOBILE_55_PATH,'/api/v1/player/validate']);
 assert.equal(r.body.status,'valid');
});
test('Lee el cursor cuando el producto confirmado se encuentra en una página posterior',async()=>{
 const five={...offer,name:'55 Diamantes',product_id:'five'};
 const paths=[];
 const r=await verifyMobilePlayer(async(path,body)=>{
  paths.push(path);
  if(path===MOBILE_55_PATH)return {ok:true,data:{items:[{...offer,name:'172 Diamantes'}],pagination:{next_cursor:'abc-12+/='}}};
  if(path===MOBILE_55_PATH+'&cursor=abc-12%2B%2F%3D')return {ok:true,data:{items:[five]}};
  assert.equal(body.product_id,'five');
  return {ok:true,data:{status:'valid',player:{name:'Jugador de prueba'}}};
 },'12345678','0012');
 assert.deepEqual(paths,[MOBILE_55_PATH,MOBILE_55_PATH+'&cursor=abc-12%2B%2F%3D','/api/v1/player/validate']);
 assert.equal(r.body.status,'valid');
});


