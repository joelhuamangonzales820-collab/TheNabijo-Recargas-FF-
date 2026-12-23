import {ownerSession} from './ciru.js';
import {read} from './hexz.js';
import {lookupRoblox,lookupSupplierRoblox,selectRobloxOffer} from './roblox-player.js';
import {robloxAgeGroup,robuxAmount} from '../_lib/roblox-age.js';
const reply=(b,status=200)=>Response.json(b,{status,headers:{'Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow','X-Content-Type-Options':'nosniff'}});
const safe=v=>typeof v==='string'?v.slice(0,150):typeof v==='number'||typeof v==='boolean'?v:null;
export async function onRequestPost({request,env}){
 if(!['https://thenabijo.pages.dev','https://thenabijostore.com'].includes(new URL(request.url).origin)||(!['https://thenabijo.pages.dev','https://thenabijostore.com'].includes(new URL(request.url).origin)||request.headers.get('Origin')!==new URL(request.url).origin)||!await ownerSession(request,env))return reply({error:'Acceso restringido.'},403);
 let b;try{const raw=await request.text();if(raw.length>512)throw Error();b=JSON.parse(raw)}catch{return reply({error:'Solicitud inválida.'},400)}
 const username=typeof b?.username==='string'?b.username.trim():'',amount=b?.amount;
 if(!/^[A-Za-z0-9_]{3,20}$/.test(username)||![100,400,800,1500,2500,4500].includes(amount))return reply({error:'Usuario o paquete inválido.'},400);
 const trace=[];
 const instrument=async(key,path,body)=>{
  const result=await read(key,path,body);
  const step={stage:path.includes('/catalog?')?'catalog':'validation',ok:result.ok,http:result.http??null,error:result.error??null,requestId:result.requestId??null};
  if(step.stage==='catalog'&&result.ok){
   const items=Array.isArray(result.data?.items)?result.data.items:[];
   step.total=items.length;step.hasMore=!!result.data?.pagination?.next_cursor;
   step.selected=selectRobloxOffer(items,amount);
   step.offers=items.filter(p=>p&&p.region==='GLOBAL'&&robloxAgeGroup(p.name,p.section)!=='u18').slice(0,35).map(p=>({name:safe(p.name),family_id:safe(p.family_id),family_name:safe(p.family_name),section:safe(p.section),age:robloxAgeGroup(p.name,p.section),amount:robuxAmount(p.name),sku:safe(p.sku),product_id:safe(p.product_id),requires_target:safe(p.requires_target),target_fields:Array.isArray(p.target_fields)?p.target_fields.slice(0,8).map(f=>typeof f==='string'?safe(f):{key:safe(f?.key),name:safe(f?.name),label:safe(f?.label),type:safe(f?.type)}):null,fields:Object.keys(p).slice(0,45)}));
  }
  if(step.stage==='validation'){step.sentField=Object.keys(body?.target_payload||{});if(result.ok){step.status=safe(result.data?.status);step.reason=safe(result.data?.reason);step.responseFields=Object.keys(result.data||{}).slice(0,35);step.playerFields=Object.keys(result.data?.player||{}).slice(0,35)}}
  trace.push(step);return result;
 };
 const officialTrace=[];
 const officialFetch=async(url,options={})=>{
  const u=new URL(url),step={host:u.hostname,method:options.method||'GET',route:u.pathname.replace(/\d{3,}/g,':id')};
  officialTrace.push(step);
  try{
   const response=await fetch(url,options);
   step.http=response.status;step.contentType=(response.headers.get('content-type')||'').slice(0,100);
   if(response.status>=300&&response.status<400){try{const target=new URL(response.headers.get('location')||'',url);step.redirectHost=target.hostname;step.redirectPath=target.pathname.replace(/\d{3,}/g,':id')}catch{}}
   if(step.contentType.includes('json')){try{const j=await response.clone().json();step.keys=Object.keys(j||{}).slice(0,20);if(Array.isArray(j?.data)){step.count=j.data.length;step.exact=j.data.some(x=>typeof x?.name==='string'&&x.name.toLowerCase()===username.toLowerCase())}if(Array.isArray(j?.errors))step.errors=j.errors.slice(0,3).map(e=>({code:safe(e?.code),message:safe(e?.message)}))}catch{step.parseFailed=true}}
   return response;
  }catch(e){step.error=e?.name==='AbortError'?'timeout':'network_error';throw e}
 };
 const [official,supplier]=await Promise.allSettled([lookupRoblox(username,officialFetch),lookupSupplierRoblox(env,username,amount,instrument)]);
 const reason=result=>result.status==='rejected'&&/^[a-z_0-9]+$/.test(String(result.reason?.message||''))?String(result.reason.message).slice(0,100):result.status==='rejected'?'lookup_failed':result.value?null:'not_found';
 return reply({ok:!!(official.status==='fulfilled'&&official.value||supplier.status==='fulfilled'&&supplier.value),official:{profile:official.status==='fulfilled'?official.value:null,reason:reason(official),trace:officialTrace},supplier:{profile:supplier.status==='fulfilled'?supplier.value:null,reason:reason(supplier),trace:trace.map(({offers,...step})=>step)},charged:false});
}
