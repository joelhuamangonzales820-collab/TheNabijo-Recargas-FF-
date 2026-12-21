import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createHmac} from 'node:crypto';
import {commercialReport,reportWindow,forecast,dayKey,priceReference,marginPercent} from '../functions/_lib/commercial-intelligence.js';
import {onRequest,renderCommercialReport} from '../functions/inteligencia.js';
const NOW=Date.parse('2026-12-21T14:00:00Z'),DAY=86400000,W=reportWindow(30,NOW);
function fixture({partial=false}={}){
 const sql=new DatabaseSync(':memory:');
 sql.exec(`CREATE TABLE yape_orders(id TEXT PRIMARY KEY,user_id TEXT,product_id INTEGER,product_name TEXT,cents INTEGER,status TEXT,payment_id TEXT,created INTEGER,submitted INTEGER);
 CREATE TABLE yape_auto_audit(order_id TEXT PRIMARY KEY,approved_at INTEGER);
 CREATE TABLE yape_approval_audit(order_id TEXT PRIMARY KEY,approved_at INTEGER);
 CREATE TABLE yape_closed_windows(order_id TEXT PRIMARY KEY,closed_at INTEGER);
 CREATE TABLE ciru_dispatch(order_id TEXT PRIMARY KEY,state TEXT);
 CREATE TABLE order_supplier_costs(order_id TEXT PRIMARY KEY,cost_cent INTEGER);
 CREATE TABLE wallet_adjustments(id TEXT PRIMARY KEY,user_id TEXT,delta_cent INTEGER,created INTEGER);
 CREATE TABLE referral_awards(order_id TEXT PRIMARY KEY,amount_cent INTEGER);
 CREATE TABLE royal_test_orders(order_id TEXT PRIMARY KEY);
 CREATE TABLE owner_business_expenses(kind TEXT,cents INTEGER,occurred INTEGER);`);
 const order=(id,product,price,when,opts={})=>{
  sql.prepare('INSERT INTO yape_orders VALUES(?,?,?,?,?,?,?,?,?)').run(id,opts.user||'secret-user',product,opts.name||'Package '+product,price,opts.status||'delivered',opts.payment===null?null:opts.payment||id,when,opts.submitted??null);
  if(opts.cost!==undefined){sql.prepare('INSERT INTO ciru_dispatch VALUES(?,?)').run(id,opts.state||'delivered');sql.prepare('INSERT INTO order_supplier_costs VALUES(?,?)').run(id,opts.cost)}
  if(opts.paidAt)sql.prepare('INSERT INTO yape_auto_audit VALUES(?,?)').run(id,opts.paidAt);
  if(opts.archived)sql.prepare('INSERT INTO royal_test_orders VALUES(?)').run(id);
 };
 // 28 full days, plus evidence of a prior sale. Each is a complete fixed-price delivery.
 order('prior',1,1000,W.historyStart-1000,{cost:700});
 for(let i=0;i<28;i++)order('ff'+i,1,1000,W.historyStart+i*DAY+3600000,{cost:600});
 order('sus',900001,280,W.today+1000,{cost:150,name:'128 Goldstar <script>bad</script>'});
 order('rb',910001,360,W.today+2000,{cost:240,name:'100 Robux'});
 // Sale created outside the 7-day window but paid inside it must count there.
 order('manual',2,100,W.today-8*DAY,{cost:80,paidAt:W.today+3000});
 order('pending',1,400,W.today+3000,{status:'paid'});
 order('cancelled',1,99999,W.today+1000,{status:'cancelled',payment:null});
 order('unpaid',1,99999,W.today+1000,{status:'delivered',payment:null,cost:1});
 order('test',1,99999,W.today+1000,{cost:1,archived:true});
 order('wallet-topup',0,5000,W.today+1000,{status:'paid',user:'wallet'});
 order('wallet-order',1,1000,W.today+1000,{payment:'wallet:x',cost:500,user:'wallet'});
 order('future',1,99999,NOW+2,{cost:1});
 // Negative balance of one account must not offset another account's money.
 sql.prepare('INSERT INTO wallet_adjustments VALUES(?,?,?,?)').run('debit','negative',-5000,W.today+1000);
 sql.prepare('INSERT INTO wallet_adjustments VALUES(?,?,?,?)').run('cashback:sus','secret-user',10,W.today+1000);
 sql.prepare('INSERT INTO wallet_adjustments VALUES(?,?,?,?)').run('monthly-prize:2026-12:1','secret-user',50,W.today+1000);
 sql.prepare('INSERT INTO referral_awards VALUES(?,?)').run('sus',20);
 sql.prepare('INSERT INTO owner_business_expenses VALUES(?,?,?)').run('operating',300,W.today+12*3600000);
 sql.prepare('INSERT INTO owner_business_expenses VALUES(?,?,?)').run('supplier_deposit',5000,W.today+1000);
 if(partial)order('missing',900002,830,W.today+2000,{cost:100,state:'needs_review'});
 const db={prepare(query){
  assert.match(query,/^(SELECT|WITH)\b/i,'report must only read data');
  const stmt=sql.prepare(query);
  function bound(args){return {async all(){return {results:stmt.all(...args)}},async first(){return stmt.get(...args)??null}}}
  return {...bound([]),bind(...args){return bound(args)}};
 }};
 return {sql,db};
}
test('Peru time windows include today; forecasts use four complete weeks only',()=>{
 assert.equal(dayKey(W.today),'2026-12-21');
 assert.equal(dayKey(W.start),'2026-11-22');
 assert.equal(dayKey(W.historyStart),'2026-11-23');
 assert.equal(reportWindow(10,NOW),null);
 assert.equal(forecast([],W.historyStart,W).ready,false);
});
test('read-only SQLite report excludes unpaid, wallet topups, cancelled, archived and future sales; separates expense and liabilities',async()=>{
 const {sql,db}=fixture(),r=await commercialReport(db,30,'all',NOW);
 assert.equal(r.total.orders,33);
 assert.equal(r.total.sales,30740);
 assert.equal(r.total.known,33);
 assert.equal(r.total.costs,18470);
 assert.equal(r.total.rewards,30);
 assert.equal(r.total.contribution,12240);
 assert.equal(r.result,11890);
 assert.equal(r.pending.orders,1);
 assert.equal(r.pending.sales,400);
 assert.equal(r.wallet.cents,4060);
 assert.equal(r.expenses.deposits,5000);
 assert.equal(r.expenses.operating,300);
 assert.equal(r.games.find(x=>x.game==='sus').contribution,100);
 assert.equal(r.games.find(x=>x.game==='roblox').sales,360);
 assert.equal(r.games.find(x=>x.game==='ff').orders,31);
 assert.equal(r.forecast.ready,true);
 // 28 FF sales plus the manual payment is confirmed today; it is excluded here.
 assert.equal(r.forecast.sales,7000);
 assert.equal(r.forecast.cost,4200);
 assert.equal(r.games.find(x=>x.game==='sus').forecast.ready,false);
 assert.equal(r.daily.length,14);
 const week=await commercialReport(db,7,'sus',NOW);
 assert.equal(week.products.length,1);
 assert.equal(week.products[0].game,'sus');
 assert.equal(week.total.orders,10);
 assert.equal(week.daily.length,7);
 assert.equal(week.daily.at(-1).orders,4);
 const html=renderCommercialReport(r);
 assert.match(html,/Inteligencia comercial/);
 assert.match(html,/128 Goldstar &lt;script&gt;bad&lt;\/script&gt;/);
 assert.doesNotMatch(html,/<script>|secret-user/);
 sql.close();
});
test('unknown costs are never invented, and pricing guidance is suppressed for partial or variable data',async()=>{
 const {sql,db}=fixture({partial:true}),r=await commercialReport(db,30,'all',NOW);
 assert.equal(r.total.orders,34);
 assert.equal(r.total.known,33);
 assert.equal(r.total.contribution,12240);
 assert.equal(r.result,null);
 assert.equal(r.forecast.cost,4200); // the missing order is from today, not the four full weeks
 const row=r.products.find(x=>x.product_id===1);
 assert.equal(priceReference(row,true),778); // max historical direct cost 700; illustrative 10% margin
 assert.equal(priceReference({...row,product_id:55},true),null);
 assert.equal(priceReference({...row,orders:row.known+1},true),null);
 assert.equal(priceReference(row,false),null);
 assert.equal(marginPercent({known_sales:0,contribution:null}),null);
 sql.close();
});
test('schemas without costs, rewards and expense records do not produce a fake net result',async()=>{
 const {sql,db}=fixture();
 sql.exec('DROP TABLE ciru_dispatch; DROP TABLE order_supplier_costs; DROP TABLE wallet_adjustments; DROP TABLE referral_awards; DROP TABLE owner_business_expenses;');
 const r=await commercialReport(db,7,'all',NOW);
 assert.equal(r.total.known,0);
 assert.equal(r.total.contribution,null);
 assert.equal(r.result,null);
 assert.equal(r.expenses,null);
 assert.equal(r.wallet,null);
 assert.equal(r.rewardsKnown,false);
 sql.close();
});
test('the route rejects anonymous and non-owner access, forbids writes, and returns private owner HTML',async()=>{
 const {db,sql}=fixture();
 const secret='synthetic-test-secret-at-least-32-characters';
 const env={DB:db,ADMIN_EMAIL:'owner@example.test',SESSION_SECRET:secret};
 const make=(email,method='GET',path='/inteligencia?days=7')=>{
  const p=Buffer.from(JSON.stringify({email,sub:'fake-account',exp:Date.now()+60000})).toString('base64url');
  const sig=createHmac('sha256',secret).update(p).digest('base64url');
  return new Request('https://thenabijo.pages.dev'+path,{method,headers:{Cookie:'session='+p+'.'+sig}});
 };
 assert.equal((await onRequest({request:new Request('https://thenabijo.pages.dev/inteligencia'),env:{...env,DB:{prepare(){throw Error('anonymous database read')}}}})).status,403);
 assert.equal((await onRequest({request:make('staff@example.test'),env})).status,403);
 assert.equal((await onRequest({request:make('owner@example.test','POST'),env})).status,405);
 assert.equal((await onRequest({request:make('owner@example.test','GET','/inteligencia?game=invalid'),env})).status,400);
 const res=await onRequest({request:make('owner@example.test'),env});
 assert.equal(res.status,200);
 assert.match(res.headers.get('Cache-Control'),/private, no-store/);
 assert.match(res.headers.get('Content-Security-Policy'),/default-src 'none'/);
 assert.match(await res.text(),/Inteligencia comercial/);
 sql.close();
});
