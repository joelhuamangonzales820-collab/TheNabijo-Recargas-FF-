import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {FF_CARDS,ffCard} from '../functions/_lib/ff-card-products.js';
import {cardQuote,cardCheckout,cardAvailability,cardSnapshotMatches,dispatchHexzCard,cardSnapshotSchema} from '../functions/_lib/hexz-ff-cards.js';
import {catalog,stockState,isPublicFreeFireProduct} from '../functions/api/catalog.js';
import {verifyPlayer} from '../functions/api/player.js';

const local=Object.fromEntries(FF_CARDS.map((p,i)=>[p.key,{...p,id:i+70,category:'cards'}]));
const products=FF_CARDS.map((p,i)=>({name:'Free Fire '+p.name,product_id:'test-card-'+i,sku:'HX-CARD'+i,family_id:'free-fire',region:'LATAM',section:'pass',currency:'USD',min_quantity:1,max_quantity:1,in_stock:true,price:['0.4070','1.5700','6.6870'][i]}));
const market={products,available:900000};
const d1=()=>{const sql=new DatabaseSync(':memory:');const db={prepare(query){let args=[];return {bind(...x){args=x;return this},async all(){return {results:sql.prepare(query).all(...args)}},async first(){return sql.prepare(query).get(...args)||null},async run(){return {meta:{changes:Number(sql.prepare(query).run(...args).changes)}}}}},async batch(statements){sql.exec('BEGIN');try{const out=[];for(const q of statements)out.push(await q.run());sql.exec('COMMIT');return out}catch(e){sql.exec('ROLLBACK');throw e}}};return {db,sql}};
test('membership exact matching; basic and weekly cannot substitute each other; cost rounds up',()=>{
 assert.equal(cardQuote(market,local['weekly-basic'],34800).cost,142);
 assert.equal(cardQuote(market,local.weekly,34800).cost,547);
 assert.equal(cardQuote(market,local.monthly,34800).cost,2328);
 assert.equal(cardQuote(market,local.weekly,34800).pid,'test-card-1');
 for(const change of [{region:'GLOBAL'},{section:'recharge'},{family_id:'other'},{currency:'PEN'},{in_stock:false},{available_stock:0},{min_quantity:2},{max_quantity:10},{price:'9.0000'},{name:'Free Fire Tarjeta semanal básica'}]){
  assert.equal(cardQuote({...market,products:[{...products[1],...change}]},local.weekly,34800),null);
 }
 assert.equal(cardQuote({...market,products:[products[1],products[1]]},local.weekly,34800),null);
 assert.equal(cardQuote({...market,available:1},local.weekly,34800),null);
 assert.equal(cardQuote({...market,available:undefined},local.weekly,34800),null);
 assert.equal(ffCard({name:'Tarjeta mensual especial',category:'cards'}),null);
});
test('catalog migration keeps only the three requested cards purchasable; never deletes history',async()=>{
 const {db,sql}=d1();
 // Simulate an established store with the former stock constraint.
 sql.exec("CREATE TABLE store_stock(stock_group TEXT PRIMARY KEY CHECK(stock_group IN ('diamonds','fragments','crates','maxeo','passes')),paused INTEGER NOT NULL);INSERT INTO store_stock VALUES('diamonds',0)");
 let rows=await catalog(db);
 let cards=rows.filter(p=>p.category==='cards'&&p.active===1&&isPublicFreeFireProduct(p));
 assert.deepEqual(cards.map(p=>p.cents).sort((a,b)=>a-b),[180,700,3000]);
 const stock=await stockState(db);
 for(const g of ['passes','fragments','crates','maxeo'])assert.ok(stock.has(g));
 assert.ok(!stock.has('cards')&&!stock.has('diamonds'));
 const oldBundle=rows.find(p=>p.sku==='evo-token-1000');
 assert.equal(oldBundle.active,0);assert.equal(isPublicFreeFireProduct({...oldBundle,active:1}),false);
 sql.prepare("UPDATE catalog SET cents=185 WHERE id=?").run(cards.find(p=>ffCard(p).key==='weekly-basic').id);
 sql.exec("UPDATE store_stock SET paused=1 WHERE stock_group='cards'");
 rows=await catalog(db);
 assert.equal(rows.find(p=>ffCard(p)?.key==='weekly-basic').cents,185);
 assert.ok((await stockState(db)).has('cards'));
});
function fakeEnv(){
 const {db,sql}=d1();
 sql.exec("CREATE TABLE hexz_diamond_settings(id INTEGER PRIMARY KEY,mode TEXT,rate INTEGER);INSERT INTO hexz_diamond_settings VALUES(1,'all',34800);CREATE TABLE store_maintenance(id INTEGER PRIMARY KEY,enabled INTEGER,updated INTEGER);CREATE TABLE ciru_emergency_pause(id INTEGER PRIMARY KEY,paused INTEGER);CREATE TABLE yape_orders(id TEXT PRIMARY KEY,product_id INTEGER,cents INTEGER,status TEXT,payment_id TEXT);CREATE TABLE ciru_dispatch(order_id TEXT PRIMARY KEY,reference TEXT UNIQUE,provider_id TEXT,quantity INTEGER,state TEXT,remote_id TEXT,remote_state TEXT,updated INTEGER)");
 return {sql,env:{DB:db,YAPE_CHECKOUT_ENABLED:'true',HEXZ_API_KEY:'hxd_live_dummy_test_key'}};
}
function fakeReader(calls,options={}){
 return async(key,path,body,idem)=>{
  calls.push({path,body,idem});
  if(path.includes('/api/v1/catalog?'))return {ok:true,data:{items:options.products??products}};
  if(path==='/api/v1/balance')return {ok:true,data:{currency:'USD',available_balance:'90.0000'}};
  if(path==='/api/v1/player/validate')return {ok:true,data:{status:options.invalid?'invalid':options.unverified?'unverified':'valid',player:options.player??{name:'TestAccount',region:'LATAM'}}};
  if(path==='/api/v1/orders')return options.uncertain?{ok:false,error:'timeout'}:{ok:true,data:{order:{id:'remote-card',status:'confirmed'}}};
  throw Error('unexpected request');
 }
}
test('public checks are read-only; checkout validates UID and captures exact remote product',async()=>{
 const {env}=fakeEnv(),calls=[],reader=fakeReader(calls);
 const ready=await cardAvailability(env,Object.values(local),reader);assert.equal(ready.size,3);
 assert.ok(calls.every(x=>x.body===undefined));
 const p=local.weekly,q=await cardCheckout(env,p,'123456789',p.cents,reader);
 assert.equal(q.pid,'test-card-1');assert.equal(calls.at(-1).path,'/api/v1/player/validate');
 assert.deepEqual(calls.at(-1).body,{product_id:'test-card-1',target_payload:{player_id:'123456789'}});
 assert.equal(await cardCheckout(env,p,'123456789',p.cents,fakeReader([], {invalid:true})),null);
 assert.equal(cardSnapshotMatches({product_id:p.id,card_key:q.key,hexz_product_id:q.pid,sale_cent:q.sale},p,q),true);
});
test('paid card dispatch is exclusive; never substitutes, never repeats an uncertain POST',async()=>{
 for(const uncertain of [false,true]){
  const {env,sql}=fakeEnv(),p=local.monthly,o={id:'00000000-0000-0000-0000-000000000001',product_id:p.id,cents:p.cents,player_id:'123456789'};
  const calls=[],read=fakeReader(calls,{uncertain});
  sql.exec(cardSnapshotSchema);
  sql.prepare("INSERT INTO yape_orders VALUES(?,?,?,?,?)").run(o.id,p.id,p.cents,'paid','payment-proof');
  sql.prepare("INSERT INTO hexz_ff_card_orders VALUES(?,?,?,?,?,?,?)").run(o.id,p.id,p.key,'test-card-2',p.cents,2328,34800);
  const first=await dispatchHexzCard(env,o,p,read);assert.equal(first.status,uncertain?502:200);
  assert.equal(sql.prepare('SELECT state FROM ciru_dispatch').get().state,uncertain?'needs_review':'submitted');
  assert.equal((await dispatchHexzCard(env,o,p,read)).status,409);
  assert.equal(calls.filter(x=>x.path==='/api/v1/orders').length,1);
  assert.equal(calls.find(x=>x.path==='/api/v1/orders').body.items[0].catalog_item_id,'test-card-2');
 }
});

