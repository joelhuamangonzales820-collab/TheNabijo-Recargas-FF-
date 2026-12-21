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
function req(path,body=null,email='owner@example.test',origin='https://thenabijo.pages.dev'){
 const p=Buffer.from(JSON.stringify({email,sub:'fake-account',exp:Date.now()+60000})).toString('base64url');
 const sig=createHmac('sha256',secret).update(p).digest('base64url');
 return new Request('https://thenabijo.pages.dev'+path,{method:body?'POST':'GET',headers:{Cookie:'session='+p+'.'+sig,...(body?{Origin:origin,'Content-Type':'application/x-www-form-urlencoded'}:{})},...(body?{body:body.toString()}:{})});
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
 const f=form();assert.equal((await externalRoute({request:req(path,f,'owner@example.test','https://evil.test'),env})).status,403);
 const save=await externalRoute({request:req(path,f),env});assert.equal(save.status,303);assert.match(save.headers.get('Location'),/notice=saved/);
 const list=await externalRoute({request:req(path),env});const html=await list.text();assert.match(html,/572 diamantes &lt;demo&gt;/);assert.doesNotMatch(html,/<demo>/);assert.match(html,/S\/ 3\.00/);
 const monthly=await statsRoute({request:req(stats),env});assert.equal(monthly.status,200);const report=await monthly.text();assert.match(report,/S\/ 18\.20/);assert.match(report,/Ventas externas incluidas/);assert.match(report,/S\/ 4\.20/);
 const voidForm=new URLSearchParams({action:'void',id:f.get('id'),reason:'Duplicado'});
 assert.equal((await externalRoute({request:req(path,voidForm),env})).status,303);
 assert.match(await (await externalRoute({request:req(path),env})).text(),/Anulada/);
 sql.close();
});
