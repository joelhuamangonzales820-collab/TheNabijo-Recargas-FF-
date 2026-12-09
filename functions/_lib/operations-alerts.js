import {operationsSixoStatus,operationsSupplierStatus} from '../api/ciru.js';
import {backupSummary} from '../respaldos.js';
import {backupSummary} from '../respaldos.js';
const MIN=60000;
export const criticalLabels={macro_offline:'MacroDroid sin señal reciente',yape_disabled:'Verificación automática de Yape deshabilitada',supplier_unavailable:'CiruStore no responde',supplier_low:'Saldo de CiruStore bajo o insuficiente',supplier_plan:'Plan o despacho de CiruStore no disponible',delivery_issue:'Pedidos pagados requieren atención',sync_error:'Error en la sincronización de entregas',sixo_unavailable:'Sixolabs no responde o no tiene permiso de pedidos',sixo_stock:'Pase Booyah no disponible en Sixolabs',backup_issue:'Respaldo D1 vencido o no verificado',diamond_margin:'Margen insuficiente en diamantes',diamond_cost_up:'Aumento de costo de diamantes detectado',sixo_unavailable:'Sixolabs sin respuesta o permiso de pedidos',sixo_pass:'Disponibilidad del pase no confirmada',backup_stale:'Respaldo D1 vencido o sin verificar',security_locks:'Tres o más cuentas con bloqueo de seguridad activo',supplier_price_rise:'CiruStore: aumento de costo detectado',sixo_unavailable:'Sixolabs sin conexión o permiso de pedidos',backup_stale:'Respaldo D1 vencido o no verificable'};
export async function collectCriticalAlerts(env,result){
 const db=env.DB,now=Date.now();
 await db.batch([
  db.prepare("CREATE TABLE IF NOT EXISTS operations_alert_state (kind TEXT PRIMARY KEY,failures INTEGER NOT NULL DEFAULT 0,active INTEGER NOT NULL DEFAULT 0,changed INTEGER NOT NULL,last_checked INTEGER NOT NULL)"),
  db.prepare("CREATE TABLE IF NOT EXISTS operations_alert_events (id TEXT PRIMARY KEY,kind TEXT NOT NULL,occurred INTEGER NOT NULL)"),
  db.prepare("CREATE INDEX IF NOT EXISTS operations_alert_events_date ON operations_alert_events(occurred)")
 ]);
 const names=new Set((await db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all()).results.map(x=>x.name));
 const read=async(table,sql)=>names.has(table)?await db.prepare(sql).first():null;
 const [hb,dispatch,provider,sixo,backup]=await Promise.all([
  read('yape_heartbeat','SELECT received FROM yape_heartbeat WHERE id=1'),
  names.has('yape_orders')?read('ciru_dispatch',"SELECT COUNT(*) AS n FROM ciru_dispatch d JOIN yape_orders o ON o.id=d.order_id WHERE o.status='paid' AND o.payment_id IS NOT NULL AND (d.state IN ('needs_review','failed','cancelled') OR d.remote_state IN ('fallido','cancelado'))"):null,
  operationsSupplierStatus(env),operationsSixoStatus(env).catch(()=>null),backupSummary(env).catch(()=>null)
 ]);
 const configured=env.YAPE_CHECKOUT_ENABLED==='true'&&env.YAPE_AUTO_ENABLED!=='false'&&typeof env.YAPE_WEBHOOK_SECRET==='string'&&env.YAPE_WEBHOOK_SECRET.length>=32;
 const balanceKnown=provider.ok&&Number.isSafeInteger(provider.saldoCent)&&Number.isSafeInteger(provider.reserveCent)&&provider.reserveCent>=0;
 const checks={
  macro_offline:configured?(!hb||!Number.isSafeInteger(hb.received)||hb.received>now+MIN||now-hb.received>=3*MIN):false,
  yape_disabled:!configured,
  supplier_unavailable:!provider.ok,
  supplier_low:balanceKnown?provider.saldoCent<=provider.reserveCent+2000:null,
  supplier_plan:provider.ok?!(provider.planActive&&provider.dispatchConfigured):null,
  delivery_issue:dispatch?dispatch.n>0:null,
  sixo_unavailable:sixo?(!sixo.ok||!sixo.permission):null,
  backup_stale:backup?backup.state==='bad':null,
  sync_error:Number.isSafeInteger(result?.errors)?result.errors>0:null
 };
 // Slow checks share the existing authenticated scheduler and never make purchases.
 const slow=['sixo_unavailable','sixo_pass','backup_stale','security_locks','supplier_price_rise'];
 const stateRows=(await db.prepare("SELECT kind,last_checked FROM operations_alert_state WHERE kind IN ('sixo_unavailable','sixo_pass','backup_stale','security_locks','supplier_price_rise')").all()).results;
 const due=kind=>now-(stateRows.find(x=>x.kind===kind)?.last_checked||0)>=10*MIN;
 if(due('sixo_unavailable')||due('sixo_pass')){
  const s=await operationsSixoStatus(env);
  if(s.configured){checks.sixo_unavailable=!s.ok||!s.permission;if(s.ok&&s.permission)checks.sixo_pass=!s.passReady;}
 }
 if(due('backup_stale')&&env.BACKUPS){const b=await backupSummary(env);checks.backup_stale=b.state==='bad'||b.state==='unknown';}
 if(due('security_locks')&&names.has('yape_security_lock')){
  const locks=await db.prepare("SELECT COUNT(*) AS n FROM (SELECT 1 FROM yape_security_lock WHERE blocked_until>? LIMIT 3)").bind(now).first();checks.security_locks=locks.n>=3;
 }
 // Independent price baseline; a genuine increase generates one event per changed snapshot.
 if(due('supplier_price_rise')&&env.CIRU_API_KEY){
  try{
   const products=await evoProviderLimits(env,true);
   await db.prepare("CREATE TABLE IF NOT EXISTS operations_price_baseline (id TEXT PRIMARY KEY,cents INTEGER NOT NULL,previous INTEGER,changed INTEGER NOT NULL)").run();
   const previous=(await db.prepare("SELECT id,cents FROM operations_price_baseline").all()).results,known=new Map(previous.map(x=>[x.id,x.cents]));
   const updates=[];let increase=false;
   for(const p of products.values()){const old=known.get(p.id);if(old===p.precioCent)continue;if(old!==undefined&&p.precioCent>old)increase=true;updates.push(db.prepare("INSERT INTO operations_price_baseline(id,cents,previous,changed) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET previous=operations_price_baseline.cents,cents=excluded.cents,changed=excluded.changed WHERE operations_price_baseline.cents<>excluded.cents").bind(p.id,p.precioCent,old??null,now));}
   if(increase)updates.push(db.prepare("INSERT OR IGNORE INTO operations_alert_events(id,kind,occurred) VALUES(?,'supplier_price_rise',?)").bind('critical:supplier_price_rise:'+now,now));
   for(let i=0;i<updates.length;i+=30)await db.batch(updates.slice(i,i+30));
   checks.supplier_price_rise=false;
  }catch(e){console.error('Price baseline unavailable',e?.name);checks.supplier_price_rise=false;}
 }
 // Expensive external checks run at most every five minutes, separately from payment processing.
 const last=await db.prepare("SELECT last_checked FROM operations_alert_state WHERE kind='extended_probe'").first();
 if(!last||now-last.last_checked>=5*MIN){
  const claimed=await db.prepare("INSERT INTO operations_alert_state(kind,failures,active,changed,last_checked) VALUES('extended_probe',0,0,?,?) ON CONFLICT(kind) DO UPDATE SET last_checked=excluded.last_checked WHERE operations_alert_state.last_checked<=?").bind(now,now,now-5*MIN).run();
  if(claimed.meta.changes===1){
   const [sixo,backup,prices]=await Promise.allSettled([operationsSixoStatus(env),backupSummary(env),monitorDiamondPrices(env,now)]);
   const s=sixo.status==='fulfilled'?sixo.value:null,b=backup.status==='fulfilled'?backup.value:null,p=prices.status==='fulfilled'?prices.value:null;
   checks.sixo_unavailable=s?(!s.ok||!s.permission):true;
   checks.sixo_stock=s?.ok&&s.permission?!s.passReady:null;
   checks.backup_issue=b?b.state!=='good':true;
   checks.diamond_margin=p?p.low:null;
   checks.diamond_cost_up=p?p.increased:null;
  }
 }
 for(const [kind,failed] of Object.entries(checks)){
  if(failed===null)continue;
  // Two failed observations on distinct scheduled runs, then one incident until recovery.
  await db.batch([
   db.prepare("INSERT INTO operations_alert_state(kind,failures,active,changed,last_checked) VALUES(?,?,0,?,?) ON CONFLICT(kind) DO UPDATE SET failures=CASE WHEN ?=0 THEN 0 ELSE MIN(2,operations_alert_state.failures+1) END,last_checked=excluded.last_checked WHERE operations_alert_state.last_checked<=?").bind(kind,failed?1:0,now,now,failed?1:0,now-45000),
   db.prepare("INSERT OR IGNORE INTO operations_alert_events(id,kind,occurred) SELECT 'critical:'||kind||':'||?,kind,? FROM operations_alert_state WHERE kind=? AND failures>=2 AND active=0 AND last_checked=?").bind(now,now,kind,now),
   db.prepare("UPDATE operations_alert_state SET active=CASE WHEN failures>=2 THEN 1 WHEN failures=0 THEN 0 ELSE active END,changed=CASE WHEN (failures>=2 AND active=0) OR (failures=0 AND active=1) THEN ? ELSE changed END WHERE kind=? AND last_checked=?").bind(now,kind,now)
  ]);
 }
 await db.prepare("DELETE FROM operations_alert_events WHERE occurred<?").bind(now-30*86400000).run();
}
