export async function onRequestPost({request,env}){
const reply=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
if(request.headers.get('Origin')!==new URL(request.url).origin)return reply({error:'Acceso restringido'},403);
if(!env.CIRU_API_KEY||!env.DB)return reply({error:'Verificador pendiente de configuración'},503);
try{
const {playerId}=await request.json();if(typeof playerId!=='string'||!/^\d{5,20}$/.test(playerId))return reply({error:'ID inválido'},400);
const ip=request.headers.get('CF-Connecting-IP')||'unknown',slot=Math.floor(Date.now()/60000);
await env.DB.prepare('CREATE TABLE IF NOT EXISTS verify_limits (ip TEXT, slot INTEGER, hits INTEGER, PRIMARY KEY(ip,slot))').run();
const row=await env.DB.prepare('INSERT INTO verify_limits VALUES(?,?,1) ON CONFLICT(ip,slot) DO UPDATE SET hits=hits+1 RETURNING hits').bind(ip,slot).first();
if(row.hits>8)return reply({error:'Espera un minuto antes de volver a verificar'},429);
await env.DB.prepare('DELETE FROM verify_limits WHERE slot<?').bind(slot-10).run();
const r=await fetch('https://cirustore-api.cirustore-api.workers.dev/v1/jugador',{method:'POST',headers:{'Content-Type':'application/json','X-API-Key':env.CIRU_API_KEY},body:JSON.stringify({playerId}),redirect:'error',signal:AbortSignal.timeout(12000)});
const j=await r.json();if(!r.ok||!j.ok)return reply({error:'No se pudo verificar el ID con el proveedor'},502);
if(j.valido!==true)return reply({ok:true,valido:false});
return reply({ok:true,valido:true,nickname:String(j.nickname||''),nivel:j.nivel,region:String(j.region||'')});
}catch{return reply({error:'Verificación temporalmente no disponible'},503)}
}