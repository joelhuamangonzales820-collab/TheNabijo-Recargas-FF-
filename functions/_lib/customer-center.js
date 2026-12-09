const json=(o,status=200)=>Response.json(o,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
export async function customerCenter(r,env,u){
 const db=env.DB;if(!db)return json({error:'Servicio no disponible'},503);
 const now=Date.now(),today=new Date(now-18000000).toISOString().slice(0,10),month=today.slice(0,7),start=Date.parse(month+'-01T00:00:00-05:00'),day=Date.parse(today+'T00:00:00-05:00'),weekday=(new Date(today+'T00:00:00Z').getUTCDay()+6)%7,weekStart=day-weekday*86400000,week=new Date(weekStart-18000000).toISOString().slice(0,10);
 if(r.method==='POST'){
  if(r.headers.get('Origin')!==new URL(r.url).origin)return json({error:'Origen inválido'},403);
  let body;try{const raw=await r.text();if(raw.length>8192)throw Error();body=JSON.parse(raw)}catch{return json({error:'Solicitud inválida'},400)}
  if(!Array.isArray(body.ids)||body.ids.length>50||body.ids.some(x=>typeof x!=='string'||! /^(order:[a-f0-9-]{36}:(paid|delivered|cancelled)|promo:[a-f0-9-]{36}|birthday:\d{4}-\d{2}-\d{2}|mission:(?:month:\d{4}-\d{2}|week:\d{4}-\d{2}-\d{2})|support:[a-f0-9-]{36})$/.test(x)))return json({error:'Avisos inválidos'},400);
  await db.prepare("CREATE TABLE IF NOT EXISTS customer_notice_reads(user_id TEXT NOT NULL,event_id TEXT NOT NULL,read_at INTEGER NOT NULL,PRIMARY KEY(user_id,event_id))").run();
  const ids=[...new Set(body.ids)];if(ids.length)await db.batch(ids.map(id=>db.prepare('INSERT OR IGNORE INTO customer_notice_reads VALUES(?,?,?)').bind(u.sub,id,now)));return json({ok:true});
 }
 if(r.method!=='GET')return json({error:'Método no permitido'},405);
 const names=new Set((await db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all()).results.map(x=>x.name)),has=x=>names.has(x);
 const exclude=has('royal_test_orders')?" AND NOT EXISTS(SELECT 1 FROM royal_test_orders t WHERE t.order_id=o.id)":"";
 const notices=[];
 if(has('yape_orders')){
 const orders=(await db.prepare("SELECT id,product_name,status,created FROM yape_orders o WHERE user_id=? AND product_id>0 AND status IN ('paid','delivered','cancelled') AND created>=?"+exclude+" ORDER BY created DESC LIMIT 30").bind(u.sub,now-30*86400000).all()).results;
 for(const o of orders)notices.push({id:'order:'+o.id+':'+o.status,title:({paid:'Pago confirmado',delivered:'Pedido entregado',cancelled:'Pedido cancelado'})[o.status],detail:o.product_name,link:'/mis-pedidos.html'});
 }
 if(has('customer_marketing_messages')){
 const rows=(await db.prepare("SELECT id,title,body FROM customer_marketing_messages WHERE starts<=? AND ends>? AND active=1 ORDER BY starts DESC LIMIT 10").bind(now,now).all()).results;
 for(const x of rows)notices.push({id:'promo:'+x.id,title:x.title,detail:x.body,link:'/#tienda'});
 }
 if(has('birthday_profiles')){
 const b=await db.prepare("SELECT birth_date FROM birthday_profiles WHERE user_id=?").bind(u.sub).first();
 if(b?.birth_date?.slice(5)===today.slice(5))notices.push({id:'birthday:'+today,title:'¡Feliz cumpleaños!',detail:'Revisa tus beneficios de cumpleaños en tu perfil.',link:'/perfil.html'});
 }

 const config=has('customer_mission_settings')?await db.prepare('SELECT target,label,enabled FROM customer_mission_settings WHERE id=1').first():null;
 let progress=0,weeklyProgress=0;
 if(has('yape_orders')){
 const joins=(has('yape_auto_audit')?' LEFT JOIN yape_auto_audit aa ON aa.order_id=o.id':'')+(has('yape_approval_audit')?' LEFT JOIN yape_approval_audit ma ON ma.order_id=o.id':'');
 const paid='COALESCE('+(has('yape_auto_audit')?'aa.approved_at,':'')+(has('yape_approval_audit')?'ma.approved_at,':'')+'o.submitted,o.created)';
 const counts=await db.prepare("SELECT COUNT(DISTINCT CASE WHEN "+paid+">=? THEN o.id END) AS monthly,COUNT(DISTINCT CASE WHEN "+paid+">=? THEN o.id END) AS weekly FROM yape_orders o"+joins+" WHERE o.user_id=? AND o.product_id>0 AND o.status='delivered' AND o.payment_id IS NOT NULL AND o.cents>0 AND "+paid+">=? AND "+paid+"<=?"+exclude).bind(start,weekStart,u.sub,Math.min(start,weekStart),now).first();progress=counts.monthly;weeklyProgress=counts.weekly;
 }
 const enabled=config?.enabled!==0,target=config?.target||3,weeklyTarget=2;
 if(enabled&&progress>=target)notices.unshift({id:'mission:month:'+month,title:'¡Misión mensual completada!',detail:config?.label||'Comprador constante',link:'/#tienda'});
 if(enabled&&weeklyProgress>=weeklyTarget)notices.unshift({id:'mission:week:'+week,title:'¡Misión semanal completada!',detail:'Constancia semanal · reconocimiento visual.',link:'/#tienda'});
 if(has('support_tickets')&&has('support_messages')){
 const replies=(await db.prepare("SELECT m.id,t.id AS ticket_id,t.subject FROM support_tickets t JOIN support_messages m ON m.ticket_id=t.id WHERE t.user_id=? AND m.author='owner' AND m.created>=? ORDER BY m.created DESC LIMIT 5").bind(u.sub,now-30*86400000).all()).results;
 for(const x of replies)notices.unshift({id:'support:'+x.id,title:'Respuesta de soporte',detail:x.subject,link:'/soporte.html?ticket='+encodeURIComponent(x.ticket_id)});
 }
 const ids=notices.map(x=>x.id);let reads=new Set();
 if(ids.length&&has('customer_notice_reads'))reads=new Set((await db.prepare('SELECT event_id FROM customer_notice_reads WHERE user_id=? AND event_id IN ('+ids.map(()=>'?').join(',')+')').bind(u.sub,...ids).all()).results.map(x=>x.event_id));
 return json({notices:notices.map(x=>({...x,unread:!reads.has(x.id)})),mission:{month,enabled,target,label:config?.label||'Comprador constante',progress,weekly:{week,target:weeklyTarget,progress:weeklyProgress}}});
}
