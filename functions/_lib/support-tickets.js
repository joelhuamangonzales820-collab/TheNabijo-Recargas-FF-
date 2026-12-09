import {publicFeatures} from './store-features.js';
// Private support conversations. No payment or balance writes.
const json=(v,status=200)=>Response.json(v,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
const uuid=v=>typeof v==='string'&&/^[a-f0-9-]{36}$/i.test(v);
const text=(v,min,max)=>typeof v==='string'&&v.trim().length>=min&&v.trim().length<=max?v.trim():null;
export async function supportRoute(r,env,u,owner){
 const db=env.DB;if(!db)return json({error:'Base de datos no disponible'},503);
 await db.batch([
  db.prepare("CREATE TABLE IF NOT EXISTS support_tickets(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,subject TEXT NOT NULL,order_id TEXT,status TEXT NOT NULL CHECK(status IN ('open','answered','closed')),created INTEGER NOT NULL,updated INTEGER NOT NULL)"),
  db.prepare("CREATE INDEX IF NOT EXISTS support_tickets_user_date ON support_tickets(user_id,updated DESC)"),
  db.prepare("CREATE INDEX IF NOT EXISTS support_tickets_status_date ON support_tickets(status,updated DESC)"),
  db.prepare("CREATE TABLE IF NOT EXISTS support_messages(id TEXT PRIMARY KEY,ticket_id TEXT NOT NULL REFERENCES support_tickets(id),author TEXT NOT NULL CHECK(author IN ('customer','owner')),body TEXT NOT NULL,created INTEGER NOT NULL)"),
  db.prepare("CREATE INDEX IF NOT EXISTS support_messages_ticket_date ON support_messages(ticket_id,created,id)")
 ]);
 const q=new URL(r.url).searchParams,all=q.get('admin')==='1';
 if(all&&!owner)return json({error:'Acceso exclusivo del propietario'},403);
 if(r.method==='GET'){
  const id=q.get('id');
  if(id!==null){
   if(!uuid(id))return json({error:'Ticket inválido'},400);
   const t=await db.prepare("SELECT id,subject,order_id,status,created,updated FROM support_tickets WHERE id=? AND (?=1 OR user_id=?)").bind(id,all?1:0,u.sub).first();
   if(!t)return json({error:'Ticket no disponible'},404);
   const rows=await db.prepare("SELECT author,body,created FROM support_messages WHERE ticket_id=? ORDER BY created,id LIMIT 201").bind(id).all();
   return json({ticket:t,messages:rows.results.slice(0,200),full:rows.results.length>200,owner:!!owner});
  }
  const offset=Number(q.get('offset')||0);if(!Number.isSafeInteger(offset)||offset<0||offset>100000||offset%30)return json({error:'Página inválida'},400);
  const filter=q.get('status')||'all',reseller=q.get('reseller')==='1';
  if(!['all','open','answered','closed'].includes(filter))return json({error:'Filtro inválido'},400);
  const where=(all?'1=1':'user_id=?')+(filter==='all'?'':' AND status=?')+(reseller?" AND subject='Solicitud de revendedor'":"");
  const args=[...(all?[]:[u.sub]),...(filter==='all'?[]:[filter]),offset];
  const rows=await db.prepare("SELECT id,subject,order_id,status,created,updated"+(all?",user_id":"")+" FROM support_tickets WHERE "+where+" ORDER BY (status='open') DESC,updated DESC,id LIMIT 31 OFFSET ?").bind(...args).all();
  return json({tickets:rows.results.slice(0,30),next:rows.results.length>30?offset+30:null,owner:!!owner,resellerEnabled:(await publicFeatures(db)).resellers});
 }
 if(r.method!=='POST'||r.headers.get('Origin')!==new URL(r.url).origin)return json({error:'Solicitud no autorizada'},403);
 let b;try{const raw=await r.text();if(raw.length>9000)throw Error();b=JSON.parse(raw)}catch{return json({error:'Solicitud inválida'},400)}
 const now=Date.now();
 if(b?.action==='create'&&!all){
  const subject=text(b.subject,4,100),body=text(b.body,10,2000),order=b.orderId||null;
  // Reseller program temporarily paused; existing tickets remain available.
  if(subject&&/^solicitud\s+de\s+revendedor(?:es)?$/i.test(subject.normalize('NFKC'))&&!(await publicFeatures(db)).resellers)return json({error:'El programa de revendedores está temporalmente desactivado.'},409);
  if(!subject||!body||order!==null&&!uuid(order))return json({error:'Completa el asunto y mensaje; el pedido es opcional.'},400);
  if(order){const valid=await db.prepare("SELECT id FROM yape_orders WHERE id=? AND user_id=?").bind(order,u.sub).first();if(!valid)return json({error:'Pedido no disponible en tu cuenta'},404)}
  const id=crypto.randomUUID();
  const writes=await db.batch([
   db.prepare("INSERT INTO support_tickets(id,user_id,subject,order_id,status,created,updated) SELECT ?,?,?,?,'open',?,? WHERE (SELECT COUNT(*) FROM support_tickets WHERE user_id=? AND status<>'closed')<5 AND (SELECT COUNT(*) FROM support_tickets WHERE user_id=? AND created>=?)<10").bind(id,u.sub,subject,order,now,now,u.sub,u.sub,now-86400000),
   db.prepare("INSERT INTO support_messages(id,ticket_id,author,body,created) SELECT ?,id,'customer',?,? FROM support_tickets WHERE id=?").bind(crypto.randomUUID(),body,now,id)
  ]);
  return writes[0].meta.changes===1?json({ok:true,id}):json({error:'Límite de tickets abiertos o diarios alcanzado'},429);
 }
 if(!uuid(b?.id))return json({error:'Ticket inválido'},400);
 if(b.action==='reply'){
  const body=text(b.body,2,2000);if(!body)return json({error:'Escribe una respuesta de 2 a 2000 caracteres'},400);
  const id=crypto.randomUUID(),role=all?'owner':'customer';
  const writes=await db.batch([
   db.prepare("INSERT INTO support_messages(id,ticket_id,author,body,created) SELECT ?,id,?,?,? FROM support_tickets WHERE id=? AND (?=1 OR user_id=?) AND status<>'closed' AND (SELECT COUNT(*) FROM support_messages WHERE ticket_id=support_tickets.id)<200 AND NOT EXISTS(SELECT 1 FROM support_messages WHERE ticket_id=support_tickets.id AND author=? AND created>?)").bind(id,role,body,now,b.id,all?1:0,u.sub,role,now-5000),
   db.prepare("UPDATE support_tickets SET status=?,updated=? WHERE id=? AND EXISTS(SELECT 1 FROM support_messages WHERE id=?)").bind(all?'answered':'open',now,b.id,id)
  ]);
  return writes[0].meta.changes===1?json({ok:true}):json({error:'Ticket no disponible, cerrado, lleno o espera cinco segundos.'},409);
 }
 if(b.action==='close'&&all){const x=await db.prepare("UPDATE support_tickets SET status='closed',updated=? WHERE id=? AND status<>'closed'").bind(now,b.id).run();return x.meta.changes===1?json({ok:true}):json({error:'Ticket no disponible o ya cerrado'},409)}
 return json({error:'Acción no autorizada'},403);
}
