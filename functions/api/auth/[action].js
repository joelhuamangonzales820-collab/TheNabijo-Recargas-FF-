import {validSecondFactor,stampDisabledTwoStep,issueTwoStepLogin,finishTwoStepLogin} from '../../_lib/two-step.js';
import {emailAuthActions,emailAuthRoute,resolveGoogleIdentity,needsGooglePassword} from '../../_lib/email-auth.js';
import {validCountry,ensureCountryPreferences} from '../../_lib/international-prices.js';
import {nabijoAI} from '../../_lib/nabijo-ai.js';
import {customerCenter} from '../../_lib/customer-center.js';
import {supportRoute} from '../../_lib/support-tickets.js';
import {quickRoute} from '../../_lib/quick-shopping.js';
import {referralSignal,recordReferralSignal} from '../../_lib/referral-risk.js';
import {validReferral,confirmReferralAlias,registerReferralAccount,referralsRoute} from '../../_lib/referrals.js';
import {isClosed,closeCustomer,validPasswordSession} from '../../_lib/account-closure.js';
import {readVipSettings,rankForSpend,isQueenEmail,ensureVipAdjustments} from '../../_lib/vip.js';
import {hasAdminAccess,isOwner,adminRolesRoute} from '../../_lib/admin-access.js';
import {onRequestPost as verifyPlayer} from '../player.js';
import {pushRoute,revokePushDevice} from '../../_lib/admin-push.js';
import {adminNotifications,dismissAdminNotification} from '../../_lib/admin-notifications.js';
import {birthdayRoute,ensureBirthdays,correctBirthday} from '../../_lib/birthdays.js';
import {ensureProfiles,getProfile,validAlias,registerAccount,normalizeAlias,aliasKey} from '../../_lib/customer-profile.js';
const enc=new TextEncoder();
const b64=b=>btoa(String.fromCharCode(...b)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const un64=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(s.length/4)*4,'=')),c=>c.charCodeAt(0));
const random=()=>b64(crypto.getRandomValues(new Uint8Array(32)));
const cookie=(n,v,age)=>n+'='+v+'; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age='+age;
const deviceToken=r=>{const old=get(r,'tn_ref_device');return typeof old==='string'&&/^[A-Za-z0-9_-]{43}$/.test(old)?old:random()};
const get=(r,n)=>r.headers.get('Cookie')?.split(';').map(x=>x.trim()).find(x=>x.startsWith(n+'='))?.slice(n.length+1);
const key=e=>crypto.subtle.importKey('raw',enc.encode(e.SESSION_SECRET),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
async function seal(e,o){const p=b64(enc.encode(JSON.stringify(o)));return p+'.'+b64(new Uint8Array(await crypto.subtle.sign('HMAC',await key(e),enc.encode(p))))}
async function read(e,s){try{const [p,h,...rest]=s.split('.');if(rest.length||!await crypto.subtle.verify('HMAC',await key(e),un64(h),enc.encode(p)))return null;const o=JSON.parse(new TextDecoder().decode(un64(p)));return o.exp>Date.now()&&await validPasswordSession(e.DB,o)&&await validSecondFactor(e.DB,o)?o:null}catch{return null}}
const json=(o,status=200)=>Response.json(o,{status,headers:{'Cache-Control':'no-store'}});
const redirect=(url,cookies=[])=>{const h=new Headers({Location:url,'Cache-Control':'no-store'});for(const c of cookies)h.append('Set-Cookie',c);return new Response(null,{status:302,headers:h})};
const allowedOrigins = new Set(['https://thenabijo.pages.dev', 'https://thenabijostore.com']);
const ensurePlayerProfiles=db=>db.prepare('CREATE TABLE IF NOT EXISTS customer_game_ids (user_id TEXT PRIMARY KEY,player_id TEXT NOT NULL,nickname TEXT NOT NULL,region TEXT NOT NULL,verified_at INTEGER NOT NULL)').run();
const ensureSexProfiles=db=>db.prepare("CREATE TABLE IF NOT EXISTS customer_sex (user_id TEXT PRIMARY KEY, sex TEXT NOT NULL CHECK(sex IN ('masculino','femenino')), updated_at INTEGER NOT NULL)").run();
async function authenticatedResponse(r,e,u,data={ok:true,authenticated:true}){
 try{await revokePushDevice(e,get(r,'tn_push_device'))}catch{}
 const device=deviceToken(r);
 try{await recordReferralSignal(e.DB,u.sub,await referralSignal(r,e,device))}catch{}
 const response=json(data);
 response.headers.append('Set-Cookie',cookie('session',await seal(e,{...u,exp:Date.now()+28800000}),28800));
 response.headers.append('Set-Cookie',cookie('tn_mfa_pending','',0));
 response.headers.append('Set-Cookie',cookie('tn_password_setup','',0));
 response.headers.append('Set-Cookie',cookie('tn_ref_device',device,2592000));
 return response;
}
async function pendingCookie(e,u){
 const pending=await issueTwoStepLogin(e,u);
 return pending?cookie('tn_mfa_pending',await seal(e,pending),300):null;
}
async function passwordSetupCookie(e,u){
 if(!await needsGooglePassword(e,u))return null;
 // The nested identity is intentionally not a usable session cookie.
 const proof={kind:'tn-google-password-setup',u,exp:Date.now()+900000};
 return cookie('tn_password_setup',await seal(e,proof),900);
}
async function restrictedSetup(e,r){
 const proof=await read(e,get(r,'tn_password_setup'));
 if(proof?.kind!=='tn-google-password-setup'||proof.u?.authMethod!=='google'||!proof.u?.sub)return null;
 if(await isClosed(e.DB,proof.u.sub)||!await validSecondFactor(e.DB,proof.u))return null;
 return {...proof.u,setupOnly:true};
}
export async function onRequest({request:r,env:e,params}){
const action=params.action; if(!e.SESSION_SECRET||e.SESSION_SECRET.length<32||!e.GOOGLE_CLIENT_ID||!e.GOOGLE_CLIENT_SECRET||!e.ADMIN_EMAIL)return json({error:'Configuración pendiente'},503);
const origin = new URL(r.url).origin;
if (!allowedOrigins.has(origin)) return json({error:'Origen no autorizado'},403);
const callback = origin + '/api/auth/callback';
try{
if(action==='mfa-login'&&r.method==='POST'){
 if(r.headers.get('Origin')!==origin||!r.headers.get('Content-Type')?.toLowerCase().startsWith('application/json'))return json({error:'Solicitud no autorizada'},403);
 const raw=await r.text();if(raw.length>512)return json({error:'Solicitud inválida'},400);
 let body;try{body=JSON.parse(raw)}catch{return json({error:'Solicitud inválida'},400)}
 const pending=await read(e,get(r,'tn_mfa_pending'));
 if(!pending?.u||!await validPasswordSession(e.DB,pending.u)||await isClosed(e.DB,pending.u.sub))return json({error:'La sesión de verificación venció. Inicia sesión nuevamente.'},401);
 const u=await finishTwoStepLogin(e,pending,body?.code);
 if(!u||!await validSecondFactor(e.DB,u)||!await validPasswordSession(e.DB,u))return json({error:'Código incorrecto, usado o vencido. Comprueba la app o utiliza un código de recuperación.'},401);
 const setup=await passwordSetupCookie(e,u);
 if(setup){const response=json({ok:true,passwordSetupRequired:true});response.headers.append('Set-Cookie',setup);response.headers.append('Set-Cookie',cookie('session','',0));response.headers.append('Set-Cookie',cookie('tn_mfa_pending','',0));return response}
 return authenticatedResponse(r,e,u);
}
if(emailAuthActions.has(action)){
 const session=action==='google-password-setup'?await restrictedSetup(e,r):(await read(e,get(r,'session'))||(action==='password-status'?await restrictedSetup(e,r):null));
 return await emailAuthRoute(r,e,action,session,{
  sessionResponse:async u=>{
   const pending=await pendingCookie(e,u);
   if(pending){const response=json({ok:true,twoStepRequired:true});response.headers.append('Set-Cookie',pending);response.headers.append('Set-Cookie',cookie('session','',0));response.headers.append('Set-Cookie',cookie('tn_password_setup','',0));return response}
   return authenticatedResponse(r,e,await stampDisabledTwoStep(e.DB,u));
  },
  refreshSession:(u,data)=>authenticatedResponse(r,e,u,data)
 });
}
if(action==='login'&&r.method==='GET'){const state=random(),verifier=random(),ref=new URL(r.url).searchParams.get('ref');if(ref!==null){const alias=new URL(r.url).searchParams.get('inviter');if(!validReferral(ref))return redirect('/referidos.html?inviteError=invalid');if(!await confirmReferralAlias(e.DB,ref,alias))return redirect('/referidos.html?ref='+encodeURIComponent(ref)+'&inviteError=alias');}const challenge=b64(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(verifier))));const u=new URL('https://accounts.google.com/o/oauth2/v2/auth');u.search=new URLSearchParams({client_id:e.GOOGLE_CLIENT_ID,redirect_uri:callback,response_type:'code',scope:'openid email profile',state,code_challenge:challenge,code_challenge_method:'S256',prompt:'select_account'});return redirect(u.toString(),[cookie('oauth_state',await seal(e,{state,verifier,ref:validReferral(ref)?ref:null,exp:Date.now()+600000}),600)])}
if(action==='callback'&&r.method==='GET'){const q=new URL(r.url).searchParams,s=await read(e,get(r,'oauth_state'));if(!s||s.state!==q.get('state')||!q.get('code'))return json({error:'Inicio de sesión inválido. Regresa a la tienda.'},400);const t=await fetch('https://oauth2.googleapis.com/token',{method:'POST',body:new URLSearchParams({code:q.get('code'),client_id:e.GOOGLE_CLIENT_ID,client_secret:e.GOOGLE_CLIENT_SECRET,redirect_uri:callback,grant_type:'authorization_code',code_verifier:s.verifier})});if(!t.ok)return json({error:'Google rechazó la autenticación'},401);const token=await t.json();const p=await fetch('https://openidconnect.googleapis.com/v1/userinfo',{headers:{Authorization:'Bearer '+token.access_token}});if(!p.ok)return json({error:'No se pudo verificar la cuenta'},401);const google=await p.json();if(google.email_verified!==true||!google.sub||!google.email)return json({error:'Correo no verificado'},403);const uid=await resolveGoogleIdentity(e.DB,google);if(!uid)return json({error:'Esta dirección ya está vinculada a otra cuenta. Contacta a soporte.'},409);const u={...google,sub:uid};if(await isClosed(e.DB,u.sub))return new Response('Esta cuenta de TheNabijoStore fue eliminada. Contacta a soporte si necesitas ayuda con un pago anterior.',{status:403,headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store','Set-Cookie':cookie('session','',0)}});if(!isOwner(e,u)){try{await revokePushDevice(e,get(r,'tn_push_device'))}catch(e){console.error('Push account switch cleanup failed',e?.name)}}const device=deviceToken(r),signal=await referralSignal(r,e,device);await registerReferralAccount(e.DB,u,s.ref,signal);const profile=await getProfile(e.DB,u.sub);const identity=await stampDisabledTwoStep(e.DB,{sub:u.sub,email:u.email,name:u.name||'',authMethod:'google'});const pending=await pendingCookie(e,identity);if(pending)return redirect('/acceso.html?mode=second-step',[pending,cookie('session','',0),cookie('tn_password_setup','',0),cookie('oauth_state','',0),cookie('tn_ref_device',device,2592000)]);const passwordSetup=await passwordSetupCookie(e,identity);if(passwordSetup)return redirect('/acceso.html?mode=setup',[passwordSetup,cookie('session','',0),cookie('tn_mfa_pending','',0),cookie('oauth_state','',0),cookie('tn_ref_device',device,2592000)]);return redirect(profile?'/':'/perfil.html?setup=1',[cookie('session',await seal(e,{...identity,exp:Date.now()+28800000}),28800),cookie('tn_password_setup','',0),cookie('tn_mfa_pending','',0),cookie('oauth_state','',0),cookie('tn_ref_device',device,2592000)])}
if(action==='logout'&&r.method==='POST'){if(r.headers.get('Origin')!==origin)return json({error:'Origen inválido'},403);try{await revokePushDevice(e,get(r,'tn_push_device'))}catch(e){console.error('Push logout cleanup failed',e?.name)}return redirect('/',[cookie('session','',0),cookie('tn_mfa_pending','',0),cookie('tn_password_setup','',0)])}
if(action==='me'&&r.method==='GET'){const u=await read(e,get(r,'session'));if(!u||typeof u.sub!=='string'||typeof u.email!=='string')return json({authenticated:false});await registerAccount(e.DB,u);const profile=await getProfile(e.DB,u.sub);await ensureBirthdays(e.DB);const birthday=await e.DB.prepare('SELECT 1 AS registered FROM birthday_profiles WHERE user_id=?').bind(u.sub).first();const result=json({authenticated:true,name:u.name,email:u.email,alias:profile?.alias||null,birthdayRegistered:!!birthday,admin:await hasAdminAccess(e,u),owner:isOwner(e,u)});if(!get(r,'tn_ref_device')){try{const device=deviceToken(r);await recordReferralSignal(e.DB,u.sub,await referralSignal(r,e,device));result.headers.append('Set-Cookie',cookie('tn_ref_device',device,2592000))}catch(e){console.error('Referral login signal unavailable',e?.name)}}return result}
// Country is a display preference, not a billing or game-region setting.
if(action==='country'){
 const u=await read(e,get(r,'session'));
 if(!u||typeof u.sub!=='string'||!u.sub||typeof u.email!=='string')return r.method==='GET'?json({authenticated:false,country:null}):json({error:'Inicia sesión'},401);
 if(await isClosed(e.DB,u.sub))return json({error:'Cuenta eliminada'},401);
 if(!['GET','POST'].includes(r.method))return json({error:'Método no permitido'},405);
 if(r.method==='POST'&&r.headers.get('Origin')!==origin)return json({error:'Origen inválido'},403);
 await registerAccount(e.DB,u);
 await ensureCountryPreferences(e.DB);
 if(r.method==='GET'){
  const row=await e.DB.prepare('SELECT country FROM customer_countries WHERE user_id=?').bind(u.sub).first();
  return json({authenticated:true,country:validCountry(row?.country)?row.country:null});
 }
 let b;try{b=await r.json()}catch{return json({error:'Solicitud inválida'},400)}
 if(!validCountry(b?.country))return json({error:'Selecciona un país válido'},400);
 const result=await e.DB.prepare('INSERT INTO customer_countries(user_id,country,updated_at) SELECT user_id,?,? FROM customer_accounts WHERE user_id=? ON CONFLICT(user_id) DO UPDATE SET country=excluded.country,updated_at=excluded.updated_at').bind(b.country,Date.now(),u.sub).run();
 if(result.meta.changes!==1)return json({error:'Cuenta no disponible'},409);
 return json({authenticated:true,country:b.country});
}
if(action==='admin-roles'){const u=await read(e,get(r,'session'));return await adminRolesRoute(r,e,u);}
if(action==='vip-adjustment'&&r.method==='POST'){
 const u=await read(e,get(r,'session'));if(!isOwner(e,u)||r.headers.get('Origin')!==origin)return json({error:'Acceso restringido al propietario'},403);
 const raw=await r.text();if(raw.length>2048)return json({error:'Solicitud demasiado grande'},400);
 let b;try{b=JSON.parse(raw)}catch{return json({error:'Solicitud inválida'},400)}
 if(typeof b?.userId!=='string'||b.userId===u.sub||!Number.isSafeInteger(b.deltaCent)||!b.deltaCent||Math.abs(b.deltaCent)>10000000||typeof b.reason!=='string'||b.reason.trim().length<3||b.reason.length>200||typeof b.id!=='string'||! /^[a-f0-9-]{36}$/.test(b.id))return json({error:'Ajuste inválido'},400);
 await ensureProfiles(e.DB);await ensureVipAdjustments(e.DB);
 if(!await e.DB.prepare('SELECT 1 FROM customer_accounts WHERE user_id=?').bind(b.userId).first())return json({error:'Cliente inexistente'},404);
 const result=await e.DB.prepare('INSERT OR IGNORE INTO vip_rank_adjustments(id,user_id,admin_id,delta_cent,reason,created) VALUES(?,?,?,?,?,?)').bind(b.id,b.userId,u.sub,b.deltaCent,b.reason.trim(),Date.now()).run();
 if(!result.meta.changes)return json({error:'Ajuste ya registrado'},409);
 return json({ok:true});
}
if(action==='customer-ranking'&&r.method==='GET'){
 const u=await read(e,get(r,'session'));if(!isOwner(e,u))return json({error:'Acceso restringido al propietario'},403);
 await ensureProfiles(e.DB);
 const month=new URL(r.url).searchParams.get('month')||new Date(Date.now()-18000000).toISOString().slice(0,7);
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)||Number(month.slice(0,4))<2000||Number(month.slice(0,4))>2099)return json({error:'Mes inválido'},400);
 const start=Date.parse(month+'-01T00:00:00-05:00'),d=new Date(start-18000000);d.setUTCMonth(d.getUTCMonth()+1);const end=d.getTime()+18000000;
 const tables=new Set((await e.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('yape_orders','yape_auto_audit','yape_approval_audit')").all()).results.map(x=>x.name));
 if(!tables.has('yape_orders'))return json({month,ranking:[],participants:0,totalCent:0});
 const joins=(tables.has('yape_auto_audit')?' LEFT JOIN yape_auto_audit aa ON aa.order_id=o.id':'')+(tables.has('yape_approval_audit')?' LEFT JOIN yape_approval_audit ma ON ma.order_id=o.id':'');
 const paidAt='COALESCE('+(tables.has('yape_auto_audit')?'aa.approved_at,':'')+(tables.has('yape_approval_audit')?'ma.approved_at,':'')+'o.submitted,o.created)';
 const cte="WITH eligible AS (SELECT o.user_id,o.cents,"+paidAt+" AS paid_at FROM yape_orders o"+joins+" WHERE o.product_id>0 AND o.status='delivered' AND o.payment_id IS NOT NULL AND o.cents>0 AND o.user_id<>?), monthly AS (SELECT user_id,SUM(cents) AS spentCent,COUNT(*) AS orders FROM eligible WHERE paid_at>=? AND paid_at<? GROUP BY user_id) ";
 const args=[u.sub,start,end];
 const [totals,rows]=await e.DB.batch([
 e.DB.prepare(cte+"SELECT COUNT(*) AS participants,COALESCE(SUM(spentCent),0) AS totalCent FROM monthly").bind(...args),
 e.DB.prepare(cte+"SELECT m.spentCent,m.orders,a.alias,a.name,(SELECT COALESCE(SUM(o.cents),0) FROM yape_orders o WHERE o.user_id=m.user_id AND o.product_id>0 AND o.status='delivered' AND o.payment_id IS NOT NULL) AS lifetimeCent FROM monthly m LEFT JOIN customer_accounts a ON a.user_id=m.user_id ORDER BY m.spentCent DESC,m.orders DESC,m.user_id LIMIT 50").bind(...args)
 ]);
 const {tiers}=await readVipSettings(e.DB);
 return json({month,participants:totals.results[0].participants,totalCent:totals.results[0].totalCent,ranking:rows.results.map(x=>({...x,rank:rankForSpend(tiers,x.lifetimeCent)}))});
}
if((action==='customers'||action==='customer-avatar')&&r.method==='GET'){
 const u=await read(e,get(r,'session'));if(!await hasAdminAccess(e,u))return json({error:'Acceso restringido al administrador'},403);
 await ensureProfiles(e.DB);
 const q=new URL(r.url).searchParams;
 if(action==='customer-avatar'){
  const id=q.get('id')||'';if(!/^[a-f0-9]{64}$/.test(id)||!e.IMAGES)return new Response(null,{status:404});
  const o=await e.IMAGES.get('profiles/'+id+'.jpg');if(!o)return new Response(null,{status:404});
  return new Response(o.body,{headers:{'Content-Type':'image/jpeg','Cache-Control':'private,no-store','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin'}});
 }
 await ensureBirthdays(e.DB);await ensurePlayerProfiles(e.DB);const owner=isOwner(e,u);if(owner){await ensureSexProfiles(e.DB);await ensureVipAdjustments(e.DB);}
 const offset=Number(q.get('offset')||'0'),search=(q.get('q')||'').trim().slice(0,60).toLowerCase();
 if(!Number.isSafeInteger(offset)||offset<0||offset>1000000)return json({error:'Paginación inválida'},400);
 const table=await e.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='yape_orders'").first();
 const counts=table?"(SELECT COUNT(*) FROM yape_orders o WHERE o.user_id=a.user_id AND o.product_id>0)":"0";
 const completed=table?"(SELECT COUNT(*) FROM yape_orders o WHERE o.user_id=a.user_id AND o.product_id>0 AND o.status='delivered')":"0";
 const purchases=owner&&table?"(SELECT COALESCE(SUM(o.cents),0) FROM yape_orders o WHERE o.user_id=a.user_id AND o.product_id>0 AND o.status='delivered' AND o.payment_id IS NOT NULL)":"0";
 const spent=owner?"MAX(0,("+purchases+")+(SELECT COALESCE(SUM(delta_cent),0) FROM vip_rank_adjustments WHERE user_id=a.user_id))":"NULL";
 const where=" WHERE (?='' OR instr(COALESCE(a.alias_key,''),?)>0 OR instr(lower(a.name),?)>0 OR instr(COALESCE(g.player_id,''),?)>0"+(owner?" OR instr(lower(COALESCE(em.email,'')),?)>0":"")+")";
 const rows=await e.DB.prepare("SELECT a.user_id,a.alias,a.name,a.registered_at,b.birth_date,g.player_id,g.nickname AS game_nickname,"+(owner?"em.email":"NULL")+" AS email,"+(owner?"s.sex":"NULL")+" AS sex,"+counts+" AS orders,"+completed+" AS delivered,"+spent+" AS spentCent FROM customer_accounts a LEFT JOIN birthday_profiles b ON b.user_id=a.user_id LEFT JOIN customer_game_ids g ON g.user_id=a.user_id"+(owner?" LEFT JOIN customer_sex s ON s.user_id=a.user_id LEFT JOIN customer_emails em ON em.user_id=a.user_id":"")+where+" ORDER BY a.registered_at DESC,a.user_id LIMIT 51 OFFSET ?").bind(search,search,search,search,...(owner?[search]:[]),offset).all();
 const totals=await e.DB.prepare('SELECT COUNT(*) AS total,COUNT(alias) AS complete FROM customer_accounts').first();
 const vip=owner?await readVipSettings(e.DB):null;
 const customers=await Promise.all(rows.results.slice(0,50).map(async ({user_id,...rest})=>({...rest,...(owner?{user_id,rank:user_id===u.sub?'admin':await isQueenEmail(rest.email)?'queen':rankForSpend(vip.tiers,rest.spentCent||0),spentCent:rest.spentCent||0}:{}),photo:Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(user_id))),x=>x.toString(16).padStart(2,'0')).join('')})));
 return json({customers,canManageWallet:owner,...(owner?{vipTiers:vip.tiers}:{}),total:totals.total,complete:totals.complete,next:rows.results.length>50?offset+50:null});
}
if(action==='profile-sex'){
 const u=await read(e,get(r,'session'));if(!u||typeof u.sub!=='string'||!u.sub||typeof u.email!=='string')return json({error:'Inicia sesión'},401);
 await ensureSexProfiles(e.DB);
 if(r.method==='GET'){const row=await e.DB.prepare('SELECT sex FROM customer_sex WHERE user_id=?').bind(u.sub).first();return json({sex:row?.sex??null})}
 if(r.method!=='POST')return json({error:'Método no permitido'},405);
 if(r.headers.get('Origin')!==origin)return json({error:'Origen inválido'},403);
 const raw=await r.text();if(raw.length>256)return json({error:'Solicitud demasiado grande'},400);
 let b;try{b=JSON.parse(raw)}catch{return json({error:'Solicitud inválida'},400)}
 if(!b||![null,'masculino','femenino'].includes(b.sex))return json({error:'Selecciona una opción válida'},400);
 if(b.sex===null)await e.DB.prepare('DELETE FROM customer_sex WHERE user_id=?').bind(u.sub).run();
 else await e.DB.prepare('INSERT INTO customer_sex(user_id,sex,updated_at) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET sex=excluded.sex,updated_at=excluded.updated_at').bind(u.sub,b.sex,Date.now()).run();
 return json({ok:true,sex:b.sex});
}
if(action==='game-id'){
 const u=await read(e,get(r,'session'));if(!u||typeof u.sub!=='string'||!u.sub||typeof u.email!=='string')return json({error:'Inicia sesión'},401);
 if(!await getProfile(e.DB,u.sub))return json({error:'Completa tu alias antes de guardar el ID'},403);
 await ensurePlayerProfiles(e.DB);
 if(r.method==='GET'){const player=await e.DB.prepare('SELECT player_id AS playerId,nickname,region,verified_at AS verifiedAt FROM customer_game_ids WHERE user_id=?').bind(u.sub).first();return json({player:player||null})}
 if(r.headers.get('Origin')!==origin)return json({error:'Origen inválido'},403);
 if(r.method==='DELETE'){await e.DB.prepare('DELETE FROM customer_game_ids WHERE user_id=?').bind(u.sub).run();return json({ok:true})}
 if(r.method!=='POST')return json({error:'Método no permitido'},405);
 const raw=await r.text();if(raw.length>512)return json({error:'Solicitud demasiado grande'},400);
 let b;try{b=JSON.parse(raw)}catch{return json({error:'Solicitud inválida'},400)}
 if(typeof b?.playerId!=='string'||!/^\d{5,20}$/.test(b.playerId))return json({error:'Ingresa un ID de Free Fire válido'},400);
 const headers=new Headers(r.headers);headers.delete('Content-Length');headers.set('Content-Type','application/json');
 const req=new Request(origin+'/api/player',{method:'POST',headers,body:JSON.stringify({playerId:b.playerId})});
 const checked=await verifyPlayer({request:req,env:e});const data=await checked.json();
 if(!checked.ok)return json({error:data.error||'No se pudo verificar el ID'},checked.status);
 if(data.valido!==true)return json({error:'ID no encontrado. Revisa los números.'},400);
 const player={playerId:b.playerId,nickname:String(data.nickname||'').slice(0,120),region:String(data.region||'').slice(0,32),verifiedAt:Date.now()};
 await e.DB.prepare('INSERT INTO customer_game_ids(user_id,player_id,nickname,region,verified_at) VALUES(?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET player_id=excluded.player_id,nickname=excluded.nickname,region=excluded.region,verified_at=excluded.verified_at').bind(u.sub,player.playerId,player.nickname,player.region,player.verifiedAt).run();
 return json({ok:true,player});
}
if(action==='nabijo-ai'){
 const u=await read(e,get(r,'session'));if(!u||typeof u.sub!=='string'||!u.sub||typeof u.email!=='string')return json({error:'Inicia sesión'},401);
 if(await isClosed(e.DB,u.sub))return json({error:'Esta cuenta fue eliminada.'},401);
 return await nabijoAI(r,e,u);
}
if(action==='customer-center'){
 const u=await read(e,get(r,'session'));if(!u||typeof u.sub!=='string'||!u.sub||typeof u.email!=='string')return json({error:'Inicia sesión'},401);
 return await customerCenter(r,e,u);
}
if(action==='support'||action==='quick-shopping'){
 const u=await read(e,get(r,'session'));if(!u||typeof u.sub!=='string'||!u.sub||typeof u.email!=='string')return json({error:'Inicia sesión'},401);
 return action==='support'?await supportRoute(r,e,u,isOwner(e,u)):await quickRoute(r,e,u);
}
if(action==='referrals'){
 const u=await read(e,get(r,'session'));if(!u||typeof u.sub!=='string'||!u.sub||typeof u.email!=='string')return json({error:'Inicia sesión'},401);
 return await referralsRoute(r,e,u);
}
if(action==='push'){
 const u=await read(e,get(r,'session'));if(!isOwner(e,u))return json({error:'Acceso restringido al propietario'},403);
 const old=get(r,'tn_push_device'),token=typeof old==='string'&&/^[A-Za-z0-9_-]{43}$/.test(old)?old:random();
 if(r.method!=='GET'&&token!==old)return json({error:'Vuelve a abrir la configuración de notificaciones'},409);
 const result=await pushRoute(r,e,u,token);if(r.method==='GET'&&result.ok&&token!==old)result.headers.append('Set-Cookie',cookie('tn_push_device',token,31536000));return result;
}
if(action==='notification-access'&&r.method==='GET'){
 const u=await read(e,get(r,'session'));
 if(!u||typeof u.sub!=='string'||!u.sub||typeof u.email!=='string')return json({authenticated:false,admin:false,owner:false});
 const owner=isOwner(e,u),admin=owner||await hasAdminAccess(e,u);
 return json({authenticated:true,admin,owner});
}
if(action==='notification-dismiss'){
 const u=await read(e,get(r,'session'));if(!await hasAdminAccess(e,u))return json({error:'Acceso restringido'},403);
 if(r.headers.get('Origin')!==origin)return json({error:'Origen inválido'},403);
 return await dismissAdminNotification(r,e.DB,u);
}
if(action==='notifications'){
 const u=await read(e,get(r,'session'));if(!await hasAdminAccess(e,u))return json({error:'Acceso restringido'},403);
 if(r.method==='POST'&&r.headers.get('Origin')!==origin)return json({error:'Origen inválido'},403);
 return await adminNotifications(r,e.DB,u);
}
if(action==='birthday-correction'&&r.method==='POST'){
 const u=await read(e,get(r,'session'));if(!isOwner(e,u))return json({error:'Solo el propietario puede corregir fechas.'},403);
 if(r.headers.get('Origin')!==origin)return json({error:'Origen inválido'},403);
 return await correctBirthday(r,e.DB,u);
}
if(action==='birthday'||action==='birthday-admin'){
 const u=await read(e,get(r,'session'));if(!u||typeof u.sub!=='string'||!u.sub||typeof u.email!=='string')return json({error:'Inicia sesión'},401);
 if(r.method==='POST'&&r.headers.get('Origin')!==origin)return json({error:'Origen inválido'},403);
 if(action==='birthday-admin'&&!await hasAdminAccess(e,u))return json({error:'Acceso restringido'},403);
 return await birthdayRoute(r,e.DB,u,action==='birthday-admin');
}
if(action==='avatar'){
 const u=await read(e,get(r,'session'));if(!u||typeof u.sub!=='string'||!u.sub)return json({error:'Inicia sesión'},401);
 if(!e.IMAGES)return json({error:'Almacenamiento de fotos no disponible'},503);
 const digest=await crypto.subtle.digest('SHA-256',enc.encode(u.sub));
 const path='profiles/'+Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('')+'.jpg';
 if(r.method==='GET'){
  const o=await e.IMAGES.get(path);if(!o)return new Response(null,{status:404,headers:{'Cache-Control':'no-store'}});
  return new Response(o.body,{headers:{'Content-Type':'image/jpeg','Cache-Control':'private,no-store','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin'}});
 }
 if(r.headers.get('Origin')!==origin)return json({error:'Origen inválido'},403);
 if(!await getProfile(e.DB,u.sub))return json({error:'Crea tu alias antes de añadir una foto'},403);
 if(r.method==='DELETE'){await e.IMAGES.delete(path);return json({ok:true})}
 if(r.method!=='POST')return json({error:'Método no permitido'},405);
 if(r.headers.get('Content-Type')!=='image/jpeg')return json({error:'Formato de imagen inválido'},415);
 const limit=300*1024;
 if(Number(r.headers.get('Content-Length'))>limit)return json({error:'Foto demasiado grande'},413);
 if(!r.body)return json({error:'Foto vacía'},400);
 const reader=r.body.getReader(),parts=[];let size=0;
 while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>limit){await reader.cancel();return json({error:'Foto demasiado grande'},413)}parts.push(value)}
 const bytes=new Uint8Array(size);let pos=0;for(const p of parts){bytes.set(p,pos);pos+=p.byteLength}
 if(size<4||bytes[0]!==255||bytes[1]!==216||bytes[2]!==255||bytes[size-2]!==255||bytes[size-1]!==217)return json({error:'Foto JPEG inválida'},400);
 await e.IMAGES.put(path,bytes,{httpMetadata:{contentType:'image/jpeg'}});
 return json({ok:true});
}
if(action==='delete-account'&&r.method==='POST'){
 if(r.headers.get('Origin')!==origin)return json({error:'Origen inválido'},403);
 const u=await read(e,get(r,'session'));if(!u||typeof u.sub!=='string'||!u.sub||typeof u.email!=='string')return json({error:'Inicia sesión'},401);
 if(isOwner(e,u)||await hasAdminAccess(e,u))return json({error:'Las cuentas administrativas están protegidas. No se pueden eliminar.'},403);
 const raw=await r.text();if(raw.length>256)return json({error:'Solicitud inválida'},400);
 let b;try{b=JSON.parse(raw)}catch{return json({error:'Solicitud inválida'},400)}
 if(b?.confirmation!=='ELIMINAR')return json({error:'Escribe ELIMINAR para confirmar.'},400);
 if(!e.DB||!e.IMAGES)return json({error:'El servicio de eliminación no está disponible.'},503);
 if(!await closeCustomer(e.DB,u.sub))return json({error:'No puedes eliminar tu cuenta mientras tengas saldo distinto de cero, pedidos pendientes o premios de cumpleaños en proceso. Contacta a soporte para resolverlos.'},409);
 const digest=await crypto.subtle.digest('SHA-256',enc.encode(u.sub));
 const photo='profiles/'+Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('')+'.jpg';
 try{await e.IMAGES.delete(photo)}catch{return json({error:'La cuenta ya está cerrada, pero no se pudo retirar la foto. Reintenta para completar la eliminación.'},503)}
 return Response.json({ok:true},{headers:{'Cache-Control':'no-store','Set-Cookie':cookie('session','',0)}});
}
if(action==='alias'&&r.method==='POST'){
 if(r.headers.get('Origin')!==origin)return json({error:'Origen inválido'},403);
 const u=await read(e,get(r,'session'));if(!u||typeof u.sub!=='string'||!u.sub||typeof u.email!=='string'||!u.email)return json({error:'Inicia sesión'},401);
 const raw=await r.text();if(raw.length>512)return json({error:'Solicitud demasiado larga'},400);
 let body;try{body=JSON.parse(raw)}catch{return json({error:'Solicitud inválida'},400)}
 const alias=normalizeAlias(body?.alias);
 if(!validAlias(alias))return json({error:'Escribe un alias de 1 a 60 caracteres visibles.'},400);
 await registerAccount(e.DB,u);
 if(await isClosed(e.DB,u.sub))return json({error:'Esta cuenta fue eliminada.'},403);
 const saved=await e.DB.prepare('UPDATE OR IGNORE customer_accounts SET alias=?,alias_key=? WHERE user_id=?').bind(alias,aliasKey(alias),u.sub).run();
 if(saved.meta.changes!==1){const existing=await getProfile(e.DB,u.sub);if(existing?.alias===alias)return json({ok:true,alias});return json({error:'Ese alias ya está en uso o la cuenta no está disponible. Elige otro.'},409)}
 return json({ok:true,alias});
}
return json({error:'Ruta no disponible'},404)
}catch{return json({error:'No se pudo completar la autenticación'},500)}
}

