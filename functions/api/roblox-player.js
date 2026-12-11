import {credential,read} from './hexz.js';
import {robloxAgeGroup,robuxAmount} from '../_lib/roblox-age.js';
const reply=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
const amounts=new Set([100,400,800,1500,2500,4500]);
export function selectRobloxOffer(items,amount){
 if(!Array.isArray(items)||!amounts.has(amount))return null;
 const matches=items.filter(p=>p&&(String(p.family_id||'').toLowerCase()==='roblox'||String(p.family_name||'').trim().toLowerCase()==='roblox')&&p.region==='GLOBAL'&&robloxAgeGroup(p.name,p.section)==='18plus'&&robuxAmount(p.name)===amount);
 if(matches.length!==1)return null;
 const p=matches[0],field=p.target_fields?.[0];
 if(p.requires_target!==true||!Array.isArray(p.target_fields)||p.target_fields.length!==1||!['username','roblox_username','user_name'].includes(field)||typeof p.product_id!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(p.product_id))return null;
 return {id:p.product_id,field};
}
export async function onRequestPost({request,env}){
 const origin=new URL(request.url).origin;
 if(origin!=='https://thenabijo.pages.dev'||request.headers.get('Origin')!==origin)return reply({error:'Acceso restringido.'},403);
 const key=credential(env.HEXZ_API_KEY);
 if(key?.mode!=='live'||!env.DB)return reply({error:'Verificador Hexz temporalmente no disponible.'},503);
 let b;
 try{
  const reader=request.body?.getReader();if(!reader)return reply({error:'Solicitud inválida.'},400);
  let size=0,raw='';const dec=new TextDecoder();
  try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>1024){await reader.cancel();return reply({error:'Solicitud demasiado grande.'},413)}raw+=dec.decode(value,{stream:true})}raw+=dec.decode()}finally{reader.releaseLock()}
  b=JSON.parse(raw);
 }catch{return reply({error:'Solicitud inválida.'},400)}
 const username=typeof b?.username==='string'?b.username.trim():'',amount=b?.amount;
 if(!/^[A-Za-z0-9_]{3,20}$/.test(username)||!amounts.has(amount))return reply({error:'Introduce tu Username Roblox (no el nombre visible) y un paquete válido.'},400);
 if(b?.eligible!==true)return reply({error:'Confirma que la cuenta receptora cumple los requisitos de esta modalidad.'},400);
 try{
  const slot=Math.floor(Date.now()/60000),ip=request.headers.get('CF-Connecting-IP')||'unknown';
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS roblox_verify_limits (bucket TEXT, slot INTEGER, hits INTEGER, PRIMARY KEY(bucket,slot))').run();
  const bump=bucket=>env.DB.prepare('INSERT INTO roblox_verify_limits VALUES(?,?,1) ON CONFLICT(bucket,slot) DO UPDATE SET hits=hits+1 RETURNING hits').bind(bucket,slot).first();
  const perIp=await bump('ip:'+ip);if(!perIp||perIp.hits>8)return reply({error:'Espera un minuto antes de verificar otra cuenta.'},429);
  const global=await bump('global');if(!global||global.hits>120)return reply({error:'Verificador ocupado. Intenta en un minuto.'},429);
  await env.DB.prepare('DELETE FROM roblox_verify_limits WHERE slot<?').bind(slot-10).run();
  const cat=await read(key,'/api/v1/catalog?q=Roblox&region=GLOBAL&limit=200');
  if(!cat.ok||!Array.isArray(cat.data?.items)||cat.data.pagination?.next_cursor)return reply({error:'No se pudo confirmar el catálogo de Hexz.'},503);
  const offer=selectRobloxOffer(cat.data.items,amount);
  if(!offer)return reply({status:'unverified',message:'Hexz todavía no confirma el campo de usuario de este paquete.'});
  const result=await read(key,'/api/v1/player/validate',{product_id:offer.id,target_payload:{[offer.field]:username}});
  if(!result.ok)return reply({error:'Hexz no pudo verificar la cuenta. Intenta nuevamente.'},result.http===429?429:503);
  const data=result.data,name=typeof data?.player?.name==='string'?data.player.name.trim().slice(0,120):'';
  if(data?.status==='valid'&&name&&name.toLowerCase()!=='sandbox player')return reply({status:'valid',username,name,checkoutEnabled:false});
  if(data?.status==='invalid')return reply({status:'invalid',message:'Hexz no confirmó esta cuenta para el paquete seleccionado.'});
  return reply({status:'unverified',message:'No se pudo confirmar la cuenta con Hexz. No se realizará ningún cobro.'});
 }catch{return reply({error:'Verificador temporalmente no disponible.'},503)}
}
