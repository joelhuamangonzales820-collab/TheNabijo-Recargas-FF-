import {catalog} from './catalog.js';
const BASE='https://cirustore-api.cirustore-api.workers.dev/v1';
const MESSAGE='Gracias por tu compra con TheNabijo';
const ORIGIN='https://thenabijo.pages.dev';
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const un64=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(s.length/4)*4,'=')),c=>c.charCodeAt(0));
async function admin(request,env){
 try{if(!env.SESSION_SECRET||env.SESSION_SECRET.length<32||!env.ADMIN_EMAIL)return false;const token=request.headers.get('Cookie')?.split(';').map(x=>x.trim()).find(x=>x.startsWith('session='))?.slice(8);const [p,h,...rest]=token.split('.'),enc=new TextEncoder(),key=await crypto.subtle.importKey('raw',enc.encode(env.SESSION_SECRET),{name:'HMAC',hash:'SHA-256'},false,['verify']);if(rest.length||!await crypto.subtle.verify('HMAC',key,un64(h),enc.encode(p)))return false;const u=JSON.parse(new TextDecoder().decode(un64(p)));return u.exp>Date.now()&&typeof u.email==='string'&&u.email.toLowerCase()===env.ADMIN_EMAIL.trim().toLowerCase()}catch{return false}
}
async function ciru(env,path,body){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),25000);
 try{const r=await fetch(BASE+path,{method:body?'POST':'GET',headers:{'X-API-Key':env.CIRU_API_KEY,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined,redirect:'manual',signal:controller.signal});let data;try{data=await r.json()}catch{throw Error('Respuesta no JSON de CiruStore')};if(!r.ok||data?.ok!==true)throw Error('CiruStore rechazó la solicitud (HTTP '+r.status+')');return data}finally{clearTimeout(timer)}
}
export async function onRequest({request,env}){
 if(new URL(request.url).origin!==ORIGIN||!await admin(request,env))return json({error:'Acceso restringido'},403);
 if(!env.DB||!env.CIRU_API_KEY)return json({error:'Falta DB o CIRU_API_KEY'},503);
 try{
  await env.DB.batch([
   env.DB.prepare("CREATE TABLE IF NOT EXISTS ciru_mapping (product_id INTEGER PRIMARY KEY, provider_id TEXT NOT NULL, quantity INTEGER NOT NULL CHECK(quantity>0), max_cost INTEGER NOT NULL CHECK(max_cost>0))"),
   env.DB.prepare("CREATE TABLE IF NOT EXISTS ciru_dispatch (order_id TEXT PRIMARY KEY, reference TEXT NOT NULL UNIQUE, provider_id TEXT NOT NULL, quantity INTEGER NOT NULL, state TEXT NOT NULL, remote_id TEXT, remote_state TEXT, updated INTEGER NOT NULL)")
  ]);
  const eligible=(await catalog(env.DB)).filter(p=>p.active===1&&['passes','evo'].includes(p.category));
  const q=new URL(request.url).searchParams;
  if(request.method==='GET'){
   const view=q.get('view')||'setup';
   if(view==='products')return json(await ciru(env,'/productos'));
   if(view==='balance')return json(await ciru(env,'/saldo'));
   if(view==='status'){
    const id=q.get('orderId')||'',row=await env.DB.prepare('SELECT * FROM ciru_dispatch WHERE order_id=?').bind(id).first();
    if(!row?.remote_id)return json({error:'No existe identificador confirmado en el proveedor. Reconciliar por referencia antes de repetir.'},409);
    const result=await ciru(env,'/pedidos/'+encodeURIComponent(row.remote_id));
    return json({dispatch:row,provider:result});
   }
   const mappings=(await env.DB.prepare('SELECT * FROM ciru_mapping').all()).results;
   const exists=await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='yape_orders'").first();
   const paid=exists?(await env.DB.prepare("SELECT o.id,o.product_id,o.product_name,o.player_id,o.cents,d.state,d.remote_id,d.reference FROM yape_orders o LEFT JOIN ciru_dispatch d ON d.order_id=o.id WHERE o.status='paid' AND o.product_id>0 ORDER BY o.created DESC LIMIT 100").all()).results:[];
   return json({message:MESSAGE,live:false,eligible:eligible.map(({id,name,cents,category})=>({id,name,cents,category})),mappings,paid});
  }
  if(request.method!=='POST'||request.headers.get('Origin')!==ORIGIN)return json({error:'Solicitud no autorizada'},403);
  const raw=await request.text();if(raw.length>4000)return json({error:'Solicitud demasiado larga'},400);
  const b=JSON.parse(raw);
  if(b.action==='map'){
   const p=eligible.find(x=>x.id===b.productId);
   if(!p||typeof b.providerId!=='string'||!/^[A-Za-z0-9_-]{1,80}$/.test(b.providerId)||!Number.isSafeInteger(b.quantity)||b.quantity<1||b.quantity>10000||!Number.isSafeInteger(b.maxCost)||b.maxCost<1||b.maxCost>p.cents)return json({error:'Mapeo o límite de costo inválido'},400);
   await env.DB.prepare("INSERT INTO ciru_mapping VALUES(?,?,?,?) ON CONFLICT(product_id) DO UPDATE SET provider_id=excluded.provider_id,quantity=excluded.quantity,max_cost=excluded.max_cost").bind(p.id,b.providerId,b.quantity,b.maxCost).run();
   return json({ok:true});
  }
  // No debit is permitted until the exact gift-message field, product format and final provider states are verified.
  return json({error:'Envíos reales bloqueados: falta confirmar el contrato de personalización y estados de CiruStore.'},409);
 }catch(e){return json({error:e?.name==='AbortError'?'CiruStore no respondió a tiempo.':'No se pudo completar la operación de CiruStore.'},502)}
}
