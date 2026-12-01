import {ensureProfiles} from './customer-profile.js';
import {ensureBirthdays} from './birthdays.js';
const json=(o,status=200)=>Response.json(o,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
export async function adminNotifications(r,db,u){
 if(!db)return json({error:'Base de datos no disponible'},503);
 if(!['GET','POST'].includes(r.method))return json({error:'Método no permitido'},405);
 await ensureProfiles(db);await ensureBirthdays(db);
 await db.prepare('CREATE TABLE IF NOT EXISTS admin_notification_reads (admin_id TEXT NOT NULL,event_id TEXT NOT NULL,read_at INTEGER NOT NULL,PRIMARY KEY(admin_id,event_id))').run();
 const now=Date.now(),since=now-30*86400000;
 const tables=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('yape_orders','yape_approval_audit')").all();
 const names=new Set(tables.results.map(x=>x.name));
 const audit=names.has('yape_approval_audit')?'LEFT JOIN yape_approval_audit p ON p.order_id=o.id':'';
 const paid=names.has('yape_approval_audit')?'COALESCE(p.approved_at,o.submitted,o.created)':'COALESCE(o.submitted,o.created)';
 const purchases=names.has('yape_orders')? `
 UNION ALL SELECT 'review:'||o.id,'review',COALESCE(a.alias,NULLIF(a.name,''),'Cliente'),o.product_name,o.cents,o.submitted FROM yape_orders o LEFT JOIN customer_accounts a ON a.user_id=o.user_id WHERE o.product_id>0 AND o.status='review' AND o.submitted>=?
 UNION ALL SELECT 'purchase:'||o.id,'purchase',COALESCE(a.alias,NULLIF(a.name,''),'Cliente'),o.product_name,o.cents,${paid} FROM yape_orders o LEFT JOIN customer_accounts a ON a.user_id=o.user_id ${audit} WHERE o.product_id>0 AND o.status IN ('paid','delivered') AND ${paid}>=?`:'';
 const sql=`WITH RECURSIVE days(day,n) AS (SELECT date('now','-5 hours'),0 UNION ALL SELECT date(day,'-1 day'),n+1 FROM days WHERE n<29),
 events(id,kind,customer,detail,cents,occurred) AS (
 SELECT 'customer:'||a.user_id,'customer',COALESCE(a.alias,NULLIF(a.name,''),'Cliente'),'',NULL,a.registered_at FROM customer_accounts a WHERE a.registered_at>=? AND a.user_id<>?
 UNION ALL SELECT 'birthday:'||b.user_id||':'||substr(d.day,1,4),'birthday',COALESCE(a.alias,NULLIF(a.name,''),'Cliente'),d.day,NULL,CAST(strftime('%s',d.day||' 05:00:00') AS INTEGER)*1000 FROM birthday_profiles b JOIN customer_accounts a ON a.user_id=b.user_id JOIN days d ON (substr(b.birth_date,6)=substr(d.day,6) OR (substr(b.birth_date,6)='02-29' AND substr(d.day,6)='03-01' AND strftime('%m-%d',date(d.day,'-1 day'))='02-28')) WHERE b.recorded_at<CAST(strftime('%s',d.day||' 05:00:00') AS INTEGER)*1000+86400000 AND a.user_id<>?
 UNION ALL SELECT 'claim:'||c.user_id||':'||c.year,'claim',COALESCE(a.alias,NULLIF(a.name,''),'Cliente'),'',NULL,c.requested_at FROM birthday_claims c LEFT JOIN customer_accounts a ON a.user_id=c.user_id WHERE c.requested_at>=? AND c.status='pending'
 ${purchases}), feed AS (SELECT e.*,CASE WHEN rr.event_id IS NULL THEN 1 ELSE 0 END AS unread FROM events e LEFT JOIN admin_notification_reads rr ON rr.admin_id=? AND rr.event_id=e.id)
 `;
 const args=[since,u.sub,u.sub,since,...(purchases?[since,since]:[]),u.sub];
 if(r.method==='POST'){
  let b;try{const raw=await r.text();if(raw.length>20000)return json({error:'Solicitud demasiado grande'},400);b=JSON.parse(raw)}catch{return json({error:'Solicitud inválida'},400)}
  if(b.all===true){
   await db.prepare(sql+'INSERT OR IGNORE INTO admin_notification_reads(admin_id,event_id,read_at) SELECT ?,id,? FROM feed WHERE unread=1').bind(...args,u.sub,now).run();
  }else{
  if(!Array.isArray(b.ids)||!b.ids.length||b.ids.length>50||b.ids.some(x=>typeof x!=='string'||x.length>250))return json({error:'Notificaciones inválidas'},400);
  const allowed=(await db.prepare(sql+'SELECT id FROM feed WHERE unread=1 ORDER BY occurred DESC,id LIMIT 50').bind(...args).all()).results.map(x=>x.id);
  const chosen=[...new Set(b.ids)].filter(x=>allowed.includes(x));if(chosen.length)await db.batch(chosen.map(id=>db.prepare('INSERT OR IGNORE INTO admin_notification_reads(admin_id,event_id,read_at) VALUES(?,?,?)').bind(u.sub,id,now)));
  return json({ok:true});
  }
 }
 const count=await db.prepare(sql+'SELECT COUNT(*) AS unread FROM feed WHERE unread=1').bind(...args).first();
 const rows=await db.prepare(sql+'SELECT * FROM feed ORDER BY unread DESC,occurred DESC,id LIMIT 50').bind(...args).all();
 return json({unread:count.unread,events:rows.results});
}