test('card verification works with CiruStore absent, confirms each exact selected card, and persists the real nickname for checkout',async()=>{
 const {env,sql}=fakeEnv(),calls=[],reader=fakeReader(calls);
 const rows=await catalog(env.DB);
 const cards=rows.filter(p=>p.category==='cards'&&p.active===1&&ffCard(p));
 for(const p of cards){
  const req=new Request('https://thenabijo.pages.dev/api/player',{method:'POST',headers:{Origin:'https://thenabijo.pages.dev','Content-Type':'application/json'},body:JSON.stringify({playerId:'123456789',productId:p.id})});
  const res=await verifyPlayer(req,env,reader),data=await res.json();
  assert.equal(res.status,200,JSON.stringify(data));assert.equal(data.valido,true);assert.equal(data.nickname,'TestAccount');
  const remote=products.find(x=>x.name==='Free Fire '+p.name);
  assert.equal(calls.at(-1).body.product_id,remote.product_id);
  assert.equal(JSON.parse(sql.prepare("SELECT data FROM player_cache WHERE id='123456789'").get().data).nickname,'TestAccount');
 }
 assert.equal(calls.filter(x=>x.path==='/api/v1/orders').length,0);
});
test('invalid, unverified, and nameless membership results never create verification cache',async()=>{
 for(const options of [{invalid:true},{unverified:true},{player:{}},{player:{name:'Sandbox Player'}}]){
  const {env,sql}=fakeEnv(),cards=(await catalog(env.DB)).filter(p=>p.category==='cards'&&p.active===1);
  const req=new Request('https://thenabijo.pages.dev/api/player',{method:'POST',headers:{Origin:'https://thenabijo.pages.dev','Content-Type':'application/json'},body:JSON.stringify({playerId:'123456789',productId:cards[0].id})});
  const res=await verifyPlayer(req,env,fakeReader([],options)),data=await res.json();
  assert.notEqual(data.valido,true);
  assert.equal(sql.prepare('SELECT count(*) AS n FROM player_cache').get().n,0);
 }
});
