import {ownerSession} from './ciru.js';
import {read} from './hexz.js';
import {lookupSupplierRoblox,selectRobloxOffer} from './roblox-player.js';
import {robloxAgeGroup,robuxAmount} from '../_lib/roblox-age.js';
const reply=(b,status=200)=>Response.json(b,{status,headers:{'Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow','X-Content-Type-Options':'nosniff'}});
const safe=v=>typeof v==='string'?v.slice(0,150):typeof v==='number'||typeof v==='boolean'?v:null;
export async function onRequestPost({request,env}){
 if(new URL(request.url).origin!=='https://thenabijo.pages.dev'||request.headers.get('Origin')!=='https://thenabijo.pages.dev'||!await ownerSession(request,env))return reply({error:'Acceso restringido.'},403);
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
 try{const profile=await lookupSupplierRoblox(env,username,amount,instrument);return reply({ok:!!profile,profile,trace,charged:false})}
 catch(e){return reply({ok:false,reason:/^supplier_[a-z_]+$/.test(String(e?.message||''))?e.message:'diagnostic_failed',trace,charged:false})}
}
