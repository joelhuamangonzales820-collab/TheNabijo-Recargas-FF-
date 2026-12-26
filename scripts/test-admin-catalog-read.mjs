import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {readAdminCatalog} from '../functions/_lib/admin-catalog-read.js';
const names=['diamond-110-promo-380-320-v1','diamond-1166-label-v1','diamond-promotions-dec02-v1','evo-token-reference-20','evo-max-2-7-price-205','evo-max-sale-prices-v1','maxeo-1-7-price-115-dec05','evo-token-1000-dec07','diamond-sale-dec10-hexz-v1','booyah-flash-retired-dec07','booyah-restock-dec07','fragments-pause-dec07','only-passes-diamonds-stock-dec07','only-passes-diamonds-other-dec07','direct-sales-dec10-v1','ff-gifts-paused-dec21-v1','ff-hexz-cards-dec22-v1','ff-retire-1000-fragments-dec22-v1','ff-572-price-1520-dec23-v1','ff-6160-newyear-coupon-dec26-v1'];
const skus=['evo-token','evo-crate','evo-token-1000',...Array.from({length:6},(_,i)=>'evo-max-'+(i+1)+'-7')];
const now=Date.parse('2026-12-22T12:00:00Z');
function fake(){
 const tables=[
  names.map(name=>({name})),
  [...Array.from({length:9},(_,i)=>({id:i+1,name:i===0?'110 diamantes':'Producto '+(i+1),cents:321,active:1,saved_category:'other'})),...skus.map((sku,i)=>({id:10+i,sku,name:sku,cents:55,active:0,min_qty:1,max_qty:100}))],
  ['diamonds','fragments','crates','maxeo','passes','cards'].map(stock_group=>({stock_group,paused:stock_group==='diamonds'?0:1})),
  [{product_id:6,restored:1}],
  [{sql:"CREATE TABLE store_stock(stock_group TEXT CHECK(stock_group IN ('diamonds','passes','cards')))"}]
 ];
 const calls=[];
 return {tables,calls,db:{prepare:sql=>sql,batch:async statements=>{calls.push(statements);return tables.map(results=>({success:true,results}))}}};
}
test('admin GET uses one read-only round trip and preserves current prices, active flags and stock',async()=>{
 const f=fake(),res=await readAdminCatalog(f.db,now);
 assert.equal(f.calls.length,1);assert.equal(f.calls[0].length,5);assert.ok(f.calls[0].every(sql=>sql.startsWith('SELECT')));
 assert.equal(res.products[0].category,'diamonds');assert.equal(res.products[0].cents,321);
 assert.equal(res.products[9].active,0);assert.equal(res.products[9].unit,true);
 assert.equal(res.pausedStock.has('diamonds'),false);assert.equal(res.pausedStock.has('passes'),true);
});
test('missing migration, missing SKU, incomplete stock, unexpired or unresolved offer fall back to full initializer',async()=>{
 for(const change of [f=>f.tables[0].pop(),f=>f.tables[1].pop(),f=>f.tables[2].pop(),f=>f.tables[3][0].restored=0,f=>f.tables[4][0].sql='old schema']){
  const f=fake();change(f);assert.equal(await readAdminCatalog(f.db,now),null);
 }
 const f=fake();assert.equal(await readAdminCatalog(f.db,Date.parse('2026-12-08T12:00:00Z')),null);assert.equal(f.calls.length,0);
 assert.equal(await readAdminCatalog({prepare(){throw Error('missing table')}},now),null);
});
test('new one-time catalog migrations must be covered by the admin fast-path gate',()=>{
 const source=readFileSync(new URL('../functions/api/catalog.js',import.meta.url),'utf8');
 const actual=[...source.matchAll(/INSERT OR IGNORE INTO catalog_migrations\(name\) (?:VALUES\(|SELECT )'([^']+)'/g)].map(m=>m[1]);
 assert.deepEqual(actual.filter(s=>s!=='dec08-timed-flash-applied-v1').sort(),[...names].sort());
});
