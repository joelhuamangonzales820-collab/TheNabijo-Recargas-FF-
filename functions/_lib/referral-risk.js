// First-party anti-abuse signals. No raw IP, browser fingerprint or precise location is stored.
const DAY=86400000;
export async function referralSignal(request,env,device){
 const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(env.SESSION_SECRET),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const hash=async (label,value)=>value?Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode('referrals-v1:'+label+':'+value))),x=>x.toString(16).padStart(2,'0')).join(''):'';
 const ip=(request.headers.get('CF-Connecting-IP')||'').trim().toLowerCase();
 return {device:await hash('device',device),network:await hash('network',ip.length<=80?ip:'')};
}
export async function riskSchema(db){
 await db.batch([
  db.prepare("CREATE TABLE IF NOT EXISTS referral_signals (user_id TEXT NOT NULL,device TEXT NOT NULL,network TEXT NOT NULL,seen_at INTEGER NOT NULL,PRIMARY KEY(user_id,device,network))"),
  db.prepare("CREATE INDEX IF NOT EXISTS referral_signal_device ON referral_signals(device,seen_at,user_id)"),
  db.prepare("CREATE INDEX IF NOT EXISTS referral_signal_network ON referral_signals(network,seen_at,user_id)"),
  db.prepare("CREATE INDEX IF NOT EXISTS referral_signal_age ON referral_signals(seen_at)"),
  db.prepare("CREATE TABLE IF NOT EXISTS referral_flags (invitee_id TEXT NOT NULL,kind TEXT NOT NULL,detected_at INTEGER NOT NULL,PRIMARY KEY(invitee_id,kind))"),
  db.prepare("CREATE TABLE IF NOT EXISTS referral_decisions (invitee_id TEXT PRIMARY KEY,decision TEXT NOT NULL CHECK(decision IN ('approve','reject')),reason TEXT NOT NULL,owner_id TEXT NOT NULL,decided_at INTEGER NOT NULL)"),
  db.prepare("CREATE TABLE IF NOT EXISTS referral_attempts (id TEXT PRIMARY KEY,invitee_id TEXT NOT NULL,referrer_id TEXT,outcome TEXT NOT NULL,created INTEGER NOT NULL)"),
  db.prepare("CREATE INDEX IF NOT EXISTS referral_attempts_date ON referral_attempts(created)")
 ]);
}
export async function recordReferralSignal(db,uid,signal){
 if(!db||!signal?.device)return;
 await riskSchema(db);
 const now=Date.now();
 await db.batch([
  db.prepare("INSERT INTO referral_signals(user_id,device,network,seen_at) VALUES(?,?,?,?) ON CONFLICT(user_id,device,network) DO UPDATE SET seen_at=excluded.seen_at").bind(uid,signal.device,signal.network,now),
  db.prepare("DELETE FROM referral_signals WHERE rowid IN (SELECT rowid FROM referral_signals WHERE seen_at<? LIMIT 1000)").bind(now-30*DAY)
 ]);
}
export async function refreshReferralRisk(db){
 await riskSchema(db);
 const now=Date.now(),since=now-30*DAY;
 const base=" FROM referrals r JOIN referral_signals s ON s.user_id=r.invitee_id AND s.seen_at>=? WHERE NOT EXISTS(SELECT 1 FROM referral_awards w WHERE w.invitee_id=r.invitee_id) AND ";
 await db.batch([
  db.prepare("INSERT OR IGNORE INTO referral_flags(invitee_id,kind,detected_at) SELECT r.invitee_id,'shared_device',?"+base+"s.device<>'' AND EXISTS(SELECT 1 FROM referral_signals x WHERE x.device=s.device AND x.seen_at>=? AND x.user_id<>r.invitee_id)").bind(now,since,since),
  db.prepare("INSERT OR IGNORE INTO referral_flags(invitee_id,kind,detected_at) SELECT r.invitee_id,'shared_network',?"+base+"s.network<>'' AND EXISTS(SELECT 1 FROM referral_signals x WHERE x.network=s.network AND x.seen_at>=? AND x.user_id<>r.invitee_id)").bind(now,since,since),
  db.prepare("INSERT OR IGNORE INTO referral_flags(invitee_id,kind,detected_at) SELECT r.invitee_id,'network_cluster',?"+base+"s.network<>'' AND (SELECT COUNT(DISTINCT x.user_id) FROM referral_signals x WHERE x.network=s.network AND x.seen_at>=?)>=3").bind(now,since,since)
 ]);
 const names=new Set((await db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all()).results.map(x=>x.name));
 if(names.has('customer_game_ids'))await db.prepare("INSERT OR IGNORE INTO referral_flags(invitee_id,kind,detected_at) SELECT r.invitee_id,'shared_player',? FROM referrals r JOIN customer_game_ids g ON g.user_id=r.invitee_id WHERE EXISTS(SELECT 1 FROM customer_game_ids x WHERE x.player_id=g.player_id AND x.user_id<>g.user_id)").bind(now).run();
 if(names.has('yape_orders'))await db.prepare("INSERT OR IGNORE INTO referral_flags(invitee_id,kind,detected_at) SELECT r.invitee_id,'shared_player',? FROM referrals r JOIN yape_orders o ON o.user_id=r.invitee_id WHERE o.product_id>0 AND o.status='delivered' AND o.payment_id IS NOT NULL AND o.player_id<>'' AND EXISTS(SELECT 1 FROM yape_orders x WHERE x.player_id=o.player_id AND x.user_id<>o.user_id AND x.product_id>0 AND x.status='delivered' AND x.payment_id IS NOT NULL)").bind(now).run();
}
export const riskGate=" NOT EXISTS(SELECT 1 FROM referral_decisions d WHERE d.invitee_id=e.invitee_id AND d.decision='reject') AND NOT EXISTS(SELECT 1 FROM referral_flags f WHERE f.invitee_id=e.invitee_id AND f.kind='shared_player') AND (NOT EXISTS(SELECT 1 FROM referral_flags f WHERE f.invitee_id=e.invitee_id AND f.kind IN ('shared_device','network_cluster')) OR EXISTS(SELECT 1 FROM referral_decisions d WHERE d.invitee_id=e.invitee_id AND d.decision='approve'))";
