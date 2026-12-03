import {ensureProfiles} from './customer-profile.js';
import {ensureBirthdays} from './birthdays.js';
const json=(o,status=200)=>Response.json(o,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
export async function adminNotifications(r,db,u){
 if(!db)return json({error:'Base de datos no disponible'},503);
 if(!['GET','POST'].includes(r.method))return json({error:'Método no permitido'},405);
 await ensureProfiles(db);await ensureBirthdays(db);
 await db.prepare('CREATE TABLE IF NOT EXISTS admin_notification_reads (admin_id TEXT NOT NULL,event_id TEXT NOT NULL,read_at INTEGER NOT NULL,PRIMARY KEY(admin_id,event_id))').run();
 const now=Date.now(),since=now-30*86400000;
 const tables=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('yape_orders','yape_approval_audit','yape_auto_audit','yape_cancel_audit','yape_fraud_cancel_audit')").all();
 const names=new Set(tables.results.map(x=>x.name));
 const audit=(names.has('yape_approval_audit')?' LEFT JOIN yape_approval_audit p ON p.order_id=o.id':'')+(names.has('yape_auto_audit')?' LEFT JOIN yape_auto_audit ap ON ap.order_id=o.id':'');
 const paid='COALESCE('+(names.has('yape_approval_audit')?'p.approved_at,':'')+(names.has('yape_auto_audit')?'ap.approved_at,':'')+'o.submitted,o.created)';
 const fraud=names.has('yape_orders')&&names.has('yape_cancel_audit')?`UNION ALL SELECT 'fraud:'||o.id,'fraud',COALESCE(a.alias,NULLIF(a.name,''),'Cliente'),o.product_name||' · '||c.reason,o.cents,c.cancelled_at FROM yape_cancel_audit c JOIN yape_orders o ON o.id=c.order_id LEFT JOIN customer_accounts a ON a.user_id=o.user_id WHERE o.status='cancelled' AND c.cancelled_at>=? AND (c.admin_id IN ('system:invalid-code','system:amount-mismatch')${names.has('yape_fraud_cancel_audit')?' OR EXISTS(SELECT 1 FROM yape_fraud_cancel_audit f WHERE f.order_id=o.id)':''})`:'';

 const purchases=names.has('yape_orders')? `
 UNION ALL SELECT 'review:'||o.id,'review',COALESCE(a.alias,NULLIF(a.name,''),'Cliente'),o.product_name,o.cents,o.submitted FROM yape_orders o LEFT JOIN customer_accounts a ON a.user_id=o.user_id WHERE o.product_id>0 AND o.status='review' AND o.submitted>=?
 UNION ALL SELECT 'purchase:'||o.id,'purchase',COALESCE(a.alias,NULLIF(a.name,''),'Cliente'),o.product_name,o.cents,${paid} FROM yape_orders o LEFT JOIN customer_accounts a ON a.user_id=o.user_id ${audit} WHERE o.product_id>0 AND o.status IN ('paid','delivered') AND ${paid}>=?`:'';
 const sql=`WITH RECURSIVE days(day,n) AS (SELECT date('now','-5 hours'),0 UNION ALL SELECT date(day,'-1 day'),n+1 FROM days WHERE n<29),
 events(id,kind,customer,detail,cents,occurred) AS (
 SELECT 'customer:'||a.user_id,'customer',COALESCE(a.alias,NULLIF(a.name,''),'Cliente'),'',NULL,a.registered_at FROM customer_accounts a WHERE a.registered_at>=? AND a.user_id<>?
 UNION ALL SELECT 'birthday:'||b.user_id||':'||substr(d.day,1,4),'birthday',COALESCE(a.alias,NULLIF(a.name,''),'Cliente'),d.day,NULL,CAST(strftime('%s',d.day||' 05:00:00') AS INTEGER)*1000 FROM birthday_profiles b JOIN customer_accounts a ON a.user_id=b.user_id JOIN days d ON (substr(b.birth_date,6)=substr(d.day,6) OR (substr(b.birth_date,6)='02-29' AND substr(d.day,6)='03-01' AND strftime('%m-%d',date(d.day,'-1 day'))='02-28')) WHERE b.recorded_at<CAST(strftime('%s',d.day||' 05:00:00') AS INTEGER)*1000+86400000 AND a.user_id<>?
 UNION ALL SELECT 'claim:'||c.user_id||':'||c.year,'claim',COALESCE(a.alias,NULLIF(a.name,''),'Cliente'),'',NULL,c.requested_at FROM birthday_claims c LEFT JOIN customer_accounts a ON a.user_id=c.user_id WHERE c.requested_at>=? AND c.status='pending'
 ${purchases} ${fraud}), feed AS (SELECT e.*,CASE WHEN e.kind IN ('customer','birthday','claim') THEN 'accounts' WHEN e.kind='fraud' THEN 'fraud' ELSE 'purchases' END AS category,CASE WHEN rr.event_id IS NULL THEN 1 ELSE 0 END AS unread FROM events e LEFT JOIN admin_notification_reads rr ON rr.admin_id=? AND rr.event_id=e.id)
 `;
 const args=[since,u.sub,u.sub,since,...(purchases?[since,since]:[]),...(fraud?[since]:[]),u.sub];
 if(r.method==='POST'){
  let b;try{const raw=await r.text();if(raw.length>20000)return json({error:'Solicitud demasiado grande'},400);b=JSON.parse(raw)}catch{return json({error:'Solicitud inválida'},400)}
  if(b.all===true){
   if(b.category!==undefined&&!['accounts','purchases','fraud'].includes(b.category))return json({error:'Categoría inválida'},400);
   await db.prepare(sql+'INSERT OR IGNORE INTO admin_notification_reads(admin_id,event_id,read_at) SELECT ?,id,? FROM feed WHERE unread=1'+(b.category?' AND category=?':'')).bind(...args,u.sub,now,...(b.category?[b.category]:[])).run();
  }else{
  if(!Array.isArray(b.ids)||!b.ids.length||b.ids.length>50||b.ids.some(x=>typeof x!=='string'||x.length>250))return json({error:'Notificaciones inválidas'},400);
  const allowed=(await db.prepare(sql+'SELECT id FROM feed WHERE unread=1 ORDER BY occurred DESC,id LIMIT 50').bind(...args).all()).results.map(x=>x.id);
  const chosen=[...new Set(b.ids)].filter(x=>allowed.includes(x));if(chosen.length)await db.batch(chosen.map(id=>db.prepare('INSERT OR IGNORE INTO admin_notification_reads(admin_id,event_id,read_at) VALUES(?,?,?)').bind(u.sub,id,now)));
  return json({ok:true});
  }
 }
 const count=await db.prepare(sql+'SELECT COUNT(*) AS unread FROM feed WHERE unread=1').bind(...args).first();
 const counts=await db.prepare(sql+'SELECT category,COUNT(*) AS total,SUM(unread) AS unread FROM feed GROUP BY category').bind(...args).all();
 const rows=await db.prepare(sql+", ranked AS (SELECT *,ROW_NUMBER() OVER(PARTITION BY category ORDER BY unread DESC,occurred DESC,id) AS pos FROM feed) SELECT * FROM ranked WHERE pos<=50 ORDER BY occurred DESC,id").bind(...args).all();
 return json({unread:count.unread,counts:Object.fromEntries(counts.results.map(c=>[c.category,{total:c.total,unread:c.unread}])),events:rows.results});
}
