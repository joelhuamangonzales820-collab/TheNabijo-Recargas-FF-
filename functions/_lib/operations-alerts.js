import {operationsSixoStatus,operationsSupplierStatus,monitorDiamondPrices} from '../api/ciru.js';
import {backupSummary} from '../respaldos.js';
import {operationsHexzStatus} from './hexz-diamonds.js';
import {pendingPaidFilter,paymentTimeSQL} from './order-monitor.js';
const MIN=60000;
export const criticalLabels={macro_offline:'MacroDroid sin señal reciente',yape_disabled:'Verificación automática de Yape deshabilitada',supplier_unavailable:'CiruStore no responde',supplier_low:'Saldo de CiruStore bajo o insuficiente',supplier_plan:'Plan o despacho de CiruStore no disponible',delivery_issue:'Pedidos pagados requieren atención',sync_error:'Error en la sincronización de entregas',sync_offline:'Sincronizador independiente sin ejecución reciente',sixo_unavailable:'Sixolabs sin respuesta o permiso de pedidos',sixo_stock:'Pase Booyah no disponible en Sixolabs',backup_issue:'Respaldo D1 vencido o no verificado',diamond_margin:'Margen insuficiente en diamantes',diamond_cost_up:'Aumento de costo de diamantes detectado',security_locks:'Tres o más cuentas con bloqueo de seguridad activo',delivery_overdue:'Pedido pagado sin entrega durante más de 5 minutos',backup_unconfigured:'Almacenamiento privado de respaldos no vinculado',hexz_unavailable:'HEXZ sin respuesta de catálogo o saldo',hexz_price_limit:'HEXZ: aumento superior a USD 3 en diamantes'};
export async function collectCriticalAlerts(env,result){
 const db=env.DB,now=Date.now();
 await db.batch([
  db.prepare("CREATE TABLE IF NOT EXISTS operations_alert_state (kind TEXT PRIMARY KEY,failures INTEGER NOT NULL DEFAULT 0,active INTEGER NOT NULL DEFAULT 0,changed INTEGER NOT NULL,last_checked INTEGER NOT NULL)"),
  db.prepare("CREATE TABLE IF NOT EXISTS operations_alert_events (id TEXT PRIMARY KEY,kind TEXT NOT NULL,occurred INTEGER NOT NULL)"),
  db.prepare("CREATE INDEX IF NOT EXISTS operations_alert_events_date ON operations_alert_events(occurred)")
 ]);
 const names=new Set((await db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all()).results.map(x=>x.name));
 const read=async(table,sql)=>names.has(table)?await db.prepare(sql).first():null;
 const pendingFilter=pendingPaidFilter(names),{joins,paidAt}=paymentTimeSQL(names);
 const [hb,dispatch,provider]=await Promise.all([
  read('yape_heartbeat','SELECT received FROM yape_heartbeat WHERE id=1'),
  names.has('yape_orders')?read('ciru_dispatch',"SELECT COUNT(*) AS n FROM ciru_dispatch d JOIN yape_orders o ON o.id=d.order_id WHERE "+pendingFilter+" AND (d.state IN ('needs_review','failed','cancelled','sixo_rejected') OR d.remote_state IN ('fallido','cancelado'))"):null,
  operationsSupplierStatus(env)
 ]);
 const cron=await read('ciru_sync_health','SELECT finished FROM ciru_sync_health WHERE id=1');
 const configured=env.YAPE_CHECKOUT_ENABLED==='true'&&env.YAPE_AUTO_ENABLED!=='false'&&typeof env.YAPE_WEBHOOK_SECRET==='string'&&env.YAPE_WEBHOOK_SECRET.length>=32;
 const balanceKnown=provider.ok&&Number.isSafeInteger(provider.saldoCent)&&Number.isSafeInteger(provider.reserveCent)&&provider.reserveCent>=0;
 const checks={
  macro_offline:configured?(!hb||!Number.isSafeInteger(hb.received)||hb.received>now+MIN||now-hb.received>=3*MIN):false,
  yape_disabled:!configured,
  supplier_unavailable:!provider.ok,
  supplier_low:balanceKnown?provider.saldoCent<=provider.reserveCent+2000:null,
  supplier_plan:provider.ok?!(provider.planActive&&provider.dispatchConfigured):null,
  delivery_issue:dispatch?dispatch.n>0:null,
  sync_error:Number.isSafeInteger(result?.errors)?result.errors>0:null,
  // A running cron has not yet recorded its current completion; tolerate a brief gap.
  sync_offline:typeof env.CIRU_SYNC_SECRET!=='string'||env.CIRU_SYNC_SECRET.length<32||(!cron?.finished||now-cron.finished>3*MIN),
  delivery_overdue:names.has('yape_orders')?!!(await db.prepare("SELECT 1 AS n FROM yape_orders o"+joins+" WHERE "+pendingFilter+" AND "+paidAt+"<=? LIMIT 1").bind(now-5*MIN).first()):null
 };
 // Expensive external checks run at most every five minutes, separately from payment processing.
 const last=await db.prepare("SELECT last_checked FROM operations_alert_state WHERE kind='extended_probe'").first();
 if(!last||now-last.last_checked>=5*MIN){
  const claimed=await db.prepare("INSERT INTO operations_alert_state(kind,failures,active,changed,last_checked) VALUES('extended_probe',0,0,?,?) ON CONFLICT(kind) DO UPDATE SET last_checked=excluded.last_checked WHERE operations_alert_state.last_checked<=?").bind(now,now,now-5*MIN).run();
  if(claimed.meta.changes===1){
   const [sixo,backup,prices,hexz]=await Promise.allSettled([operationsSixoStatus(env),backupSummary(env),monitorDiamondPrices(env,now),operationsHexzStatus(env)]);
   const s=sixo.status==='fulfilled'?sixo.value:null,b=backup.status==='fulfilled'?backup.value:null,p=prices.status==='fulfilled'?prices.value:null;
   checks.sixo_unavailable=s?.configured?(!s.ok||!s.permission):s===null?true:null;
   checks.sixo_stock=s?.ok&&s.permission?!s.passReady:null;
   checks.backup_unconfigured=!env.BACKUPS;
   checks.backup_issue=env.BACKUPS?(b?b.state!=='good':true):null;
   if(names.has('yape_security_lock')){const locks=await db.prepare("SELECT COUNT(*) AS n FROM (SELECT 1 FROM yape_security_lock WHERE blocked_until>? LIMIT 3)").bind(now).first();checks.security_locks=locks.n>=3;}
   checks.diamond_margin=p?p.low:null;
   checks.diamond_cost_up=p?p.increased:null;
   const h=hexz.status==='fulfilled'?hexz.value:null;
   checks.hexz_unavailable=h?.configured?!h.ok:h===null?true:null;
   checks.hexz_price_limit=h?.ok?h.packages.some(x=>x.priceExceeded):null;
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
