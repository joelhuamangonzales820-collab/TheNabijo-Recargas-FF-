import {notificationQueries} from './admin-notifications.js';
import {isOwner,normalizeAdminEmail} from './admin-access.js';
const enc=new TextEncoder(),dec=new TextDecoder(),rand=n=>crypto.getRandomValues(new Uint8Array(n));
const b64=x=>btoa(String.fromCharCode(...new Uint8Array(x))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const un64=x=>Uint8Array.from(atob(x.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(x.length/4)*4,'=')),c=>c.charCodeAt(0));
const concat=(...a)=>{const r=new Uint8Array(a.reduce((n,x)=>n+x.length,0));let i=0;for(const x of a){r.set(x,i);i+=x.length}return r};
const json=(o,status=200)=>Response.json(o,{status,headers:{'Cache-Control':'private,no-store','X-Content-Type-Options':'nosniff'}});
const digest=async x=>b64(await crypto.subtle.digest('SHA-256',enc.encode(x)));
const allowedEndpoint=value=>{try{if(typeof value!=='string'||value.length>2048)return false;const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&!u.hash&&((u.hostname==='fcm.googleapis.com'&&(u.pathname.startsWith('/fcm/send/')||u.pathname.startsWith('/wp/')))||(u.hostname==='updates.push.services.mozilla.com'&&u.pathname.startsWith('/wpush/'))||(u.hostname==='web.push.apple.com'||u.hostname.endsWith('.push.apple.com')))}catch{return false}};
async function schema(db){await db.batch([
 db.prepare("CREATE TABLE IF NOT EXISTS admin_push_key (id INTEGER PRIMARY KEY CHECK(id=1),public_key TEXT NOT NULL,iv TEXT NOT NULL,encrypted_key TEXT NOT NULL)"),
 db.prepare("CREATE TABLE IF NOT EXISTS admin_push_devices (id TEXT PRIMARY KEY,owner_id TEXT NOT NULL,owner_email TEXT NOT NULL,endpoint TEXT NOT NULL UNIQUE,p256dh TEXT NOT NULL,auth TEXT NOT NULL,created INTEGER NOT NULL,last_test INTEGER NOT NULL DEFAULT 0)"),
 db.prepare("CREATE TABLE IF NOT EXISTS admin_push_events (device_id TEXT NOT NULL,event_id TEXT NOT NULL,attempted INTEGER NOT NULL,attempts INTEGER NOT NULL DEFAULT 1,sent INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(device_id,event_id))"),
 db.prepare("CREATE TABLE IF NOT EXISTS admin_push_tests (id TEXT PRIMARY KEY,device_id TEXT NOT NULL,created INTEGER NOT NULL,received INTEGER NOT NULL DEFAULT 0)"),
 db.prepare("CREATE TABLE IF NOT EXISTS admin_notification_dismissals (admin_id TEXT NOT NULL,event_id TEXT NOT NULL,dismissed_at INTEGER NOT NULL,PRIMARY KEY(admin_id,event_id))")
])}
async function wrappingKey(env){return crypto.subtle.importKey('raw',await crypto.subtle.digest('SHA-256',enc.encode('tn-push-v1:'+env.SESSION_SECRET)),'AES-GCM',false,['encrypt','decrypt'])}
async function keys(env,create=false){const db=env.DB;let row=await db.prepare('SELECT * FROM admin_push_key WHERE id=1').first();if(!row&&create){
 const pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']),pub=b64(await crypto.subtle.exportKey('raw',pair.publicKey)),priv=await crypto.subtle.exportKey('jwk',pair.privateKey),iv=rand(12);
 const encrypted=await crypto.subtle.encrypt({name:'AES-GCM',iv},await wrappingKey(env),enc.encode(JSON.stringify(priv)));
 await db.prepare('INSERT OR IGNORE INTO admin_push_key VALUES(1,?,?,?)').bind(pub,b64(iv),b64(encrypted)).run();row=await db.prepare('SELECT * FROM admin_push_key WHERE id=1').first();
 }return row}
