import {robloxPilotEnabled} from '../_lib/roblox-pilot-proof.js';
import {robloxProduct,robloxId,robloxPreflight} from '../_lib/roblox-delivery.js';
import {credential,read} from './hexz.js';
import {robloxAgeGroup,robuxAmount} from '../_lib/roblox-age.js';
const reply=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
const skus=new Map([[100,'HX-MQ7AMAHX'],[400,'HX-CBR6T5UR'],[800,'HX-NHCP6BQ6'],[1500,'HX-YQZWG2CE'],[2500,'HX-KQK8B8XU'],[4500,'HX-Q28Y7R25']]);
const amounts=new Set(skus.keys());
export function selectRobloxOffer(items,amount){
 if(!Array.isArray(items)||!amounts.has(amount))return null;
 const matches=items.filter(p=>p&&(String(p.family_id||'').toLowerCase()==='roblox'||String(p.family_name||'').trim().toLowerCase()==='roblox')&&p.region==='GLOBAL'&&robloxAgeGroup(p.name,p.section)==='18plus'&&robuxAmount(p.name)===amount&&p.section==='recharge'&&p.sku===skus.get(amount));
 if(matches.length!==1)return null;
 const p=matches[0],raw=p.target_fields?.[0];
 // A Roblox recipient is a username; the supplier may use a generic player_id key.
 // Only a single declared recipient field is accepted; do not guess additional fields.
 const field=typeof raw==='string'?raw:raw?.key??raw?.name;
 if(p.requires_target!==true||!Array.isArray(p.target_fields)||p.target_fields.length!==1||!['username','roblox_username','user_name','username_roblox','player_id','player_username','roblox_user','user'].includes(field)||typeof p.product_id!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(p.product_id))return null;
 return {id:p.product_id,field};
}
export function parseRobloxProfile(data,id,username){
 if(!Array.isArray(data?.profileDetails)||(data.errors!=null&&(!Array.isArray(data.errors)||data.errors.length!==0)))return null;
 const matches=data.profileDetails.filter(p=>String(p?.userId)===String(id));
 if(matches.length!==1)return null;
 const p=matches[0],n=p.names;
 if(p.isDeleted===true||!n||typeof n.username!=='string'||n.username.toLowerCase()!==username.toLowerCase()||typeof n.displayName!=='string'||!n.displayName.trim())return null;
 return {id,name:n.username,displayName:n.displayName.trim().slice(0,120),profileApiConfirmed:true};
}
// Metadata is optional: Roblox may return a generic JavaScript shell.
export function publicProfileMetadata(html,username){
 const meta=new Map();
 for(const tag of String(html).match(/<meta\s[^>]*>/gi)||[]){
  const attrs=new Map();
  for(const a of tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g))attrs.set(a[1].toLowerCase(),a[2]??a[3]);
  const k=(attrs.get('property')||attrs.get('name')||'').toLowerCase(),v=attrs.get('content');
  if(k&&typeof v==='string'&&!meta.has(k))meta.set(k,v);
 }
 const decode=s=>String(s||'').replace(/&(?:#39|#x27|apos);/gi,"'").replace(/&quot;/gi,'"').replace(/&amp;/gi,'&').replace(/&lt;/gi,'<').replace(/&gt;/gi,'>');
 const title=decode(meta.get('og:title')||meta.get('twitter:title')).trim();
 const m=/^([A-Za-z0-9_]{3,20})'s Profile$/i.exec(title);
 // Do not use generic page titles, unrelated metadata, or unconfirmed display names.
 if(!m||m[1].toLowerCase()!==username.toLowerCase())return null;
 let avatar=null;
 try{const url=new URL(decode(meta.get('og:image')));if(url.protocol==='https:'&&(url.hostname==='rbxcdn.com'||url.hostname.endsWith('.rbxcdn.com'))&&!url.username&&!url.password&&/AvatarHeadshot|Avatar\//i.test(url.pathname))avatar=url.href}catch{}
 return {username:m[1],avatar};
}
async function readProfilePage(id,username,fetcher){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),5000);
 try{
  const r=await fetcher('https://www.roblox.com/users/'+id+'/profile',{redirect:'manual',signal:controller.signal,headers:{Accept:'text/html'}});
  if(!r.ok||!(r.headers.get('content-type')||'').includes('text/html'))return null;
  if(!r.body)return null;
  const reader=r.body.getReader(),dec=new TextDecoder();let html='',size=0;
  try{while(size<524288){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>524288)break;html+=dec.decode(value,{stream:true});if(/<\/head>/i.test(html))break} }finally{try{await reader.cancel()}catch{}reader.releaseLock()}
  return publicProfileMetadata(html,username);
 }catch{return null}finally{clearTimeout(timer)}
}
// Public profile lookup only. It does not verify ownership, age, or delivery eligibility.
export async function lookupRoblox(username,fetcher=fetch){
 const request=async(url,options={})=>{
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),8000);
  try{const r=await fetcher(url,{...options,headers:{Accept:'application/json',...options.headers},redirect:'manual',signal:controller.signal});if(!r.ok)throw Error('roblox_http_'+r.status);return await r.json()}finally{clearTimeout(timer)}
 };
 const exact=u=>typeof u?.name==='string'&&u.name.toLowerCase()===username.toLowerCase()&&Number.isSafeInteger(u.id)&&u.id>0;
 let u;
 try{
  const data=await request('https://users.roblox.com/v1/usernames/users',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({usernames:[username],excludeBannedUsers:true})});
  if(!Array.isArray(data?.data))throw Error('invalid_lookup_response');
  const rows=data.data.filter(exact);if(rows.length!==1)return null;u=rows[0];
 }catch(primary){
  // Public search is not authoritative for a missing result. Require an exact match.
  try{
   const data=await request('https://users.roblox.com/v1/users/search?keyword='+encodeURIComponent(username)+'&limit=10');
   if(!Array.isArray(data?.data))throw Error('invalid_search_response');
   const rows=data.data.filter(exact);if(rows.length!==1)throw Error('exact_lookup_unavailable');
   const profile=await request('https://users.roblox.com/v1/users/'+rows[0].id);
   if(!exact(profile)||profile.id!==rows[0].id||typeof profile.isBanned!=='boolean')throw Error('invalid_profile_response');
   if(profile.isBanned)return null;u=profile;
  }catch(searchError){
   // Roblox's public profile route resolves a username to its numeric profile URL.
   // Never treat a redirect alone as a verified account; confirm the current username and status.
   const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),8000);
   let id;
   try{
    const response=await fetcher('https://www.roblox.com/users/profile?username='+encodeURIComponent(username),{method:'GET',redirect:'manual',signal:controller.signal,headers:{Accept:'text/html'}});
    if(![301,302,303,307,308].includes(response.status))throw Error('profile_redirect_unavailable');
    const url=new URL(response.headers.get('Location')||'', 'https://www.roblox.com');
    const match=/^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?users\/(\d+)\/profile\/?$/i.exec(url.pathname);
    if(url.protocol!=='https:'||!['www.roblox.com','roblox.com'].includes(url.hostname)||url.username||url.password||!match)throw Error('profile_redirect_unconfirmed');
    id=Number(match[1]);if(!Number.isSafeInteger(id)||id<=0)throw Error('invalid_profile_id');
   }finally{clearTimeout(timer)}
   let profile;
   try{
    // Separate official profile service, using the ID from the official username redirect.
    let data;
    try{data=await request('https://apis.roblox.com/user-profile-api/v1/user/profiles/get-profiles',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({userIds:[id],fields:['names.username','names.displayName','isDeleted']})})}catch{}
    profile=parseRobloxProfile(data,id,username);
    if(!profile){
     try{
      const batch=await request('https://users.roblox.com/v1/users',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({userIds:[id],excludeBannedUsers:true})});
      const rows=Array.isArray(batch?.data)?batch.data.filter(p=>exact(p)&&p.id===id):[];
      if(rows.length===1)profile={...rows[0],profileApiConfirmed:true};
     }catch{}
    }
    if(!profile)profile=await request('https://users.roblox.com/v1/users/'+id);
   }catch{
    // A redirect locates a candidate profile, not proof of current account identity or eligibility.
    const meta=await readProfilePage(id,username,fetcher);
    let avatar=meta?.avatar||null;
    if(!avatar)try{const t=await request('https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds='+id+'&size=150x150&format=Png&isCircular=false');const img=t.data?.find(x=>x.targetId===id&&x.state==='Completed'),url=new URL(img?.imageUrl||'');if(url.protocol==='https:'&&(url.hostname==='rbxcdn.com'||url.hostname.endsWith('.rbxcdn.com'))&&!url.username&&!url.password)avatar=url.href}catch{}
    return {id,username:meta?.username||username,name:null,avatar,locatedOnly:true,profileMetadataMatched:!!meta,profileUrl:'https://www.roblox.com/users/'+id+'/profile'};
   }
   if(!exact(profile)||profile.id!==id||(!profile.profileApiConfirmed&&typeof profile.isBanned!=='boolean'))throw Error('invalid_profile_response');
   if(profile.isBanned)return null;u=profile;
  }
 }
 let avatar=null;
 try{const t=await request('https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds='+u.id+'&size=150x150&format=Png&isCircular=false');const img=t.data?.find(x=>x.targetId===u.id&&x.state==='Completed');const url=new URL(img?.imageUrl||'');if(url.protocol==='https:'&&(url.hostname==='rbxcdn.com'||url.hostname.endsWith('.rbxcdn.com'))&&!url.username&&!url.password)avatar=url.href}catch{}
 return {id:u.id,username:u.name,name:typeof u.displayName==='string'&&u.displayName.trim()?u.displayName.slice(0,120):u.name,avatar,identityConfirmed:true};
}
// Authenticated, server-only official Roblox account lookup. A redirect alone is never sufficient.
export function parseOpenCloudUser(data,id,username){
 if(!Number.isSafeInteger(id)||id<=0||!data||typeof data!=='object'||Array.isArray(data))return null;
 const idMatches=data.id===String(id)||data.id===id,pathMatches=data.path==='users/'+id;
 // Open Cloud fields are optional. Require at least one explicit matching ID, and reject any contradictory field.
 if((!idMatches&&!pathMatches)||(data.id!=null&&!idMatches)||(data.path!=null&&!pathMatches)||typeof data.name!=='string'||data.name.toLowerCase()!==username.toLowerCase()||typeof data.displayName!=='string'||!data.displayName.trim()||data.isBanned===true||data.isDeleted===true)return null;
 return {id,username:data.name,name:data.displayName.trim().slice(0,120),identityConfirmed:true,openCloudConfirmed:true};
}
export async function confirmRobloxOpenCloud(env,profile,username,fetcher=fetch,diagnostic=null){
 const fail=reason=>{if(diagnostic)diagnostic.reason=reason;console.warn('roblox_open_cloud',reason);return null};
 const key=env.ROBLOX_OPEN_CLOUD_KEY;
 if(typeof key!=='string'||!key.trim())return fail('OC_KEY_MISSING');
 if(!Number.isSafeInteger(profile?.id)||profile.id<=0)return fail('OC_ID_INVALID');
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),8000);
 try{
  const r=await fetcher('https://apis.roblox.com/cloud/v2/users/'+profile.id,{headers:{Accept:'application/json','x-api-key':key.trim()},redirect:'manual',signal:controller.signal});
  // Manual redirect mode works on older Workers compatibility dates and never forwards the API key.
  if(r.status>=300&&r.status<400)return fail('OC_REDIRECT_'+r.status);
  if(!r.ok)return fail('OC_HTTP_'+r.status);
  let data;try{data=await r.json()}catch{return fail('OC_INVALID_JSON')}
  const confirmed=parseOpenCloudUser(data,profile.id,username);
  if(!confirmed)return fail('OC_PROFILE_MISMATCH');
  if(diagnostic)diagnostic.reason='OC_OK';
  return {...confirmed,avatar:profile.avatar||null};
 }catch(e){return fail(e?.name==='AbortError'?'OC_TIMEOUT':'OC_NETWORK')}finally{clearTimeout(timer)}
}
// A read-only supplier lookup, never a purchase. Accept only an explicit valid result.
export async function lookupSupplierRoblox(env,username,amount,request=read){
 const key=credential(env.HEXZ_API_KEY);if(key?.mode!=='live')throw Error('supplier_not_connected');
 const cat=await request(key,'/api/v1/catalog?q=Roblox&region=GLOBAL&limit=200');
 if(!cat.ok||!Array.isArray(cat.data?.items)||cat.data.pagination?.next_cursor)throw Error('supplier_catalog_unavailable');
 const offer=selectRobloxOffer(cat.data.items,amount);if(!offer)throw Error('supplier_target_unconfirmed');
 const result=await request(key,'/api/v1/player/validate',{product_id:offer.id,target_payload:{[offer.field]:username}});
 if(!result.ok)throw Error('supplier_lookup_unavailable');
 const d=result.data,p=d?.player;
 if(d?.status==='invalid'&&d.reason==='player_not_found')return null;
 if(d?.status==='unverified'&&d.reason==='not_supported')throw Error('supplier_validation_not_supported');
 if(d?.status!=='valid'||!p||typeof p!=='object')throw Error('supplier_validation_unconfirmed');
 const handle=typeof p.username==='string'?p.username:typeof p.user_name==='string'?p.user_name:username;
 if(handle.toLowerCase()!==username.toLowerCase())throw Error('supplier_username_mismatch');
 const name=[p.name,p.displayName,p.display_name,p.nickname].find(x=>typeof x==='string'&&x.trim());
 if(!name||name.trim().toLowerCase()==='sandbox player')throw Error('supplier_name_missing');
 const rawId=p.user_id??p.id;const id=typeof rawId==='string'&&/^\d{1,15}$/.test(rawId)?Number(rawId):rawId;
 let avatar=null;
 for(const value of [p.avatar,p.avatar_url,p.avatarUrl,p.image_url]){try{const u=new URL(value);if(u.protocol==='https:'&&(u.hostname==='rbxcdn.com'||u.hostname.endsWith('.rbxcdn.com'))&&!u.username&&!u.password){avatar=u.href;break}}catch{}}
 if(!avatar&&Number.isSafeInteger(id)&&id>0){
  const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),4000);
  try{const res=await fetch('https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds='+id+'&size=150x150&format=Png&isCircular=false',{signal:ctrl.signal,redirect:'manual'});if(res.ok){const data=await res.json(),t=data.data?.find(x=>x.targetId===id&&x.state==='Completed'),u=new URL(t?.imageUrl||'');if(u.protocol==='https:'&&(u.hostname==='rbxcdn.com'||u.hostname.endsWith('.rbxcdn.com'))&&!u.username&&!u.password)avatar=u.href}}catch{}finally{clearTimeout(timer)}
 }
 return {id:Number.isSafeInteger(id)&&id>0?id:null,username:handle,name:name.trim().slice(0,120),avatar,explicitUsername:typeof p.username==='string'||typeof p.user_name==='string'};
}
export function combineRobloxIdentity(profile,supplier){
 if(!profile||!supplier||typeof profile.username!=='string'||typeof supplier.username!=='string'||profile.username.toLowerCase()!==supplier.username.toLowerCase()||!Number.isSafeInteger(profile.id)||profile.id<=0)return null;
 if(supplier.id!==null&&supplier.id!==profile.id)return null;
 if(!profile.identityConfirmed&&supplier.id!==profile.id)return null;
 return {id:profile.id,username:profile.username,name:profile.name||supplier.name,avatar:profile.avatar||supplier.avatar,identityConfirmed:true};
}
export async function onRequestPost({request,env}){
 const origin=new URL(request.url).origin;
 if(!['https://thenabijo.pages.dev','https://thenabijostore.com'].includes(origin)||request.headers.get('Origin')!==origin)return reply({error:'Acceso restringido.'},403);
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
  let profile;
  try{profile=await lookupRoblox(username)}catch(e){
   console.warn('roblox_public_lookup_failed',String(e?.message||'').match(/^roblox_http_\d{3}$/)?.[0]||'request_failed');
   stage='supplier_lookup';
   const supplier=await lookupSupplierRoblox(env,username,amount);
   if(supplier?.explicitUsername&&Number.isSafeInteger(supplier.id)&&supplier.id>0)profile={...supplier,identityConfirmed:true};
   else throw Error('supplier_validation_unconfirmed');
  }
  if(!profile)return reply({status:'invalid',message:'No encontramos ese usuario. Revisa el Username Roblox.'});
  const cloudDiagnostic={};
  if(!profile.identityConfirmed)profile=await confirmRobloxOpenCloud(env,profile,username,fetch,cloudDiagnostic)||profile;
  const pid=robloxId(amount);
  if(robloxPilotEnabled(env,false,pid)){
   const diagnostic={};
   const quote=await robloxPreflight(env,robloxProduct(pid),username,undefined,{profile,diagnostic});
   if(quote)return reply({status:'valid',id:quote.accountId,username:quote.username,name:quote.name,avatar:profile.avatar,identityConfirmed:true,checkoutEnabled:true,supplierValidation:quote.supplierValidation,verifierVersion:'rb-20261211-v6'});
   return reply({status:profile.locatedOnly?'located':'valid',...profile,checkoutEnabled:false,verificationReason:!profile.identityConfirmed&&cloudDiagnostic.reason&&cloudDiagnostic.reason!=='OC_OK'?cloudDiagnostic.reason:(diagnostic.reason||'CHECK_UNAVAILABLE'),verifierVersion:'rb-20261211-v6'});
  }
  return reply({status:profile.locatedOnly?'located':'valid',...profile,checkoutEnabled:false,verificationReason:'CHECKOUT_PAUSED',verifierVersion:'rb-20261211-v6'});
 }catch(e){const reason=String(e?.message||'').match(/^(roblox_http_\d{3}|invalid_lookup_response|invalid_search_response|exact_lookup_unavailable|invalid_profile_response|supplier_not_connected|supplier_catalog_unavailable|supplier_target_unconfirmed|supplier_lookup_unavailable|supplier_validation_unconfirmed|supplier_validation_not_supported|supplier_username_mismatch|supplier_name_missing)$/)?.[0]||'request_failed';console.warn('roblox_verify_failure',stage,reason);return reply({error:stage==='rate_limit'?'Verificador temporalmente no disponible. (V02)':'No pudimos comprobar tu cuenta en este momento. Intenta nuevamente. (V04)'},503)}
}
