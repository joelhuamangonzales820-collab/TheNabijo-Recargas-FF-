import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createHmac,randomUUID} from 'node:crypto';
import {parseExternalSale,externalSchema,recordExternalSale,externalDaily,externalSummary,mergeExternalDaily,voidExternalSale,localDateTime,moneyCent} from '../functions/_lib/external-sales.js';
import {onRequest as externalRoute} from '../functions/ventas-externas.js';
import {onRequest as statsRoute} from '../functions/estadisticas.js';
import {commercialReport} from '../functions/_lib/commercial-intelligence.js';
import {executiveDashboard} from '../functions/_lib/executive-dashboard.js';
const now=Date.now(),date=localDateTime(now),start=Date.parse(date.slice(0,10)+'T00:00:00-05:00'),end=start+86400000;
function fixture(){
 const sql=new DatabaseSync(':memory:');
 sql.exec("CREATE TABLE yape_orders(id TEXT PRIMARY KEY,user_id TEXT,product_id INTEGER,product_name TEXT,cents INTEGER,status TEXT,payment_id TEXT,created INTEGER,submitted INTEGER); CREATE TABLE ciru_dispatch(order_id TEXT PRIMARY KEY,state TEXT); CREATE TABLE order_supplier_costs(order_id TEXT PRIMARY KEY,cost_cent INTEGER); CREATE TABLE wallet_adjustments(id TEXT PRIMARY KEY,user_id TEXT,delta_cent INTEGER,created INTEGER); CREATE TABLE referral_awards(order_id TEXT PRIMARY KEY,amount_cent INTEGER);");
 sql.prepare("INSERT INTO yape_orders VALUES ('web-order','u1',1,'110 diamantes',320,'delivered','paid',?,NULL)").run(Math.min(now,start+10000));
 sql.prepare("INSERT INTO ciru_dispatch VALUES('web-order','delivered')").run();
 sql.prepare("INSERT INTO order_supplier_costs VALUES('web-order',200)").run();
 sql.prepare("INSERT INTO yape_orders VALUES ('wallet','u1',0,'Billetera',5000,'paid','paid',?,NULL)").run(Math.min(now,start+10000));
 const db={prepare(query){const stmt=sql.prepare(query);function bound(args){return {async all(){return {results:stmt.all(...args)}},async first(){return stmt.get(...args)??null},async run(){const r=stmt.run(...args);return {meta:{changes:Number(r.changes)}}}}}return {...bound([]),bind(...args){return bound(args)}}},async batch(list){sql.exec('BEGIN');try{const out=[];for(const stmt of list)out.push(await stmt.run());sql.exec('COMMIT');return out}catch(e){sql.exec('ROLLBACK');throw e}}};
 return {sql,db};
}
const form=(overrides={})=>new URLSearchParams({id:randomUUID(),action:'record',channel:'whatsapp',game:'ff',method:'yape',occurred:date,quantity:'2',product:'572 diamantes <demo>',sale:'15.00',cost:'12,00',reference:'WH-01',note:'Prueba aislada',confirmed:'yes',...overrides});
const secret='example-secret-test-at-least-32-characters';
function req(path,body=null,email='owner@example.test',origin='https://thenabijo.pages.dev',targetOrigin='https://thenabijo.pages.dev'){
 const p=Buffer.from(JSON.stringify({email,sub:'fake-account',exp:Date.now()+60000})).toString('base64url');
 const sig=createHmac('sha256',secret).update(p).digest('base64url');
 return new Request(targetOrigin+path,{method:body?'POST':'GET',headers:{Cookie:'session='+p+'.'+sig,...(body?{Origin:origin,'Content-Type':'application/x-www-form-urlencoded'}:{})},...(body?{body:body.toString()}:{})});
}
test('validates total cents, quantity, date and delivered external payment',()=>{
 assert.equal(moneyCent('15,25'),1525);assert.equal(moneyCent('0',true),0);
 for(const invalid of ['-1','1.001','1e3','NaN','','1 000'])assert.throws(()=>moneyCent(invalid));
 for(const overrides of [{quantity:'0'},{occurred:'2026-02-31T10:00'},{occurred:localDateTime(now+86400000)},{channel:'unknown'},{confirmed:'no'},{cost:'-3'},{sale:'0'}])assert.throws(()=>parseExternalSale(form(overrides),now));
 assert.equal(parseExternalSale(form(),now).sale_cent,1500);
});
test('isolated ledger prevents double count, retains annulment and merges only recorded external sales',async()=>{
 const {sql,db}=fixture();await externalSchema(db);const s=parseExternalSale(form(),now);
 await recordExternalSale(db,s);assert.equal((await recordExternalSale(db,s)).duplicate,true);
 await assert.rejects(()=>recordExternalSale(db,parseExternalSale(form(),now)),/referencia/);
 await assert.rejects(()=>recordExternalSale(db,parseExternalSale(form({reference:'web-order'}),now)),/ya existe/);
 assert.deepEqual({...await externalSummary(db,start,end)},{orders:1,sales:1500,costs:1200,profit:300});
 const daily=await externalDaily(db,start,end),merged=mergeExternalDaily([],daily);
 assert.equal(merged[0].salesCent,1500);assert.equal(merged[0].confirmedProfitCent,300);assert.equal(merged[0].unknownOrders,0);assert.equal(merged[0].externalOrders,1);assert.equal(merged[0].topupCent,0);
 const report=await commercialReport(db,7,'ff',now);
 assert.equal(report.total.sales,1820);assert.equal(report.total.orders,2);assert.equal(report.total.costs,1400);assert.equal(report.total.contribution,420);assert.equal(report.external.orders,1);
 assert.equal(report.products.length,2);assert.equal(report.products.find(x=>String(x.product_id).startsWith('ext:')).known,1);
 assert.match(await executiveDashboard(db,false,false),/S\/ 18\.20/);
 await voidExternalSale(db,s.id,'Corrección',now);assert.equal((await externalSummary(db,start,end)).sales,0);
 assert.equal((await commercialReport(db,7,'all',now)).total.sales,320);
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM owner_external_sales').get().n,1);
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM yape_orders').get().n,2);
 sql.close();
});
test('only owner can register or view; private page, cross-site denial, monthly totals and void',async()=>{
 const {sql,db}=fixture(),env={DB:db,ADMIN_EMAIL:'owner@example.test',SESSION_SECRET:secret};
 const path='/ventas-externas?month='+date.slice(0,7),stats='/estadisticas?month='+date.slice(0,7);
 assert.equal((await externalRoute({request:new Request('https://thenabijo.pages.dev'+path),env})).status,403);
 assert.equal((await externalRoute({request:req(path,null,'other@example.test'),env})).status,403);
 const main=await externalRoute({request:req(path),env});assert.equal(main.status,200);assert.match(await main.text(),/Registrar venta externa/);
 assert.match(main.headers.get('Cache-Control'),/private, no-store/);
 assert.equal(main.headers.get('Referrer-Policy'),'same-origin');
 const f=form();assert.equal((await externalRoute({request:req(path,f,'owner@example.test','https://evil.test'),env})).status,403);
 assert.equal((await externalRoute({request:req(path,f,'owner@example.test','null'),env})).status,403);
 const noOrigin=req(path,f);noOrigin.headers.delete('Origin');assert.equal((await externalRoute({request:noOrigin,env})).status,403);
 const save=await externalRoute({request:req(path,f),env});assert.equal(save.status,303);assert.match(save.headers.get('Location'),/notice=saved/);
 const list=await externalRoute({request:req(path),env});const html=await list.text();assert.match(html,/572 diamantes &lt;demo&gt;/);assert.doesNotMatch(html,/<demo>/);assert.match(html,/S\/ 3\.00/);
 const monthly=await statsRoute({request:req(stats),env});assert.equal(monthly.status,200);const report=await monthly.text();assert.match(report,/S\/ 18\.20/);assert.match(report,/Ventas externas incluidas/);assert.match(report,/S\/ 4\.20/);
 const voidForm=new URLSearchParams({action:'void',id:f.get('id'),reason:'Duplicado'});
 assert.equal((await externalRoute({request:req(path,voidForm),env})).status,303);
 assert.match(await (await externalRoute({request:req(path),env})).text(),/Anulada/);
 sql.close();
});

