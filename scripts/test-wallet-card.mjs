import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {getOrCreateWalletCard,findWalletCardAccount,walletCardGuard,validWalletCardBlocks} from '../functions/_lib/wallet-card.js';
function fixture(){
 const s=new DatabaseSync(':memory:');s.exec("PRAGMA foreign_keys=ON; CREATE TABLE customer_accounts(user_id TEXT PRIMARY KEY,alias TEXT,name TEXT); INSERT INTO customer_accounts VALUES('a','Alice','Alice A'),('b','Bob','Bob B'),('c','Cora','Cora C')");
 const db={prepare(sql){const stmt=(args=[])=>({bind(...a){return stmt(a)},async first(){return s.prepare(sql).get(...args)||null},async run(){return {meta:s.prepare(sql).run(...args)}}});return stmt()}};
 return {s,db};
}
test('twelve digits persist per account, with unique first and last blocks even if the middle differs',async()=>{
 const {s,db}=fixture();try{
  const a=await getOrCreateWalletCard(db,'a',()=> '000112349999');
  assert.deepEqual({...a},{number:'000112349999',first4:'0001',last4:'9999'});
  assert.deepEqual(await getOrCreateWalletCard(db,'a',()=>{throw Error('must not regenerate')}),a);
  let n=0;const b=await getOrCreateWalletCard(db,'b',()=>++n===1?'000156789999':'100256789999');
  assert.equal(n,2);assert.equal(b.number,'100256789999');
  assert.equal((await findWalletCardAccount(db,'0001','9999')).user_id,'a');
  assert.equal((await findWalletCardAccount(db,'1002','9999')).user_id,'b');
  assert.equal(await findWalletCardAccount(db,'0001','9998'),null);
  assert.equal(await getOrCreateWalletCard(db,'unregistered',()=> '155512343333'),null);
  assert.equal(validWalletCardBlocks(1,'9999'),false);
 }finally{s.close()}
});
test('random assignments are 12 digits, stay stable and use unique pairs',async()=>{
 const {s,db}=fixture();try{
  const pairs=new Set();for(let n=0;n<100;n++){
   const id='user-'+n;s.prepare('INSERT INTO customer_accounts VALUES(?,?,?)').run(id,id,id);
   const card=await getOrCreateWalletCard(db,id);assert.match(card.number,/^\d{12}$/);const pair=card.first4+card.last4;assert.equal(pairs.has(pair),false);pairs.add(pair);
  }
 }finally{s.close()}
});
test('exact card guard cannot credit another account, and deleted cards never move to a new user',async()=>{
 const {s,db}=fixture();try{
  await getOrCreateWalletCard(db,'a',()=> '123456789012');
  await getOrCreateWalletCard(db,'b',()=> '847295671042');
  const correct=walletCardGuard('a','1234','9012'),wrong=walletCardGuard('b','1234','9012');
  assert.ok(s.prepare('SELECT 1 WHERE 1=1'+correct.sql).get(...correct.args));
  assert.equal(s.prepare('SELECT 1 WHERE 1=1'+wrong.sql).get(...wrong.args),undefined);
  s.exec("DELETE FROM customer_accounts WHERE user_id='a'");
  assert.equal(await findWalletCardAccount(db,'1234','9012'),null);
  let tries=0;const c=await getOrCreateWalletCard(db,'c',()=>++tries===1?'123411119012':'555566667777');
  assert.equal(tries,2);assert.equal(c.number,'555566667777');
  assert.equal(s.prepare('SELECT 1 WHERE 1=1'+correct.sql).get(...correct.args),undefined);
 }finally{s.close()}
});
