import {autoSchema,tryAutoApprove,sweepUnmatchedReviews,sweepVerifiedPayments} from '../../_lib/yape-auto.js';
import {processSupplierQueue} from '../ciru.js';
export async function onRequestPost({request,env,waitUntil}){
const reply=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
if(!env.YAPE_WEBHOOK_SECRET||env.YAPE_WEBHOOK_SECRET.length<32||!env.DB)return reply({error:'Webhook no configurado'},503);
const enc=new TextEncoder(),hash=async s=>new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(s)));
const supplied=request.headers.get('X-Webhook-Secret')||'';
if(!supplied||supplied.length>1024)return reply({error:'No autorizado'},401);
const a=await hash(supplied),b=await hash(env.YAPE_WEBHOOK_SECRET);let diff=0;for(let i=0;i<a.length;i++)diff|=a[i]^b[i];if(diff)return reply({error:'No autorizado'},401);
try{
// Bound bytes before allocating a body, including chunked requests without Content-Length.
const maxBytes=16000,declared=Number(request.headers.get('Content-Length')||0);
if(!Number.isFinite(declared)||declared<0||declared>maxBytes)return reply({error:'Mensaje demasiado largo'},413);
let raw='';if(request.body){
 const reader=request.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>maxBytes){await reader.cancel();return reply({error:'Mensaje demasiado largo'},413)}raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}
 catch{return reply({error:'Mensaje inválido'},400)}finally{reader.releaseLock()}
}
if(raw.length>4000)return reply({error:'Mensaje demasiado largo'},400);
const work=task=>waitUntil(task.catch(e=>console.error('Ciru queue operation failed',e?.name)));
const reconcile=async()=>{
 const results=await Promise.allSettled([sweepVerifiedPayments(env,work),processSupplierQueue(env)]);
 await sweepUnmatchedReviews(env);
 return results;
};
let message=raw;
const contentType=(request.headers.get('Content-Type')||'').toLowerCase();
let heartbeat=raw.trim()==='heartbeat';
if(!heartbeat&&contentType.includes('application/json')){
 let payload;
 try{payload=JSON.parse(raw)}catch{return reply({error:'JSON inválido',code:'INVALID_JSON'},400)}
 heartbeat=payload?.action==='heartbeat';
 message=payload?.message;
}
if(heartbeat){
 // Accept the plain-text heartbeat as well as JSON, only after secret verification.
 try{
  await env.DB.batch([
   env.DB.prepare("CREATE TABLE IF NOT EXISTS yape_heartbeat (id INTEGER PRIMARY KEY CHECK(id=1), received INTEGER NOT NULL)"),
   env.DB.prepare("INSERT INTO yape_heartbeat(id,received) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET received=excluded.received").bind(Date.now())
  ]);
 }catch(e){console.error('Yape heartbeat persistence failed',e?.name);return reply({error:'No se pudo guardar la señal',code:'HEARTBEAT_DB'},503)}
 work(reconcile());
 return reply({ok:true,mode:'heartbeat',scheduled:true});
}
if(typeof message!=='string')return reply({error:'Mensaje inválido'},400);
const m=message.normalize('NFC').match(/te envi[oó] un pago por S\/\s*(\d{1,7}(?:[.,]\d{1,2})?)\s*\.\s*El c[oó]d\. de seguridad es:\s*(\d{3})(?!\d)/i);
if(!m)return reply({error:'Formato de notificación no reconocido'},422);
const cents=Math.round(Number(m[1].replace(',','.'))*100);if(cents<=0)return reply({error:'Importe inválido'},400);
const fingerprint=Array.from(await hash(message.trim().replace(/\s+/g,' ')),x=>x.toString(16).padStart(2,'0')).join('');
await env.DB.prepare('CREATE TABLE IF NOT EXISTS yape_inbox (id TEXT PRIMARY KEY, cents INTEGER NOT NULL, code TEXT NOT NULL, received INTEGER NOT NULL, status TEXT NOT NULL DEFAULT \'review\')').run();
const result=await env.DB.prepare('INSERT OR IGNORE INTO yape_inbox(id,cents,code,received) VALUES(?,?,?,?)').bind(fingerprint,cents,m[2],Date.now()).run();
let approved=false;
try{await autoSchema(env.DB);approved=await tryAutoApprove(env,null,fingerprint,work)}catch(e){console.error('Yape automatic reconciliation failed',e?.name)}
work(reconcile());
return reply({ok:true,registered:result.meta.changes===1,mode:approved?'automatic':'review',amountCent:cents});
}catch{return reply({error:'No se pudo registrar la notificación'},503)}
}