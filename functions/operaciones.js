import {ownerSession,operationsSupplierStatus} from './api/ciru.js';
const headers={'Cache-Control':'private, no-store, max-age=0','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow','Referrer-Policy':'no-referrer','Content-Type':'text/html; charset=utf-8'};
const esc=v=>String(v??'—').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const date=v=>Number.isFinite(v)&&v>0?new Date(v).toLocaleString('es-PE',{timeZone:'America/Lima'}):'Sin registro';
const money=v=>Number.isSafeInteger(v)?'S/ '+(v/100).toFixed(2):'No disponible';
const MIN=60000;
export function signalState(value,now,warning,critical){
 if(!Number.isSafeInteger(value)||value<=0||value>now+MIN)return 'unknown';
 const age=now-value;return age>=critical?'bad':age>=warning?'warn':'good';
}
export async function onRequest({request,env}){
 if(!await ownerSession(request,env))return new Response('Acceso exclusivo del propietario',{status:403,headers});
 if(request.method!=='GET')return new Response('Método no permitido',{status:405,headers:{...headers,Allow:'GET'}});
 if(!env.DB)return new Response('Base de datos no disponible',{status:503,headers});
 const db=env.DB,now=Date.now(),cards=[];
 const card=(name,state,value,detail,link='',label='Consultar')=>cards.push({name,state,value,detail,link,label});
 const safe=async f=>{try{return await f()}catch{return null}};
 const supplierPromise=safe(()=>operationsSupplierStatus(env));
 const schema=await safe(async()=>new Set((await db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all()).results.map(x=>x.name)));
 const has=(...tables)=>schema&&tables.every(t=>schema.has(t));
 const read=(tables,sql,...args)=>has(...tables)?safe(()=>{let p=db.prepare(sql);return (args.length?p.bind(...args):p).first()}):null;
 const list=(tables,sql,...args)=>has(...tables)?safe(async()=>{let p=db.prepare(sql);return (await (args.length?p.bind(...args):p).all()).results}):null;
 const [hb,pay,audit,sync,orders,dispatch,recovery,maint,manual,emergency,stock,supplier]=await Promise.all([
  read(['yape_heartbeat'],'SELECT received FROM yape_heartbeat WHERE id=1'),
  read(['yape_inbox'],"SELECT MAX(received) AS latest,COUNT(CASE WHEN status='review' AND received<? AND received>=? THEN 1 END) AS unmatched FROM yape_inbox",now-15*MIN,now-1440*MIN),
  read(['yape_auto_audit'],'SELECT MAX(approved_at) AS latest FROM yape_auto_audit'),
  read(['ciru_sync_health'],'SELECT started,finished,checked,delivered,errors FROM ciru_sync_health WHERE id=1'),
  read(['yape_orders'],"SELECT COUNT(CASE WHEN status='paid' AND product_id>0 AND payment_id IS NOT NULL THEN 1 END) AS pending,COUNT(CASE WHEN status='paid' AND product_id>0 AND payment_id IS NOT NULL AND created<? THEN 1 END) AS older,COUNT(CASE WHEN status='review' THEN 1 END) AS review FROM yape_orders",now-15*MIN),
  read(['ciru_dispatch','yape_orders'],"SELECT COUNT(CASE WHEN d.state IN ('needs_review','failed','cancelled') OR d.remote_state IN ('fallido','cancelado') THEN 1 END) AS attention,COUNT(CASE WHEN d.state='submitted' THEN 1 END) AS submitted,COUNT(CASE WHEN d.state='sending' THEN 1 END) AS sending FROM ciru_dispatch d JOIN yape_orders o ON o.id=d.order_id WHERE o.status='paid' AND o.product_id>0 AND o.payment_id IS NOT NULL"),
  read(['ciru_recovery','yape_orders','ciru_dispatch'],"SELECT COUNT(*) AS total FROM ciru_recovery r JOIN yape_orders o ON o.id=r.order_id WHERE o.status='paid' AND o.product_id>0 AND o.payment_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM ciru_dispatch d WHERE d.order_id=o.id)"),
  read(['store_maintenance'],'SELECT enabled FROM store_maintenance WHERE id=1'),
  read(['store_sales_pause'],'SELECT paused FROM store_sales_pause WHERE id=1'),
  read(['ciru_emergency_pause'],'SELECT paused FROM ciru_emergency_pause WHERE id=1'),
  list(['store_stock'],'SELECT stock_group FROM store_stock WHERE paused=1 ORDER BY stock_group'),
  supplierPromise
 ]);
 card('Base de datos',schema?'good':'bad',schema?'Consulta correcta':'No disponible','Verifica que la base de datos responde; no certifica la integridad de todos sus registros.');
 const configured=env.YAPE_CHECKOUT_ENABLED==='true'&&env.YAPE_AUTO_ENABLED!=='false'&&typeof env.YAPE_WEBHOOK_SECRET==='string'&&env.YAPE_WEBHOOK_SECRET.length>=32;
 const macro=signalState(hb?.received,now,3*MIN,10*MIN);
 card('MacroDroid',macro,macro==='good'?'Señal reciente':macro==='warn'?'Señal retrasada':macro==='bad'?'Sin señal reciente':'Sin señal registrada','Última señal autenticada: '+date(hb?.received)+'. Umbrales: 3 y 10 minutos. La señal no garantiza la recepción de cada pago.');
 card('Yape automático',!configured?'bad':macro==='bad'?'bad':macro==='good'?'good':'warn',!configured?'Deshabilitado o sin configurar':macro==='good'?'Configurado · señal reciente':'Configurado · verificar conexión','Última notificación de pago: '+date(pay?.latest)+'. Última aprobación automática: '+date(audit?.latest)+'. No se realiza un pago de prueba.','/yape-review.html?pending=1','Ver pagos');
 card('Pagos en revisión',orders&&pay?(pay.unmatched>0?'warn':orders.review>0?'warn':'good'):'unknown',orders?orders.review+' pedidos en revisión':'Sin datos','Notificaciones no conciliadas de entre 15 minutos y 24 horas: '+(pay?.unmatched??'sin datos')+'. Pueden corresponder a pagos externos.','/yape-review.html?pending=1','Revisar pagos');
 const supplierOk=supplier?.ok===true;
 card('API de CiruStore',supplierOk?'good':'bad',supplierOk?'Respuesta válida':supplier?.configured===false?'Sin configurar':'No se pudo comprobar','Consulta de saldo autenticada y de solo lectura; no crea pedidos.','/cirustore','Abrir CiruStore');
 const reserve=supplier?.reserveCent;
 const balanceValid=supplierOk&&Number.isSafeInteger(supplier.saldoCent)&&supplier.saldoCent>=0&&Number.isSafeInteger(reserve)&&reserve>=0;
 card('Saldo de CiruStore',!balanceValid?'unknown':supplier.saldoCent<=reserve?'bad':supplier.saldoCent-reserve<=2000?'warn':'good',money(supplier?.saldoCent),'Reserva de seguridad configurada: '+money(reserve)+'. Aviso preventivo al quedar S/ 20 o menos por encima de la reserva. No verifica el costo de cada producto.','/admin','Gestionar saldo');
 card('Plan y despacho',!supplierOk?'unknown':supplier.planActive&&supplier.dispatchConfigured?'good':'bad',supplierOk?(supplier.planActive?'Plan activo':'Plan inactivo o no confirmado'):'Sin datos','Envío automático: '+(supplier?.dispatchConfigured===true?'habilitado':'deshabilitado o no confirmado')+'. La disponibilidad depende también de stock, saldo y margen.');
 const cronConfigured=typeof env.CIRU_SYNC_SECRET==='string'&&env.CIRU_SYNC_SECRET.length>=32;
 const cron=signalState(sync?.finished,now,3*MIN,10*MIN);
 const syncState=!cronConfigured?'bad':cron==='bad'?'bad':sync?.errors>0?'bad':cron==='good'?'good':cron;
 card('Sincronizador 24/7',syncState,!cronConfigured?'Sin configurar':syncState==='good'?'Ejecución reciente':syncState==='bad'?'Sin señal reciente o con errores':syncState==='warn'?'Ejecución retrasada':'Sin ejecución registrada','Último inicio: '+date(sync?.started)+'. Último fin: '+date(sync?.finished)+'. Revisados: '+(sync?.checked??'—')+' · Entregados: '+(sync?.delivered??'—')+' · Errores: '+(sync?.errors??'—')+'.');
 const deliveryState=dispatch&&orders&&recovery?(dispatch.attention>0?'bad':orders.older>0||recovery.total>0?'warn':'good'):'unknown';
 card('Entregas automáticas',deliveryState,orders?orders.pending+' pedidos pagados sin entregar':'Sin datos','Pedidos de más de 15 min desde creación: '+(orders?.older??'—')+' · En recuperación: '+(recovery?.total??'—')+' · Envíos registrados en curso: '+(dispatch?dispatch.submitted+dispatch.sending:'—')+' · Requieren atención: '+(dispatch?.attention??'—')+'.','/yape-review.html','Consultar pedidos');
 const paused=maint?.enabled===1||manual?.paused===1||emergency?.paused===1;
 const gatesKnown=schema&&(!has('store_maintenance')||maint!==null)&&(!has('store_sales_pause')||manual!==null)&&(!has('ciru_emergency_pause')||emergency!==null);
 // Missing rows are deliberately not reported as proof of availability.
 card('Estado comercial',paused?'bad':gatesKnown&&stock?(stock.length?'warn':'good'):'unknown',paused?'Ventas pausadas':gatesKnown&&stock?(stock.length?'Categorías pausadas':'Sin pausas detectadas'):'Estado incompleto','Mantenimiento: '+(maint?.enabled===1?'activo':maint?.enabled===0?'inactivo':'sin registro')+' · Pausa manual: '+(manual?.paused===1?'activa':manual?.paused===0?'inactiva':'sin registro')+' · Pausa de emergencia: '+(emergency?.paused===1?'activa':emergency?.paused===0?'inactiva':'sin registro')+' · Categorías: '+(stock?stock.map(x=>({diamonds:'Diamantes',fragments:'Fragmentos',crates:'Cajas',maxeo:'Maxeos',passes:'Pases'})[x.stock_group]||x.stock_group).join(', ')||'ninguna pausada':'sin datos')+'.','/admin','Gestionar tienda');
 const labels={good:'Operativo',warn:'Atención',bad:'Crítico',unknown:'Sin verificar'};
 const counts=Object.fromEntries(Object.keys(labels).map(k=>[k,cards.filter(c=>c.state===k).length]));
 const total=counts.bad?'Requiere atención inmediata':counts.warn||counts.unknown?'Hay servicios por revisar':'Sin alertas en las comprobaciones';
 const items=cards.map(c=>'<article class="'+c.state+'"><div class="top"><h2>'+esc(c.name)+'</h2><span class="tag"><i></i>'+labels[c.state]+'</span></div><strong>'+esc(c.value)+'</strong><p>'+esc(c.detail)+'</p>'+(c.link?'<a href="'+esc(c.link)+'">'+esc(c.label)+' →</a>':'')+'</article>').join('');
 const nonce=crypto.randomUUID();
 const html='<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Centro de operaciones · TheNabijo Store</title><style>*{box-sizing:border-box}body{margin:0;background:radial-gradient(ellipse at top,#292319,#0b101a 65%);color:#eaf1fc;font:15px system-ui;min-height:100vh}main{max-width:1100px;margin:auto;padding:24px 16px 60px}header,.top,.actions{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}header b,h1{color:#ffda83}h1{font-size:clamp(25px,5vw,38px);margin:10px 0}.hero,article{border:1px solid #6f5b38;border-radius:18px;background:linear-gradient(145deg,#252a34,#131d2c);padding:18px}.hero{margin:20px 0;background:linear-gradient(135deg,#302719,#172334)}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr));gap:12px}.counts{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;margin:18px 0}.counts div{background:#0f1929;border:1px solid #38475d;padding:10px;border-radius:12px;text-align:center}.counts strong{display:block;font-size:24px}.counts small{font-size:11px}.good{--status:#6ee7a6}.warn{--status:#ffd068}.bad{--status:#ff8d9c}.unknown{--status:#b5c5db}.counts strong,.tag{color:var(--status)}article{border-left:4px solid var(--status)}h2{font-size:16px;margin:0;color:#eef3fc}.tag{display:flex;align-items:center;gap:6px;font-size:11px;font-weight:800}.tag i{width:8px;height:8px;background:var(--status);border-radius:50%}article>strong{display:block;font-size:20px;margin:12px 0;color:var(--status);overflow-wrap:anywhere}p{color:#c4d0e2;line-height:1.55}a{color:#ffda83;font-weight:700}button,header a{border:1px solid #967745;border-radius:12px;background:#302719;color:#ffda83;padding:11px 14px;text-decoration:none;font:700 14px system-ui;cursor:pointer}.muted{font-size:12px;color:#a8b7cb}a:focus-visible,button:focus-visible{outline:2px solid white;outline-offset:3px}</style></head><body><main><header><b>TheNabijo Store · ADMIN</b><a href="/admin">Volver al panel</a></header><section class="hero"><span class="muted">MONITOREO OPERATIVO · SOLO PROPIETARIO</span><h1>Centro de operaciones 24/7</h1><strong>'+esc(total)+'</strong><div class="counts">'+Object.keys(labels).map(k=>'<div class="'+k+'"><strong>'+counts[k]+'</strong><small>'+labels[k]+'</small></div>').join('')+'</div><p>Consulta real de registros y saldo. No ejecuta compras, no altera saldos y no cambia el estado de pedidos. Los servicios independientes siguen funcionando con el panel cerrado.</p><div class="actions"><span class="muted">Consultado: '+esc(date(Date.now()))+' · Hora de Perú<br>Actualización cada 60 segundos con esta página visible.</span><button id="refresh" type="button">Actualizar ahora</button></div></section><div class="grid">'+items+'</div><p class="muted">Verde significa que la comprobación específica fue satisfactoria, no que se haya probado una compra de principio a fin. No se envían alertas push nuevas desde este monitor.</p></main><script nonce="'+nonce+'">document.getElementById("refresh").onclick=()=>location.reload();setInterval(()=>{if(!document.hidden)location.reload()},60000);</script></body></html>';
 return new Response(html,{headers:{...headers,'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-"+nonce+"'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"}});
}
