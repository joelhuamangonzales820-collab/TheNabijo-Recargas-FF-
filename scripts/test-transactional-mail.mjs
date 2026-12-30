import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {prepareTransactionalMail,drainTransactionalMail} from '../functions/_lib/transactional-mail.js';
function fixture(){
 const sql=new DatabaseSync(':memory:');
 const db={prepare(q){return make(q,[])},async batch(stmts){sql.exec('BEGIN');try{const r=[];for(const s of stmts)r.push(await s.run());sql.exec('COMMIT');return r}catch(e){sql.exec('ROLLBACK');throw e}}};
 function make(q,args){return{bind(...a){return make(q,a)},async run(){return{meta:{changes:Number(sql.prepare(q).run(...args).changes)}}},async first(){return sql.prepare(q).get(...args)||null},async all(){return{results:sql.prepare(q).all(...args)}}}}
 sql.exec("CREATE TABLE customer_emails(user_id TEXT PRIMARY KEY,email TEXT); CREATE TABLE yape_orders(id TEXT PRIMARY KEY,user_id TEXT,product_id INTEGER,product_name TEXT,cents INTEGER,created INTEGER,payment_id TEXT,status TEXT); CREATE TABLE wallet_adjustments(id TEXT PRIMARY KEY,user_id TEXT,admin_id TEXT,delta_cent INTEGER,created INTEGER); INSERT INTO customer_emails VALUES('person','person@example.test')");
 return {sql,env:{DB:db,RESEND_API_KEY:'test-key'}};
}
test('only committed new transactions receive one alert, with a separate budget for authentication',async()=>{
 const {env,sql}=fixture(),messages=[],old=globalThis.fetch;
 globalThis.fetch=async(url,init)=>{assert.equal(url,'https://api.resend.com/emails');messages.push({key:init.headers['Idempotency-Key'],...JSON.parse(init.body)});return Response.json({id:'mock'})};
 try{
  await prepareTransactionalMail(env);
  const t=Date.now()+10,add=(id,p,c,created,payment,status)=>sql.prepare('INSERT INTO yape_orders VALUES(?,?,?,?,?,?,?,?)').run(id,'person',p,'<Diamantes>',c,created,payment,status);
  add('historical',1,100,t-100000,'pay0','delivered');add('pending',1,100,t,null,'awaiting');add('purchase',1,450,t,'wallet:x','paid');add('topup',0,1200,t,'pay1','paid');add('unpaid',1,100,t,null,'paid');
  sql.prepare('INSERT INTO wallet_adjustments VALUES(?,?,?,?,?)').run('credit','person','admin',100,t);
  sql.prepare('INSERT INTO wallet_adjustments VALUES(?,?,?,?,?)').run('debit','person','admin',-100,t);
  await drainTransactionalMail(env);
  assert.equal(messages.length,3);assert.ok(messages.every(x=>x.to[0]==='person@example.test'));assert.ok(messages.find(x=>x.subject.includes('Compra')).html.includes('&lt;Diamantes&gt;'));
  assert.equal(new Set(messages.map(x=>x.key)).size,3);
  sql.exec("UPDATE yape_orders SET status='delivered' WHERE id='purchase'; UPDATE transaction_mail_settings SET last_sweep=0;");
  await drainTransactionalMail(env);assert.equal(messages.length,3);
  sql.exec("UPDATE auth_rate_limits SET count=65; UPDATE transaction_mail_settings SET last_sweep=0;");
  add('new',1,100,t,'pay4','delivered');await drainTransactionalMail(env);assert.equal(messages.length,3);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM transaction_mail_outbox WHERE state=\'sent\'').get().n,3);
  assert.equal(sql.prepare("SELECT status FROM yape_orders WHERE id='new'").get().status,'delivered');
 }finally{globalThis.fetch=old}
});
