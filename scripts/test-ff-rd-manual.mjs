import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {DatabaseSync} from 'node:sqlite';
import {RD_PRODUCTS,RD_ORDER_SCHEMA,RD_CACHE_SCHEMA,isRdId,rdCheckoutInput,rdSnapshotMatches} from '../functions/_lib/ff-rd.js';
import {onRequestPost as offers} from '../functions/api/ff-rd-offers.js';
import {binanceSelected,binanceSchemaStatements} from '../functions/_lib/binance-state.js';
const src=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const orders=src('functions/api/yape/orders.js'),ciru=src('functions/api/ciru.js');
const literal=(source,name)=>JSON.parse(source.match(new RegExp('(?:const )'+name+'=("(?:\\\\.|[^"\\\\])*")'))[1]);
function trigger(source,name){const line=source.split('\n').find(x=>x.includes('CREATE TRIGGER IF NOT EXISTS '+name+' '));return JSON.parse(line.match(/"(?:\\.|[^"\\])*"/g).find(x=>x.includes('CREATE TRIGGER IF NOT EXISTS '+name+' ')))}
function expand(source,values){const expression=source.slice(source.indexOf('prepare(')+8,source.indexOf(').bind('));return expression.match(/"(?:\\.|[^"\\])*"|amountFree|unlockedSQL|accountBalanceSQL|binanceSelected\('yape_orders'\)/g).map(s=>s.startsWith('"')?JSON.parse(s):values[s]).join('')}
function adapter(sqlite){return {prepare(sql){let args=[];return {bind(...a){args=a;return this},async first(){return sqlite.prepare(sql).get(...args)},async run(){if(/^\s*SELECT\b/i.test(sql))return {results:sqlite.prepare(sql).all(...args)};const r=sqlite.prepare(sql).run(...args);return {meta:{changes:r.changes}}},async all(){return {results:sqlite.prepare(sql).all(...args)}}}},async batch(rows){sqlite.exec('BEGIN');try{const result=[];for(const r of rows)result.push(await r.run());sqlite.exec('COMMIT');return result}catch(e){sqlite.exec('ROLLBACK');throw e}}}}
function dbFixture(){
 const db=new DatabaseSync(':memory:');
 db.exec("CREATE TABLE yape_orders(id TEXT PRIMARY KEY,user_id TEXT,product_id INTEGER,product_name TEXT,player_id TEXT,nickname TEXT,cents INTEGER,created INTEGER,expires INTEGER,code TEXT,submitted INTEGER,status TEXT DEFAULT 'awaiting',payment_id TEXT UNIQUE,bank_ref TEXT UNIQUE);CREATE TABLE yape_closed_windows(order_id TEXT PRIMARY KEY,closed_at INTEGER);CREATE TABLE yape_cancel_audit(order_id TEXT,cancelled_at INTEGER);CREATE TABLE yape_security_lock(user_id TEXT,blocked_until INTEGER);CREATE TABLE wallet_adjustments(user_id TEXT,delta_cent INTEGER);CREATE TABLE store_sales_pause(id INTEGER,paused INTEGER);CREATE TABLE ciru_emergency_pause(id INTEGER,paused INTEGER);CREATE TABLE store_maintenance(id INTEGER,enabled INTEGER);CREATE TABLE ciru_recovery(order_id TEXT PRIMARY KEY,attempted INTEGER,error TEXT);");
 db.exec(RD_ORDER_SCHEMA);db.exec(RD_CACHE_SCHEMA);
 db.exec(trigger(ciru,'ff_rd_no_auto_recovery_v1'));db.exec(trigger(ciru,'ciru_enqueue_paid_v1'));
 for(const stmt of binanceSchemaStatements({prepare:sql=>sql}))db.exec(stmt);
 return db;
}
test('six owner-approved package IDs and prices; only verified RD SKU, unit quantity and exact price are accepted',()=>{
 assert.deepEqual(RD_PRODUCTS.map(p=>[p.id,p.diamantes,p.cents]),[[950001,110,250],[950002,341,800],[950003,572,1300],[950004,1166,2400],[950005,2398,4400],[950006,6160,10000]]);
 const valid={productId:950001,expectedBaseCents:250,quantity:1,playerId:'123456789',coupon:''};
 assert.equal(rdCheckoutInput(valid),RD_PRODUCTS[0]);for(const patch of [{productId:1},{expectedBaseCents:1},{quantity:2},{playerId:'abc'},{coupon:'CUPON'}])assert.equal(rdCheckoutInput({...valid,...patch}),null);
 assert.equal(isRdId(950000),false);assert.equal(isRdId(950007),false);
 const order={product_id:950001,player_id:'123456789',cents:250},snap={product_id:950001,player_id:'123456789',diamonds:110,sale_cent:250};assert.equal(rdSnapshotMatches(order,snap),true);assert.equal(rdSnapshotMatches(order,{...snap,diamonds:341}),false);assert.equal(rdSnapshotMatches(order,{...snap,player_id:'12345'}),false);
});
test('real promotion lookup contract ignores non-50%, unknown packages, injected prices and duplicates',async()=>{
 const db=new DatabaseSync(':memory:');db.exec('CREATE TABLE player_cache(id TEXT PRIMARY KEY,data TEXT,expires INTEGER)');db.prepare('INSERT INTO player_cache VALUES(?,?,?)').run('123456789',JSON.stringify({valido:true,nickname:'Test'}),Date.now()+120000);
 const env={DB:adapter(db),CIRU_API_KEY:'test-only'};
 let calls=0;const old=globalThis.fetch;globalThis.fetch=async()=>{calls++;return Response.json({ok:true,playerId:'123456789',hayOfertas:true,ofertas:[{diamantes:110,descuento:50,precioCent:1},{diamantes:110,descuento:50},{diamantes:341,descuento:20},{diamantes:'572',descuento:'50'},{diamantes:999,descuento:50}]})};
 const req=id=>new Request('https://store.test/api/ff-rd-offers',{method:'POST',headers:{Origin:'https://store.test','Content-Type':'application/json'},body:JSON.stringify({playerId:id})});
 try{const invalid=await offers({request:req('55555'),env});assert.equal(invalid.status,409);assert.equal(calls,0);const r=await offers({request:req('123456789'),env});assert.equal(r.status,200);const j=await r.json();assert.deepEqual(j.ofertas.map(o=>[o.productId,o.diamantes,o.precioCent]),[[950001,110,250],[950003,572,1300]]);assert.equal((await offers({request:req('123456789'),env})).status,200);assert.equal(calls,1)}finally{globalThis.fetch=old;db.close()}
});
test('actual order insert prevents duplicate active offers even across customers; payment confirmation never queues RD',()=>{
 const db=dbFixture(),now=Date.now(),expiry=now+900000,uid='customer-one',player='123456789';
 const start=orders.slice(orders.indexOf("if(body.action==='start'){"),orders.indexOf("if(body.game==='mobile-legends'){",orders.indexOf("if(body.action==='start'){")));
 const line=start.split('\n').find(x=>x.includes('INSERT INTO yape_orders'));
 const sql=expand(line,{amountFree:literal(orders,'amountFree'),unlockedSQL:literal(orders,'unlockedSQL')});
 const insert=(id,user,p,mode=1)=>db.prepare(sql).run(id,user,p.id,p.name,player,'Test',p.cents,now,expiry,user,now-900000,p.cents,now,now,mode,user,now,player,p.id,now).changes;
 assert.equal(insert('rd1',uid,RD_PRODUCTS[0]),1);assert.equal(insert('rd2','customer-two',RD_PRODUCTS[0]),0);assert.equal(insert('rd3','customer-two',RD_PRODUCTS[1]),1);
 db.prepare('INSERT INTO ff_rd_orders VALUES(?,?,?,?,?,?)').run('rd1',950001,player,110,250,now);
 const pending="SELECT COUNT(*) AS n FROM ff_rd_orders r JOIN yape_orders o ON o.id=r.order_id AND o.product_id=r.product_id AND o.player_id=r.player_id AND o.cents=r.sale_cent WHERE o.status='paid' AND o.payment_id IS NOT NULL";
 assert.equal(db.prepare(pending).get().n,0);
 db.prepare("UPDATE yape_orders SET status='paid',payment_id='yape:local-test' WHERE id='rd1'").run();
 assert.equal(db.prepare(pending).get().n,1);assert.equal(db.prepare("SELECT COUNT(*) AS n FROM ciru_recovery WHERE order_id='rd1'").get().n,0);
 db.prepare("INSERT OR IGNORE INTO ciru_recovery VALUES('rd1',?,'manual should never queue')").run(now);assert.equal(db.prepare("SELECT COUNT(*) AS n FROM ciru_recovery WHERE order_id='rd1'").get().n,0);
 db.prepare("INSERT INTO yape_orders(id,user_id,product_id,product_name,player_id,nickname,cents,created,expires) VALUES('normal',?,1,'110 diamantes',?,'Test',320,?,?)").run(uid,player,now,expiry);db.prepare("UPDATE yape_orders SET status='paid',payment_id='normal-payment' WHERE id='normal'").run();assert.equal(db.prepare("SELECT COUNT(*) AS n FROM ciru_recovery WHERE order_id='normal'").get().n,1);
 db.prepare("UPDATE yape_orders SET status='delivered' WHERE id='rd1' AND status='paid' AND payment_id IS NOT NULL").run();assert.equal(db.prepare(pending).get().n,0);assert.equal(insert('rd-after-delivery','another-buyer',RD_PRODUCTS[0]),0);assert.equal(insert('rd-other-pack','another-buyer',RD_PRODUCTS[2]),1);
 assert.match(ciru,/if\(o&&isRdId\(o.product_id\)\)return json\(\{ok:true,state:'manual_pending'/);assert.match(src('functions/_lib/yape-auto.js'),/order\?\.product_id>0&&!isRdId/);
 db.close();
});
test('real RD wallet debit SQL honours funds and prevents duplicate payment or auto dispatch',()=>{
 const db=dbFixture(),now=Date.now(),uid='buyer',player='123456789',p=RD_PRODUCTS[0],id='rd-wallet';
 db.prepare("INSERT INTO yape_orders(id,user_id,product_id,product_name,player_id,nickname,cents,created,expires) VALUES(?,?,?,?,?,?,?,?,?)").run(id,uid,p.id,p.name,player,'Test',p.cents,now,now+900000);
 db.prepare('INSERT INTO ff_rd_orders VALUES(?,?,?,?,?,?)').run(id,p.id,player,p.diamantes,p.cents,now);
 const branch=orders.slice(orders.indexOf('if(body.action===\'wallet_buy\')'),orders.indexOf('if(isRobloxId(o.product_id))',orders.indexOf('if(body.action===\'wallet_buy\')')));
 const line=branch.split('\n').find(x=>x.includes('UPDATE OR IGNORE yape_orders SET status='));
 const balanceSQL=literal(orders,'balanceSQL'),accountBalanceSQL="(SELECT "+balanceSQL+" FROM yape_orders WHERE user_id=?) + (SELECT COALESCE(SUM(delta_cent),0) FROM wallet_adjustments WHERE user_id=?)";
 const sql=expand(line,{"binanceSelected('yape_orders')":binanceSelected('yape_orders'),accountBalanceSQL,unlockedSQL:literal(orders,'unlockedSQL')});
 const pay=()=>db.prepare(sql).run('wallet:'+id,id,uid,p.id,p.cents,now,uid,uid,p.cents,uid,now,p.diamantes).changes;
 assert.equal(pay(),0);db.prepare('INSERT INTO wallet_adjustments VALUES(?,?)').run(uid,500);assert.equal(pay(),1);assert.equal(pay(),0);
 assert.equal(db.prepare('SELECT payment_id FROM yape_orders WHERE id=?').get(id).payment_id,'wallet:'+id);assert.equal(db.prepare('SELECT COUNT(*) AS n FROM ciru_recovery').get().n,0);db.close();
});

test('normal products are always visible; positive eligible offers alone reveal promotions and purchase requires current verified ID',async()=>{
 class Element{constructor(){this.hidden=true;this.children=[];this.dataset={};this.handlers={};this.value='';this.textContent='';this.attrs={}}addEventListener(t,fn){this.handlers[t]=fn}append(...els){this.children.push(...els)}replaceChildren(...els){this.children=els}setAttribute(k,v){this.attrs[k]=v}removeAttribute(k){delete this.attrs[k]}querySelector(){return this.button}get childElementCount(){return this.children.length}scrollIntoView(){}focus(){}requestSubmit(){return this.handlers.submit({preventDefault(){}})}}
 const ids=['ff-gate-form','ff-gate-id','ff-gate-status','tn-ff-panel','ff-verified-catalog','ff-rd-offers','ff-gate-player','ff-rd-grid','ff-rd-status','ff-gate-player-avatar','ff-gate-player-banner','ff-gate-player-meta','ff-gate-player-name','ff-gate-player-id','ff-account-gate'];
 const els=Object.fromEntries(ids.map(id=>[id,new Element()]));els['ff-gate-form'].button=new Element();
 const catalog=els['ff-verified-catalog'],section=els['ff-rd-offers'],form=els['ff-gate-form'],input=els['ff-gate-id'],grid=els['ff-rd-grid'];
 const normalButton=new Element(),disabledButton=new Element();disabledButton.disabled=true;disabledButton.textContent='SIN STOCK';catalog.querySelectorAll=()=>[normalButton,disabledButton];catalog.hidden=false;let selected=null;const seen=new Set(),attempts=new Map();const window={TNFFBuyPromotion:offer=>{selected=offer}};
 const fetch=async(url,opts)=>{const {playerId}=JSON.parse(opts.body);if(url==='/api/player'){seen.add(playerId);return{ok:true,json:async()=>playerId==='11111'?{valido:false}:{valido:true,nickname:'Test',nivel:99}}}attempts.set(playerId,(attempts.get(playerId)||0)+1);if(!seen.has(playerId))return{ok:false,json:async()=>({ok:false,code:'RD_VERIFY'})};if(playerId==='33333')return{ok:false,json:async()=>({ok:false})};return{ok:true,json:async()=>({ok:true,playerId,ofertas:playerId==='44444'?[]:[{productId:950001,diamantes:110,precioCent:250,descuento:50},{productId:950002,diamantes:341,precioCent:800,descuento:20}]})}};
 runInNewContext(src('assets/ff-account-first-v4.js'),{window,document:{getElementById:id=>els[id],createElement:()=>new Element(),documentElement:{dataset:{gameView:'free-fire'}}},location:{},fetch,AbortController,URL});
 const verify=async(id)=>{input.value=id;input.handlers.input();assert.equal(section.hidden,true);assert.equal(catalog.hidden,false);assert.equal(normalButton.textContent,'VERIFICAR ID');assert.equal(disabledButton.textContent,'SIN STOCK');await form.requestSubmit();await new Promise(r=>setImmediate(r));};
 assert.equal(window.TNFFAccount.ensure(),false);assert.equal(section.hidden,true);
 await verify('11111');assert.equal(window.TNFFAccount.id,'');assert.equal(section.hidden,true);
 await verify('22222');assert.equal(window.TNFFAccount.id,'22222');assert.equal(section.hidden,false);assert.equal(normalButton.textContent,'SELECCIONAR');assert.equal(grid.children.length,1);assert.equal(grid.children[0].children.at(-1).textContent,'SELECCIONAR');grid.children[0].children.at(-1).onclick();assert.equal(selected.productId,950001);assert.equal(attempts.get('22222'),2);assert.ok(grid.children[0].children.some(el=>el.textContent==='1 vez por ID'));await verify('22222');assert.equal(attempts.get('22222'),3);assert.equal(section.hidden,false);
 await verify('44444');assert.equal(section.hidden,true);assert.equal(grid.children.length,0);assert.equal(window.TNFFAccount.id,'44444');assert.equal(normalButton.textContent,'SELECCIONAR');
 await verify('33333');assert.equal(section.hidden,true);assert.equal(window.TNFFAccount.id,'33333');assert.match(els['ff-gate-status'].textContent,/No pudimos/);assert.equal(catalog.hidden,false);
 assert.match(src('index.html'),/<[^>]+id="ff-verified-catalog"[^>]*>/);assert.doesNotMatch(src('index.html'),/<[^>]+id="ff-verified-catalog"[^>]*\bhidden\b[^>]*>/);
});

test('promotion lookup reports actual upstream refusal, quota, route and valid empty response separately',async()=>{
 const db=new DatabaseSync(':memory:');db.exec('CREATE TABLE player_cache(id TEXT PRIMARY KEY,data TEXT,expires INTEGER)');
 const env={DB:adapter(db),CIRU_API_KEY:'test-only'};
 const old=globalThis.fetch;let response,status,ip=0;
 const request=id=>new Request('https://store.test/api/ff-rd-offers',{method:'POST',headers:{Origin:'https://store.test','Content-Type':'application/json','CF-Connecting-IP':'test-'+(++ip)},body:JSON.stringify({playerId:id})});
 try{
 for(const [n,upstream,expected] of [[1,403,'RD_PROVIDER_403'],[2,401,'RD_PROVIDER_401'],[3,429,'RD_PROVIDER_LIMIT'],[4,404,'RD_PROVIDER_ROUTE'],[5,500,'RD_PROVIDER_HTTP'],[6,200,'RD_PROVIDER_PAYLOAD']]){
  const id='12345678'+n;db.prepare('INSERT INTO player_cache VALUES(?,?,?)').run(id,JSON.stringify({valido:true,nickname:'Test'}),Date.now()+120000);
  globalThis.fetch=async()=>new Response(JSON.stringify({error:'private provider details'}),{status:upstream});
  const r=await offers({request:request(id),env});const json=await r.json();assert.equal(json.code,expected);assert.equal(json.ok,false);assert.doesNotMatch(JSON.stringify(json),/private provider details/);assert.equal(db.prepare('SELECT COUNT(*) AS n FROM ff_rd_offer_cache WHERE id=?').get(id).n,0);
 }
 const id='1234567890';db.prepare('INSERT INTO player_cache VALUES(?,?,?)').run(id,JSON.stringify({valido:true,nickname:'Test'}),Date.now()+120000);
 globalThis.fetch=async()=>Response.json({ok:true,playerId:id,hayOfertas:false});
 const r=await offers({request:request(id),env});assert.deepEqual(await r.json(),{ok:true,playerId:id,ofertas:[]});
 }finally{globalThis.fetch=old;db.close()}
});
test('Free Fire uses direct product selection rather than the shopping toolbar',()=>{
 const html=src('index.html');assert.doesNotMatch(html,/TNShopping\?\.attach\(byId/);assert.doesNotMatch(html,/<script[^>]+customer-shopping\.js/);assert.match(html,/data-ff-select-product>VERIFICAR ID/);assert.match(html,/window\.TNFFAccount\.id\?'SELECCIONAR':'VERIFICAR ID'/);assert.match(html,/window\.TNFFAccount\.syncProducts\(\)/);
});

test('paid and delivered RD packages disappear from cached offers but unpaid or different packages remain selectable',async()=>{
 const db=new DatabaseSync(':memory:');db.exec('CREATE TABLE player_cache(id TEXT PRIMARY KEY,data TEXT,expires INTEGER)');
 const player='123456789',env={DB:adapter(db),CIRU_API_KEY:'test-only'},old=globalThis.fetch;let calls=0;
 db.prepare('INSERT INTO player_cache VALUES(?,?,?)').run(player,JSON.stringify({valido:true,nickname:'Test'}),Date.now()+300000);
 const request=()=>new Request('https://store.test/api/ff-rd-offers',{method:'POST',headers:{Origin:'https://store.test','Content-Type':'application/json'},body:JSON.stringify({playerId:player})});
 try{
  globalThis.fetch=async()=>{calls++;return Response.json({ok:true,playerId:player,hayOfertas:true,ofertas:RD_PRODUCTS.map(p=>({diamantes:p.diamantes,descuento:50}))})};
  assert.equal((await(await offers({request:request(),env})).json()).ofertas.length,6);
  const ins=db.prepare("INSERT INTO yape_orders(id,user_id,product_id,product_name,player_id,nickname,cents,created,expires,status,payment_id) VALUES(?,?,?,?,?,?,?,?,?,?,?)");
  for(const [i,id,status,uid] of [[0,player,'paid','one'],[1,player,'delivered','two'],[2,player,'cancelled','three'],[3,'999999999','paid','four']]){
   const p=RD_PRODUCTS[i];ins.run('order'+i,uid,p.id,p.name,id,'Test',p.cents,Date.now(),Date.now()+100000,status,status==='paid'||status==='delivered'?'pay'+i:null);
  }
  const data=await (await offers({request:request(),env})).json();
  assert.deepEqual(data.ofertas.map(p=>p.productId),[950003,950004,950005,950006]);assert.equal(calls,1);
 }finally{globalThis.fetch=old;db.close()}
});
test('mobile promotion and regular diamond cards both use three columns, stacked currency and a complete profile banner',()=>{
 const html=src('index.html');
 assert.match(html,/#ff-rd-grid,\.ff-standard-diamonds\{[^}]*grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/);
 assert.match(html,/#ff-rd-grid \.tn-usdt-price[^}]*display:block!important/);
 assert.match(html,/#ff-gate-player-banner\{[^}]*object-fit:cover;object-position:center/);
 assert.match(html,/<div class="ff-player-details"><img id="ff-gate-player-banner"[^>]*><div id="ff-gate-player-name"/);
 assert.match(html,/#ff-gate-player-banner\[data-square="true"\],#ff-player-banner\[data-square="true"\]\{transform:scale\(2\.5\)/);
 assert.match(src('assets/ff-account-first-v4.js'),/img\.naturalWidth\/img\.naturalHeight<1\.35/);
 assert.match(html,/Cada paquete con 50% de descuento se puede comprar una sola vez por ID/);
});
