import {externalSummary} from './external-sales.js';
// Owner dashboard. Read-only summaries; unavailable sources never appear as zero.
const esc=v=>String(v??'—').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=v=>Number.isSafeInteger(v)?'S/ '+(v/100).toFixed(2):'Sin verificar';
const count=v=>Number.isSafeInteger(v)?String(v):'Sin verificar';
export async function executiveDashboard(db,maintenance,salesPaused){
 const now=Date.now(),day=86400000,start=Math.floor((now-18000000)/day)*day+18000000;
 const safe=async f=>{try{return await f()}catch{return null}};
 const names=await safe(async()=>new Set((await db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all()).results.map(x=>x.name)));
 const has=(...t)=>names&&t.every(x=>names.has(x));
 const join=(has('yape_auto_audit')?' LEFT JOIN yape_auto_audit aa ON aa.order_id=o.id':'')+(has('yape_approval_audit')?' LEFT JOIN yape_approval_audit ma ON ma.order_id=o.id':'')+(has('order_supplier_costs','ciru_dispatch')?' LEFT JOIN order_supplier_costs sc ON sc.order_id=o.id LEFT JOIN ciru_dispatch d ON d.order_id=o.id':'');
 const paid='COALESCE('+(has('yape_auto_audit')?'aa.approved_at,':'')+(has('yape_approval_audit')?'ma.approved_at,':'')+'o.submitted,o.created)';
 const cost=has('order_supplier_costs','ciru_dispatch')?"CASE WHEN d.state='delivered' THEN sc.cost_cent END":"NULL";
 const cb=has('wallet_adjustments')?"COALESCE((SELECT SUM(w.delta_cent) FROM wallet_adjustments w WHERE w.id='cashback:'||o.id AND w.delta_cent>0),0)":"0";
 const rf=has('referral_awards')?"COALESCE((SELECT SUM(amount_cent) FROM referral_awards WHERE order_id=o.id),0)":"0";
 const test=has('royal_test_orders')?" AND NOT EXISTS(SELECT 1 FROM royal_test_orders t WHERE t.order_id=o.id)":"";
 const [webSales,pending,clients,alerts,cron,fallback,external]=await Promise.all([
 has('yape_orders')?safe(()=>db.prepare("WITH sales AS (SELECT o.cents,"+cost+" AS cost,"+cb+" AS cashback,"+rf+" AS referral FROM yape_orders o"+join+" WHERE o.status='delivered' AND o.product_id>0 AND o.payment_id IS NOT NULL AND o.cents>0 AND "+paid+">=? AND "+paid+"<=?"+test+") SELECT COUNT(*) AS n,COALESCE(SUM(cents),0) AS sales,COUNT(cost) AS known,SUM(CASE WHEN cost IS NOT NULL THEN cents-cost-cashback-referral END) AS profit FROM sales").bind(start,now).first()):null,
 has('yape_orders')?safe(()=>db.prepare("SELECT COUNT(*) AS n FROM yape_orders o WHERE o.status='paid' AND o.product_id>0 AND o.payment_id IS NOT NULL"+test).first()):null,
 has('customer_accounts')?safe(()=>db.prepare('SELECT COUNT(*) AS n FROM customer_accounts WHERE registered_at>=? AND registered_at<=?').bind(start,now).first()):null,
 has('operations_alert_state')?safe(()=>db.prepare('SELECT COUNT(*) AS n FROM operations_alert_state WHERE active=1').first()):null,
 has('ciru_sync_health')?safe(()=>db.prepare('SELECT finished,errors FROM ciru_sync_health WHERE id=1').first()):null,
 has('ciru_fallback_health')?safe(()=>db.prepare('SELECT finished,errors FROM ciru_fallback_health WHERE id=1').first()):null,
 safe(()=>externalSummary(db,start,now+1))
 ]);
 const sales=webSales&&external?{n:webSales.n+external.orders,sales:webSales.sales+external.sales,known:webSales.known+external.orders,profit:webSales.profit==null&&!external.orders?null:(webSales.profit??0)+external.profit}:null;
 const recent=x=>x&&Number.isSafeInteger(x.finished)&&x.finished>0&&x.finished<=now&&now-x.finished<180000&&x.errors===0;
 const health=recent(cron)?'Señal reciente':recent(fallback)?'Respaldo MacroDroid activo':'No confirmado';
 const tiles=[['Ventas entregadas hoy',money(sales?.sales),'Pedidos: '+count(sales?.n)+' · Externos: '+count(external?.orders),'/estadisticas'],['Margen documentado hoy',money(sales?.profit),'Costos comprobados: '+count(sales?.known)+' / '+count(sales?.n),'/ganancias.html'],['Pedidos pagados sin entregar',count(pending?.n),'Pendientes de entrega','/yape-review.html?delivery=1'],['Clientes nuevos hoy',count(clients?.n),'Cuentas registradas','/clientes.html'],['Incidencias activas',count(alerts?.n),'Alertas del sincronizador','/operaciones'],['Estado comercial',maintenance?'Mantenimiento':salesPaused?'Compras pausadas':'Sin pausa manual','Sincronizador: '+health,'/operaciones']];
 return '<section class="catalog-admin tn-executive"><div class="tn-exec-heading"><h2>Modo CEO · Resumen ejecutivo</h2><small>'+esc(new Date(now).toLocaleString('es-PE',{timeZone:'America/Lima'}))+' · Perú</small></div><div class="tn-exec-grid">'+tiles.map(([title,value,detail,href])=>'<a class="tn-exec-tile" href="'+href+'"><small>'+esc(title)+'</small><strong>'+esc(value)+'</strong><span>'+esc(detail)+'</span></a>').join('')+'</div><p>Incluye ventas externas registradas y no anuladas. Margen parcial: resta costos registrados y recompensas vinculadas, no todos los gastos. Fecha de pago aproximada si falta auditoría. No representa efectivo disponible.</p><p><a href="/inteligencia" style="display:inline-flex;align-items:center;padding:10px 16px;border:1px solid #f6d17b;border-radius:12px;background:linear-gradient(#ffe6a1,#d7a34b);color:#281b0c;font-weight:850;text-decoration:none">Inteligencia comercial · Abrir centro →</a></p><p><a href="/ventas-externas">Registrar venta externa</a> · <a href="/planificacion">Capital, obligaciones y saldo de proveedores</a> · <a href="/estadisticas">Rentabilidad, clientes y horarios</a> · <a href="/operaciones">Autodiagnóstico operativo</a> · <a href="/admin">Actualizar resumen</a></p></section>';
}
