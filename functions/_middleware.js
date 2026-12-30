import {prepareTransactionalMail,drainTransactionalMail} from './_lib/transactional-mail.js';
import {withSiteSnow} from './_lib/site-snow.js';
import {applyFramePolicy} from './_lib/store-frame.js';
import {closedSession} from './_lib/account-closure.js';
import {maintenanceEnabled} from './_lib/maintenance.js';
import {ownerSession} from './api/ciru.js';
const headers={'Cache-Control':'private, no-store, max-age=0','X-Content-Type-Options':'nosniff','Retry-After':'300','X-Robots-Tag':'noindex, nofollow'};
const page="<!doctype html><html lang=\"es\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>TheNabijoStore | Mantenimiento</title><link rel=\"icon\" href=\"/assets/thenabijo-christmas-icon.png\"><style>*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;background:radial-gradient(ellipse at top,#18395e,#071225 68%);color:#f6f8ff;font:16px system-ui;text-align:center}main{width:100%;max-width:520px;border:1px solid #35557b;border-radius:24px;padding:36px 24px;background:#0d2039;box-shadow:0 20px 60px #0006}img{display:block;width:110px;height:110px;object-fit:contain;border-radius:18px;margin:0 auto 18px}h1{font-size:clamp(26px,6vw,32px);color:#ffd044;margin:0 0 12px}p{margin:0;font-size:17px;line-height:1.6;color:#dbe7ff}a{display:inline-block;color:#a8bce0;font-size:12px;margin-top:24px;text-decoration:none}a:hover,a:focus-visible{text-decoration:underline}</style><main><img src=\"/assets/thenabijo-christmas-icon.png\" alt=\"TheNabijoStore\"><h1>Estamos en mantenimiento</h1><p>Vuelve más adelante.</p><a href=\"/api/auth/login\">Acceso del propietario</a></main></html>";
export async function onRequest(context){
 const {request,env,next}=context;
 const path=new URL(request.url).pathname,method=request.method;
 // Only ledger/payment routes and the existing external monitor wake the mail
 // queue. Ignore failures: receipts must never prevent a payment or delivery.
 const notifyPaths=new Set(['/api/yape/orders','/api/yape/webhook','/api/binance','/api/ciru-sync','/api/ciru','/api/auth/me']);
 const notify=notifyPaths.has(path)&&(method==='POST'||path==='/api/auth/me'||path==='/api/yape/orders');
 const proceed=async()=>{
  let ready=false;
  if(notify)try{ready=await prepareTransactionalMail(env)}catch{}
  const response=await next();
  if(ready&&typeof context.waitUntil==='function')context.waitUntil(drainTransactionalMail(env).catch(()=>{}));
  return response;
 };

 // Reject cross-site browser mutations. External payment and cron webhooks use their own secrets.
 if(path.startsWith('/api/')&&!['GET','HEAD','OPTIONS'].includes(method)&&request.headers.get('Sec-Fetch-Site')==='cross-site'&&!['/api/yape/webhook','/api/ciru-sync'].includes(path))return Response.json({error:'Solicitud de otro sitio no autorizada'},{status:403,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
 // Public static assets do not need database checks; all HTML and transaction APIs remain gated.
 if((method==='GET'||method==='HEAD')&&path.startsWith('/assets/'))return next();
 // Preserve the login flow and authenticated payment notifications.
 if((method==='GET'&&['/api/auth/login','/api/auth/callback','/assets/thenabijo-christmas-icon.png'].includes(path))||(method==='POST'&&['/api/auth/logout','/api/yape/webhook','/api/ciru-sync'].includes(path)))return proceed();
 if(path.startsWith('/api/')&&!['/api/auth/delete-account','/api/auth/password-login','/api/auth/email-send','/api/auth/email-verify','/api/auth/email-complete','/api/auth/google-password-setup','/api/auth/mfa-login'].includes(path)){
  try{if(await closedSession(request,env))return Response.json(path==='/api/auth/me'?{authenticated:false}:{error:'Sesión no disponible. Inicia sesión nuevamente.'},{status:path==='/api/auth/me'?200:401,headers:{'Cache-Control':'no-store'}})}
  catch{return Response.json({error:'No se pudo comprobar la sesión.'},{status:503,headers:{'Cache-Control':'no-store'}})}
 }
 let active,unavailable=false;
 try{active=await maintenanceEnabled(env.DB)}catch{active=true;unavailable=true;}
 if(!active||await ownerSession(request,env)){
  const response=await proceed();
  if(response.headers.get('Content-Type')?.includes('text/html')){
   const copy=new Response(response.body,response);copy.headers.set('Cache-Control','private, no-store, max-age=0');applyFramePolicy(request,copy);copy.headers.set('X-Content-Type-Options','nosniff');if(path!=='/'&&path!=='/index.html')copy.headers.set('X-Robots-Tag','noindex, nofollow');if(!copy.headers.has('Referrer-Policy'))copy.headers.set('Referrer-Policy','strict-origin-when-cross-origin');return withSiteSnow(request,copy);
  }
  return response;
 }
 if(path.startsWith('/api/'))return Response.json(unavailable?{error:'Servicio temporalmente no disponible. No realices pagos.',unavailable:true}:{error:'Tienda en mantenimiento. No realices pagos.',maintenance:true},{status:503,headers});
 const notice=unavailable?page.replace('TheNabijoStore | Mantenimiento','TheNabijoStore | Servicio no disponible').replace('Estamos en mantenimiento','Servicio temporalmente no disponible').replace('Vuelve más adelante.','No se pudo conectar con el servicio. No realices pagos por ahora.'):page;
 return withSiteSnow(request,new Response(method==='HEAD'?null:notice,{status:503,headers:{...headers,'X-Frame-Options':'DENY','Content-Type':'text/html; charset=utf-8'}}));
}


