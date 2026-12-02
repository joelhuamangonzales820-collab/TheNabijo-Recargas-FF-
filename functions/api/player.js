// Optional player metadata varies by provider response version. Do not fabricate missing values.
function avatarUrl(value){
 if(typeof value!=='string'||value.length>4096)return null;
 try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password&&u.hostname?u.href:null}catch{return null}
}
function playerExtras(j){
 const profiles=[j,j.player,j.jugador,j.data,j.profile,j.basicInfo,j.data?.basicInfo].filter(v=>v&&typeof v==='object');
 let avatar=avatarUrl(j.foto),likes=null;
 for(const p of profiles){
  for(const candidate of [p.avatarUrl,p.avatarURL,p.avatar_url,p.avatarImageUrl,p.avatar_image_url,p.avatarImage,p.avatar_image,p.avatar,p.avatar?.url,p.avatar?.imageUrl,p.avatar?.src,p.iconUrl,p.icon_url,p.profilePicture,p.profilePictureUrl,p.profile_picture,p.foto,p.fotoUrl,p.foto_url]){
   avatar=avatar||avatarUrl(candidate);
  }
  if(likes===null)for(const value of [p.likes,p.liked,p.likeCount,p.like_count,p.totalLikes,p.total_likes,p.meGusta]){
   const n=typeof value==='number'?value:typeof value==='string'&&/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(value.trim())?Number(value.replace(/,/g,'')):NaN;
   if(Number.isSafeInteger(n)&&n>=0){likes=n;break}
  }
 }
 return {foto:avatar,avatarUrl:avatar,likes};
}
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
if(cached){const data=JSON.parse(cached.data);if(Object.hasOwn(data,'foto')&&Object.hasOwn(data,'avatarUrl')&&Object.hasOwn(data,'likes'))return reply(data)}
stage='conexión con el servicio de verificación';const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),30000);const r=await fetch('https://cirustore-api.cirustore-api.workers.dev/v1/jugador',{method:'POST',headers:{'Content-Type':'application/json','X-API-Key':env.CIRU_API_KEY},body:JSON.stringify({playerId}),redirect:'manual',signal:controller.signal});
clearTimeout(timer);if(r.status>=300&&r.status<400)return reply({error:'el servicio de verificación devolvió una redirección HTTP '+r.status},502);if(r.status===401||r.status===403)return reply({error:'El servicio de verificación rechazó la autenticación. Contacta al administrador.'},502);if(r.status===429)return reply({error:'el servicio de verificación limita las consultas. Intenta más tarde.'},429);stage='respuesta de el servicio de verificación';const j=await r.json();if(!r.ok||!j.ok)return reply({error:'El servicio de verificación rechazó la consulta (HTTP '+r.status+').'},502);
if(j.valido!==true)return reply({ok:true,valido:false});
const data={ok:true,valido:true,nickname:String(j.nickname||''),nivel:j.nivel,region:String(j.region||''),...playerExtras(j)};
try{await env.DB.prepare('INSERT INTO player_cache VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data,expires=excluded.expires').bind(playerId,JSON.stringify(data),Date.now()+300000).run();await env.DB.prepare('DELETE FROM player_cache WHERE expires<=?').bind(Date.now()).run()}catch{}
return reply(data);
}catch(e){console.error('Player verification failed at '+stage, e?.name);return reply({error:e?.name==='AbortError'?'el servicio de verificación no respondió en 30 segundos.':'Error en '+stage+' ('+(e?.name||'Error')+'). Contacta al administrador.'},503)}
}