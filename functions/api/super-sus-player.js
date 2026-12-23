import {credential,read} from './hexz.js';
import {superSusRetail,superSusVerificationProduct,superSusValidationResult} from '../_lib/super-sus-retail.js';
const reply=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
export async function onRequestPost({request,env}){
 const origin=new URL(request.url).origin;
 if(!['https://thenabijo.pages.dev','https://thenabijostore.com'].includes(origin)||request.headers.get('Origin')!==origin)return reply({error:'Acceso restringido.'},403);
 const key=credential(env.HEXZ_API_KEY);
 if(key?.mode!=='live'||!env.DB)return reply({error:'Verificador real pendiente de conexión con Hexz.'},503);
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
 if(typeof id!=='string'||!/^\d{1,24}$/.test(id)||typeof product!=='string'||!superSusRetail([]).some(p=>p.name===product))return reply({error:'Introduce un ID espacial numérico y selecciona un producto.'},400);
 try{
  const slot=Math.floor(Date.now()/60000),ip=request.headers.get('CF-Connecting-IP')||'unknown';
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS sus_verify_limits (bucket TEXT, slot INTEGER, hits INTEGER, PRIMARY KEY(bucket,slot))').run();
  const bump=bucket=>env.DB.prepare('INSERT INTO sus_verify_limits VALUES(?,?,1) ON CONFLICT(bucket,slot) DO UPDATE SET hits=hits+1 RETURNING hits').bind(bucket,slot);
  const perIp=await bump('ip:'+ip).first();
  if(!perIp||perIp.hits>8)return reply({error:'Espera un minuto antes de volver a verificar.'},429);
  const global=await bump('global').first();
  if(!global||global.hits>120)return reply({error:'El verificador está ocupado. Intenta en un minuto.'},429);
  await env.DB.prepare('DELETE FROM sus_verify_limits WHERE slot<?').bind(slot-10).run();
  const catalog=await read(key,'/api/v1/catalog?q=Super%20Sus&limit=200');
  if(!catalog.ok||!Array.isArray(catalog.data?.items)||catalog.data.pagination?.next_cursor)return reply({error:'No se pudo confirmar el catálogo de Hexz.'},503);
  const pid=superSusVerificationProduct(catalog.data.items,product);
  if(!pid)return reply({status:'unverified',reason:'product_unavailable'});
  const result=await read(key,'/api/v1/player/validate',{product_id:pid,target_payload:{player_id:id}});
  if(!result.ok)return reply({error:'Hexz no pudo responder a la consulta. Intenta nuevamente.'},result.http===429?429:503);
  return reply(superSusValidationResult(result.data));
 }catch{return reply({error:'Verificador temporalmente no disponible.'},503)}
}
