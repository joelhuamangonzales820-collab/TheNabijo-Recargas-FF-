// Internal wallet identifiers, not bank-card numbers. A unique first/last pair identifies
// exactly one registered customer. Numbers are stable and retired on account closure.
export async function walletCardSchema(db){
 await db.prepare("CREATE TABLE IF NOT EXISTS wallet_cards (number TEXT NOT NULL PRIMARY KEY CHECK(length(number)=12 AND number NOT GLOB '*[^0-9]*'), user_id TEXT UNIQUE REFERENCES customer_accounts(user_id) ON DELETE SET NULL, first4 TEXT NOT NULL CHECK(length(first4)=4 AND first4=substr(number,1,4)), last4 TEXT NOT NULL CHECK(length(last4)=4 AND last4=substr(number,9,4)), created_at INTEGER NOT NULL, UNIQUE(first4,last4))").run();
}
export function validWalletCardBlocks(first,last){return typeof first==='string'&&typeof last==='string'&&/^\d{4}$/.test(first)&&/^\d{4}$/.test(last)}
function randomBlock(){
 // Rejection sampling avoids modulo bias; preserve leading zeros.
 const a=new Uint32Array(1),limit=4294960000;
 do{crypto.getRandomValues(a)}while(a[0]>=limit);
 return String(a[0]%10000).padStart(4,'0');
}
export async function getOrCreateWalletCard(db,userId,generate=()=>randomBlock()+randomBlock()+randomBlock()){
 await walletCardSchema(db);
 for(let attempt=0;attempt<16;attempt++){
  const old=await db.prepare("SELECT number,first4,last4 FROM wallet_cards WHERE user_id=?").bind(userId).first();
  if(old)return old;
  const number=generate();
  if(typeof number!=='string'||!/^\d{12}$/.test(number))throw Error('Identificador interno inválido');
  const first=number.slice(0,4),last=number.slice(-4);
  await db.prepare("INSERT OR IGNORE INTO wallet_cards(number,user_id,first4,last4,created_at) SELECT ?,user_id,?,?,? FROM customer_accounts WHERE user_id=?").bind(number,first,last,Date.now(),userId).run();
  const saved=await db.prepare("SELECT number,first4,last4 FROM wallet_cards WHERE user_id=?").bind(userId).first();
  if(saved)return saved;
  if(!await db.prepare("SELECT 1 FROM customer_accounts WHERE user_id=?").bind(userId).first())return null;
 }
 throw Error('No se pudo asignar un número de tarjeta único');
}
export async function findWalletCardAccount(db,first,last){
 if(!validWalletCardBlocks(first,last))return null;
 await walletCardSchema(db);
 return db.prepare("SELECT a.user_id,a.alias,a.name,c.number AS cardNumber,c.first4 AS cardFirst,c.last4 AS cardLast FROM wallet_cards c JOIN customer_accounts a ON a.user_id=c.user_id WHERE c.first4=? AND c.last4=?").bind(first,last).first();
}
export function walletCardGuard(userId,first,last){
 if(!validWalletCardBlocks(first,last))throw Error('Identificador interno inválido');
 return {sql:" AND EXISTS(SELECT 1 FROM wallet_cards c JOIN customer_accounts a ON a.user_id=c.user_id WHERE c.user_id=? AND c.first4=? AND c.last4=?)",args:[userId,first,last]};
}
