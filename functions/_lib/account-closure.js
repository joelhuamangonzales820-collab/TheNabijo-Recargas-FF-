import {validSecondFactor} from './two-step.js';
// Permanent account closure. Keep order/payment records for reconciliation.
export async function isClosed(db,uid){
 if(!uid||!db)return false;
 const exists=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='closed_customer_accounts'").first();
 return !!exists&&!!await db.prepare("SELECT 1 FROM closed_customer_accounts WHERE user_id=?").bind(uid).first();
}
export async function closedSession(request,env){
 const token=request.headers.get('Cookie')?.split(';').map(x=>x.trim()).find(x=>x.startsWith('session='))?.slice(8);
 if(!token||!env.SESSION_SECRET)return false;
 let u;try{
 const [p,h,...rest]=token.split('.'),dec=x=>Uint8Array.from(atob(x.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(x.length/4)*4,'=')),c=>c.charCodeAt(0)),enc=new TextEncoder();
 const key=await crypto.subtle.importKey('raw',enc.encode(env.SESSION_SECRET),{name:'HMAC',hash:'SHA-256'},false,['verify']);
 if(rest.length||!await crypto.subtle.verify('HMAC',key,dec(h),enc.encode(p)))return false;
 u=JSON.parse(new TextDecoder().decode(dec(p)));if(typeof u.sub!=='string'||u.exp<=Date.now())return false;
 }catch{return false}
 if(u.authMethod==='password'&&!await validPasswordSession(env.DB,u))return true;
 if(!await validSecondFactor(env.DB,u))return true;
 return isClosed(env.DB,u.sub);
}
export async function closeCustomer(db,uid){
 await db.prepare("CREATE TABLE IF NOT EXISTS closed_customer_accounts(user_id TEXT PRIMARY KEY,closed_at INTEGER NOT NULL)").run();
 if(await isClosed(db,uid))return true;
 const tables=new Set((await db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all()).results.map(x=>x.name));
 const orders=tables.has('yape_orders'),adjustments=tables.has('wallet_adjustments');
 const now=Date.now();
 const balance=(orders?"(SELECT COALESCE(SUM(CASE WHEN product_id=0 AND status='paid' THEN cents WHEN product_id>0 AND status IN ('paid','delivered') AND payment_id LIKE 'wallet:%' THEN -cents ELSE 0 END),0) FROM yape_orders WHERE user_id=?)":"0")+"+"+(adjustments?"(SELECT COALESCE(SUM(delta_cent),0) FROM wallet_adjustments WHERE user_id=?)":"0");
 const pending=orders?" AND NOT EXISTS(SELECT 1 FROM yape_orders WHERE user_id=? AND (status='review' OR (status='paid' AND product_id>0) OR (status='awaiting' AND expires>=?)))":"";
 const birthday=tables.has('birthday_claims')?" AND NOT EXISTS(SELECT 1 FROM birthday_claims WHERE user_id=? AND status IN ('pending','approved'))":"";
 const args=[uid,now,...(orders?[uid]:[]),...(adjustments?[uid]:[]),...(orders?[uid,now]:[]),...(birthday?[uid]:[])];
 const writes=[
 db.prepare("INSERT OR IGNORE INTO closed_customer_accounts(user_id,closed_at) SELECT ?,? WHERE ("+balance+")=0"+pending+birthday).bind(...args)
 ];
 // Prevent an old in-flight login from restoring the account and checkout from opening a new order.
 if(tables.has('customer_accounts'))writes.push(db.prepare("CREATE TRIGGER IF NOT EXISTS closed_customer_no_register BEFORE INSERT ON customer_accounts WHEN EXISTS(SELECT 1 FROM closed_customer_accounts c WHERE c.user_id=NEW.user_id) BEGIN SELECT RAISE(IGNORE); END"));
 if(orders)writes.push(db.prepare("CREATE TRIGGER IF NOT EXISTS closed_customer_no_order BEFORE INSERT ON yape_orders WHEN EXISTS(SELECT 1 FROM closed_customer_accounts c WHERE c.user_id=NEW.user_id) BEGIN SELECT RAISE(IGNORE); END"));
 for(const t of ['customer_emails','customer_profiles','customer_countries','customer_accounts','customer_sex','customer_game_ids','birthday_profiles','birthday_claims','customer_favorites','auth_passwords','auth_totp','auth_totp_pending','auth_totp_recovery','auth_totp_login','auth_totp_limits'])if(tables.has(t))writes.push(db.prepare("DELETE FROM "+t+" WHERE user_id=? AND EXISTS(SELECT 1 FROM closed_customer_accounts WHERE user_id=?)").bind(uid,uid));
 await db.batch(writes);
 return isClosed(db,uid);
}


// A password reset rotates the credential version and invalidates older password sessions.
export async function validPasswordSession(db,u){
 if(u?.authMethod!=='password')return true;
 if(typeof u.credentialVersion!=='string'||!u.sub||typeof u.email!=='string')return false;
 const row=await db.prepare('SELECT p.version,p.email_key,em.email FROM auth_passwords p JOIN customer_emails em ON em.user_id=p.user_id WHERE p.user_id=?').bind(u.sub).first();
 return !!row&&row.version===u.credentialVersion&&row.email_key===u.email.trim().toLowerCase()&&row.email_key===row.email.trim().toLowerCase();
}