test('custom domain permits same-origin sales and rejects the old domain as a POST origin',async()=>{
 const {sql,db}=fixture(),env={DB:db,ADMIN_EMAIL:'owner@example.test',SESSION_SECRET:secret};
 const domain='https://thenabijostore.com',path='/ventas-externas',email='owner@example.test',f=form();
 const page=await externalRoute({request:req(path,null,email,domain,domain),env});
 assert.equal(page.status,200);assert.equal(page.headers.get('Referrer-Policy'),'same-origin');
 assert.equal((await externalRoute({request:req(path,f,email,'https://thenabijo.pages.dev',domain),env})).status,403);
 const saved=await externalRoute({request:req(path,f,email,domain,domain),env});
 assert.equal(saved.status,303);assert.ok(saved.headers.get('Location').startsWith(domain+'/ventas-externas?'));
 assert.equal((await externalSummary(db,start,end)).orders,1);
 sql.close();
});

test('owner cost selector uses configured costs and most recent delivered supplier costs only',async()=>{
 const {sql,db}=fixture();
 sql.exec("CREATE TABLE catalog(id INTEGER PRIMARY KEY,name TEXT,cents INTEGER,cost INTEGER,active INTEGER); CREATE TABLE catalog_units(product_id INTEGER PRIMARY KEY,sku TEXT); CREATE TABLE yape_order_quantities(order_id TEXT PRIMARY KEY,quantity INTEGER); ALTER TABLE order_supplier_costs ADD COLUMN recorded_at INTEGER; INSERT INTO catalog VALUES(1,'110 diamantes',320,215,1),(2,'Fragmentos evolutivos',8,6,0),(3,'Pase Booyah',500,0,0),(4,'Cajas evolutivas',55,0,0),(5,'Maxeo nivel 1 a 7',11500,7500,0); INSERT INTO catalog_units VALUES(2,'evo-token'),(4,'evo-crate'),(5,'evo-max-1-7');");
 sql.prepare("UPDATE order_supplier_costs SET recorded_at=?").run(now-100000);
 function history(id,product,name,cost,qty,status,dispatch,time){
  sql.prepare("INSERT INTO yape_orders VALUES(?,?,?,?,1000,?,'paid',?,NULL)").run(id,'u-test',product,name,status,time);
  sql.prepare("INSERT INTO ciru_dispatch VALUES(?,?)").run(id,dispatch);
  sql.prepare("INSERT INTO order_supplier_costs VALUES(?,?,?)").run(id,cost,time);
  if(qty!==null)sql.prepare("INSERT INTO yape_order_quantities VALUES(?,?)").run(id,qty);
 }
 history('newer',1,'110 diamantes',205,null,'delivered','delivered',now-2000);
 history('failed',1,'110 diamantes',111,null,'paid','failed',now-1000);
 history('variable',2,'Fragmentos evolutivos × 50',260,50,'delivered','delivered',now-2000);
 history('no-qty',2,'Fragmentos evolutivos',30,null,'delivered','delivered',now-1000);
 history('missing-qty',4,'Cajas evolutivas',500,null,'delivered','delivered',now-1000);
 history('sus',900001,'128 Goldstar',190,null,'delivered','delivered',now-1000);
 history('roblox',910001,'100 Robux',300,null,'paid','delivered',now-1000);
 const {externalCostChoices}=await import('../functions/_lib/external-costs.js');
 const products=await externalCostChoices(db),byId=new Map(products.map(p=>[p.id,p]));
 assert.equal(byId.get(1).configured,215);assert.equal(byId.get(1).history.cost,205);
 assert.equal(byId.get(2).unit,true);assert.equal(byId.get(2).history.quantity,50);assert.equal(byId.get(2).history.cost,260);
 assert.equal(byId.get(3).configured,null);assert.equal(byId.get(3).history,undefined);
 assert.equal(byId.get(4).history,undefined);assert.equal(byId.get(5).unit,false);assert.equal(byId.get(5).configured,7500);
 assert.equal(byId.get(900001).history.cost,190);assert.equal(byId.get(910001).history.cost,300);
 const env={DB:db,ADMIN_EMAIL:'owner@example.test',SESSION_SECRET:secret};
 const html=await (await externalRoute({request:req('/ventas-externas'),env})).text();
 assert.match(html,/data-product="110 diamantes" data-unit="no" data-configured="215" data-history="205"/);
 assert.match(html,/data-product="Fragmentos evolutivos" data-unit="yes" data-configured="6" data-history="260" data-base="50"/);
 assert.match(html,/external-sale-costs\.js/);
 const anon=await externalRoute({request:new Request('https://thenabijo.pages.dev/ventas-externas'),env});assert.equal(anon.status,403);assert.doesNotMatch(await anon.text(),/data-history/);
 assert.equal(sql.prepare("SELECT COUNT(*) n FROM yape_orders").get().n,9);
 sql.close();
});
test('automatic cost scales by package or actual units without floating point currency drift',async()=>{
 const {referenceTotal,inputCents}=await import('../assets/external-sale-costs.js');
 assert.equal(referenceTotal(205,1,3),615);
 assert.equal(referenceTotal(260,50,1450),7540);
 assert.equal(referenceTotal(266,50,7),37);
 assert.equal(referenceTotal(100,1,0),null);
 assert.equal(referenceTotal(100000000,1,2),null);
 assert.equal(referenceTotal(100,0,2),null);
 assert.equal(inputCents('12,05'),1205);
 assert.equal(inputCents('0'),0);
 assert.equal(inputCents('NaN'),null);
});
