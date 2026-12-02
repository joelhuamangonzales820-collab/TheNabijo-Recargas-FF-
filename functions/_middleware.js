import {maintenanceEnabled} from './_lib/maintenance.js';
import {ownerSession} from './api/ciru.js';
const headers={'Cache-Control':'private, no-store, max-age=0','X-Content-Type-Options':'nosniff','Retry-After':'300','X-Robots-Tag':'noindex, nofollow'};
const page='<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>TheNabijo Store | Mantenimiento</title><style>*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;background:radial-gradient(ellipse at top,#18395e,#071225 68%);color:#f6f8ff;font:16px system-ui;text-align:center}main{max-width:510px;border:1px solid #35557b;border-radius:26px;padding:38px 24px;background:#0d2039;box-shadow:0 20px 80px #0006}img{width:72px;height:72px;object-fit:contain;border-radius:18px}h1{font-size:clamp(26px,6vw,38px);color:#ffd044;margin:16px 0}p{line-height:1.6;color:#d0dcec}a{display:inline-block;color:#d0dcec;font-size:13px;margin-top:24px}button{border:1px solid #ffe19c;border-radius:12px;background:#ffd044;color:#122137;padding:12px 20px;font:700 15px system-ui;cursor:pointer}</style><main><img src="/assets/thenabijo-christmas-icon.png" alt="TheNabijo Store"><p>TheNabijo Store</p><h1>Estamos en mantenimiento</h1><p>Estamos realizando mejoras para brindarte una mejor experiencia. Las compras están temporalmente pausadas.</p><p>Si ya realizaste un pago, no lo repitas.</p><button type="button" onclick="location.reload()">Volver a intentar</button><div><a href="/api/auth/login">Acceso del propietario</a></div></main></html>';
export async function onRequest(context){
 const {request,env,next}=context;
 const path=new URL(request.url).pathname,method=request.method;
 // Preserve only the login flow, the public logo, and authenticated payment notifications.
 if((method==='GET'&&['/api/auth/login','/api/auth/callback','/assets/thenabijo-christmas-icon.png'].includes(path))||(method==='POST'&&['/api/auth/logout','/api/yape/webhook'].includes(path)))return next();
 let active;
 try{active=await maintenanceEnabled(env.DB)}catch{active=true;}
 if(!active||await ownerSession(request,env)){
  const response=await next();
  if(response.headers.get('Content-Type')?.includes('text/html')){
   const copy=new Response(response.body,response);copy.headers.set('Cache-Control','private, no-store, max-age=0');return copy;
  }
  return response;
 }
 if(path.startsWith('/api/'))return Response.json({error:'Tienda en mantenimiento. No realices pagos.',maintenance:true},{status:503,headers});
 return new Response(method==='HEAD'?null:page,{status:503,headers:{...headers,'Content-Type':'text/html; charset=utf-8'}});
}
