import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {NEWYEAR_DIAMOND_START as start,NEWYEAR_DIAMOND_END as end,NEWYEAR_DIAMOND_PACKS as packs,withNewyearPromo,matchesPromoOrder,promoOrder} from '../functions/_lib/newyear-diamond-promo.js';
import {vipSchema} from '../functions/_lib/vip.js';
test('six exact prices, exact Peru deadline and unchanged normal catalog',()=>{
 for(const [id,[diamonds,cents]] of Object.entries(packs)){
  const p={id:Number(id),name:diamonds+' diamantes',category:'diamonds',active:1,cents:cents+99,old:0};
  assert.equal(withNewyearPromo(p,start-1),p);
  const offer=withNewyearPromo(p,start);
  assert.equal(offer.cents,cents);assert.equal(offer.old,cents+99);assert.equal(offer.promoNoCashback,true);
  assert.equal(withNewyearPromo(p,end-1).cents,cents);
  assert.equal(withNewyearPromo(p,end),p);
  assert.equal(withNewyearPromo({...p,active:0},start).promoNoCashback,undefined);
  assert.equal(withNewyearPromo({...p,name:'other'},start).promoNoCashback,undefined);
 }
});
test('promo ledger excludes only marked cashback while normal cashback and delivery continue',async()=>{
 const sql=new DatabaseSync(':memory:');
 const db={prepare(query){const args=[];const stmt={bind(...a){args.push(...a);return stmt},run:async()=>sql.prepare(query).run(...args),first:async()=>sql.prepare(query).get(...args)};return stmt},async batch(stmts){for(const stmt of stmts)await stmt.run()}};
 sql.exec(`
 CREATE TABLE yape_orders(id TEXT PRIMARY KEY,user_id TEXT,product_id INTEGER,cents INTEGER,status TEXT,payment_id TEXT);
 CREATE TABLE wallet_adjustments(id TEXT PRIMARY KEY,user_id TEXT,admin_id TEXT,delta_cent INTEGER,reason TEXT,created INTEGER,before_cent INTEGER);
 CREATE TABLE order_supplier_costs(order_id TEXT PRIMARY KEY,cost_cent INTEGER);
 INSERT INTO yape_orders VALUES('previous','u',1,2000000,'delivered','real'),('promo','u',6,12550,'paid','real'),('normal','u',6,12800,'paid','real');
 INSERT INTO order_supplier_costs VALUES('promo',11900),('normal',11900);
 `);
 await vipSchema(db);await vipSchema(db);
 sql.exec("UPDATE vip_settings SET enabled=1; INSERT INTO newyear_diamond_promo_orders VALUES('promo',6,12550); UPDATE yape_orders SET status='delivered' WHERE id IN ('promo','normal')");
 assert.deepEqual(sql.prepare('SELECT id,delta_cent FROM wallet_adjustments').all().map(r=>[r.id,r.delta_cent]),[['cashback:normal',128]]);
 assert.equal(sql.prepare("SELECT status FROM yape_orders WHERE id='promo'").get().status,'delivered');
 assert.ok(matchesPromoOrder(await promoOrder(db,'promo'),6,12550));
 assert.equal(matchesPromoOrder(await promoOrder(db,'normal'),6,12800),false);
});
