import {ensureProfiles,aliasKey,normalizeAlias,validAlias} from './customer-profile.js';
import {isClosed} from './account-closure.js';
import {hasAdminAccess} from './admin-access.js';
import {twoStepState,stampDisabledTwoStep,beginTwoStep,confirmTwoStep,disableTwoStep} from './two-step.js';

const enc=new TextEncoder();
const hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');
const randomHex=n=>hex(crypto.getRandomValues(new Uint8Array(n)));
const json=(o,status=200)=>Response.json(o,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
const CODE_MS=300000, TICKET_MS=600000, COOLDOWN=60000;
const normalizedEmail=v=>typeof v==='string'?v.trim().toLowerCase():'';
const validEmail=v=>v.length<=254&&/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(v);
const validPassword=v=>typeof v==='string'&&v.length>=8&&v.length<=128&&enc.encode(v).length<=512;
const successMessage='Si el correo puede utilizarse, recibirás un código. Revisa también correo no deseado.';
const badCode=()=>json({error:'Código incorrecto, vencido o ya utilizado. Solicita uno nuevo.'},400);
const badLogin=()=>json({error:'Datos incorrectos o cuenta no disponible. Revisa tus datos o recupera tu contraseña.'},401);
const purposeOk=p=>['register','reset','setup'].includes(p);
const same=(a,b)=>{if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length)return false;let diff=0;for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);return diff===0;};
async function mac(env,value){
 const key=await crypto.subtle.importKey('raw',enc.encode(env.SESSION_SECRET),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 return hex(await crypto.subtle.sign('HMAC',key,enc.encode(value)));
}
function randomCode(){
 const limit=4294000000,buf=new Uint32Array(1);
 do{crypto.getRandomValues(buf)}while(buf[0]>=limit);
 return String(buf[0]%1000000).padStart(6,'0');
}
async function passwordHash(env,password,salt){
 // A server-side pepper plus a distinct random salt per password. Workers WebCrypto
 // supports PBKDF2 at this iteration count; raw credentials never enter D1.
 const peppered=await mac(env,'tn-password-v1\0'+password);
 const key=await crypto.subtle.importKey('raw',enc.encode(peppered),'PBKDF2',false,['deriveBits']);
 return hex(await crypto.subtle.deriveBits({name:'PBKDF2',salt:enc.encode(salt),iterations:100000,hash:'SHA-256'},key,256));
}
export async function ensureEmailAuth(db){
 await ensureProfiles(db);
 await db.batch([
  db.prepare("CREATE TABLE IF NOT EXISTS auth_email_identities(email_key TEXT PRIMARY KEY,user_id TEXT UNIQUE NOT NULL,google_sub TEXT UNIQUE,created_at INTEGER NOT NULL)"),
  db.prepare("CREATE TABLE IF NOT EXISTS auth_passwords(user_id TEXT PRIMARY KEY,email_key TEXT NOT NULL,salt TEXT NOT NULL,hash TEXT NOT NULL,version TEXT NOT NULL,updated_at INTEGER NOT NULL)"),
  db.prepare("CREATE TABLE IF NOT EXISTS auth_email_challenges(email_key TEXT NOT NULL,purpose TEXT NOT NULL,id TEXT UNIQUE NOT NULL,user_id TEXT,code_hash TEXT NOT NULL,created_at INTEGER NOT NULL,expires_at INTEGER NOT NULL,attempts INTEGER NOT NULL DEFAULT 0,ticket_hash TEXT,ticket_expires_at INTEGER,consumed_nonce TEXT,PRIMARY KEY(email_key,purpose))"),
  db.prepare("CREATE TABLE IF NOT EXISTS auth_rate_limits(bucket TEXT PRIMARY KEY,expires_at INTEGER NOT NULL,count INTEGER NOT NULL)")
 ]);
}
async function byEmail(db,email){
 const result=await db.prepare("SELECT a.user_id,a.name,a.alias,em.email FROM customer_accounts a JOIN customer_emails em ON em.user_id=a.user_id WHERE lower(trim(em.email))=? LIMIT 2").bind(email).all();
 return result.results.length===1?result.results[0]:null;
}
async function emailExists(db,email){
 return !!await db.prepare("SELECT 1 FROM customer_emails WHERE lower(trim(email))=? UNION ALL SELECT 1 FROM auth_email_identities WHERE email_key=? LIMIT 1").bind(email,email).first();
}
async function identityByUser(db,userId){
 return db.prepare("SELECT a.user_id,a.name,a.alias,em.email FROM customer_accounts a JOIN customer_emails em ON em.user_id=a.user_id WHERE a.user_id=?").bind(userId).first();
}
async function isPrivileged(env,row){
 return !!row&&await hasAdminAccess(env,{sub:row.user_id,email:row.email});
}
async function rate(db,bucket,expires,limit){
 const res=await db.prepare("INSERT INTO auth_rate_limits(bucket,expires_at,count) VALUES(?,?,1) ON CONFLICT(bucket) DO UPDATE SET count=count+1 WHERE count<?").bind(bucket,expires,limit).run();
 return res.meta.changes===1;
}
async function checkRate(db,r,env,email,kind){
 const now=Date.now(),window=Math.floor(now/3600000),end=(window+1)*3600000;
 const ip=await mac(env,'rate-ip\0'+(r.headers.get('CF-Connecting-IP')||'unknown'));
 const em=await mac(env,'rate-email\0'+email);
 if(!await rate(db,kind+':ip:'+ip+':'+window,end,kind==='send'?15:80))return false;
 return rate(db,kind+':email:'+em+':'+window,end,kind==='send'?5:20);
}
async function sendCode(env,email,purpose,code,id){
 const title=purpose==='register'?'Verifica tu correo':'Confirma el cambio de contraseña';
 const html='<div style="background:#10151e;color:#fff;padding:28px;font-family:Arial,sans-serif;max-width:560px;margin:auto;border-radius:16px"><h2 style="color:#f1cb65">TheNabijoStore</h2><h3>'+title+'</h3><p>Ingresa este código de seguridad en TheNabijoStore.</p><div style="background:#252b35;border:1px solid #cba658;padding:20px;border-radius:12px;text-align:center;font-size:34px;letter-spacing:8px;color:#f3d477">'+code+'</div><p>Vence en 5 minutos. No lo compartas con nadie.</p><p>Si no solicitaste este código, ignora este mensaje.</p></div>';
 let result;
 try{result=await fetch('https://api.resend.com/emails',{
  method:'POST',headers:{Authorization:'Bearer '+env.RESEND_API_KEY,'Content-Type':'application/json','Idempotency-Key':'tn-otp-'+id},
  body:JSON.stringify({from:'TheNabijoStore <seguridad@thenabijostore.com>',to:[email],subject:title+' · TheNabijoStore',html,text:title+'\nCódigo: '+code+'\nVence en 5 minutos. No compartas el código.',tags:[{name:'category',value:purpose==='register'?'register':'password_recovery'}]})
 })}catch{return false}
 return result.ok;
}
async function eligible(env,purpose,email,session){
 if(purpose==='register'){
  if(await emailExists(env.DB,email))return null;
  if(await isPrivileged(env,{user_id:'new',email}))return null;
  return {email};
 }
 const row=await byEmail(env.DB,email);
 if(!row||await isClosed(env.DB,row.user_id)||await isPrivileged(env,row))return null;
 if(purpose==='setup'&&(!session||session.authMethod==='password'||session.sub!==row.user_id||normalizedEmail(session.email)!==email))return null;
 return row;
}
async function send(r,env,b,session){
 const db=env.DB,email=normalizedEmail(b.email),purpose=b.purpose;
 if(!validEmail(email)||!purposeOk(purpose))return json({error:'Ingresa un correo válido.'},400);
 if(!env.RESEND_API_KEY)return json({error:'El envío por correo aún no está configurado.'},503);
 if(!await checkRate(db,r,env,email,'send'))return json({error:'Demasiadas solicitudes. Inténtalo más tarde.'},429);
 const row=await eligible(env,purpose,email,session);
 if(!row)return json({ok:true,message:successMessage});
 const now=Date.now(),id=crypto.randomUUID(),code=randomCode(),digest=await mac(env,'otp\0'+id+'\0'+code);
 const inserted=await db.prepare("INSERT INTO auth_email_challenges(email_key,purpose,id,user_id,code_hash,created_at,expires_at,attempts) VALUES(?,?,?,?,?,?,?,0) ON CONFLICT(email_key,purpose) DO UPDATE SET id=excluded.id,user_id=excluded.user_id,code_hash=excluded.code_hash,created_at=excluded.created_at,expires_at=excluded.expires_at,attempts=0,ticket_hash=NULL,ticket_expires_at=NULL,consumed_nonce=NULL WHERE auth_email_challenges.created_at<=?").bind(email,purpose,id,row.user_id??null,digest,now,now+CODE_MS,now-COOLDOWN).run();
 if(!inserted.meta.changes)return json({error:'Espera un minuto antes de reenviar el código.'},429);
 // Share the daily mail budget with transaction notices; keep a reserve for the free plan.
 const day=Math.floor(now/86400000);
 if(!await rate(db,'mail:global:'+day,(day+1)*86400000,95)){
  await db.prepare("DELETE FROM auth_email_challenges WHERE id=?").bind(id).run();
  return json({error:'Límite diario de correos alcanzado. Inténtalo mañana.'},429);
 }
 if(!await sendCode(env,email,purpose,code,id)){
  await db.prepare("DELETE FROM auth_email_challenges WHERE id=?").bind(id).run();
  return json({error:'No pudimos enviar el correo. Inténtalo más tarde.'},503);
 }
 try{await db.batch([db.prepare("DELETE FROM auth_rate_limits WHERE expires_at<?").bind(now),db.prepare("DELETE FROM auth_email_challenges WHERE expires_at<? AND COALESCE(ticket_expires_at,0)<?").bind(now-86400000,now-86400000)])}catch{}
 return json({ok:true,message:successMessage});
}
async function verify(r,env,b,session){
 const db=env.DB,email=normalizedEmail(b.email),purpose=b.purpose,code=b.code;
 if(!validEmail(email)||!purposeOk(purpose)||typeof code!=='string'||!/^\d{6}$/.test(code))return badCode();
 if(!await checkRate(db,r,env,email,'verify'))return json({error:'Demasiados intentos. Inténtalo más tarde.'},429);
 const row=await db.prepare("SELECT * FROM auth_email_challenges WHERE email_key=? AND purpose=? AND expires_at>? AND attempts<5 AND ticket_hash IS NULL AND consumed_nonce IS NULL").bind(email,purpose,Date.now()).first();
 if(!row)return badCode();
 const attempt=await db.prepare("UPDATE auth_email_challenges SET attempts=attempts+1 WHERE id=? AND attempts<5 AND expires_at>? AND ticket_hash IS NULL AND consumed_nonce IS NULL").bind(row.id,Date.now()).run();
 if(!attempt.meta.changes||!same(row.code_hash,await mac(env,'otp\0'+row.id+'\0'+code)))return badCode();
 const current=await eligible(env,purpose,email,session);
 if(!current||row.user_id!==(current.user_id??null))return badCode();
 const ticket=randomHex(32),digest=await mac(env,'ticket\0'+ticket);
 const marked=await db.prepare("UPDATE auth_email_challenges SET ticket_hash=?,ticket_expires_at=? WHERE id=? AND ticket_hash IS NULL AND consumed_nonce IS NULL AND expires_at>?").bind(digest,Date.now()+TICKET_MS,row.id,Date.now()).run();
 return marked.meta.changes===1?json({ok:true,ticket}):badCode();
}
async function complete(env,b,session,hooks){
 const db=env.DB,email=normalizedEmail(b.email),purpose=b.purpose,password=b.password,ticket=b.ticket;
 if(!validEmail(email)||!purposeOk(purpose)||!validPassword(password)||typeof ticket!=='string'||! /^[a-f0-9]{64}$/.test(ticket))return json({error:'Completa los datos. La contraseña debe tener entre 8 y 128 caracteres.'},400);
 const proof=await mac(env,'ticket\0'+ticket),now=Date.now(),nonce=crypto.randomUUID();
 const row=await db.prepare("SELECT id,user_id FROM auth_email_challenges WHERE email_key=? AND purpose=? AND ticket_hash=? AND ticket_expires_at>? AND consumed_nonce IS NULL").bind(email,purpose,proof,now).first();
 if(!row)return badCode();
 const eligibleRow=await eligible(env,purpose,email,session);
 if(!eligibleRow||row.user_id!==(eligibleRow.user_id??null))return json({error:'No se puede completar esta solicitud. Inicia sesión o recupera tu contraseña.'},409);
 const salt=randomHex(24),hash=await passwordHash(env,password,salt),version=crypto.randomUUID();
 const consume=db.prepare("UPDATE auth_email_challenges SET consumed_nonce=? WHERE id=? AND ticket_hash=? AND ticket_expires_at>? AND consumed_nonce IS NULL").bind(nonce,row.id,proof,Date.now());
 if(purpose==='register'){
  const alias=normalizeAlias(b.alias);
  if(!validAlias(alias)||validEmail(alias.toLowerCase()))return json({error:'Elige un alias válido que no sea una dirección de correo.'},400);
  const uid='local:'+crypto.randomUUID();
  let results;
  try{
   results=await db.batch([
    consume,
    db.prepare("INSERT INTO auth_email_identities(email_key,user_id,created_at) SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM auth_email_challenges WHERE id=? AND consumed_nonce=?) AND NOT EXISTS(SELECT 1 FROM customer_emails WHERE lower(trim(email))=?)").bind(email,uid,now,row.id,nonce,email),
    db.prepare("INSERT INTO customer_accounts(user_id,alias,alias_key,name,registered_at) SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM auth_email_identities WHERE user_id=?)").bind(uid,alias,aliasKey(alias),alias,now,uid),
    db.prepare("INSERT INTO customer_emails(user_id,email) SELECT ?,? WHERE EXISTS(SELECT 1 FROM customer_accounts WHERE user_id=?)").bind(uid,email,uid),
    db.prepare("INSERT INTO auth_passwords(user_id,email_key,salt,hash,version,updated_at) SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM customer_accounts WHERE user_id=?)").bind(uid,email,salt,hash,version,now,uid)
   ]);
  }catch{return json({error:'Alias o correo no disponible. Elige otro alias o recupera tu contraseña.'},409)}
  if(results[4].meta.changes!==1)return json({error:'No se pudo crear la cuenta. Solicita un nuevo código o recupera tu contraseña.'},409);
  return hooks.sessionResponse({sub:uid,email,name:alias,authMethod:'password',credentialVersion:version});
 }
 const uid=eligibleRow.user_id;
 const res=await db.batch([
  consume,
  db.prepare("INSERT INTO auth_passwords(user_id,email_key,salt,hash,version,updated_at) SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM auth_email_challenges WHERE id=? AND consumed_nonce=?) AND EXISTS(SELECT 1 FROM customer_emails WHERE user_id=? AND lower(trim(email))=?) ON CONFLICT(user_id) DO UPDATE SET email_key=excluded.email_key,salt=excluded.salt,hash=excluded.hash,version=excluded.version,updated_at=excluded.updated_at").bind(uid,email,salt,hash,version,now,row.id,nonce,uid,email)
 ]);
 return res[1].meta.changes===1?json({ok:true,...(purpose==='setup'?{next:eligibleRow.alias?'/':'/perfil.html?setup=1'}:{})}):badCode();
}
async function login(r,env,b,hooks){
 const id=typeof b.identifier==='string'?b.identifier.trim():'',password=b.password;
 if(!id||id.length>254||!validPassword(password))return badLogin();
 if(!await checkRate(env.DB,r,env,id.toLowerCase(),'login'))return json({error:'Demasiados intentos. Inténtalo más tarde.'},429);
 const row=validEmail(id.toLowerCase())?await byEmail(env.DB,id.toLowerCase()):
 await env.DB.prepare("SELECT a.user_id,a.name,a.alias,em.email FROM customer_accounts a JOIN customer_emails em ON em.user_id=a.user_id WHERE a.alias_key=?").bind(aliasKey(id)).first();
 const cred=row?await env.DB.prepare("SELECT * FROM auth_passwords WHERE user_id=?").bind(row.user_id).first():null;
 // Derive even for missing accounts to reduce timing-based enumeration.
 const digest=await passwordHash(env,password,cred?.salt||'000000000000000000000000000000000000000000000000');
 if(!row||!cred||!same(cred.hash,digest)||cred.email_key!==normalizedEmail(row.email)||await isClosed(env.DB,row.user_id)||await isPrivileged(env,row))return badLogin();
 return hooks.sessionResponse({sub:row.user_id,email:row.email,name:row.name||row.alias||'',authMethod:'password',credentialVersion:cred.version});
}
// Keep Google subject IDs stable for all existing customers. New Google accounts
// reserve one canonical email so a verified email registration cannot race and
// create another identity. A first Google login may link an email-created account.
export async function resolveGoogleIdentity(db,u){
 const email=normalizedEmail(u.email),sub=u.sub;
 if(!validEmail(email)||!sub)return null;
 await ensureEmailAuth(db);
 if(await isClosed(db,sub))return sub;
 const direct=await db.prepare("SELECT 1 FROM customer_accounts WHERE user_id=?").bind(sub).first();
 if(direct)return sub;
 const mapped=await db.prepare("SELECT user_id FROM auth_email_identities WHERE google_sub=?").bind(sub).first();
 if(mapped)return mapped.user_id;
 const existing=await byEmail(db,email);
 if(existing&&!existing.user_id.startsWith('local:'))return null;
 await db.prepare("INSERT OR IGNORE INTO auth_email_identities(email_key,user_id,google_sub,created_at) SELECT ?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM customer_emails WHERE lower(trim(email))=?)").bind(email,sub,sub,Date.now(),email).run();
 const identity=await db.prepare("SELECT user_id,google_sub FROM auth_email_identities WHERE email_key=?").bind(email).first();
 if(!identity)return null;
 if(identity.google_sub===sub)return identity.user_id;
 if(identity.google_sub!==null||!identity.user_id.startsWith('local:')||await isClosed(db,identity.user_id))return null;
 const changed=await db.prepare("UPDATE auth_email_identities SET google_sub=? WHERE email_key=? AND google_sub IS NULL AND user_id=? AND EXISTS(SELECT 1 FROM customer_emails WHERE user_id=? AND lower(trim(email))=?)").bind(sub,email,identity.user_id,identity.user_id,email).run();
 return changed.meta.changes===1?identity.user_id:null;
}
// Google has already verified the email. A short-lived, restricted OAuth
// session can create the first password, but cannot access wallet or orders.
export async function needsGooglePassword(env,u){
 if(!u?.sub||u.authMethod==='password')return false;
 const row=await identityByUser(env.DB,u.sub);
 if(await isPrivileged(env,row||{user_id:u.sub,email:u.email}))return false;
 if(!row||normalizedEmail(row.email)!==normalizedEmail(u.email))return true;
 const password=await env.DB.prepare('SELECT email_key FROM auth_passwords WHERE user_id=?').bind(u.sub).first();
 return password?.email_key!==normalizedEmail(row.email);
}
async function setupGooglePassword(env,b,session,hooks){
 if(!session?.setupOnly||session.authMethod!=='google'||!session.sub)return json({error:'Vuelve a ingresar con Google para completar la configuración.'},401);
 const row=await identityByUser(env.DB,session.sub),email=normalizedEmail(session.email);
 if(!row||!validEmail(email)||normalizedEmail(row.email)!==email||await isClosed(env.DB,session.sub)||await isPrivileged(env,row))return json({error:'No se puede configurar esta cuenta. Vuelve a ingresar.'},403);
 if(!validPassword(b.password))return json({error:'La contraseña debe tener entre 8 y 128 caracteres.'},400);
 const salt=randomHex(24),hash=await passwordHash(env,b.password,salt),version=crypto.randomUUID();
 const result=await env.DB.prepare("INSERT INTO auth_passwords(user_id,email_key,salt,hash,version,updated_at) SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM customer_emails WHERE user_id=? AND lower(trim(email))=?) ON CONFLICT(user_id) DO UPDATE SET email_key=excluded.email_key,salt=excluded.salt,hash=excluded.hash,version=excluded.version,updated_at=excluded.updated_at WHERE auth_passwords.email_key<>excluded.email_key").bind(row.user_id,email,salt,hash,version,Date.now(),row.user_id,email).run();
 if(result.meta.changes!==1)return json({error:'Ya existe una contraseña. Inicia sesión nuevamente con Google o con tu contraseña.'},409);
 const {setupOnly,...identity}=session;
 return hooks.refreshSession(identity,{ok:true,next:row.alias?'/':'/perfil.html?setup=1'});
}
async function currentCredential(r,env,session,password){
 if(!session?.sub||!validPassword(password))return null;
 const row=await identityByUser(env.DB,session.sub);
 if(!row||normalizedEmail(row.email)!==normalizedEmail(session.email)||await isClosed(env.DB,row.user_id)||await isPrivileged(env,row))return null;
 if(!await checkRate(env.DB,r,env,'account-security:'+session.sub,'login'))return null;
 const cred=await env.DB.prepare('SELECT * FROM auth_passwords WHERE user_id=?').bind(session.sub).first();
 if(!cred||cred.email_key!==normalizedEmail(row.email)||!same(cred.hash,await passwordHash(env,password,cred.salt)))return null;
 return cred;
}
async function securityRoute(r,env,action,session,b,hooks){
 if(!session?.sub)return json({error:'Inicia sesión nuevamente.'},401);
 const credential=await currentCredential(r,env,session,b.currentPassword);
 if(!credential)return json({error:'Contraseña actual incorrecta o demasiados intentos.'},403);
 if(action==='password-change'){
  if(!validPassword(b.password)||b.password===b.currentPassword)return json({error:'Elige una contraseña nueva de al menos 8 caracteres, diferente de la anterior.'},400);
  const salt=randomHex(24),hash=await passwordHash(env,b.password,salt),version=crypto.randomUUID();
  const changed=await env.DB.prepare('UPDATE auth_passwords SET salt=?,hash=?,version=?,updated_at=? WHERE user_id=? AND version=?').bind(salt,hash,version,Date.now(),session.sub,credential.version).run();
  if(changed.meta.changes!==1)return json({error:'La contraseña cambió. Vuelve a iniciar sesión.'},409);
  return hooks.refreshSession({...session,...(session.authMethod==='password'?{credentialVersion:version}:{})},{ok:true});
 }
 if(action==='mfa-begin'){
  const enrollment=await beginTwoStep(env,session.sub);
  return enrollment?json({ok:true,...enrollment}):json({error:'No se pudo iniciar la configuración. Comprueba el estado o espera una hora.'},409);
 }
 if(action==='mfa-enable'){
  const result=await confirmTwoStep(env,session.sub,b.nonce,b.code);
  if(!result)return json({error:'Código incorrecto, vencido o configuración no disponible.'},400);
  return hooks.refreshSession({...session,mfaVersion:result.version},{ok:true,recoveryCodes:result.recoveryCodes});
 }
 if(action==='mfa-disable'){
  if(!session.mfaVersion||!await disableTwoStep(env,session.sub,session.mfaVersion,b.code))return json({error:'Código incorrecto o demasiados intentos.'},400);
  return hooks.refreshSession(await stampDisabledTwoStep(env.DB,session),{ok:true});
 }
 return json({error:'Ruta no disponible'},404);
}
export const emailAuthActions=new Set(['email-send','email-verify','email-complete','password-login','password-status','password-change','mfa-begin','mfa-enable','mfa-disable','google-password-setup']);
export async function emailAuthRoute(r,env,action,session,hooks){
 if(!env.DB)return json({error:'Servicio no disponible'},503);
 await ensureEmailAuth(env.DB);
 if(action==='password-status'&&r.method==='GET'){
  if(!session)return json({authenticated:false,enabled:!!env.RESEND_API_KEY});
  const row=await identityByUser(env.DB,session.sub);
  const privileged=await isPrivileged(env,row);
  const password=await env.DB.prepare('SELECT email_key FROM auth_passwords WHERE user_id=?').bind(session.sub).first();
  const configured=!!row&&password?.email_key===normalizedEmail(row.email);
  const required=!privileged&&session.authMethod!=='password'&&!configured;
  return json({authenticated:true,enabled:!privileged&&(!!env.RESEND_API_KEY||session.setupOnly===true),configured,required,directSetup:session.setupOnly===true,twoStep:!!await twoStepState(env.DB,session.sub),email:row?.email||session.email});
 }
 if(r.method!=='POST'||r.headers.get('Origin')!==new URL(r.url).origin)return json({error:'Solicitud no autorizada'},403);
 if(!r.headers.get('Content-Type')?.toLowerCase().startsWith('application/json'))return json({error:'Solicitud inválida'},415);
 let b;try{const raw=await r.text();if(raw.length>4096)throw Error();b=JSON.parse(raw);if(!b||typeof b!=='object')throw Error()}catch{return json({error:'Solicitud inválida'},400)}
 if(action==='google-password-setup')return setupGooglePassword(env,b,session,hooks);
 if(session?.setupOnly)return json({error:'Crea tu contraseña para continuar.'},403);
 if(action==='email-send')return send(r,env,b,session);
 if(action==='email-verify')return verify(r,env,b,session);
 if(action==='email-complete')return complete(env,b,session,hooks);
 if(action==='password-login')return login(r,env,b,hooks);
 if(['password-change','mfa-begin','mfa-enable','mfa-disable'].includes(action))return securityRoute(r,env,action,session,b,hooks);
 return json({error:'Ruta no disponible'},404);
}
