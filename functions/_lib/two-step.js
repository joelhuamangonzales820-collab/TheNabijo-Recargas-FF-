const enc=new TextEncoder(),dec=new TextDecoder(),B32='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');
const rand=n=>crypto.getRandomValues(new Uint8Array(n));
const b64=b=>btoa(String.fromCharCode(...new Uint8Array(b)));
const from64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
const equal=(a,b)=>{if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length)return false;let x=0;for(let i=0;i<a.length;i++)x|=a.charCodeAt(i)^b.charCodeAt(i);return x===0};
export function base32(bytes){let ans='',v=0,bits=0;for(const b of bytes){v=(v<<8)|b;bits+=8;while(bits>=5){bits-=5;ans+=B32[(v>>>bits)&31]}}if(bits)ans+=B32[(v<<(5-bits))&31];return ans}
function unbase32(s){let v=0,bits=0,out=[];for(const c of s){const n=B32.indexOf(c);if(n<0)throw Error('Invalid key');v=(v<<5)|n;bits+=5;if(bits>=8){bits-=8;out.push((v>>>bits)&255)}}return Uint8Array.from(out)}
async function hmac(env,input){const k=await crypto.subtle.importKey('raw',enc.encode(env.SESSION_SECRET),{name:'HMAC',hash:'SHA-256'},false,['sign']);return new Uint8Array(await crypto.subtle.sign('HMAC',k,enc.encode(input)))}
async function cipherKey(env){return crypto.subtle.importKey('raw',await hmac(env,'tn-mfa-encryption-v1'),{name:'AES-GCM'},false,['encrypt','decrypt'])}
async function encrypt(env,uid,value){const iv=rand(12);return b64(iv)+'.'+b64(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode(uid)},await cipherKey(env),enc.encode(value)))}
async function decrypt(env,uid,value){const [iv,payload]=value.split('.');return dec.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:from64(iv),additionalData:enc.encode(uid)},await cipherKey(env),from64(payload)))}
export async function totp(secret,counter){
 const raw=new Uint8Array(8);new DataView(raw.buffer).setBigUint64(0,BigInt(counter));
 const k=await crypto.subtle.importKey('raw',unbase32(secret),{name:'HMAC',hash:'SHA-1'},false,['sign']);
 const h=new Uint8Array(await crypto.subtle.sign('HMAC',k,raw)),i=h[h.length-1]&15;
 return String((new DataView(h.buffer).getUint32(i)&0x7fffffff)%1000000).padStart(6,'0');
}
export async function ensureTwoStep(db){await db.batch([
 db.prepare("CREATE TABLE IF NOT EXISTS auth_totp(user_id TEXT PRIMARY KEY, secret TEXT NOT NULL, version TEXT NOT NULL,last_step INTEGER NOT NULL DEFAULT -1,enabled_at INTEGER NOT NULL,enabled INTEGER NOT NULL DEFAULT 1)"),
 db.prepare("CREATE TABLE IF NOT EXISTS auth_totp_pending(user_id TEXT PRIMARY KEY,secret TEXT NOT NULL,nonce TEXT NOT NULL,expires INTEGER NOT NULL)"),
 db.prepare("CREATE TABLE IF NOT EXISTS auth_totp_recovery(user_id TEXT NOT NULL,version TEXT NOT NULL,digest TEXT NOT NULL,PRIMARY KEY(user_id,version,digest))"),
 db.prepare("CREATE TABLE IF NOT EXISTS auth_totp_login(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,version TEXT NOT NULL,expires INTEGER NOT NULL,consumed INTEGER NOT NULL DEFAULT 0)"),
 db.prepare("CREATE TABLE IF NOT EXISTS auth_totp_limits(user_id TEXT NOT NULL,scope TEXT NOT NULL,window INTEGER NOT NULL,hits INTEGER NOT NULL,PRIMARY KEY(user_id,scope))")
]);}
async function table(db){return !!db&&!!await db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='auth_totp'").first()}
export async function twoStepPolicy(db,uid){if(!uid||!await table(db))return null;return db.prepare('SELECT version,enabled FROM auth_totp WHERE user_id=?').bind(uid).first()}
export async function twoStepState(db,uid){const row=await twoStepPolicy(db,uid);return row?.enabled===1?row:null}
export async function stampDisabledTwoStep(db,u){const row=await twoStepPolicy(db,u.sub);return row&&row.enabled===0?{...u,mfaVersion:row.version}:u}
export async function validSecondFactor(db,u){if(!u?.sub)return true;const state=await twoStepPolicy(db,u.sub);return !state||u.mfaVersion===state.version}
async function allow(db,uid,scope,max){const window=Math.floor(Date.now()/3600000);const r=await db.prepare("INSERT INTO auth_totp_limits(user_id,scope,window,hits) VALUES(?,?,?,1) ON CONFLICT(user_id,scope) DO UPDATE SET window=excluded.window,hits=CASE WHEN window=excluded.window THEN hits+1 ELSE 1 END WHERE window<>excluded.window OR hits<?").bind(uid,scope,window,max).run();return r.meta.changes===1}
async function matchingStep(secret,code){if(typeof code!=='string'||!/^\d{6}$/.test(code))return null;const current=Math.floor(Date.now()/30000);for(const step of [current,current-1,current+1])if(equal(await totp(secret,step),code))return step;return null}
async function digestRecovery(env,uid,version,code){return hex(await hmac(env,'tn-mfa-recovery-v1\0'+uid+'\0'+version+'\0'+code))}
const cleanCode=x=>typeof x==='string'?x.trim().replace(/[\s-]/g,'').toUpperCase():'';
export async function issueTwoStepLogin(env,u){const state=await twoStepState(env.DB,u.sub);if(!state)return null;await ensureTwoStep(env.DB);const id=crypto.randomUUID(),expires=Date.now()+300000;await env.DB.batch([env.DB.prepare('DELETE FROM auth_totp_login WHERE expires<?').bind(Date.now()-86400000),env.DB.prepare('INSERT INTO auth_totp_login(id,user_id,version,expires) VALUES(?,?,?,?)').bind(id,u.sub,state.version,expires)]);return {kind:'tn-mfa-login',id,version:state.version,u,exp:expires}}
async function useCode(env,row,code){
 const db=env.DB,normalized=cleanCode(code);
 if(/^\d{6}$/.test(normalized)){
  const step=await matchingStep(await decrypt(env,row.user_id,row.secret),normalized);
  if(step===null)return false;
  const saved=await db.prepare('UPDATE auth_totp SET last_step=? WHERE user_id=? AND version=? AND enabled=1 AND last_step<?').bind(step,row.user_id,row.version,step).run();
  return saved.meta.changes===1;
 }
 if(!/^[0-9A-F]{20}$/.test(normalized))return false;
 const hash=await digestRecovery(env,row.user_id,row.version,normalized);
 const saved=await db.prepare('DELETE FROM auth_totp_recovery WHERE user_id=? AND version=? AND digest=?').bind(row.user_id,row.version,hash).run();
 return saved.meta.changes===1;
}
export async function finishTwoStepLogin(env,pending,code){
 if(pending?.kind!=='tn-mfa-login'||pending.exp<=Date.now()||!pending.u?.sub)return null;
 const db=env.DB,uid=pending.u.sub;
 await ensureTwoStep(db);
 const login=await db.prepare('SELECT 1 FROM auth_totp_login WHERE id=? AND user_id=? AND version=? AND consumed=0 AND expires>?').bind(pending.id,uid,pending.version,Date.now()).first();
 if(!login||!await allow(db,uid,'login',12))return null;
 const row=await db.prepare('SELECT * FROM auth_totp WHERE user_id=? AND version=? AND enabled=1').bind(uid,pending.version).first();
 if(!row||!await useCode(env,row,code))return null;
 const used=await db.prepare('UPDATE auth_totp_login SET consumed=1 WHERE id=? AND consumed=0 AND expires>?').bind(pending.id,Date.now()).run();
 if(used.meta.changes!==1)return null;
 return {...pending.u,mfaVersion:row.version};
}
export async function beginTwoStep(env,uid){
 const db=env.DB;await ensureTwoStep(db);
 if(await twoStepState(db,uid)||!await allow(db,uid,'enroll',5))return null;
 const secret=base32(rand(20)),nonce=crypto.randomUUID();
 await db.prepare('INSERT INTO auth_totp_pending(user_id,secret,nonce,expires) VALUES(?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET secret=excluded.secret,nonce=excluded.nonce,expires=excluded.expires').bind(uid,await encrypt(env,uid,secret),nonce,Date.now()+600000).run();
 return {secret,nonce};
}
export async function confirmTwoStep(env,uid,nonce,code){
 const db=env.DB;await ensureTwoStep(db);
 if(typeof nonce!=='string'||!await allow(db,uid,'confirm',12)||await twoStepState(db,uid))return null;
 const pending=await db.prepare('SELECT * FROM auth_totp_pending WHERE user_id=? AND nonce=? AND expires>?').bind(uid,nonce,Date.now()).first();
 if(!pending)return null;
 const step=await matchingStep(await decrypt(env,uid,pending.secret),code);
 if(step===null)return null;
 const version=crypto.randomUUID(),codes=Array.from({length:8},()=>hex(rand(10)).toUpperCase());
 const digests=await Promise.all(codes.map(c=>digestRecovery(env,uid,version,c)));
 const results=await db.batch([
  db.prepare('INSERT INTO auth_totp(user_id,secret,version,last_step,enabled_at,enabled) SELECT user_id,secret,?,?,?,1 FROM auth_totp_pending WHERE user_id=? AND nonce=? AND expires>? ON CONFLICT(user_id) DO UPDATE SET secret=excluded.secret,version=excluded.version,last_step=excluded.last_step,enabled_at=excluded.enabled_at,enabled=1 WHERE auth_totp.enabled=0').bind(version,step,Date.now(),uid,nonce,Date.now()),
  ...digests.map(d=>db.prepare('INSERT INTO auth_totp_recovery(user_id,version,digest) SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM auth_totp WHERE user_id=? AND version=?)').bind(uid,version,d,uid,version)),
  db.prepare('DELETE FROM auth_totp_pending WHERE user_id=? AND nonce=? AND EXISTS(SELECT 1 FROM auth_totp WHERE user_id=? AND version=?)').bind(uid,nonce,uid,version)
 ]);
 if(results[0].meta.changes!==1)return null;
 return {version,recoveryCodes:codes.map(c=>c.match(/.{5}/g).join('-'))};
}
export async function disableTwoStep(env,uid,version,code){
 const db=env.DB;await ensureTwoStep(db);
 if(!await allow(db,uid,'disable',12))return false;
 const row=await db.prepare('SELECT * FROM auth_totp WHERE user_id=? AND version=? AND enabled=1').bind(uid,version).first();
 if(!row||!await useCode(env,row,code))return false;
 const results=await db.batch([
  db.prepare("UPDATE auth_totp SET secret='',version=?,last_step=-1,enabled=0 WHERE user_id=? AND version=? AND enabled=1").bind(crypto.randomUUID(),uid,version),
  db.prepare('DELETE FROM auth_totp_recovery WHERE user_id=? AND version=?').bind(uid,version),
  db.prepare('DELETE FROM auth_totp_login WHERE user_id=? AND version=?').bind(uid,version)
 ]);
 return results[0].meta.changes===1;
}
export async function twoStepCleanup(db){if(!await table(db))return;await db.batch([db.prepare('DELETE FROM auth_totp_login WHERE expires<?').bind(Date.now()-86400000),db.prepare('DELETE FROM auth_totp_pending WHERE expires<?').bind(Date.now())]);}
