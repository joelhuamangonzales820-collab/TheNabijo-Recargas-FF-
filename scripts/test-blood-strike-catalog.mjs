import {test} from 'node:test';
import assert from 'node:assert/strict';
import {BLOOD_CATALOG_PATH,bloodPublicCatalog,bloodOwnerCatalog,isBloodGlobal,bloodCategory} from '../functions/_lib/blood-strike-catalog.js';
const p={family_id:'blood-strike',region:'GLOBAL',name:'100 + 5 Gold',section:'recharge',price:'1.0000',sku:'TEST',product_id:'private-id',in_stock:true};
test('consulta exclusiva Global y familia exacta',()=>{
 assert.match(BLOOD_CATALOG_PATH,/region=GLOBAL/);
 assert.equal(isBloodGlobal(p),true);
 assert.equal(isBloodGlobal({...p,region:'PH'}),false);
 assert.equal(isBloodGlobal({...p,family_id:'other',name:'Blood Strike 100'}),false);
 assert.equal(isBloodGlobal({...p,family_id:'',family_name:'Blood Strike'}),true);
});
test('catálogo público omite costos e identificadores, niega checkout y deduplica',()=>{
 const r=bloodPublicCatalog({ok:true,data:{items:[p,{...p,sku:'different'},{...p,region:'MENA'},{...p,section:'membership',name:'Pase'}]}});
 assert.deepEqual(r,{game:'blood-strike',region:'GLOBAL',products:[{name:'100 + 5 Gold',kind:'recharge',checkoutEnabled:false}],complete:true,checkoutEnabled:false});
});
test('respuesta fallida o parcial nunca habilita checkout',()=>{
 assert.deepEqual(bloodPublicCatalog({ok:false}).products,[]);
 assert.equal(bloodPublicCatalog({ok:true,data:{items:[p],pagination:{next_cursor:'2'}}}).complete,false);
 assert.equal(bloodPublicCatalog({ok:true,data:{items:[p]}}).checkoutEnabled,false);
});
test('catálogo privado conserva costo para ofertas Global solamente',()=>{
 const result=bloodOwnerCatalog({ok:true,data:{items:[p,{...p,region:'PH'}]}});
 assert.deepEqual(result.data.items,[p]);
 assert.equal(bloodCategory('recharge'),'recharge');
 assert.equal(bloodCategory('gift_card'),'passes');
 assert.equal(bloodCategory('unknown'),'other');
});

test('sólo seis paquetes Gold elegidos; excluye 51, BC, tarjetas y pases ajenos',()=>{
 const gold=['100 + 5 Gold','300 + 20 Gold','500 + 40 Gold','1000 + 100 Gold','2000 + 260 Gold','5000 + 800 Gold'];
 const rows=[...gold.map(name=>({...p,name:'Blood Strike '+name})),{...p,name:'Blood Strike 51 Gold'},{...p,name:'Blood Strike 210 BC'},{...p,name:'Blood Strike 645 bc'},{...p,name:'Blood Strike 800'},{...p,name:'Blood Strike 100 + 5 Gold + 50 BC'},{...p,name:'Blood Strike Season Pass',section:'membership'}];
 const result={ok:true,data:{items:rows}};
 assert.deepEqual(bloodPublicCatalog(result).products.map(p=>p.name),[...gold.map(name=>'Blood Strike '+name)]);
 assert.deepEqual(bloodOwnerCatalog(result).data.items.map(p=>p.name),[...gold.map(name=>'Blood Strike '+name)]);
});

test('admite exclusivamente Strike Pass Elite y Premium Global',()=>{
 const elite={...p,section:'membership',name:'Blood Strike Strike Pass Elite'},premium={...p,section:'membership',name:'Blood Strike Strike Pass Premium'};
 const rows=[p,elite,premium,{...elite,region:'MENA'},{...elite,section:'recharge'},{...elite,name:'Blood Strike Strike Pass Deluxe'},{...elite,name:'Blood Strike Level Up Pass'},{...elite,name:'Blood Strike Deal pack $0.49'},{...elite,name:'Blood Strike 51 Gold'}];
 const result={ok:true,data:{items:rows}};
 assert.deepEqual(bloodPublicCatalog(result).products,[{name:p.name,kind:'recharge',checkoutEnabled:false},{name:elite.name,kind:'passes',checkoutEnabled:false},{name:premium.name,kind:'passes',checkoutEnabled:false}]);
 assert.deepEqual(bloodOwnerCatalog(result).data.items,[p,elite,premium]);
});
