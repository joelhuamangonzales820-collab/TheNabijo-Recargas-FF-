import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {campaignSchema,NEWYEAR_6160_COUPON_ID,chooseCampaign,previewCoupon,campaignGuard,publicCampaigns,campaignAdmin} from '../functions/_lib/campaigns.js';
const now=Date.parse('2026-12-26T11:00:00-05:00'),end=Date.parse('2026-12-26T12:00:00-05:00');
const prices={3:1520,4:2850,5:5600,6:12800};
async function fixture(){
 const s=new DatabaseSync(':memory:');
 const db={prepare(sql){const stmt=(args=[])=>({bind(...a){return stmt(a)},async first(){return s.prepare(sql).get(...args)||null},async all(){return {results:s.prepare(sql).all(...args)}},async run(){return {meta:s.prepare(sql).run(...args)}}});return stmt()},async batch(statements){s.exec('BEGIN');try{const r=[];for(const q of statements)r.push(await q.run());s.exec('COMMIT');return r}catch(e){s.exec('ROLLBACK');throw e}}};
 s.exec("CREATE TABLE catalog(id INTEGER PRIMARY KEY,name TEXT,cents INTEGER,active INTEGER); INSERT INTO catalog VALUES(3,'572 diamantes',1520,1),(4,'1166 diamantes',2850,1),(5,'2398 diamantes',5600,1),(6,'6160 diamantes',12800,1); CREATE TABLE yape_orders(id TEXT PRIMARY KEY,status TEXT,payment_id TEXT,expires INTEGER)");
 await campaignSchema(db);
 s.prepare("INSERT INTO sale_campaigns VALUES(?,'coupon','NABIJO2027','Año Nuevo: 6,160 diamantes a S/ 125',6,235,?,?,10000,1)").run(NEWYEAR_6160_COUPON_ID,now-3600000,end);
 const choose=(id,uid,t=now,code='NABIJO2027',base=prices[id])=>chooseCampaign(db,{id},base,code,uid,t);
 function record(id,uid,status,product=6){s.prepare("INSERT INTO yape_orders VALUES(?,?,?,?)").run(id,status,status==='delivered'?'paid-'+id:null,now+900000);s.prepare("INSERT INTO campaign_orders VALUES(?,?,?,?,?)").run(id,NEWYEAR_6160_COUPON_ID,uid,prices[product],{4:100,5:200,6:300}[product]);}
 return {s,db,choose,record};
}
test('same existing campaign applies exact discounts to 1166, 2398 and 6160 only',async()=>{
 const {s,db,choose}=await fixture();
 try{
  for(const [id,total] of [[4,2750],[5,5400],[6,12500]]){const r=await choose(id,'customer');assert.equal(r.total,total);assert.equal(r.campaign.id,NEWYEAR_6160_COUPON_ID);assert.equal(r.campaign.targetProductId,id);assert.equal((await choose(id,'customer',now,'')).total,prices[id]);}
  assert.ok((await choose(3,'customer')).error);
  assert.ok((await choose(4,'customer',now,'NABIJO2027',2750)).error);
  assert.deepEqual((await publicCampaigns(db,now)).couponProducts.map(p=>p.product_id).sort(),[4,5,6]);
  const admin=(await campaignAdmin(db)).campaigns[0];assert.deepEqual(admin.productIds,[4,5,6]);
 }finally{s.close()}
});
test('previous paid use or active reservation on any package blocks all other packages atomically',async()=>{
 const {s,choose,record}=await fixture();
 try{
  const before=await choose(4,'previous');const guard=campaignGuard(before.campaign,'previous',now);
  assert.ok(s.prepare('SELECT 1 WHERE 1=1'+guard.sql).get(...guard.args));
  record('old-order','previous','delivered',6);
  for(const id of [4,5,6])assert.ok((await choose(id,'previous')).error);
  assert.equal(s.prepare('SELECT 1 WHERE 1=1'+guard.sql).get(...guard.args),undefined);
  record('pending','new','awaiting',4);
  assert.ok((await choose(5,'new')).error);assert.ok((await choose(6,'new')).error);
  s.exec("UPDATE yape_orders SET status='cancelled' WHERE id='pending'");
  assert.equal((await choose(5,'new')).total,5400);
  assert.equal((await choose(6,'another')).total,12500);
 }finally{s.close()}
});
test('expiry and live base-price guard prevent unwanted discounted orders',async()=>{
 const {s,db,choose}=await fixture();
 try{
  const before=await choose(5,'customer');const guard=campaignGuard(before.campaign,'customer',now);
  s.exec('UPDATE catalog SET cents=5599 WHERE id=5');
  assert.equal(s.prepare('SELECT 1 WHERE 1=1'+guard.sql).get(...guard.args),undefined);
  assert.deepEqual((await publicCampaigns(db,now)).couponProducts.map(p=>p.product_id).sort(),[4,6]);
  for(const id of [4,5,6])assert.ok((await choose(id,'customer',end)).error);
  assert.equal((await publicCampaigns(db,end)).coupons,false);
 }finally{s.close()}
});

test('coupon verification is a read-only authenticated checkout quote, never a redemption',async()=>{
 const {s,db,choose,record}=await fixture();
 try{
  const preview=await previewCoupon(db,{id:5},5600,'nabijo2027','customer',now);
  assert.equal(preview.ok,true);assert.equal(preview.productId,5);assert.equal(preview.baseCent,5600);assert.equal(preview.cents,5400);assert.equal(preview.discountCent,200);assert.equal(preview.expires,end);
  assert.equal(s.prepare('SELECT COUNT(*) AS n FROM campaign_orders').get().n,0);
  assert.equal((await choose(6,'customer')).total,12500);
  assert.ok((await previewCoupon(db,{id:5},5600,'wrong','customer',now)).error);
  assert.ok((await previewCoupon(db,{id:5},5600,'NABIJO2027','customer',end)).error);
  record('used','customer','delivered',4);
  const used=await previewCoupon(db,{id:6},12800,'NABIJO2027','customer',now);assert.equal(used.code,'COUPON_USED');
  assert.equal(s.prepare('SELECT COUNT(*) AS n FROM campaign_orders').get().n,1);
 }finally{s.close()}
});
