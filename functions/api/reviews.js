import {isQueenEmail} from '../_lib/vip.js';
export async function onRequestGet({request,env}){
 const reply=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
 const missing=()=>new Response(null,{status:404,headers:{'Cache-Control':'no-store'}});
 if(!env.DB)return reply({error:'Valoraciones no disponibles'},503);
 try{
  const exists=await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('order_ratings','yape_orders','review_publication','review_identity','customer_accounts','customer_emails')").all();
  const tables=new Set(exists.results.map(x=>x.name)),q=new URL(request.url).searchParams;
  if(q.has('photo')){
   const id=q.get('photo');
   if(!env.IMAGES||!/^[a-f0-9-]{36}$/.test(id)||!['order_ratings','yape_orders','review_publication','review_identity'].every(t=>tables.has(t)))return missing();
   const row=await env.DB.prepare("SELECT o.user_id FROM review_identity i JOIN review_publication p ON p.order_id=i.order_id JOIN order_ratings r ON r.order_id=i.order_id JOIN yape_orders o ON o.id=i.order_id WHERE i.public_id=? AND p.visible=1 AND o.status='delivered' AND o.product_id>0").bind(id).first();
   if(!row)return missing();
   const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(row.user_id));
   const key='profiles/'+Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('')+'.jpg';
   const photo=await env.IMAGES.get(key);if(!photo)return missing();
   return new Response(photo.body,{headers:{'Content-Type':'image/jpeg','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin'}});
  }
  if(!tables.has('order_ratings')||!tables.has('yape_orders'))return reply({average:null,total:0,reviews:[],next:null});
  const offset=Number(q.get('offset')||'0');
  if(!Number.isSafeInteger(offset)||offset<0||offset>1000000)return reply({error:'Paginación inválida'},400);
  // Respect the original publication consent and update only the renamed account's public attribution.
  const aliasSQL=tables.has('customer_accounts')?"CASE WHEN lower(trim(i.alias)) IN ('mujer de nabijo','mujer de nabijo :3') AND lower(trim(a.alias))='dey' THEN 'Dey' ELSE i.alias END":"i.alias";
  const accountJoin=(tables.has('customer_accounts')?" LEFT JOIN customer_accounts a ON a.user_id=o.user_id":"")+(tables.has('customer_emails')?" LEFT JOIN customer_emails ce ON ce.user_id=o.user_id":"");
  const emailCol=tables.has('customer_emails')?",ce.email AS account_email":"";
  const listSQL=tables.has('review_identity')?"SELECT r.stars,r.comment,r.rated_at,"+aliasSQL+" AS alias,i.public_id"+emailCol+" FROM order_ratings r JOIN yape_orders o ON o.id=r.order_id JOIN review_publication p ON p.order_id=r.order_id LEFT JOIN review_identity i ON i.order_id=r.order_id"+accountJoin+" WHERE o.status='delivered' AND o.product_id>0 AND p.visible=1 AND (r.comment<>'' OR i.public_id IS NOT NULL) ORDER BY r.rated_at DESC,r.order_id DESC LIMIT 13 OFFSET ?":"SELECT r.stars,r.comment,r.rated_at FROM order_ratings r JOIN yape_orders o ON o.id=r.order_id JOIN review_publication p ON p.order_id=r.order_id WHERE o.status='delivered' AND o.product_id>0 AND p.visible=1 AND r.comment<>'' ORDER BY r.rated_at DESC,r.order_id DESC LIMIT 13 OFFSET ?";
  const result=await env.DB.batch([
   env.DB.prepare("SELECT AVG(r.stars) AS average, COUNT(*) AS total FROM order_ratings r JOIN yape_orders o ON o.id=r.order_id WHERE o.status='delivered' AND o.product_id>0"),
   tables.has('review_publication')?env.DB.prepare(listSQL).bind(offset):env.DB.prepare('SELECT 1 WHERE 0')
  ]);
  const summary=result[0].results[0],rows=result[1].results;
  const reviews=await Promise.all(rows.slice(0,12).map(async ({stars,comment,rated_at,alias,public_id,account_email})=>({stars,comment,rated_at,alias:['mujer de nabijo','mujer de nabijo :3'].includes(String(alias||'').trim().toLowerCase())&&await isQueenEmail(account_email)?'Dey':alias||null,photo:public_id?'/api/reviews?photo='+public_id:null})));
  return reply({average:summary.average,total:summary.total,reviews,next:rows.length>12?offset+12:null});
 }catch(e){console.error('Public ratings unavailable',e?.name);return reply({error:'Valoraciones no disponibles'},503)}
}
