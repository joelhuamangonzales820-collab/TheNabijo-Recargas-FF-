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
// Public profile lookup only. It does not verify ownership, age, or delivery eligibility.
export async function lookupRoblox(username,fetcher=fetch){
 const request=async(url,options={})=>{
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),8000);
  try{const r=await fetcher(url,{...options,headers:{Accept:'application/json',...options.headers},redirect:'error',signal:controller.signal});if(!r.ok)throw Error('roblox_http_'+r.status);return await r.json()}finally{clearTimeout(timer)}
 };
 const exact=u=>typeof u?.name==='string'&&u.name.toLowerCase()===username.toLowerCase()&&Number.isSafeInteger(u.id)&&u.id>0;
 let u;
 try{
  const data=await request('https://users.roblox.com/v1/usernames/users',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({usernames:[username],excludeBannedUsers:true})});
  if(!Array.isArray(data?.data))throw Error('invalid_lookup_response');
  const rows=data.data.filter(exact);if(rows.length!==1)return null;u=rows[0];
 }catch(primary){
  // Use the official public search endpoint if exact lookup is temporarily unavailable.
  const data=await request('https://users.roblox.com/v1/users/search?keyword='+encodeURIComponent(username)+'&limit=10');
  if(!Array.isArray(data?.data))throw Error('invalid_search_response');
  const rows=data.data.filter(exact);if(rows.length!==1)throw Error('exact_lookup_unavailable');
  const profile=await request('https://users.roblox.com/v1/users/'+rows[0].id);
  if(!exact(profile)||profile.id!==rows[0].id||typeof profile.isBanned!=='boolean')throw Error('invalid_profile_response');
  if(profile.isBanned)return null;u=profile;
 }
 let avatar=null;
 try{const t=await request('https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds='+u.id+'&size=150x150&format=Png&isCircular=false');const img=t.data?.find(x=>x.targetId===u.id&&x.state==='Completed');const url=new URL(img?.imageUrl||'');if(url.protocol==='https:'&&(url.hostname==='rbxcdn.com'||url.hostname.endsWith('.rbxcdn.com'))&&!url.username&&!url.password)avatar=url.href}catch{}
 return {id:u.id,username:u.name,name:typeof u.displayName==='string'&&u.displayName.trim()?u.displayName.slice(0,120):u.name,avatar};
}
export async function onRequestPost({request,env}){
 const origin=new URL(request.url).origin;
 if(origin!=='https://thenabijo.pages.dev'||request.headers.get('Origin')!==origin)return reply({error:'Acceso restringido.'},403);
 if(!env.DB)return reply({error:'Verificador temporalmente no disponible. (V01)'},503);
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
 let stage='rate_limit';
 try{
  const slot=Math.floor(Date.now()/60000),ip=request.headers.get('CF-Connecting-IP')||'unknown';
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS roblox_verify_limits (bucket TEXT, slot INTEGER, hits INTEGER, PRIMARY KEY(bucket,slot))').run();
  const bump=bucket=>env.DB.prepare('INSERT INTO roblox_verify_limits VALUES(?,?,1) ON CONFLICT(bucket,slot) DO UPDATE SET hits=hits+1 RETURNING hits').bind(bucket,slot).first();
  const perIp=await bump('ip:'+ip);if(!perIp||perIp.hits>8)return reply({error:'Espera un minuto antes de verificar otra cuenta.'},429);
  const global=await bump('global');if(!global||global.hits>120)return reply({error:'Verificador ocupado. Intenta en un minuto.'},429);
  await env.DB.prepare('DELETE FROM roblox_verify_limits WHERE slot<?').bind(slot-10).run();
  stage='lookup';
  const profile=await lookupRoblox(username);
  if(!profile)return reply({status:'invalid',message:'No encontramos ese usuario. Revisa el Username Roblox.'});
  return reply({status:'valid',...profile,checkoutEnabled:false});
 }catch(e){const reason=String(e?.message||'').match(/^(roblox_http_\d{3}|invalid_lookup_response|invalid_search_response|exact_lookup_unavailable|invalid_profile_response)$/)?.[0]||'request_failed';console.warn('roblox_verify_failure',stage,reason);return reply({error:stage==='rate_limit'?'Verificador temporalmente no disponible. (V02)':'No se pudo consultar Roblox. Intenta nuevamente. (V03)'},503)}
}
