import {catalog,stockState} from './catalog.js';
import {ffCard} from '../_lib/ff-card-products.js';
import {cardPlayerCheck} from '../_lib/hexz-ff-cards.js';
import {read} from './hexz.js';
// Normalize only avatar-specific fields provided by the existing game verifier.
// No guessed item IDs, external profile lookups, or invented player images.
const AVATAR_FORMAT=2, MAX_AVATAR_URLS=4, MAX_INLINE=160000;
function inlineAvatar(value){
 if(typeof value!=='string'||value.length>MAX_INLINE)return null;
 const m=/^(?:data:image\/(?:png|jpeg|webp);base64,)?([A-Za-z0-9+/]+={0,2})$/i.exec(value);
 if(!m||m[1].length<32||m[1].length%4)return null;
 try{
  const b=atob(m[1].slice(0,24));
  const type=b.startsWith('\x89PNG\r\n\x1a\n')?'png':b.startsWith('\xff\xd8\xff')?'jpeg':b.startsWith('RIFF')&&b.slice(8,12)==='WEBP'?'webp':null;
  if(!type)return null;
  return 'data:image/'+type+';base64,'+m[1];
 }catch{return null}
}
function avatarUrl(value){
 if(typeof value!=='string')return null;
 const v=value.trim();
 if(v.length<=4096){
  try{
   const u=new URL(v.startsWith('//')?'https:'+v:v);
   if(u.protocol==='https:'&&!u.username&&!u.password&&u.hostname.includes('.')&&!/^(?:\d+\.|localhost\.|.*\.(?:localhost|local|internal)$)/i.test(u.hostname))return u.href;
  }catch{}
 }
 return inlineAvatar(v);
}
const avatarFields=['foto','fotoUrl','foto_url','photo','photoUrl','photo_url','avatarUrl','avatarURL','avatar_url','avatarImageUrl','avatar_image_url','avatarImage','avatar_image','avatar','avatarIcon','avatar_icon','iconUrl','icon_url','profilePicture','profilePictureUrl','profile_picture','profile_picture_url','profilePic','profile_pic','headPic','head_pic','headImg','head_img','headImage','headImageUrl','head_img_url','headimgurl','headIcon','head_icon','headUrl','head_url','Account Avatar Image','accountAvatarImage','account_avatar_image','avatarBase64','avatar_base64','fotoBase64','foto_base64'];
const wrappers=['data','result','player','jugador','profile','basicInfo','basic_info','account','accountInfo','account_info','playerInfo','player_info','info','details','metadata','extra','extras','images'];
const imageFields=['url','src','href','image','imageUrl','image_url','downloadUrl','download_url','base64','data','content','value'];
function profilesOf(j){
 const out=[],seen=new Set(),queue=[[j,0]];
 while(queue.length&&out.length<40){
  const [p,depth]=queue.shift();if(!p||typeof p!=='object'||Array.isArray(p)||seen.has(p))continue;
  seen.add(p);out.push(p);
  if(depth<4)for(const k of wrappers)if(p[k]&&typeof p[k]==='object')queue.push([p[k],depth+1]);
 }
 return out;
}
export function playerExtras(j){
 const avatars=[],seen=new Set();let likes=null;
 const add=v=>{const url=avatarUrl(v);if(url&&!seen.has(url)&&avatars.length<MAX_AVATAR_URLS){seen.add(url);avatars.push(url)}};
 for(const p of profilesOf(j)){
  for(const k of avatarFields){
   const v=p[k];add(v);
   if(v&&typeof v==='object'&&!Array.isArray(v))for(const prop of imageFields)add(v[prop]);
  }
  if(likes===null)for(const value of [p.likes,p.liked,p.likeCount,p.like_count,p.totalLikes,p.total_likes,p.meGusta]){
   const n=typeof value==='number'?value:typeof value==='string'&&/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(value.trim())?Number(value.replace(/,/g,'')):NaN;
   if(Number.isSafeInteger(n)&&n>=0){likes=n;break}
  }
 }
 return {foto:avatars[0]??null,avatarUrl:avatars[0]??null,avatarUrls:avatars,avatarFormat:AVATAR_FORMAT,likes};
}
export async function onRequestPost({request,env}){return verifyPlayer(request,env)}
export async function verifyPlayer(request,env,reader=read){
const reply=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
if(request.headers.get('Origin')!==new URL(request.url).origin)return reply({error:'Acceso restringido'},403);
if(!env.DB)return reply({error:'Verificador pendiente de configuración'},503);
let stage='solicitud';try{
const {playerId,productId}=await request.json();if(typeof playerId!=='string'||!/^\d{5,20}$/.test(playerId))return reply({error:'ID inválido'},400);
stage='base de datos';const ip=request.headers.get('CF-Connecting-IP')||'unknown',slot=Math.floor(Date.now()/60000);
await env.DB.prepare('CREATE TABLE IF NOT EXISTS verify_limits (ip TEXT, slot INTEGER, hits INTEGER, PRIMARY KEY(ip,slot))').run();
const row=await env.DB.prepare('INSERT INTO verify_limits VALUES(?,?,1) ON CONFLICT(ip,slot) DO UPDATE SET hits=hits+1 RETURNING hits').bind(ip,slot).first();
if(row.hits>8)return reply({error:'Espera un minuto antes de volver a verificar'},429);
await env.DB.prepare('DELETE FROM verify_limits WHERE slot<?').bind(slot-10).run();
await env.DB.prepare('CREATE TABLE IF NOT EXISTS player_cache (id TEXT PRIMARY KEY, data TEXT NOT NULL, expires INTEGER NOT NULL)').run();
// The selected local product is authoritative; do not accept supplier IDs from browsers.
if(productId!==undefined&&(!Number.isSafeInteger(productId)||productId<1))return reply({error:'Producto inválido'},400);
let local=null;
if(productId!==undefined){
 stage='catálogo';local=(await catalog(env.DB)).find(p=>p.id===productId&&p.active===1);
 if(!local)return reply({error:'Producto no disponible.'},409);
}
if(ffCard(local)){
 stage='verificación de tarjeta';
 if((await stockState(env.DB)).has('cards'))return reply({error:'Tarjeta temporalmente sin stock.'},409);
 const check=await cardPlayerCheck(env,local,playerId,local.cents,reader);
 if(check.status==='invalid')return reply({ok:true,valido:false});
 if(check.status!=='valid')return reply({error:check.status==='unavailable'?'Tarjeta temporalmente no disponible. No realices pagos.':'No se pudo confirmar el ID. Intenta nuevamente.'},check.status==='busy'?429:503);
 const player=check.player;
 const nickname=typeof player?.name==='string'?player.name.trim().slice(0,120):typeof player?.nickname==='string'?player.nickname.trim().slice(0,120):'';
 if(!nickname||nickname.toLowerCase()==='sandbox player')return reply({error:'El verificador no devolvió un nombre confirmado. Intenta nuevamente.'},503);
 const data={ok:true,valido:true,nickname,nivel:player?.level??player?.nivel??null,region:typeof player?.region==='string'?player.region:'',...playerExtras(player)};
 // Existing payment flow requires a server-side, verified account cached for five minutes.
 // Await the write: never enable the payment button if the data was not persisted.
 await env.DB.prepare('INSERT INTO player_cache VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data,expires=excluded.expires').bind(playerId,JSON.stringify(data),Date.now()+300000).run();
 await env.DB.prepare('DELETE FROM player_cache WHERE expires<=?').bind(Date.now()).run();
 return reply(data);
}
if(!env.CIRU_API_KEY)return reply({error:'Verificador pendiente de configuración'},503);
const cached=await env.DB.prepare('SELECT data FROM player_cache WHERE id=? AND expires>?').bind(playerId,Date.now()).first();
if(cached){const data=JSON.parse(cached.data);if(data.avatarFormat===AVATAR_FORMAT&&Array.isArray(data.avatarUrls)&&Object.hasOwn(data,'likes'))return reply(data)}
stage='conexión con el servicio de verificación';const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),30000);const r=await fetch('https://cirustore-api.cirustore-api.workers.dev/v1/jugador',{method:'POST',headers:{'Content-Type':'application/json','X-API-Key':env.CIRU_API_KEY},body:JSON.stringify({playerId}),redirect:'manual',signal:controller.signal});
clearTimeout(timer);if(r.status>=300&&r.status<400)return reply({error:'el servicio de verificación devolvió una redirección HTTP '+r.status},502);if(r.status===401||r.status===403)return reply({error:'El servicio de verificación rechazó la autenticación. Contacta al administrador.'},502);if(r.status===429)return reply({error:'el servicio de verificación limita las consultas. Intenta más tarde.'},429);stage='respuesta de el servicio de verificación';const j=await r.json();if(!r.ok||!j.ok)return reply({error:'El servicio de verificación rechazó la consulta (HTTP '+r.status+').'},502);
if(j.valido!==true)return reply({ok:true,valido:false});
const data={ok:true,valido:true,nickname:String(j.nickname||''),nivel:j.nivel,region:String(j.region||''),...playerExtras(j)};
try{await env.DB.prepare('INSERT INTO player_cache VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data,expires=excluded.expires').bind(playerId,JSON.stringify(data),Date.now()+300000).run();await env.DB.prepare('DELETE FROM player_cache WHERE expires<=?').bind(Date.now()).run()}catch{}
return reply(data);
}catch(e){console.error('Player verification failed at '+stage, e?.name);return reply({error:e?.name==='AbortError'?'el servicio de verificación no respondió en 30 segundos.':'Error en '+stage+' ('+(e?.name||'Error')+'). Contacta al administrador.'},503)}
}