async function hkdf(secret,salt,info,length){const k=await crypto.subtle.importKey('raw',secret,'HKDF',false,['deriveBits']);return new Uint8Array(await crypto.subtle.deriveBits({name:'HKDF',hash:'SHA-256',salt,info},k,length*8))}
async function send(env,sub,message,topic){
 let stage='validación de suscripción';
 try{
 if(!allowedEndpoint(sub.endpoint))return 410;
 stage='lectura de clave VAPID';const row=await keys(env);if(!row)throw Error('Push key missing');
 const jwk=JSON.parse(dec.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:un64(row.iv)},await wrappingKey(env),un64(row.encrypted_key))));
 stage='firma VAPID';const signing=await crypto.subtle.importKey('jwk',jwk,{name:'ECDSA',namedCurve:'P-256'},false,['sign']);
 const jwt=b64(enc.encode(JSON.stringify({typ:'JWT',alg:'ES256'})))+'.'+b64(enc.encode(JSON.stringify({aud:new URL(sub.endpoint).origin,exp:Math.floor(Date.now()/1000)+3600,sub:'https://thenabijo.pages.dev'})));
 const signature=b64(await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},signing,enc.encode(jwt)));
 stage='cifrado ECDH';const pair=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']),server=new Uint8Array(await crypto.subtle.exportKey('raw',pair.publicKey)),client=un64(sub.p256dh),auth=un64(sub.auth),salt=rand(16);
 const remote=await crypto.subtle.importKey('raw',client,{name:'ECDH',namedCurve:'P-256'},false,[]);
 const secret=await crypto.subtle.deriveBits({name:'ECDH',public:remote},pair.privateKey,256);
 stage='derivación HKDF';const ikm=await hkdf(secret,auth,concat(enc.encode('WebPush: info'),new Uint8Array([0]),client,server),32);
 const cek=await hkdf(ikm,salt,concat(enc.encode('Content-Encoding: aes128gcm'),new Uint8Array([0])),16);
 const nonce=await hkdf(ikm,salt,concat(enc.encode('Content-Encoding: nonce'),new Uint8Array([0])),12);
 stage='cifrado AES';const encrypted=await crypto.subtle.encrypt({name:'AES-GCM',iv:nonce},await crypto.subtle.importKey('raw',cek,'AES-GCM',false,['encrypt']),concat(enc.encode(JSON.stringify(message)),new Uint8Array([2])));
 const body=concat(salt,new Uint8Array([0,0,16,0,server.length]),server,new Uint8Array(encrypted));
 stage='conexión HTTPS con el proveedor push';const response=await fetch(sub.endpoint,{method:'POST',redirect:'manual',signal:AbortSignal.timeout(12000),headers:{Authorization:'vapid t='+jwt+'.'+signature+', k='+row.public_key,'Content-Encoding':'aes128gcm','Content-Type':'application/octet-stream',TTL:'86400',Urgency:'normal',Topic:topic},body});
 const status=response.status;try{await response.body?.cancel()}catch{}return status;
 }catch(e){const safe=new Error('Fallo en '+stage+' ('+(/^[A-Za-z][A-Za-z0-9]{0,50}$/.test(e?.name||'')?e.name:'Error')+').');safe.name='PushDeliveryError';throw safe}
}
export async function revokePushDevice(env,token){if(!env.DB||!token)return;const exists=await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='admin_push_devices'").first();if(exists)await env.DB.prepare('DELETE FROM admin_push_devices WHERE id=?').bind(await digest(token)).run()}
export async function pushRoute(r,env,u,token){
 if(!isOwner(env,u))return json({error:'Solo el propietario puede activar avisos push'},403);
 if(!env.DB||!token||!env.SESSION_SECRET)return json({error:'Servicio no disponible'},503);
 await schema(env.DB);const db=env.DB,id=await digest(token);
 if(r.method==='GET'){const testId=new URL(r.url).searchParams.get('test');if(testId){if(!/^[a-f0-9-]{36}$/.test(testId))return json({error:'Prueba inválida'},400);const t=await db.prepare('SELECT received FROM admin_push_tests WHERE id=? AND device_id=? AND created>=?').bind(testId,id,Date.now()-600000).first();return t?json({received:!!t.received}):json({error:'Prueba no encontrada'},404)}const key=await keys(env,true);const row=await db.prepare('SELECT 1 FROM admin_push_devices WHERE id=? AND owner_id=?').bind(id,u.sub).first();return json({publicKey:key.public_key,enabled:!!row,version:4})}
 if(r.method!=='POST'||r.headers.get('Origin')!=='https://thenabijo.pages.dev')return json({error:'Solicitud no autorizada'},403);
 const raw=await r.text();if(raw.length>4096)return json({error:'Solicitud demasiado grande'},400);let x;try{x=JSON.parse(raw)}catch{return json({error:'Solicitud inválida'},400)}
 if(x?.action==='disable'){await revokePushDevice(env,token);return json({ok:true})}
 if(x?.action==='receipt'){
  if(typeof x.testId!=='string'||! /^[a-f0-9-]{36}$/.test(x.testId))return json({error:'Prueba inválida'},400);
  const saved=await db.prepare('UPDATE admin_push_tests SET received=? WHERE id=? AND device_id=? AND created>=?').bind(Date.now(),x.testId,id,Date.now()-600000).run();
  return saved.meta.changes===1?json({ok:true}):json({error:'Prueba no encontrada'},404);
 }
 if(x?.action==='test'){
  const row=await db.prepare('SELECT * FROM admin_push_devices WHERE id=? AND owner_id=?').bind(id,u.sub).first();if(!row)return json({error:'Activa las notificaciones primero'},409);
  const claim=await db.prepare('UPDATE admin_push_devices SET last_test=? WHERE id=? AND last_test<=?').bind(Date.now(),id,Date.now()-30000).run();if(claim.meta.changes!==1)return json({error:'La prueba está limitada a una cada 30 segundos'},429);
  const testId=crypto.randomUUID();await db.batch([db.prepare('INSERT INTO admin_push_tests(id,device_id,created) VALUES(?,?,?)').bind(testId,id,Date.now()),db.prepare('DELETE FROM admin_push_tests WHERE created<?').bind(Date.now()-86400000)]);
  let status;try{status=await send(env,row,{title:'TheNabijo Store',body:'¡Notificaciones activadas! Esta es una prueba.',kind:'test',tag:'tn-test',testId},'tn-test')}catch(e){console.error('Push test error',e?.name);return json({error:e?.name==='PushDeliveryError'?e.message:'No se pudo enviar la prueba push.'},502)}
  if(status===404||status===410)await revokePushDevice(env,token);
  return status>=200&&status<300?json({ok:true,testId}):json({error:'El servicio push rechazó la prueba (HTTP '+status+'). Desactiva y vuelve a activar los avisos.'},502);
 }
 if(x?.action!=='enable'||!allowedEndpoint(x.endpoint)||typeof x.p256dh!=='string'||typeof x.auth!=='string'||! /^[A-Za-z0-9_-]{87}$/.test(x.p256dh)||! /^[A-Za-z0-9_-]{22}$/.test(x.auth))return json({error:'Suscripción inválida o navegador no compatible'},400);
 try{await crypto.subtle.importKey('raw',un64(x.p256dh),{name:'ECDH',namedCurve:'P-256'},false,[])}catch{return json({error:'Clave de suscripción inválida'},400)}
 await keys(env,true);
 const existing=await db.prepare('SELECT id FROM admin_push_devices WHERE endpoint=?').bind(x.endpoint).first();
 if(existing&&existing.id!==id)await db.prepare('DELETE FROM admin_push_devices WHERE endpoint=?').bind(x.endpoint).run();
 const result=await db.prepare("INSERT INTO admin_push_devices(id,owner_id,owner_email,endpoint,p256dh,auth,created) SELECT ?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM admin_push_devices WHERE id=?) OR (SELECT COUNT(*) FROM admin_push_devices)<5 ON CONFLICT(id) DO UPDATE SET owner_id=excluded.owner_id,owner_email=excluded.owner_email,endpoint=excluded.endpoint,p256dh=excluded.p256dh,auth=excluded.auth,created=CASE WHEN endpoint=excluded.endpoint THEN created ELSE excluded.created END").bind(id,u.sub,normalizeAdminEmail(u.email),x.endpoint,x.p256dh,x.auth,Date.now(),id).run();
 return result.meta.changes?json({ok:true}):json({error:'Límite de cinco dispositivos. Desactiva uno antes de añadir otro.'},409)
}
import {criticalLabels} from './operations-alerts.js';
const labels={...criticalLabels,customer:'Nuevo cliente registrado',purchase:'Nueva compra confirmada',fraud:'Alerta de posible fraude'};
export async function processAdminPush(env){
 const db=env.DB;if(!db)return 0;
 const exists=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='admin_push_devices'").first();if(!exists)return 0;
 await schema(db);
 const devices=(await db.prepare('SELECT * FROM admin_push_devices WHERE owner_email=? LIMIT 5').bind(normalizeAdminEmail(env.ADMIN_EMAIL)).all()).results;if(!devices.length)return 0;
 const now=Date.now(),names=new Set((await db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all()).results.map(x=>x.name));if(!names.has('customer_accounts')&&!names.has('operations_alert_events'))return 0;
 let sent=0;
 for(const sub of devices){
  const groups=names.has('customer_accounts')?notificationQueries(names,sub.owner_id,now):{accounts:[],purchases:[],fraud:[]},queries=[groups.accounts[0],...groups.purchases.filter(q=>q.sql.includes("'purchase:'")),...groups.fraud].filter(Boolean),events=[];
  if(names.has('operations_alert_events'))queries.unshift({sql:"SELECT id,kind,occurred FROM operations_alert_events",args:[]});
  for(const q of queries){const rows=await db.prepare("SELECT e.id,e.kind,e.occurred FROM ("+q.sql+") e WHERE e.occurred>=? AND NOT EXISTS(SELECT 1 FROM admin_notification_dismissals d WHERE d.admin_id=? AND d.event_id=e.id) AND NOT EXISTS(SELECT 1 FROM admin_push_events p WHERE p.device_id=? AND p.event_id=e.id AND (p.sent=1 OR p.attempts>=3 OR p.attempted>?)) ORDER BY e.occurred,e.id LIMIT 4").bind(...q.args,Math.max(sub.created,now-86400000),sub.owner_id,sub.id,now-60000).all();events.push(...rows.results)}
  // One push per device per heartbeat; deterministic tags collapse an uncertain retry.
  events.sort((a,b)=>Number(b.id.startsWith('critical:'))-Number(a.id.startsWith('critical:'))||a.occurred-b.occurred||a.id.localeCompare(b.id));const e=events[0];if(!e)continue;
  const claim=await db.prepare("INSERT INTO admin_push_events(device_id,event_id,attempted) VALUES(?,?,?) ON CONFLICT(device_id,event_id) DO UPDATE SET attempted=excluded.attempted,attempts=attempts+1 WHERE sent=0 AND attempts<3 AND attempted<=?").bind(sub.id,e.id,now,now-60000).run();if(claim.meta.changes!==1)continue;
  try{const topic=(await digest(e.id)).slice(0,32);const status=await send(env,sub,{title:'TheNabijo Store',body:labels[e.kind]||'Nuevo aviso administrativo',kind:e.kind,tag:topic},topic);
   if(status===404||status===410)await db.prepare('DELETE FROM admin_push_devices WHERE id=? AND endpoint=?').bind(sub.id,sub.endpoint).run();
   else if(status>=200&&status<300){await db.prepare('UPDATE admin_push_events SET sent=1 WHERE device_id=? AND event_id=?').bind(sub.id,e.id).run();sent++}
  }catch(e){console.error('Admin push delivery failed',e?.name)}
 }
 await db.prepare('DELETE FROM admin_push_events WHERE attempted<?').bind(now-7*86400000).run();return sent
}
