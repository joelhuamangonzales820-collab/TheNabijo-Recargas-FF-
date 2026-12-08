import {ownerSession} from './api/ciru.js';
const headers={'Cache-Control':'private, no-store, max-age=0','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow','Referrer-Policy':'no-referrer','Content-Type':'text/html; charset=utf-8'};
const root='https://github.com/joelhuamangonzales820-collab/TheNabijo-Recargas-FF-';
const esc=v=>String(v??'—').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function backupState(marker,now){
 if(!marker||![1,2].includes(marker.version)||marker.localRestore!==true||!Number.isSafeInteger(marker.verifiedAt)||marker.verifiedAt<=0||marker.verifiedAt>now+60000||typeof marker.key!=='string'||!/^d1\/[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{6}Z-[0-9]+\.sql\.gpg$/.test(marker.key))return 'unknown';
 if(marker.version===2&&(!Number.isSafeInteger(marker.encryptedBytes)||marker.encryptedBytes<1||!/^[a-f0-9]{64}$/.test(marker.sha256||'')))return 'unknown';
 const age=now-marker.verifiedAt;return age>48*3600000?'bad':age>30*3600000?'warn':'good';
}
export async function backupSummary(env){
 let marker=null,state='unknown',reason='Vinculación privada BACKUPS pendiente o no configurada.';
 if(env.BACKUPS){try{
  const obj=await env.BACKUPS.get('status/latest.json');
  if(obj&&obj.size<=4096){marker=JSON.parse(await obj.text());state=backupState(marker,Date.now());
   const file=state!=='unknown'?await env.BACKUPS.head(marker.key):null;
   if(state!=='unknown'&&(!file||!Number.isSafeInteger(file.size)||file.size<=0||(marker.version===2&&file.size!==marker.encryptedBytes))){state='bad';reason='El archivo del último respaldo falta, está vacío o su tamaño no coincide.'}
   else reason=state==='unknown'?'Registro de verificación inválido.':'Última copia y ensayo local registrados; el tamaño del objeto se comprueba si hay metadatos. No acredita restauración en D1 de producción.';
  }else reason='Todavía no hay un registro de copia verificada.';
 }catch{state='unknown';marker=null;reason='No se pudo consultar el almacenamiento privado.'}}
 return {marker,state,reason};
}
export async function onRequest({request,env}){
 if(!await ownerSession(request,env))return new Response('Acceso exclusivo del propietario',{status:403,headers});
 if(request.method!=='GET')return new Response('Método no permitido',{status:405,headers:{...headers,Allow:'GET'}});
 const {marker,state,reason}=await backupSummary(env);
 const labels={good:'Copia reciente verificada',warn:'Copia retrasada',bad:'Copia vencida o no disponible',unknown:'Sin verificar'};
 const nonce=crypto.randomUUID(),when=backupState(marker,Date.now())!=='unknown'?new Date(marker.verifiedAt).toLocaleString('es-PE',{timeZone:'America/Lima'}):'Sin registro';
 const html='<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Respaldos · TheNabijo Admin</title><style>*{box-sizing:border-box}body{margin:0;background:radial-gradient(ellipse at top,#302414,#100e09 70%);color:#fff4cf;font:15px system-ui;min-height:100vh}main{max-width:850px;margin:auto;padding:24px 16px 50px}header,.status{display:flex;align-items:center;gap:12px;flex-wrap:wrap}header a{margin-left:auto}h1,h2,b,a{color:#ffd775}section{background:linear-gradient(145deg,#2a2114,#100e09);border:1px solid #bd9748;border-radius:18px;padding:20px;margin:15px 0}p,li{line-height:1.6;color:#ddd0b4}a{font-weight:700}a:focus-visible{outline:2px solid #fff}.emblem{display:grid;place-items:center;width:58px;height:58px;font-size:32px;color:#ffd775}.emblem .vip-insignia{width:58px;height:58px;display:block}.emblem svg{width:100%;height:100%}.status{font-weight:800;color:var(--status)}.status i{width:12px;height:12px;border-radius:50%;background:var(--status);box-shadow:0 0 9px var(--status)}.good{--status:#22c55e}.warn{--status:#facc15}.bad{--status:#f87171}.unknown{--status:#9ca3af}.links{display:flex;flex-wrap:wrap;gap:12px}.links a{padding:10px 13px;border:1px solid #bd9748;border-radius:12px;text-decoration:none}</style></head><body><main><header><span class="emblem" id="emblem" aria-hidden="true">♛</span><div><b>TheNabijo Admin</b><br><small>RANGO SUPREMO</small></div><a href="/admin">Volver al panel</a></header><h1>Respaldos y recuperación</h1><section><h2>Estado del respaldo diario</h2><div class="status '+state+'"><i aria-hidden="true"></i>'+labels[state]+'</div><p>Última verificación: '+esc(when)+' · Hora de Perú</p><p>'+esc(reason)+'</p><p>Programación: 03:17 a. m. · Copia D1 cifrada AES-256 · Aviso a las 30 horas; crítico a las 48 horas.</p><div class="links"><a href="'+root+'/actions/workflows/backup-d1.yml">Ejecutar o consultar respaldo</a><a href="'+root+'/actions/workflows/verify-backup-d1.yml">Ensayo de recuperación</a></div></section><section><h2>Protección y recuperación</h2><ol><li>Descargar una copia cifrada autorizada.</li><li>Descifrar y probar en SQLite local aislado; no modificar producción.</li><li>Verificar en una D1 de prueba separada antes de una recuperación real.</li><li>Antes de restaurar producción: mantenimiento, copia previa, detener automatizaciones y conciliar pagos y entregas con Yape, Sixolabs y CiruStore para impedir duplicidades.</li></ol><p>Time Travel de Cloudflare es una protección adicional; la recuperación de producción requiere intervención explícita. No se restauran saldos ni pedidos desde este panel.</p><a href="'+root+'/blob/main/docs/respaldo-d1.md">Guía privada de configuración (sin claves)</a></section></main><script nonce="'+nonce+'" src="/assets/vip-emblems.js?v=20261203-pioneer"></script><script nonce="'+nonce+'">if(window.TNVipEmblem)document.getElementById("emblem").replaceChildren(window.TNVipEmblem.create("admin","dashboard"));</script></body></html>';
 return new Response(html,{headers:{...headers,'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-"+nonce+"'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"}});
}
