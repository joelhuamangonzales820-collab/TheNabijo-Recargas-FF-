import {ownerSession,operationsSixoStatus,operationsSupplierStatus} from './api/ciru.js';
import {backupSummary} from './respaldos.js';
const headers={'Content-Type':'text/html; charset=utf-8','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'"};
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export async function onRequest({request,env}){
 if(!await ownerSession(request,env))return new Response('Acceso exclusivo del propietario',{status:403,headers});
 if(request.method!=='GET')return new Response('Método no permitido',{status:405,headers});
 if(!env.DB)return new Response('Base de datos no disponible',{status:503,headers});
 const db=env.DB,now=Date.now(),rows=[];
 const add=(title,state,detail)=>rows.push({title,state,detail});
 const safe=async f=>{try{return await f()}catch{return null}};
 const names=await safe(async()=>new Set((await db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all()).results.map(x=>x.name)));
 const has=(...t)=>names&&t.every(x=>names.has(x));
 add('Base de datos',names?'good':'bad',names?'Consulta del esquema correcta.':'No se pudo consultar D1.');
 const checks=[
 ['Pagos duplicados',['yape_orders'],"SELECT COUNT(*) AS n FROM (SELECT payment_id FROM yape_orders WHERE payment_id IS NOT NULL GROUP BY payment_id HAVING COUNT(*)>1)",[],'Un mismo identificador de pago no debe financiar varios pedidos.'],
 ['Pedidos entregados sin pago',['yape_orders'],"SELECT COUNT(*) AS n FROM yape_orders WHERE product_id>0 AND status IN ('paid','delivered') AND payment_id IS NULL",[],'Revisión de pagos registrados.'],
 ['Pedidos pagados sin entrega registrada',['yape_orders','ciru_dispatch'],"SELECT COUNT(*) AS n FROM yape_orders o WHERE o.product_id>0 AND o.status='paid' AND o.payment_id IS NOT NULL AND o.created<? AND NOT EXISTS(SELECT 1 FROM ciru_dispatch d WHERE d.order_id=o.id)",[now-15*60000],'Pedidos de más de 15 minutos desde creación sin registro de envío.'],
 ['Despachos inciertos',['yape_orders','ciru_dispatch'],"SELECT COUNT(*) AS n FROM ciru_dispatch d JOIN yape_orders o ON o.id=d.order_id WHERE o.status='paid' AND (d.state IN ('needs_review','failed','cancelled','sixo_rejected') OR (d.state='sending' AND d.updated<?))",[now-120000],'No deben reenviarse a ciegas.'],
 ['Referencias de envío duplicadas',['ciru_dispatch'],"SELECT COUNT(*) AS n FROM (SELECT reference FROM ciru_dispatch GROUP BY reference HAVING COUNT(*)>1)",[],'Cada referencia debe ser única.'],
 ['Entregas con costo faltante',['yape_orders','order_supplier_costs'],"SELECT COUNT(*) AS n FROM yape_orders o WHERE o.product_id>0 AND o.status='delivered' AND o.payment_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM order_supplier_costs c WHERE c.order_id=o.id)",[],'No se deben estimar como ganancias reales.'],
 ['Importes inválidos',['yape_orders'],"SELECT COUNT(*) AS n FROM yape_orders WHERE typeof(cents)<>'integer' OR cents<=0",[],'Importes deben ser enteros positivos en céntimos.']
 ];
 const results=await Promise.all(checks.map(async ([title,t,sql,args,detail])=>{const x=has(...t)?await safe(()=>{const q=db.prepare(sql);return (args.length?q.bind(...args):q).first()}):null;return [title,x===null?'unknown':x.n>0?'warn':'good',detail+' '+(x===null?'Sin datos verificables.':x.n+' coincidencias.')]}));
 for(const x of results)add(...x);
 const [sixo,ciru,backup,heartbeat,cron]=await Promise.all([safe(()=>operationsSixoStatus(env)),safe(()=>operationsSupplierStatus(env)),safe(()=>backupSummary(env)),has('yape_heartbeat')?safe(()=>db.prepare('SELECT received FROM yape_heartbeat WHERE id=1').first()):null,has('ciru_sync_health')?safe(()=>db.prepare('SELECT finished,errors FROM ciru_sync_health WHERE id=1').first()):null]);
 add('MacroDroid',heartbeat?.received?(now-heartbeat.received<180000?'good':'warn'):'unknown','Señal autenticada reciente; no certifica la llegada de un pago.');
 add('Sincronización independiente',cron?.finished?(now-cron.finished<180000&&!cron.errors?'good':'warn'):'unknown','Última ejecución registrada; no certifica una compra completa.');
 add('Sixolabs',sixo?.ok&&sixo.permission?'good':sixo?'warn':'unknown','Consulta de catálogo y permisos sin crear pedidos.');
 add('CiruStore',ciru?.ok&&ciru.planActive&&ciru.dispatchConfigured?'good':ciru?'warn':'unknown','Consulta de saldo y configuración sin crear pedidos.');
 add('Respaldo D1',backup?.state||'unknown',backup?.reason||'No verificado.');
 const labels={good:'Correcto en esta comprobación',warn:'Revisar',bad:'Crítico',unknown:'Sin verificar'};
 return new Response('<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Auditoría · TheNabijo Admin</title><style>*{box-sizing:border-box}body{margin:0;background:#15110d;color:#fff0c5;font:15px system-ui}main{max-width:900px;margin:auto;padding:18px}h1,h2,a{color:#ffd775}article{padding:15px;border:1px solid #a78443;border-radius:14px;background:#292117;margin:10px 0}article p,p{color:#dfcfa9;line-height:1.5}.good{color:#87e8a5}.warn{color:#ffdb79}.bad{color:#ff929f}.unknown{color:#b8b6ad}a{display:inline-block;margin:8px}</style><main><a href="/admin">← ADMIN · RANGO SUPREMO</a><h1>Auditoría integral</h1><p>Consulta de solo lectura · '+esc(new Date(now).toLocaleString('es-PE',{timeZone:'America/Lima'}))+' · Hora Perú.</p>'+rows.map(x=>'<article><h2>'+esc(x.title)+'</h2><strong class="'+x.state+'">'+labels[x.state]+'</strong><p>'+esc(x.detail)+'</p></article>').join('')+'<p>No se hicieron pagos, envíos, pruebas de ataque ni restauraciones en producción. Los resultados no certifican seguridad absoluta.</p><a href="/operaciones">Centro de operaciones</a><a href="/seguridad">Seguridad</a><a href="/respaldos">Respaldos</a><a href="https://github.com/joelhuamangonzales820-collab/TheNabijo-Recargas-FF-/actions/workflows/deploy-pages.yml">Pruebas automatizadas</a></main></html>',{headers});
}
