import {credential,read} from './hexz.js';
import {BLOOD_CATALOG_PATH} from '../_lib/blood-strike-catalog.js';
import {validBloodId,validBloodProduct,selectBloodVerificationOffer,bloodValidationResult} from '../_lib/blood-strike-player.js';
const reply=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
export async function onRequestPost({request,env}){
 const origin=new URL(request.url).origin;
 if(!['https://thenabijo.pages.dev','https://thenabijostore.com'].includes(origin)||request.headers.get('Origin')!==origin)return reply({error:'Acceso restringido.'},403);
 if(!/^application\/json(?:;|$)/i.test(request.headers.get('Content-Type')||''))return reply({error:'Solicitud inválida.'},415);
 const key=credential(env.HEXZ_API_KEY);
 if(key?.mode!=='live'||!env.DB)return reply({error:'Verificador temporalmente no disponible.'},503);
 const length=request.headers.get('Content-Length');
 if(length!==null&&(!/^\d+$/.test(length)||Number(length)>1024))return reply({error:'Solicitud demasiado grande.'},413);
 let b;
 try{
  if(!request.body)return reply({error:'Solicitud inválida.'},400);
  const reader=request.body.getReader(),dec=new TextDecoder();let raw='',size=0;
  try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>1024){await reader.cancel();return reply({error:'Solicitud demasiado grande.'},413)}raw+=dec.decode(value,{stream:true})}raw+=dec.decode()}finally{reader.releaseLock()}
  b=JSON.parse(raw);
 }catch{return reply({error:'Solicitud inválida.'},400)}
 const id=b?.playerId,product=b?.product;
 if(!validBloodId(id)||!validBloodProduct(product))return reply({error:'Introduce un ID de jugador numérico de 4 a 20 cifras.'},400);
 try{
  const slot=Math.floor(Date.now()/60000),ip=request.headers.get('CF-Connecting-IP')||'unknown';
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(ip))),x=>x.toString(16).padStart(2,'0')).join('');
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS blood_verify_limits (bucket TEXT, slot INTEGER, hits INTEGER, PRIMARY KEY(bucket,slot))').run();
  const bump=bucket=>env.DB.prepare('INSERT INTO blood_verify_limits VALUES(?,?,1) ON CONFLICT(bucket,slot) DO UPDATE SET hits=hits+1 RETURNING hits').bind(bucket,slot);
  const perIp=await bump('ip:'+hash).first();
  if(!perIp||perIp.hits>8)return reply({error:'Espera un minuto antes de volver a verificar.'},429);
  const global=await bump('global').first();
  if(!global||global.hits>120)return reply({error:'El verificador está ocupado. Intenta en un minuto.'},429);
  await env.DB.prepare('DELETE FROM blood_verify_limits WHERE slot<?').bind(slot-10).run();
  const catalog=await read(key,BLOOD_CATALOG_PATH);
  if(!catalog.ok||!Array.isArray(catalog.data?.items)||catalog.data.pagination?.next_cursor)return reply({error:'No se pudo confirmar el catálogo Global.'},503);
  const pid=selectBloodVerificationOffer(catalog.data.items,product,id);
  if(!pid)return reply({status:'unverified',reason:'product_unavailable'});
  // This route only checks the ID. It never creates, reserves, pays for, or dispatches orders.
  const result=await read(key,'/api/v1/player/validate',{product_id:pid,target_payload:{player_id:id}});
  if(!result.ok)return reply({error:'El servicio no pudo responder a la consulta. Intenta nuevamente.'},result.http===429?429:503);
  return reply(bloodValidationResult(result.data,pid));
 }catch{return reply({error:'Verificador temporalmente no disponible.'},503)}
}
