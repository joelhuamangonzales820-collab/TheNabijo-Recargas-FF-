import {ensureProfiles} from './customer-profile.js';
import {ensureBirthdays} from './birthdays.js';
const json=(o,status=200)=>Response.json(o,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
const categories=['accounts','purchases','fraud'];
export function notificationQueries(names,uid,now){
 const since=now-30*86400000,groups={accounts:[],purchases:[],fraud:[]};
 const add=(key,sql,args)=>groups[key].push({sql,args});
 const customer="COALESCE(a.alias,NULLIF(a.name,''),'Cliente')";
 add('accounts',"SELECT 'customer:'||a.user_id AS id,'customer' AS kind,"+customer+" AS customer,'' AS detail,NULL AS cents,a.registered_at AS occurred FROM customer_accounts a WHERE a.registered_at>=? AND a.user_id<>?",[since,uid]);
 // Compute birthdays using ordinary date comparisons, rather than a recursive SQL CTE.
 if(names.has('birthday_profiles')){
 const today=new Date(now-18000000);const dates=Array.from({length:30},(_,i)=>new Date(today.getTime()-i*86400000).toISOString().slice(0,10));
 const days=dates.map(()=> 'SELECT ? AS day').join(' UNION ALL ');
 add('accounts',"SELECT 'birthday:'||b.user_id||':'||substr(d.day,1,4) AS id,'birthday' AS kind,"+customer+" AS customer,d.day AS detail,NULL AS cents,CAST(strftime('%s',d.day||' 05:00:00') AS INTEGER)*1000 AS occurred FROM birthday_profiles b JOIN customer_accounts a ON a.user_id=b.user_id JOIN ("+days+") d ON (substr(b.birth_date,6)=substr(d.day,6) OR (substr(b.birth_date,6)='02-29' AND substr(d.day,6)='03-01' AND strftime('%m-%d',date(d.day,'-1 day'))='02-28')) WHERE b.recorded_at<CAST(strftime('%s',d.day||' 05:00:00') AS INTEGER)*1000+86400000 AND a.user_id<>?",[...dates,uid]);
 }
 if(names.has('birthday_claims'))add('accounts',"SELECT 'claim:'||c.user_id||':'||c.year AS id,'claim' AS kind,"+customer+" AS customer,'' AS detail,NULL AS cents,c.requested_at AS occurred FROM birthday_claims c LEFT JOIN customer_accounts a ON a.user_id=c.user_id WHERE c.requested_at>=? AND c.status='pending'",[since]);
 if(names.has('yape_orders')){
 // Mirror the checkout amount reservation, including paid orders whose 15-minute window is still open.
 const reservationFilter="o.expires>=?"+(names.has('yape_cancel_audit')?" AND NOT EXISTS(SELECT 1 FROM yape_cancel_audit ca WHERE ca.order_id=o.id AND ca.cancelled_at<?)":"");
 add('purchases',"SELECT 'reservation:'||o.id AS id,'reservation' AS kind,"+customer+" AS customer,o.product_name||' · '+CASE o.status WHEN 'awaiting' THEN 'Esperando pago' WHEN 'review' THEN 'En revisión' WHEN 'paid' THEN 'Pago confirmado' WHEN 'delivered' THEN 'Entregado' ELSE o.status END||' · Importe reservado hasta '||strftime('%H:%M:%S',o.expires/1000,'unixepoch','-5 hours')||' (hora Perú)' AS detail,o.cents AS cents,o.created AS occurred FROM yape_orders o LEFT JOIN customer_accounts a ON a.user_id=o.user_id WHERE "+reservationFilter,names.has('yape_cancel_audit')?[now,now]:[now]);

 add('purchases',"SELECT 'review:'||o.id AS id,'review' AS kind,"+customer+" AS customer,o.product_name AS detail,o.cents AS cents,o.submitted AS occurred FROM yape_orders o LEFT JOIN customer_accounts a ON a.user_id=o.user_id WHERE o.status='review' AND o.submitted>=?",[since]);
 const joins=(names.has('yape_approval_audit')?' LEFT JOIN yape_approval_audit p ON p.order_id=o.id':'')+(names.has('yape_auto_audit')?' LEFT JOIN yape_auto_audit ap ON ap.order_id=o.id':'');
 const paid='COALESCE('+(names.has('yape_approval_audit')?'p.approved_at,':'')+(names.has('yape_auto_audit')?'ap.approved_at,':'')+'o.submitted,o.created)';
 const verification="CASE WHEN 1=0 THEN '' "+(names.has('yape_auto_audit')?"WHEN ap.payment_id=o.payment_id THEN 'Verificado por MacroDroid' ":"")+(names.has('yape_approval_audit')?"WHEN p.payment_id=o.payment_id THEN 'Verificado manualmente' ":"")+"ELSE 'Método de verificación no registrado' END";
 add('purchases',"SELECT 'purchase:'||o.id AS id,'purchase' AS kind,"+customer+" AS customer,o.product_name AS detail,o.cents AS cents,"+paid+" AS occurred FROM yape_orders o LEFT JOIN customer_accounts a ON a.user_id=o.user_id"+joins+" WHERE o.product_id>0 AND o.status IN ('paid','delivered') AND "+paid+">=?",[since]);
 add('purchases',"SELECT 'topup:'||o.id AS id,'topup' AS kind,"+customer+" AS customer,('Saldo acreditado por Yape · '||"+verification+") AS detail,o.cents AS cents,"+paid+" AS occurred FROM yape_orders o LEFT JOIN customer_accounts a ON a.user_id=o.user_id"+joins+" WHERE o.product_id=0 AND o.status='paid' AND o.payment_id IS NOT NULL AND o.cents>0 AND "+paid+">=?",[since]);
 if(names.has('yape_cancel_audit'))add('fraud',"SELECT 'fraud:'||o.id AS id,'fraud' AS kind,"+customer+" AS customer,o.product_name||' · '||c.reason AS detail,o.cents AS cents,c.cancelled_at AS occurred FROM yape_cancel_audit c JOIN yape_orders o ON o.id=c.order_id LEFT JOIN customer_accounts a ON a.user_id=o.user_id WHERE o.status='cancelled' AND c.cancelled_at>=? AND (c.admin_id IN ('system:invalid-code','system:amount-mismatch')"+(names.has('yape_fraud_cancel_audit')?' OR EXISTS(SELECT 1 FROM yape_fraud_cancel_audit f WHERE f.order_id=o.id)':'')+")"+(names.has('royal_test_orders')?' AND NOT EXISTS(SELECT 1 FROM royal_test_orders t WHERE t.order_id=o.id)':'') ,[since]);
 }
 return groups;
}
function feed(q,uid){return {sql:"SELECT e.*,CASE WHEN rr.event_id IS NULL THEN 1 ELSE 0 END AS unread FROM ("+q.sql+") e LEFT JOIN admin_notification_reads rr ON rr.admin_id=? AND rr.event_id=e.id WHERE NOT EXISTS (SELECT 1 FROM admin_notification_dismissals d WHERE d.admin_id=? AND d.event_id=e.id)",args:[...q.args,uid,uid]}}
// Independent fast write; no feed queries or birthday schema required.
export async function dismissAdminNotification(r,db,u){
 if(!db)return json({error:'Base de datos no disponible'},503);
 if(r.method!=='POST')return json({error:'Método no permitido'},405);
 let x;try{const raw=await r.text();if(raw.length>1024)throw Error();x=JSON.parse(raw)}catch{return json({error:'Solicitud inválida'},400)}
 const id=x?.id;
 if(typeof id!=='string'||id.length>300||! /^(customer|birthday|claim|review|purchase|topup|reservation|fraud):.+$/.test(id))return json({error:'Aviso inválido'},400);
 try{
 await db.prepare('CREATE TABLE IF NOT EXISTS admin_notification_dismissals (admin_id TEXT NOT NULL,event_id TEXT NOT NULL,dismissed_at INTEGER NOT NULL,PRIMARY KEY(admin_id,event_id))').run();
 await db.prepare('INSERT OR IGNORE INTO admin_notification_dismissals(admin_id,event_id,dismissed_at) VALUES(?,?,?)').bind(u.sub,id,Date.now()).run();
 const saved=await db.prepare('SELECT 1 AS saved FROM admin_notification_dismissals WHERE admin_id=? AND event_id=?').bind(u.sub,id).first();
 return saved?json({ok:true,dismissed:id}):json({error:'No se confirmó la eliminación'},503);
 }catch(e){console.error('Dismiss notification failed',e?.name);return json({error:'No se pudo guardar la eliminación'},503)}
}
export async function adminNotifications(r,db,u){
 if(!db)return json({error:'Base de datos no disponible'},503);
 if(!['GET','POST'].includes(r.method))return json({error:'Método no permitido'},405);
 // Acknowledging displayed events must not depend on expensive feed queries.
 if(r.method==='POST'){
  let payload;try{const raw=await r.clone().text();if(raw.length>65536)throw Error();payload=JSON.parse(raw)}catch{return json({error:'Solicitud inválida'},400)}
  if(payload?.ids!==undefined){
   const ids=payload.ids;
   if(!Array.isArray(ids)||!ids.length||ids.length>150||ids.some(id=>typeof id!=='string'||id.length>300||! /^(customer|birthday|claim|review|purchase|topup|reservation|fraud):.+$/.test(id))||Object.keys(payload).length!==1)return json({error:'Avisos inválidos'},400);
   const unique=[...new Set(ids)],now=Date.now();
   try{
    await db.prepare('CREATE TABLE IF NOT EXISTS admin_notification_reads (admin_id TEXT NOT NULL,event_id TEXT NOT NULL,read_at INTEGER NOT NULL,PRIMARY KEY(admin_id,event_id))').run();
    const writes=[];
    for(let i=0;i<unique.length;i+=25){
     const chunk=unique.slice(i,i+25);
     writes.push(db.prepare('INSERT OR IGNORE INTO admin_notification_reads(admin_id,event_id,read_at) VALUES '+chunk.map(()=>'(?,?,?)').join(',')).bind(...chunk.flatMap(id=>[u.sub,id,now])));
    }
    await db.batch(writes);
    return json({ok:true,readIds:unique});
   }catch(e){console.error('Notification read failed',e?.name);return json({error:'No se pudo guardar la lectura de los avisos. Reintenta.'},503)}
  }
 }
 await ensureProfiles(db);await ensureBirthdays(db);
 await db.prepare('CREATE TABLE IF NOT EXISTS admin_notification_reads (admin_id TEXT NOT NULL,event_id TEXT NOT NULL,read_at INTEGER NOT NULL,PRIMARY KEY(admin_id,event_id))').run();
 await db.prepare('CREATE TABLE IF NOT EXISTS admin_notification_dismissals (admin_id TEXT NOT NULL,event_id TEXT NOT NULL,dismissed_at INTEGER NOT NULL,PRIMARY KEY(admin_id,event_id))').run();
 const now=Date.now(),names=new Set((await db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all()).results.map(x=>x.name)),groups=notificationQueries(names,u.sub,now);
 let request=null;
 if(r.method==='POST'){
 try{const raw=await r.text();if(raw.length>20000)throw Error();request=JSON.parse(raw)}catch{return json({error:'Solicitud inválida'},400)}
 if(request?.dismiss!==undefined){
 if(typeof request.dismiss!=='string'||request.dismiss.length>300||! /^(customer|birthday|claim|review|purchase|topup|reservation|fraud):.+$/.test(request.dismiss)||request.all!==undefined||request.category!==undefined)return json({error:'Aviso inválido'},400);
 // A dismissal is scoped to the signed-in administrator. Persist even if the
 // underlying event just changed status; never touch the actual source record.
 try{
 await db.prepare("INSERT OR IGNORE INTO admin_notification_dismissals(admin_id,event_id,dismissed_at) VALUES(?,?,?)").bind(u.sub,request.dismiss,now).run();
 const saved=await db.prepare("SELECT 1 AS saved FROM admin_notification_dismissals WHERE admin_id=? AND event_id=?").bind(u.sub,request.dismiss).first();
 if(!saved)throw Error('Dismissal not saved');
 }catch(e){console.error('Notification dismissal failed',String(e?.message||e));return json({error:'No se pudo eliminar el aviso'},503)}
 }else if(request?.all!==true||request.category!==undefined&&!categories.includes(request.category))return json({error:'Categoría inválida'},400);
 }
 const requested=Number(new URL(r.url).searchParams.get('limit')||50);
 const limit=Number.isSafeInteger(requested)?Math.min(500,Math.max(50,requested)):50;
 const counts={},events=[],errors={};let unread=0;
 for(const key of categories){
 try{
 const queries=groups[key].map(q=>feed(q,u.sub));
 if(request?.all===true&&(!request.category||request.category===key)){
 const writes=queries.map(q=>db.prepare("INSERT OR IGNORE INTO admin_notification_reads(admin_id,event_id,read_at) SELECT ?,f.id,? FROM ("+q.sql+") f WHERE f.unread=1").bind(u.sub,now,...q.args));
 if(writes.length)await db.batch(writes);
 }
 const local=[];let total=0,unseen=0;
 for(const q of queries){
  try{
   const rows=await db.prepare("SELECT f.*,COUNT(*) OVER() AS source_total,SUM(f.unread) OVER() AS source_unread FROM ("+q.sql+") f ORDER BY occurred DESC,id LIMIT ?").bind(...q.args,limit).all();
   if(rows.results.length){total+=Number(rows.results[0].source_total);unseen+=Number(rows.results[0].source_unread)}
   local.push(...rows.results.map(({source_total,source_unread,...e})=>({...e,category:key})));
  }catch(e){console.error('Notification source failed',key,e?.name);errors[key]='No se pudo cargar una fuente de esta categoría.'}
 }
 local.sort((a,b)=>Number(b.kind==='reservation')-Number(a.kind==='reservation')||b.occurred-a.occurred||a.id.localeCompare(b.id));events.push(...local.slice(0,limit));counts[key]={total,unread:unseen};unread+=unseen;
 }catch(e){console.error('Notification category failed',key,String(e?.message||e));errors[key]='No se pudo cargar esta categoría. Reintenta.'}
 }
 return json({unread,counts,events,errors,limit,hasMore:categories.some(k=>(counts[k]?.total||0)>limit),...(request?.dismiss?{dismissed:request.dismiss}:{})});
}
