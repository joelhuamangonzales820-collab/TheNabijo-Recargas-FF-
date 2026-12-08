import {collectCriticalAlerts} from '../_lib/operations-alerts.js';
import {processAdminPush} from '../_lib/admin-push.js';
import {processSupplierQueue} from './ciru.js';
import {maintenanceEnabled} from '../_lib/maintenance.js';
// Separate credential: permits reconciliation and bounded recovery of previously paid, queued orders only. No payment registration or caller-selected orders.
export async function onRequestPost({request,env}){
 const reply=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
 if(!env.DB||typeof env.CIRU_SYNC_SECRET!=='string'||env.CIRU_SYNC_SECRET.length<32)return reply({error:'Temporizador no configurado'},503);
 const enc=new TextEncoder(),hash=async x=>new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(x)));
 const a=await hash(request.headers.get('X-Ciru-Sync-Secret')||''),b=await hash(env.CIRU_SYNC_SECRET);let diff=0;for(let i=0;i<a.length;i++)diff|=a[i]^b[i];if(diff)return reply({error:'No autorizado'},401);
 const started=Date.now();
 try{
  await env.DB.prepare("CREATE TABLE IF NOT EXISTS ciru_sync_health(id INTEGER PRIMARY KEY CHECK(id=1),started INTEGER NOT NULL,finished INTEGER NOT NULL DEFAULT 0,checked INTEGER NOT NULL DEFAULT 0,delivered INTEGER NOT NULL DEFAULT 0,errors INTEGER NOT NULL DEFAULT 0)").run();
  const claim=await env.DB.prepare("INSERT INTO ciru_sync_health(id,started) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET started=excluded.started WHERE ciru_sync_health.started<=? AND (ciru_sync_health.finished>=ciru_sync_health.started OR ciru_sync_health.started<=?)").bind(started,started-45000,started-180000).run();
  if(claim.meta.changes!==1)return reply({ok:true,skipped:true});
  let result;try{const recoveryAllowed=env.CIRU_CRON_RECOVERY!=='false'&&!await maintenanceEnabled(env.DB);result=await processSupplierQueue(env,{reconcileOnly:!recoveryAllowed,recoveryLimit:1})}catch(e){console.error('Ciru scheduled reconciliation failed',e?.name);result={queued:0,checked:0,delivered:0,errors:1}}
  try{await collectCriticalAlerts(env,result)}catch(e){console.error('Scheduled critical checks failed',e?.name)}
  let pushSent=0;try{pushSent=await processAdminPush(env)}catch(e){console.error('Scheduled push failed',e?.name)}
  await env.DB.prepare("UPDATE ciru_sync_health SET finished=?,checked=?,delivered=?,errors=? WHERE id=1 AND started=?").bind(Date.now(),result.checked,result.delivered,result.errors,started).run();
  return reply({ok:result.errors===0,...result,pushSent},result.errors?503:200);
 }catch(e){console.error('Ciru sync health failed',e?.name);return reply({error:'No se pudo sincronizar'},503)}
}
