export async function ensureProfiles(db){
 if(!db)throw Error('DB unavailable');
 await db.batch([
  db.prepare("CREATE TABLE IF NOT EXISTS customer_profiles (user_id TEXT PRIMARY KEY, alias TEXT NOT NULL COLLATE NOCASE UNIQUE, created_at INTEGER NOT NULL, CHECK(length(alias) BETWEEN 3 AND 24))"),
  db.prepare("CREATE TABLE IF NOT EXISTS customer_accounts (user_id TEXT PRIMARY KEY, alias TEXT, alias_key TEXT UNIQUE, name TEXT NOT NULL DEFAULT '', registered_at INTEGER NOT NULL, CHECK(alias IS NULL OR length(alias) BETWEEN 1 AND 60))"),
  db.prepare("INSERT OR IGNORE INTO customer_accounts(user_id,alias,alias_key,registered_at) SELECT user_id,alias,lower(alias),created_at FROM customer_profiles"),
  db.prepare("CREATE TABLE IF NOT EXISTS customer_emails (user_id TEXT PRIMARY KEY REFERENCES customer_accounts(user_id) ON DELETE CASCADE,email TEXT NOT NULL)")
 ]);
}
export async function getProfile(db,userId){
 await ensureProfiles(db);
 return db.prepare('SELECT alias,registered_at AS created_at FROM customer_accounts WHERE user_id=? AND alias IS NOT NULL').bind(userId).first();
}
export async function registerAccount(db,u,verifiedLogin=false){
 await ensureProfiles(db);
 await db.prepare("INSERT INTO customer_accounts(user_id,name,registered_at) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET name=excluded.name").bind(u.sub,String(u.name||'').slice(0,160),Date.now()).run();
 if(typeof u.email==='string'&&u.email.trim()&&u.email.length<=320){
  const conflict=verifiedLogin?' ON CONFLICT(user_id) DO UPDATE SET email=excluded.email':' ON CONFLICT(user_id) DO NOTHING';
  await db.prepare("INSERT INTO customer_emails(user_id,email) SELECT user_id,? FROM customer_accounts WHERE user_id=?"+conflict).bind(u.email.trim(),u.sub).run();
 }
}
export function normalizeAlias(value){return typeof value==='string'?value.trim().normalize('NFC'):''}
export function aliasKey(value){return value.normalize('NFKC').toLowerCase().normalize('NFC')}
export function validAlias(value){
 return typeof value==='string'&&value.length>0&&value.length<=60&&!/[\p{Cc}\p{Cs}\u202A-\u202E\u2066-\u2069]/u.test(value)&&/[\p{L}\p{N}\p{P}\p{S}]/u.test(value);
}
