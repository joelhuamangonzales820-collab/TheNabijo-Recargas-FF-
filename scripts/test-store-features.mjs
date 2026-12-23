import test from 'node:test';
import assert from 'node:assert/strict';
import {storeFeatures,publicFeatures,RESELLERS_PAUSED} from '../functions/_lib/store-features.js';
const db=rows=>({prepare:()=>({all:async()=>({results:rows})})});
test('revendedores permanece pausado incluso si existe un registro activo',async()=>{assert.equal(RESELLERS_PAUSED,true);assert.deepEqual(await storeFeatures(db([{feature:'resellers',enabled:1},{feature:'otherGames',enabled:1}])),{resellers:false,otherGames:true});});
test('sin registros o base de datos no habilita programas',async()=>{assert.deepEqual(await storeFeatures(db([])),{resellers:false,otherGames:false});assert.deepEqual(await publicFeatures(null),{resellers:false,otherGames:false});});
test('un error en la base de datos no habilita programas',async()=>{assert.deepEqual(await publicFeatures({prepare(){throw Error('D1 no disponible')}}),{resellers:false,otherGames:false});});

import {hexzCost,hexzQuote,hexzDiamondPriceExceeded,routesHexz,isHexzDiamond,dispatchHexzDiamond} from '../functions/_lib/hexz-diamonds.js';
const diamond={sku:'HX-UFSNHD3F',family_id:'free-fire',name:'Free Fire 100 Diamantes + 10 Bono',region:'LATAM',section:'recharge',currency:'USD',min_quantity:1,max_quantity:1,in_stock:true,product_id:'test-product',price:'0.7078'};
const market={products:[diamond],available:10000};
test('Hexz: centavos redondeados hacia arriba y piloto limitado',()=>{
 assert.equal(hexzCost('0.7078',35000),248);
 assert.equal(hexzCost('33.4121',35000),11695);
 assert.equal(hexzCost('0.7078',null),null);
 assert.equal(routesHexz({mode:'off'},110),false);
 assert.equal(routesHexz({mode:'pilot'},110),true);
 assert.equal(routesHexz({mode:'pilot'},341),false);
 assert.equal(routesHexz({mode:'all'},6160),true);
 assert.equal(routesHexz({mode:'all'},999),false);
 assert.equal(isHexzDiamond('hexz:test-product'),true);
});
test('Hexz: exige SKU, cantidad, región, saldo y tolerancia de precio USD',()=>{
 assert.equal(hexzQuote(market,110,35000,320,10)?.id,'hexz:test-product');
 assert.equal(hexzQuote(market,110,35000,250,10)?.id,'hexz:test-product');
 const atPrice=price=>({products:[{...diamond,price}],available:100000});
 assert.equal(hexzQuote(atPrice('3.7078'),110,35000,320,10)?.id,'hexz:test-product');
 assert.equal(hexzDiamondPriceExceeded(atPrice('3.7078'),110),false);
 assert.equal(hexzDiamondPriceExceeded(atPrice('3.7079'),110),true);
 assert.equal(hexzQuote(atPrice('3.7079'),110,35000,320,10),null);
 assert.equal(hexzQuote(atPrice('0.6000'),110,35000,320,10)?.id,'hexz:test-product');
 assert.equal(hexzQuote({...market,products:[{...diamond,available_stock:0}]},110,35000,320,10),null);
 assert.equal(hexzQuote({...market,available:1},110,35000,320,10),null);
 for(const changes of [{name:'Free Fire 310 Diamantes + 31 Bono'},{region:'US'},{in_stock:false},{sku:'other'}])assert.equal(hexzQuote({...market,products:[{...diamond,...changes}]},110,35000,320,10),null);
 assert.equal(hexzQuote({...market,products:[diamond,diamond]},110,35000,320,10),null);
});
test('Hexz: rechaza pedidos sin vínculo antes de usar base de datos o red',async()=>{
 const response=await dispatchHexzDiamond({}, {player_id:'123456789'}, {provider_id:'ciru-old',diamond_amount:110},110,10);
 assert.equal(response.status,409);
});

import {superSusRetail} from '../functions/_lib/super-sus-retail.js';
test('Super Sus: 11 active prices, retired slot preserved and no supplier secrets',()=>{
 const rows=superSusRetail([{name:'Super Sus 128 Goldstar',region:'GLOBAL',in_stock:true,price:'0.6648',product_id:'private'},{name:'Super Sus 7000 Goldstar',region:'LATAM',in_stock:true}]);
 assert.equal(rows.length,11);
 assert.ok(!rows.some(p=>p.id===900009));
 assert.equal(superSusRetail([],{includeRetired:true}).find(p=>p.id===900009).name,'Paquete regalo 1+1');
 assert.equal(rows.find(p=>p.name==='128 Goldstar').cents,265);
 assert.deepEqual(rows.filter(p=>p.category==='goldstar').map(p=>p.cents),[265,790,1320,2650,5300,12700]);
 assert.equal(rows.find(p=>p.name==='128 Goldstar').available,true);
 assert.equal(rows.find(p=>p.name==='7,000 Goldstar').cents,12700);
 assert.equal(rows.find(p=>p.name==='7,000 Goldstar').available,false);
 assert.equal(rows.find(p=>p.name==='SuperVIP').cents,3900);
 assert.ok(rows.every(p=>!('price' in p)&&!('product_id' in p)));
});
