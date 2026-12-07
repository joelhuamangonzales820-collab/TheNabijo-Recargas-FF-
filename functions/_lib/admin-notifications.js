import {ensureProfiles} from './customer-profile.js';
const json=(o,status=200)=>Response.json(o,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
const categories=['accounts','purchases','fraud'];
export function notificationQueries(names,uid,now){
 const since=now-30*86400000,groups={accounts:[],purchases:[],fraud:[]};
 const add=(key,sql,args)=>groups[key].push({sql,args});
 const customer="COALESCE(a.alias,NULLIF(a.name,''),'Cliente')";
 add('accounts',"SELECT 'customer:'||a.user_id AS id,'customer' AS kind,"+customer+" AS customer,'' AS detail,NULL AS cents,a.registered_at AS occurred FROM customer_accounts a WHERE a.registered_at>=? AND a.user_id<>?",[since,uid]);
 // Resolve at most two birthday years in the 30-day Lima window, without a large UNION.
 if(names.has('birthday_profiles')){
 const today=new Date(now-18000000),last=today.toISOString().slice(0,10),first=new Date(today.getTime()-29*86400000).toISOString().slice(0,10);
 const years=[...new Set([first.slice(0,4),last.slice(0,4)])];
 for(const year of years){
 const n=Number(year),leap=n%4===0&&(n%100!==0||n%400===0);
 const day="(?||'-'||CASE WHEN substr(b.birth_date,6)='02-29' AND ?=0 THEN '03-01' ELSE substr(b.birth_date,6) END)";
 add('accounts',"SELECT 'birthday:'||d.user_id||':'||substr(d.day,1,4) AS id,'birthday' AS kind,d.customer AS customer,d.day AS detail,NULL AS cents,CAST(strftime('%s',d.day||' 05:00:00') AS INTEGER)*1000 AS occurred FROM (SELECT b.user_id,b.recorded_at,"+customer+" AS customer,"+day+" AS day FROM birthday_profiles b JOIN customer_accounts a ON a.user_id=b.user_id WHERE a.user_id<>?) d WHERE d.day BETWEEN ? AND ? AND d.recorded_at<CAST(strftime('%s',d.day||' 05:00:00') AS INTEGER)*1000+86400000",[year,leap?1:0,uid,first,last]);
 }
 }
 if(names.has('birthday_claims'))add('accounts',"SELECT 'claim:'||c.user_id||':'||c.year AS id,'claim' AS kind,"+customer+" AS customer,'' AS detail,NULL AS cents,c.requested_at AS occurred FROM birthday_claims c LEFT JOIN customer_accounts a ON a.user_id=c.user_id WHERE c.requested_at>=? AND c.status='pending'",[since]);
 if(names.has('yape_orders')){
 // Only show currently active, unpaid Yape windows; wallet-only orders have a closed window.
 const reservationFilter="o.expires>=? AND o.status IN ('awaiting','review') AND o.payment_id IS NULL"+(names.has('yape_cancel_audit')?" AND NOT EXISTS(SELECT 1 FROM yape_cancel_audit ca WHERE ca.order_id=o.id AND ca.cancelled_at<?)":"")+(names.has('yape_closed_windows')?" AND NOT EXISTS(SELECT 1 FROM yape_closed_windows cw WHERE cw.order_id=o.id)":"");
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
 const tables=()=>db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all();
 let names=new Set((await tables()).results.map(x=>x.name));
 // Avoid running migrations or customer-account writes on every polling request.
 if(!names.has('customer_accounts')){await ensureProfiles(db);names=new Set((await tables()).results.map(x=>x.name));}
 const setup=[];
 if(!names.has('admin_notification_reads'))setup.push(db.prepare('CREATE TABLE IF NOT EXISTS admin_notification_reads (admin_id TEXT NOT NULL,event_id TEXT NOT NULL,read_at INTEGER NOT NULL,PRIMARY KEY(admin_id,event_id))'));
 if(!names.has('admin_notification_dismissals'))setup.push(db.prepare('CREATE TABLE IF NOT EXISTS admin_notification_dismissals (admin_id TEXT NOT NULL,event_id TEXT NOT NULL,dismissed_at INTEGER NOT NULL,PRIMARY KEY(admin_id,event_id))'));
 if(setup.length)await db.batch(setup);
 const now=Date.now(),groups=notificationQueries(names,u.sub,now);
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
 const sources=categories.flatMap(key=>groups[key].map(q=>({key,...feed(q,u.sub)})));
 if(request?.all===true){
 const writes=sources.filter(q=>!request.category||request.category===q.key).map(q=>db.prepare("INSERT OR IGNORE INTO admin_notification_reads(admin_id,event_id,read_at) SELECT ?,f.id,? FROM ("+q.sql+") f WHERE f.unread=1").bind(u.sub,now,...q.args));
 if(writes.length)await db.batch(writes);
 }
 const statement=q=>db.prepare("SELECT f.*,COUNT(*) OVER() AS source_total,SUM(f.unread) OVER() AS source_unread FROM ("+q.sql+") f ORDER BY unread DESC,occurred DESC,id LIMIT ?").bind(...q.args,limit);
 let outcomes;
 try{const batch=await db.batch(sources.map(statement));outcomes=batch.map(value=>({status:'fulfilled',value}));}
 catch(e){console.error('Notification batch failed',e?.name);outcomes=await Promise.allSettled(sources.map(async q=>statement(q).all()));}
 for(const key of categories){
 const local=[];let total=0,unseen=0;
 sources.forEach((q,i)=>{
 if(q.key!==key)return;
 const result=outcomes[i];
 if(result?.status!=='fulfilled'||result.value.success===false||!Array.isArray(result.value.results)){errors[key]='No se pudo cargar una fuente de esta categoría.';console.error('Notification source failed',key,i,String(result?.reason?.message||result?.value?.error||'unknown').slice(0,300));return}
 const rows=result.value.results;
 if(rows.length){total+=Number(rows[0].source_total)||0;unseen+=Number(rows[0].source_unread)||0;}
 local.push(...rows.map(({source_total,source_unread,...e})=>({...e,category:key})));
 });
 local.sort((a,b)=>Number(b.unread)-Number(a.unread)||b.occurred-a.occurred||a.id.localeCompare(b.id));events.push(...local.slice(0,limit));counts[key]={total,unread:unseen};unread+=unseen;
 }
 return json({unread,counts,events,errors,limit,hasMore:categories.some(k=>(counts[k]?.total||0)>limit),...(request?.dismiss?{dismissed:request.dismiss}:{})});
}
