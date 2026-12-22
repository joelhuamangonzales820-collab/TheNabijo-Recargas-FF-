import {test} from 'node:test';
import assert from 'node:assert/strict';
import {BLOOD_CATALOG_PATH,bloodPublicCatalog,bloodOwnerCatalog,isBloodGlobal,bloodCategory} from '../functions/_lib/blood-strike-catalog.js';
const p={family_id:'blood-strike',region:'GLOBAL',name:'100 oro',section:'recharge',price:'1.0000',sku:'TEST',product_id:'private-id',in_stock:true};
test('consulta exclusiva Global y familia exacta',()=>{
 assert.match(BLOOD_CATALOG_PATH,/region=GLOBAL/);
 assert.equal(isBloodGlobal(p),true);
 assert.equal(isBloodGlobal({...p,region:'PH'}),false);
 assert.equal(isBloodGlobal({...p,family_id:'other',name:'Blood Strike 100'}),false);
 assert.equal(isBloodGlobal({...p,family_id:'',family_name:'Blood Strike'}),true);
});
test('catálogo público omite costos e identificadores, niega checkout y deduplica',()=>{
 const r=bloodPublicCatalog({ok:true,data:{items:[p,{...p,sku:'different'},{...p,region:'MENA'},{...p,section:'membership',name:'Pase'}]}});
 assert.deepEqual(r,{game:'blood-strike',region:'GLOBAL',products:[{name:'100 oro',kind:'recharge',checkoutEnabled:false},{name:'Pase',kind:'passes',checkoutEnabled:false}],complete:true,checkoutEnabled:false});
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
