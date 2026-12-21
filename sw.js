/* TheNabijo Store: no CacheStorage, no cached account or payment data. */
self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  // All APIs, account pages, third-party traffic and writes bypass this worker.
  if (request.method !== 'GET' || request.mode !== 'navigate' ||
      url.origin !== self.location.origin || url.pathname !== '/' || url.search) return;
  event.respondWith(fetch(request).catch(() => new Response(
    '<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sin conexión · TheNabijo Store</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#071225;color:#fff;font:16px system-ui;text-align:center}main{max-width:340px;padding:24px}a{display:inline-block;padding:13px 24px;border-radius:12px;background:#ffd044;color:#071225;font-weight:bold;text-decoration:none}h1{color:#ffd044}</style><main><h1>TheNabijo Store</h1><h2>Sin conexión a internet</h2><p>Conéctate para consultar tu saldo, comprar y seguir tus pedidos. No se procesan pagos sin conexión.</p><a href="/">Volver a intentar</a></main></html>',
    {status:503,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}}
  )));
});

self.addEventListener('push',event=>{
 let j={};try{j=event.data?.json()||{}}catch{}
 const critical={macro_offline:'MacroDroid sin señal reciente',yape_disabled:'Verificación automática de Yape deshabilitada',supplier_unavailable:'CiruStore no responde',supplier_low:'Saldo de CiruStore bajo o insuficiente',supplier_plan:'Plan o despacho de CiruStore no disponible',delivery_issue:'Pedidos pagados requieren atención',sync_error:'Error en la sincronización de entregas',sync_offline:'Sincronizador independiente sin ejecución reciente',sixo_unavailable:'Sixolabs sin respuesta o permiso de pedidos',sixo_stock:'Pase Booyah no disponible en Sixolabs',backup_issue:'Respaldo D1 vencido o no verificado',diamond_margin:'Margen insuficiente en diamantes',diamond_cost_up:'Aumento de costo de diamantes detectado',security_locks:'Tres o más cuentas con bloqueo de seguridad activo',delivery_overdue:'Pedido pagado sin entrega durante más de 5 minutos',backup_unconfigured:'Almacenamiento privado de respaldos no vinculado',hexz_unavailable:'HEXZ sin respuesta de catálogo o saldo',hexz_price_limit:'HEXZ: aumento superior a USD 3 en diamantes'};
 const kinds={...critical,customer:'Nuevo cliente registrado',purchase:'Nueva compra confirmada',fraud:'Alerta de posible fraude',test:'¡Notificaciones activadas! Esta es una prueba.'};
 event.waitUntil((async()=>{
  await self.registration.showNotification('TheNabijo Store',{body:kinds[j.kind]||'Nuevo aviso administrativo',icon:'/assets/pwa-icon-192.jpg',tag:typeof j.tag==='string'?j.tag.slice(0,80):'tn-admin',data:{url:Object.hasOwn(critical,j.kind)?'/operaciones':'/'},renotify:j.kind==='test',vibrate:[150,80,150]});
  if(j.kind==='test'&&typeof j.testId==='string')try{await fetch('/api/auth/push',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'receipt',testId:j.testId})})}catch{}
 })());
});
self.addEventListener('notificationclick',event=>{
 event.notification.close();event.waitUntil((async()=>{const url=new URL(event.notification.data?.url==='/operaciones'?'/operaciones':'/',self.location.origin).href;const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});for(const w of windows)if(w.url===url){await w.focus();return}await self.clients.openWindow(url)})());
});

self.addEventListener('message',event=>{if(event.data?.type==='TN_PUSH_VERSION')event.ports[0]?.postMessage({version:4})});
