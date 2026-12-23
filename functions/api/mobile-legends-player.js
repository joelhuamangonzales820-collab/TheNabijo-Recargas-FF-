import {credential,read} from './hexz.js';
import {validMobileId,validMobileZone,verifyMobilePlayer} from '../_lib/mobile-legends-player.js';
const reply=(data,status=200)=>Response.json({...data,apiVersion:5},{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow','X-TN-ML-Version':'5'}});
export async function onRequestPost({request,env}){
 const origin=new URL(request.url).origin;
 if(!['https://thenabijo.pages.dev','https://thenabijostore.com'].includes(origin)||request.headers.get('Origin')!==origin)return reply({error:'Acceso restringido.'},403);
 if(!/^application\/json(?:;|$)/i.test(request.headers.get('Content-Type')||''))return reply({error:'Solicitud inválida.'},415);
 const length=request.headers.get('Content-Length');
 if(length!==null&&(!/^\d+$/.test(length)||Number(length)>1024))return reply({error:'Solicitud demasiado grande.'},413);
 let b;
 try{
  if(!request.body)return reply({error:'Solicitud inválida.'},400);
  const reader=request.body.getReader(),dec=new TextDecoder();let raw='',size=0;
  try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>1024){await reader.cancel();return reply({error:'Solicitud demasiado grande.'},413)}raw+=dec.decode(value,{stream:true})}raw+=dec.decode()}finally{reader.releaseLock()}
  b=JSON.parse(raw);
 }catch{return reply({error:'Solicitud inválida.'},400)}
 const id=b?.playerId,zone=b?.zoneId;
 if(!validMobileId(id)||!validMobileZone(zone))return reply({error:'Introduce un ID de jugador (4 a 20 cifras) y una zona (1 a 10 cifras).'},400);
 const key=credential(env.HEXZ_API_KEY);
 if(key?.mode!=='live'||!env.DB)return reply({error:'Verificador temporalmente no disponible.',reason:'configuration_unavailable'},503);
 try{
  const slot=Math.floor(Date.now()/60000),ip=request.headers.get('CF-Connecting-IP')||'unknown';
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(ip))),x=>x.toString(16).padStart(2,'0')).join('');
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS ml_verify_limits (bucket TEXT, slot INTEGER, hits INTEGER, PRIMARY KEY(bucket,slot))').run();
  const bump=bucket=>env.DB.prepare('INSERT INTO ml_verify_limits VALUES(?,?,1) ON CONFLICT(bucket,slot) DO UPDATE SET hits=hits+1 RETURNING hits').bind(bucket,slot);
  const perIp=await bump('ip:'+hash).first();
  if(!perIp||perIp.hits>8)return reply({error:'Espera un minuto antes de volver a verificar.'},429);
  const global=await bump('global').first();
  if(!global||global.hits>120)return reply({error:'El verificador está ocupado. Intenta en un minuto.'},429);
  await env.DB.prepare('DELETE FROM ml_verify_limits WHERE slot<?').bind(slot-10).run();
  const result=await verifyMobilePlayer((path,body)=>read(key,path,body),id,zone);
  return reply(result.body,result.http);
 }catch{return reply({error:'Verificador temporalmente no disponible.',reason:'service_unavailable'},503)}
}
