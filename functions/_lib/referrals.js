import {ensureProfiles,getProfile,registerAccount,normalizeAlias,aliasKey,validAlias} from './customer-profile.js';
import {isOwner} from './admin-access.js';
import {riskSchema,recordReferralSignal,refreshReferralRisk,riskGate} from './referral-risk.js';
const json=(o,status=200)=>Response.json(o,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
export const REFERRAL_MIN_CENT=1000,REFERRAL_REWARD_CENT=50;
export const validReferral=value=>typeof value==='string'&&/^[a-f0-9]{24}$/.test(value);
async function schema(db){
 await ensureProfiles(db);
 await db.batch([
  db.prepare("CREATE TABLE IF NOT EXISTS referral_codes (user_id TEXT PRIMARY KEY,code TEXT NOT NULL UNIQUE)"),
  db.prepare("CREATE TABLE IF NOT EXISTS referrals (invitee_id TEXT PRIMARY KEY,referrer_id TEXT NOT NULL,joined_at INTEGER NOT NULL,CHECK(invitee_id<>referrer_id))"),
  db.prepare("CREATE INDEX IF NOT EXISTS referrals_referrer ON referrals(referrer_id,joined_at)"),
  db.prepare("CREATE TABLE IF NOT EXISTS referral_awards (invitee_id TEXT PRIMARY KEY,referrer_id TEXT NOT NULL,order_id TEXT NOT NULL UNIQUE,player_id TEXT NOT NULL UNIQUE,amount_cent INTEGER NOT NULL CHECK(amount_cent>0),approved_by TEXT NOT NULL,approved_at INTEGER NOT NULL)")
 ]);
}
// Confirm the alias against the owner of the opaque, unique code before OAuth.
export async function confirmReferralAlias(db,code,value){
 const alias=normalizeAlias(value);
 if(!validReferral(code)||!validAlias(alias))return false;
 await schema(db);
 const row=await db.prepare("SELECT c.user_id FROM referral_codes c JOIN customer_accounts a ON a.user_id=c.user_id WHERE c.code=? AND a.alias_key=? AND a.alias IS NOT NULL").bind(code,aliasKey(alias)).first();
 return !!row;
}
export async function registerReferralAccount(db,u,code,signal){
 // Record verified logins even if they do not use a referral link.
 if(signal?.device)await recordReferralSignal(db,u.sub,signal);
 if(!validReferral(code))return registerAccount(db,u,true);
 await schema(db);
 await riskSchema(db);
 const now=Date.now();
 // The first verified Google registration and its invitation are committed together.
 // Existing customers cannot acquire or change their referrer.
 await db.batch([
  db.prepare("INSERT INTO referral_attempts(id,invitee_id,referrer_id,outcome,created) SELECT ?,?,c.user_id,CASE WHEN c.user_id IS NULL OR a.alias IS NULL THEN 'invalid' WHEN c.user_id=? THEN 'self' WHEN EXISTS(SELECT 1 FROM customer_accounts old WHERE old.user_id=?) THEN 'existing' ELSE 'registered' END,? FROM (SELECT 1) z LEFT JOIN referral_codes c ON c.code=? LEFT JOIN customer_accounts a ON a.user_id=c.user_id").bind(crypto.randomUUID(),u.sub,u.sub,u.sub,now,code),
  db.prepare("INSERT OR IGNORE INTO referrals(invitee_id,referrer_id,joined_at) SELECT ?,c.user_id,? FROM referral_codes c JOIN customer_accounts a ON a.user_id=c.user_id WHERE c.code=? AND c.user_id<>? AND a.alias IS NOT NULL AND NOT EXISTS(SELECT 1 FROM customer_accounts old WHERE old.user_id=?)").bind(u.sub,now,code,u.sub,u.sub),
  db.prepare("INSERT OR IGNORE INTO customer_accounts(user_id,name,registered_at) VALUES(?,?,?)").bind(u.sub,String(u.name||'').slice(0,160),now)
 ]);
 await registerAccount(db,u,true);
 await refreshReferralRisk(db);
}
async function eligible(db){
 const names=new Set((await db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all()).results.map(x=>x.name));
 if(!names.has('yape_orders'))return null;
 const checks=[];
 if(names.has('yape_auto_audit'))checks.push("EXISTS(SELECT 1 FROM yape_auto_audit aa WHERE aa.order_id=o.id AND aa.payment_id=o.payment_id)");
 if(names.has('yape_approval_audit'))checks.push("EXISTS(SELECT 1 FROM yape_approval_audit ma WHERE ma.order_id=o.id AND ma.payment_id=o.payment_id)");
 if(!checks.length)return null;
 const tests=names.has('royal_test_orders')?" AND NOT EXISTS(SELECT 1 FROM royal_test_orders t WHERE t.order_id=o.id)":"";
 const bank=names.has('bank_payment_claims')?" AND NOT EXISTS(SELECT 1 FROM bank_payment_claims p WHERE p.order_id=o.id)":"";
 const costs=names.has('order_supplier_costs')?"LEFT JOIN order_supplier_costs sc ON sc.order_id=o.id":"";
 const margin=costs&&names.has('wallet_adjustments')?"MAX(0,o.cents-sc.cost_cent-COALESCE((SELECT SUM(w.delta_cent) FROM wallet_adjustments w WHERE w.id='cashback:'||o.id AND w.delta_cent>0),0))":"NULL";
 return {wallet:names.has('wallet_adjustments'),sql:"SELECT r.invitee_id,r.referrer_id,o.id AS order_id,o.player_id,o.cents,"+margin+" AS margin,ROW_NUMBER() OVER(PARTITION BY r.invitee_id ORDER BY o.created,o.id) AS pos FROM referrals r JOIN customer_accounts a ON a.user_id=r.invitee_id JOIN customer_accounts b ON b.user_id=r.referrer_id JOIN yape_orders o ON o.user_id=r.invitee_id "+costs+" WHERE o.created>=r.joined_at AND o.product_id>0 AND o.status='delivered' AND o.cents>="+REFERRAL_MIN_CENT+" AND o.payment_id IS NOT NULL AND o.payment_id NOT LIKE 'wallet:%' AND length(o.player_id)>0 AND ("+checks.join(" OR ")+")"+tests+bank+" AND NOT EXISTS(SELECT 1 FROM yape_orders other WHERE other.player_id=o.player_id AND other.user_id<>r.invitee_id AND other.product_id>0 AND other.status='delivered' AND other.payment_id IS NOT NULL) AND NOT EXISTS(SELECT 1 FROM referral_awards w WHERE w.player_id=o.player_id AND w.invitee_id<>r.invitee_id)"};
}
const moneySql="(SELECT COALESCE(SUM(CASE WHEN product_id=0 AND status='paid' THEN cents WHEN product_id>0 AND status IN ('paid','delivered') AND payment_id LIKE 'wallet:%' THEN -cents ELSE 0 END),0) FROM yape_orders WHERE user_id=a.referrer_id)+(SELECT COALESCE(SUM(delta_cent),0) FROM wallet_adjustments WHERE user_id=a.referrer_id)";
// Run only after delivery commits (including VIP cashback); the scheduled worker retries failures.
export async function settleReferralRewards(db,orderId=null){
 if(!db)return 0;
 try{
  // Avoid creating referral tables on ordinary checkout traffic before the first invitation.
  if(!await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='referrals'").first())return 0;
  await refreshReferralRisk(db);
  const q=await eligible(db);if(!q?.wallet)return 0;
  const filter="e.pos=1 AND e.margin>=? AND NOT EXISTS(SELECT 1 FROM referral_awards w WHERE w.invitee_id=e.invitee_id) AND "+riskGate;
  const candidates=(await db.prepare("SELECT e.invitee_id,e.order_id FROM ("+q.sql+") e WHERE "+filter+(orderId?" AND e.order_id=?":"")+" ORDER BY e.order_id LIMIT 20").bind(REFERRAL_REWARD_CENT,...(orderId?[orderId]:[])).all()).results;
  let settled=0;
  for(const x of candidates){
   const now=Date.now();
   // D1 batch is atomic. Only a newly inserted unique award can create the wallet credit.
   const [award,credit]=await db.batch([
    db.prepare("INSERT OR IGNORE INTO referral_awards(invitee_id,referrer_id,order_id,player_id,amount_cent,approved_by,approved_at) SELECT e.invitee_id,e.referrer_id,e.order_id,e.player_id,?,'system:referral',? FROM ("+q.sql+") e WHERE "+filter+" AND e.invitee_id=? AND e.order_id=?").bind(REFERRAL_REWARD_CENT,now,REFERRAL_REWARD_CENT,x.invitee_id,x.order_id),
    db.prepare("INSERT INTO wallet_adjustments(id,user_id,admin_id,delta_cent,reason,created,before_cent) SELECT 'referral:'||a.invitee_id,a.referrer_id,a.approved_by,a.amount_cent,'Recompensa por referido',a.approved_at,"+moneySql+" FROM referral_awards a JOIN customer_accounts c ON c.user_id=a.referrer_id WHERE a.invitee_id=? AND a.order_id=? AND changes()=1").bind(x.invitee_id,x.order_id)
   ]);
   if(award.meta.changes===1&&credit.meta.changes===1)settled++;
  }
  return settled;
 }catch(e){console.error('Referral settlement failed',e?.name);return 0}
}
export async function referralsRoute(r,env,u){
 const db=env.DB;if(!db)return json({error:'Base de datos no disponible'},503);
 await schema(db);
 if(!await getProfile(db,u.sub))return json({error:'Completa tu alias antes de usar referidos.'},403);
 const owner=isOwner(env,u),q=await eligible(db);
 await riskSchema(db);
 if(r.method==='POST'){
  if(!owner||r.headers.get('Origin')!=='https://thenabijo.pages.dev')return json({error:'Acceso restringido al propietario'},403);
  const raw=await r.text();if(raw.length>1200)return json({error:'Solicitud inválida'},400);
  let x;try{x=JSON.parse(raw)}catch{return json({error:'Solicitud inválida'},400)}
  if(x?.confirmed!==true||!['approve','reject'].includes(x.decision)||typeof x.inviteeId!=='string'||x.inviteeId.length>100||typeof x.reason!=='string'||x.reason.trim().length<5||x.reason.length>300)return json({error:'Indica una decisión y un motivo de 5 a 300 caracteres'},400);
  await refreshReferralRisk(db);
  const result=await db.prepare("INSERT OR IGNORE INTO referral_decisions(invitee_id,decision,reason,owner_id,decided_at) SELECT r.invitee_id,?,?,?,? FROM referrals r WHERE r.invitee_id=? AND NOT EXISTS(SELECT 1 FROM referral_awards w WHERE w.invitee_id=r.invitee_id) AND EXISTS(SELECT 1 FROM referral_flags f WHERE f.invitee_id=r.invitee_id AND f.kind IN ('shared_device','network_cluster')) AND (?='reject' OR NOT EXISTS(SELECT 1 FROM referral_flags f WHERE f.invitee_id=r.invitee_id AND f.kind='shared_player'))").bind(x.decision,x.reason.trim(),u.sub,Date.now(),x.inviteeId,x.decision).run();
  if(result.meta.changes!==1)return json({error:'No hay una revisión pendiente que admita esta decisión'},409);
  if(x.decision==='approve')await settleReferralRewards(db);
  return json({ok:true});
 }
 if(r.method!=='GET')return json({error:'Método no permitido'},405);
 const url=new URL(r.url);
 if(url.searchParams.get('view')==='attempts'){
  if(!owner)return json({error:'Acceso restringido'},403);
  const offset=Number(url.searchParams.get('offset')||0);if(!Number.isSafeInteger(offset)||offset<0||offset>1000000)return json({error:'Página inválida'},400);
  const rows=await db.prepare("SELECT t.created,t.outcome,t.invitee_id,t.referrer_id,COALESCE(a.alias,a.name,'Cuenta no disponible') AS invitee,COALESCE(b.alias,b.name,'Enlace no disponible') AS referrer,ae.email AS invitee_email,be.email AS referrer_email FROM referral_attempts t LEFT JOIN customer_accounts a ON a.user_id=t.invitee_id LEFT JOIN customer_accounts b ON b.user_id=t.referrer_id LEFT JOIN customer_emails ae ON ae.user_id=t.invitee_id LEFT JOIN customer_emails be ON be.user_id=t.referrer_id ORDER BY t.created DESC,t.id LIMIT 51 OFFSET ?").bind(offset).all();
  return json({rows:rows.results.slice(0,50),next:rows.results.length>50?offset+50:null});
 }
 if(url.searchParams.get('view')==='admin'){
  if(!owner)return json({error:'Acceso restringido'},403);
  const offset=Number(url.searchParams.get('offset')||0);if(!Number.isSafeInteger(offset)||offset<0||offset>1000000)return json({error:'Página inválida'},400);
  await refreshReferralRisk(db);
  const extra=q?" LEFT JOIN ("+q.sql+") e ON e.invitee_id=r.invitee_id AND e.pos=1":"";
  const columns=q?"e.order_id,e.cents,e.margin":"NULL AS order_id,NULL AS cents,NULL AS margin";
  const rows=await db.prepare("SELECT r.invitee_id,r.joined_at,COALESCE(a.alias,a.name,'Cuenta cerrada') AS invitee,COALESCE(b.alias,b.name,'Cuenta cerrada') AS referrer,"+columns+",w.amount_cent,w.approved_at,ae.email AS invitee_email,be.email AS referrer_email,(SELECT GROUP_CONCAT(f.kind) FROM referral_flags f WHERE f.invitee_id=r.invitee_id) AS flags,d.decision,d.reason,d.decided_at FROM referrals r LEFT JOIN customer_accounts a ON a.user_id=r.invitee_id LEFT JOIN customer_accounts b ON b.user_id=r.referrer_id LEFT JOIN referral_awards w ON w.invitee_id=r.invitee_id LEFT JOIN customer_emails ae ON ae.user_id=r.invitee_id LEFT JOIN customer_emails be ON be.user_id=r.referrer_id LEFT JOIN referral_decisions d ON d.invitee_id=r.invitee_id"+extra+" ORDER BY r.joined_at DESC,r.invitee_id LIMIT 51 OFFSET ?").bind(offset).all();
  const summary=await db.prepare("SELECT COUNT(*) AS registered,COALESCE(SUM(CASE WHEN w.invitee_id IS NOT NULL THEN 1 ELSE 0 END),0) AS rewarded,COALESCE(SUM(w.amount_cent),0) AS paidCent,COALESCE(SUM(CASE WHEN w.invitee_id IS NULL AND d.invitee_id IS NULL AND EXISTS(SELECT 1 FROM referral_flags f WHERE f.invitee_id=r.invitee_id AND f.kind IN ('shared_device','network_cluster','shared_player')) THEN 1 ELSE 0 END),0) AS flagged FROM referrals r LEFT JOIN referral_awards w ON w.invitee_id=r.invitee_id LEFT JOIN referral_decisions d ON d.invitee_id=r.invitee_id").first();
  return json({rows:rows.results.slice(0,50),next:rows.results.length>50?offset+50:null,summary});
 }
 const code=Array.from(crypto.getRandomValues(new Uint8Array(12)),v=>v.toString(16).padStart(2,'0')).join('');
 await db.prepare("INSERT OR IGNORE INTO referral_codes(user_id,code) VALUES(?,?)").bind(u.sub,code).run();
 const own=await db.prepare("SELECT code FROM referral_codes WHERE user_id=?").bind(u.sub).first();
 if(!own)return json({error:'No se pudo generar el enlace; reintenta'},503);
 const total=await db.prepare("SELECT COUNT(*) AS total FROM referrals WHERE referrer_id=?").bind(u.sub).first();
 const paid=await db.prepare("SELECT COUNT(*) AS paid,COALESCE(SUM(amount_cent),0) AS earnedCent FROM referral_awards WHERE referrer_id=?").bind(u.sub).first();
 const ready=q?await db.prepare("SELECT COUNT(*) AS total FROM ("+q.sql+") e WHERE e.pos=1 AND e.referrer_id=? AND NOT EXISTS(SELECT 1 FROM referral_awards w WHERE w.invitee_id=e.invitee_id)").bind(u.sub).first():{total:0};
 const invitedBy=await db.prepare("SELECT a.alias FROM referrals r JOIN customer_accounts a ON a.user_id=r.referrer_id WHERE r.invitee_id=?").bind(u.sub).first();
 return json({code:own.code,alias:(await getProfile(db,u.sub))?.alias||'',invitedBy:invitedBy?.alias||null,registered:total.total,paid:paid.paid,earnedCent:paid.earnedCent,pending:ready.total,minCent:REFERRAL_MIN_CENT,rewardCent:REFERRAL_REWARD_CENT,owner});
}
