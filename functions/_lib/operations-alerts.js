import {operationsSixoStatus,operationsSupplierStatus} from '../api/ciru.js';
import {backupSummary} from '../respaldos.js';
const MIN=60000;
export const criticalLabels={macro_offline:'MacroDroid sin señal reciente',yape_disabled:'Verificación automática de Yape deshabilitada',supplier_unavailable:'CiruStore no responde',supplier_low:'Saldo de CiruStore bajo o insuficiente',supplier_plan:'Plan o despacho de CiruStore no disponible',delivery_issue:'Pedidos pagados requieren atención',sync_error:'Error en la sincronización de entregas',sixo_unavailable:'Sixolabs sin conexión o permiso de pedidos',backup_stale:'Respaldo D1 vencido o no verificable'};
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
