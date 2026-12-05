import {ownerSession} from './ciru.js';
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
const BASE='https://api.sixolabs.com/v1';
async function query(env,path){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),10000);
 try{
 const r=await fetch(BASE+path,{headers:{Authorization:'Bearer '+env.SIXOLABS_API_KEY,Accept:'application/json'},redirect:'error',signal:controller.signal});
 const j=await r.json();
 if(!r.ok||j.status!==true)return {ok:false,http:r.status,error:typeof j.error==='string'&&/^[A-Z_]{1,80}$/.test(j.error)?j.error:'PROVIDER_ERROR'};
 return {ok:true,data:j.data,currency:j.currency};
 }catch{return {ok:false,error:'CONNECTION_ERROR'}}finally{clearTimeout(timer)}
}
export async function onRequest({request,env}){
 if(new URL(request.url).origin!=='https://thenabijo.pages.dev'||!await ownerSession(request,env))return json({error:'Acceso restringido al propietario'},403);
 if(request.method!=='GET')return json({error:'Método no permitido'},405);
 if(!env.SIXOLABS_API_KEY||String(env.SIXOLABS_API_URL||'').replace(/\/$/,'')!==BASE)return json({connected:false,error:'Configuración de Sixolabs pendiente'},503);
 const me=await query(env,'/me');
 if(!me.ok)return json({connected:false,...me},502);
 const [catalog,stock]=await Promise.all([query(env,'/products'),query(env,'/products/stock')]);
 return json({connected:true,store:{name:me.data?.store?.name,currency:me.data?.store?.currency,wallet:me.data?.store?.wallet},balance:me.data?.customer?.balance,permissions:me.data?.license?.permissions,rateLimit:me.data?.license?.rateLimit,expiresAt:me.data?.license?.expiresAt,catalog:catalog.ok?{ok:true,currency:catalog.currency,products:Array.isArray(catalog.data)?catalog.data.map(p=>({id:p.id,name:p.name,category:p.category,type:p.type,delivery:p.delivery,price:p.price,available:p.available,purchase:p.purchase,fields:p.fields,reservationOnly:p.reservation?.only===true})):[]}:catalog,stock:stock.ok?{ok:true,data:stock.data}:stock,dispatchEnabled:false});
}
