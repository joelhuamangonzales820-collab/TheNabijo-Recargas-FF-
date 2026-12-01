export async function onRequestPost({request,env}){
const reply=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
if(request.headers.get('Origin')!==new URL(request.url).origin)return reply({error:'Acceso restringido'},403);
if(!env.CIRU_API_KEY||!env.DB)return reply({error:'Verificador pendiente de configuración'},503);
let stage='solicitud';try{
const {playerId}=await request.json();if(typeof playerId!=='string'||!/^\d{5,20}$/.test(playerId))return reply({error:'ID inválido'},400);
stage='base de datos';const ip=request.headers.get('CF-Connecting-IP')||'unknown',slot=Math.floor(Date.now()/60000);
await env.DB.prepare('CREATE TABLE IF NOT EXISTS verify_limits (ip TEXT, slot INTEGER, hits INTEGER, PRIMARY KEY(ip,slot))').run();
const row=await env.DB.prepare('INSERT INTO verify_limits VALUES(?,?,1) ON CONFLICT(ip,slot) DO UPDATE SET hits=hits+1 RETURNING hits').bind(ip,slot).first();
if(row.hits>8)return reply({error:'Espera un minuto antes de volver a verificar'},429);
await env.DB.prepare('DELETE FROM verify_limits WHERE slot<?').bind(slot-10).run();
await env.DB.prepare('CREATE TABLE IF NOT EXISTS player_cache (id TEXT PRIMARY KEY, data TEXT NOT NULL, expires INTEGER NOT NULL)').run();
const cached=await env.DB.prepare('SELECT data FROM player_cache WHERE id=? AND expires>?').bind(playerId,Date.now()).first();
if(cached)return reply(JSON.parse(cached.data));
stage='conexión con CiruStore';const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),30000);const r=await fetch('https://cirustore-api.cirustore-api.workers.dev/v1/jugador',{method:'POST',headers:{'Content-Type':'application/json','X-API-Key':env.CIRU_API_KEY},body:JSON.stringify({playerId}),redirect:'manual',signal:controller.signal});
clearTimeout(timer);if(r.status>=300&&r.status<400)return reply({error:'CiruStore devolvió una redirección HTTP '+r.status},502);if(r.status===401||r.status===403)return reply({error:'CiruStore rechazó la autenticación. Contacta al administrador.'},502);if(r.status===429)return reply({error:'CiruStore limita las consultas. Intenta más tarde.'},429);stage='respuesta de CiruStore';const j=await r.json();if(!r.ok||!j.ok)return reply({error:'CiruStore rechazó la consulta (HTTP '+r.status+').'},502);
if(j.valido!==true)return reply({ok:true,valido:false});
const data={ok:true,valido:true,nickname:String(j.nickname||''),nivel:j.nivel,region:String(j.region||'')};
try{await env.DB.prepare('INSERT INTO player_cache VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data,expires=excluded.expires').bind(playerId,JSON.stringify(data),Date.now()+300000).run();await env.DB.prepare('DELETE FROM player_cache WHERE expires<=?').bind(Date.now()).run()}catch{}
return reply(data);
}catch(e){console.error('Player verification failed at '+stage, e?.name);return reply({error:e?.name==='AbortError'?'CiruStore no respondió en 30 segundos.':'Error en '+stage+' ('+(e?.name||'Error')+'). Contacta al administrador.'},503)}
}