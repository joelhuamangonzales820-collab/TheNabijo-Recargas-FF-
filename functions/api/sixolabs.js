import {catalog as localCatalog,stockState} from './catalog.js';
import {ownerSession,sixoBackupEnabled,setSixoBackup,supplierDiagnostics} from './ciru.js';
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
const BASE='https://api.sixolabs.com/v1';
async function query(env,path){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),10000);
 try{
 const r=await fetch(BASE+path,{headers:{Authorization:'Bearer '+env.SIXOLABS_API_KEY,Accept:'application/json'},redirect:'manual',signal:controller.signal});
 if(r.status>=300&&r.status<400)return {ok:false,http:r.status,error:'PROVIDER_REDIRECT'};
 let j;try{j=await r.json()}catch{return {ok:false,http:r.status,error:'NON_JSON_RESPONSE'}};
 if(!j||typeof j!=='object')return {ok:false,http:r.status,error:'INVALID_RESPONSE'};
 if(!r.ok||j.status!==true)return {ok:false,http:r.status,error:typeof j.error==='string'&&/^[A-Z_]{1,80}$/.test(j.error)?j.error:'PROVIDER_ERROR'};
 return {ok:true,data:j.data,currency:j.currency};
 }catch(e){return {ok:false,error:controller.signal.aborted?'PROVIDER_TIMEOUT':e?.name==='TypeError'?'NETWORK_FETCH_FAILED':'CONNECTION_ERROR'}}finally{clearTimeout(timer)}
}
export async function onRequest({request,env}){
 if(new URL(request.url).origin!=='https://thenabijo.pages.dev'||!await ownerSession(request,env))return json({error:'Acceso restringido al propietario'},403);
 if(request.method==='POST'){
  if(request.headers.get('Origin')!=='https://thenabijo.pages.dev')return json({error:'Origen inválido'},403);
  const raw=await request.text();if(raw.length>256)return json({error:'Solicitud inválida'},400);
  let body;try{body=JSON.parse(raw)}catch{return json({error:'Solicitud inválida'},400)}
  if(typeof body?.backupEnabled!=='boolean')return json({error:'Estado inválido'},400);
  await setSixoBackup(env.DB,body.backupEnabled);return json({ok:true,backupEnabled:body.backupEnabled});
 }
 if(request.method!=='GET')return json({error:'Método no permitido'},405);
 if(!env.SIXOLABS_API_KEY||String(env.SIXOLABS_API_URL||'').replace(/\/$/,'')!==BASE)return json({connected:false,error:'Configuración de Sixolabs pendiente'},503);
 if(new URL(request.url).searchParams.get('diagnostics')==='1'){const items=await localCatalog(env.DB);return json({...(await supplierDiagnostics(env,items.filter(x=>x.active===1))),pausedGroups:[...await stockState(env.DB)]});}
 const me=await query(env,'/me');
 if(!me.ok)return json({connected:false,...me},502);
 const [catalog,stock]=await Promise.all([query(env,'/products'),query(env,'/products/stock')]);
 return json({connected:true,store:{name:me.data?.store?.name,currency:me.data?.store?.currency,wallet:me.data?.store?.wallet},balance:me.data?.customer?.balance,permissions:me.data?.license?.permissions,rateLimit:me.data?.license?.rateLimit,expiresAt:me.data?.license?.expiresAt,catalog:catalog.ok?{ok:true,currency:catalog.currency,products:Array.isArray(catalog.data)?catalog.data.map(p=>({id:p.id,name:p.name,category:p.category,type:p.type,delivery:p.delivery,price:p.price,available:p.available,purchase:p.purchase,fields:p.fields,reservationOnly:p.reservation?.only===true})):[]}:catalog,stock:stock.ok?{ok:true,data:stock.data}:stock,backupEnabled:await sixoBackupEnabled(env.DB),dispatchEnabled:me.data?.license?.permissions?.includes('orders:create')===true});
}
