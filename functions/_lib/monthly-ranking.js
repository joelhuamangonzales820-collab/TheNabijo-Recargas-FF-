// Owner-only monthly leaderboard. This ledger never modifies orders, balances,
// VIP rewards or financial reports. External sales count only while active.
import {ensureProfiles,validAlias,normalizeAlias,aliasKey} from './customer-profile.js';
import {readVipSettings,rankForSpend} from './vip.js';
import {externalExists} from './external-sales.js';

const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const fail=(message,status=400)=>Object.assign(new Error(message),{status});
export function rankingMonth(value,now=Date.now()){
 const month=value||new Date(now-18000000).toISOString().slice(0,7);
 if(!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month))throw fail('Mes inválido.');
 const start=Date.parse(month+'-01T00:00:00-05:00'),d=new Date(start-18000000);
 d.setUTCMonth(d.getUTCMonth()+1);
 return {month,start,end:d.getTime()+18000000};
}
export async function rankingSchema(db){
 await ensureProfiles(db);
 await db.batch([
  db.prepare("CREATE TABLE IF NOT EXISTS monthly_ranking_guests (id TEXT PRIMARY KEY,alias TEXT NOT NULL,alias_key TEXT NOT NULL UNIQUE,created_at INTEGER NOT NULL)"),
  db.prepare("CREATE TABLE IF NOT EXISTS monthly_ranking_entries (id TEXT PRIMARY KEY,participant TEXT NOT NULL,kind TEXT NOT NULL CHECK(kind IN ('adjustment','external')),month TEXT NOT NULL,sale_id TEXT,delta_cent INTEGER NOT NULL,reason TEXT NOT NULL,admin_id TEXT NOT NULL,created_at INTEGER NOT NULL,voided_at INTEGER,void_reason TEXT,voided_by TEXT,CHECK((kind='adjustment' AND sale_id IS NULL AND delta_cent<>0) OR (kind='external' AND sale_id IS NOT NULL AND delta_cent=0)))"),
  db.prepare("CREATE UNIQUE INDEX IF NOT EXISTS monthly_ranking_unique_sale ON monthly_ranking_entries(sale_id) WHERE kind='external' AND voided_at IS NULL"),
  db.prepare("CREATE INDEX IF NOT EXISTS monthly_ranking_entries_month ON monthly_ranking_entries(month,created_at DESC)"),
  db.prepare("CREATE TABLE IF NOT EXISTS monthly_ranking_order_adjustments (id TEXT PRIMARY KEY,participant TEXT NOT NULL,month TEXT NOT NULL,delta_orders INTEGER NOT NULL,requested_count INTEGER NOT NULL CHECK(requested_count BETWEEN 0 AND 100000),reason TEXT NOT NULL,admin_id TEXT NOT NULL,created_at INTEGER NOT NULL,voided_at INTEGER,void_reason TEXT,voided_by TEXT)"),
  db.prepare("CREATE INDEX IF NOT EXISTS monthly_ranking_orders_month ON monthly_ranking_order_adjustments(month,participant)")
 ]);
}
export async function rankingTables(db){
 return new Set((await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('yape_orders','yape_auto_audit','yape_approval_audit','owner_external_sales','vip_rank_adjustments','customer_accounts','customer_emails','auth_email_identities','monthly_ranking_guests','monthly_ranking_entries','monthly_ranking_order_adjustments','yape_order_quantities')").all()).results.map(x=>x.name));
}
export function rankingWebSource(tables){
 const joins=(tables.has('yape_auto_audit')?' LEFT JOIN yape_auto_audit aa ON aa.order_id=o.id':'')+(tables.has('yape_approval_audit')?' LEFT JOIN yape_approval_audit ma ON ma.order_id=o.id':'');
 const paidAt='COALESCE('+(tables.has('yape_auto_audit')?'aa.approved_at,':'')+(tables.has('yape_approval_audit')?'ma.approved_at,':'')+'o.submitted,o.created)';
 return {joins,paidAt,eligible:"o.product_id>0 AND o.status='delivered' AND o.payment_id IS NOT NULL AND o.cents>0"};
}
export function rankingExternalSource(tables){
 return tables.has('owner_external_sales')&&tables.has('monthly_ranking_entries');
}
export function monthlyRankingQuery(tables,range,excluded='1=1',excludedArgs=[]){
 const {month,start,end}=range,{joins,paidAt,eligible}=rankingWebSource(tables);
 const web=tables.has('yape_orders')?"SELECT 'u:'||o.user_id AS participant,o.cents AS webCent,0 AS externalCent,0 AS adjustmentCent,1 AS orders FROM yape_orders o"+joins+" WHERE "+eligible+" AND "+paidAt+">=? AND "+paidAt+"<?":"SELECT NULL AS participant,0 AS webCent,0 AS externalCent,0 AS adjustmentCent,0 AS orders WHERE 0";
 const external=rankingExternalSource(tables)?" UNION ALL SELECT e.participant,0,s.sale_cent,0,1 FROM monthly_ranking_entries e JOIN owner_external_sales s ON s.id=e.sale_id WHERE e.kind='external' AND e.voided_at IS NULL AND s.voided_at IS NULL AND s.occurred>=? AND s.occurred<?":"";
 const adjustments=tables.has('monthly_ranking_entries')?" UNION ALL SELECT participant,0,0,delta_cent,0 FROM monthly_ranking_entries WHERE kind='adjustment' AND month=? AND voided_at IS NULL":"";
 const correction=tables.has('monthly_ranking_order_adjustments')?" UNION ALL SELECT participant,0,0,0,delta_orders FROM monthly_ranking_order_adjustments WHERE month=? AND voided_at IS NULL":"";
 const cte="WITH entries AS ("+web+external+adjustments+correction+"), monthly AS (SELECT participant,SUM(webCent) AS webCent,SUM(externalCent) AS externalCent,SUM(adjustmentCent) AS adjustmentCent,SUM(webCent+externalCent+adjustmentCent) AS spentCent,MAX(0,SUM(orders)) AS orders,SUM(orders) AS rawOrders FROM entries WHERE "+excluded+" GROUP BY participant HAVING SUM(webCent+externalCent+adjustmentCent)>0) ";
 const args=[...(tables.has('yape_orders')?[start,end]:[]),...(external?[start,end]:[]),...(adjustments?[month]:[]),...(correction?[month]:[]),...excludedArgs];
 return {cte,args};
}
export async function readMonthlyRanking(db,owner,range){
 await rankingSchema(db);
 const {month}=range,tables=await rankingTables(db);
 const {cte,args}=monthlyRankingQuery(tables,range,'participant<>?',['u:'+owner]);
 const lifetime=tables.has('yape_orders')?"(SELECT COALESCE(SUM(o.cents),0) FROM yape_orders o WHERE o.user_id=a.user_id AND o.product_id>0 AND o.status='delivered' AND o.payment_id IS NOT NULL)":"0";
 const vip=tables.has('vip_rank_adjustments')?"(SELECT COALESCE(SUM(v.delta_cent),0) FROM vip_rank_adjustments v WHERE v.user_id=a.user_id)":"0";
 const [totals,rows]=await db.batch([
  db.prepare(cte+"SELECT COUNT(*) AS participants,COALESCE(SUM(spentCent),0) AS totalCent,COALESCE(SUM(webCent),0) AS webCent,COALESCE(SUM(externalCent),0) AS externalCent,COALESCE(SUM(adjustmentCent),0) AS adjustmentCent FROM monthly").bind(...args),
  db.prepare(cte+"SELECT m.*,COALESCE(a.alias,g.alias) AS alias,a.name,CASE WHEN g.id IS NOT NULL THEN 1 ELSE 0 END AS guest,MAX(0,("+lifetime+")+("+vip+")) AS lifetimeCent FROM monthly m LEFT JOIN customer_accounts a ON m.participant='u:'||a.user_id LEFT JOIN monthly_ranking_guests g ON m.participant='g:'||g.id ORDER BY m.spentCent DESC,m.orders DESC,m.participant LIMIT 50").bind(...args)
 ]);
 const {tiers}=await readVipSettings(db);
 return {month,...totals.results[0],ranking:rows.results.map(x=>({...x,rank:x.guest?null:rankForSpend(tiers,x.lifetimeCent)}))};
}
function reason(value){
 if(typeof value!=='string'||value.trim().length<3||value.trim().length>200||/[\p{Cc}\p{Cs}]/u.test(value))throw fail('Indica un motivo de 3 a 200 caracteres.');
 return value.trim();
}
async function participantExists(db,p,owner){
 if(typeof p!=='string'||p.length>300||p==='u:'+owner)throw fail('Selecciona otro cliente válido.');
 const id=p.slice(2);
 if(p.startsWith('u:')&&id&&await db.prepare('SELECT 1 FROM customer_accounts WHERE user_id=?').bind(id).first())return true;
 if(p.startsWith('g:')&&uuid(id)&&await db.prepare('SELECT 1 FROM monthly_ranking_guests WHERE id=?').bind(id).first())return true;
 throw fail('Cliente no encontrado.',404);
}
export async function rankingManagement(db,owner,range,query='',saleId=''){
 await rankingSchema(db);
 const {month,start,end}=range,q=String(query).trim().toLowerCase().slice(0,60),exists=await externalExists(db);
 const customers=await db.prepare("SELECT 'u:'||user_id AS participant,alias,name,0 AS guest FROM customer_accounts WHERE user_id<>? AND (?='' OR instr(lower(COALESCE(alias,'')),?)>0 OR instr(lower(name),?)>0 OR user_id=?) UNION ALL SELECT 'g:'||id,alias,'' AS name,1 FROM monthly_ranking_guests WHERE ?='' OR instr(lower(alias),?)>0 ORDER BY alias COLLATE NOCASE,name LIMIT 50").bind(owner,q,q,q,q,q,q).all();
 const sales=exists?(await db.prepare("SELECT s.id,s.product,s.sale_cent,s.channel,s.occurred,s.reference FROM owner_external_sales s WHERE s.voided_at IS NULL AND (s.occurred>=? AND s.occurred<? OR s.id=?) AND NOT EXISTS(SELECT 1 FROM monthly_ranking_entries e WHERE e.sale_id=s.id AND e.voided_at IS NULL) ORDER BY CASE WHEN s.id=? THEN 0 ELSE 1 END,s.occurred DESC LIMIT 100").bind(start,end,saleId,saleId).all()).results:[];
 const history=(await db.prepare("SELECT e.id,e.participant,e.kind,e.delta_cent,e.reason,e.created_at,e.voided_at,e.void_reason,COALESCE(a.alias,g.alias,a.name,'Cliente') AS alias,"+(exists?"s.sale_cent,s.product,s.voided_at AS sale_voided_at":"NULL AS sale_cent,NULL AS product,NULL AS sale_voided_at")+",NULL AS delta_orders,NULL AS requested_count FROM monthly_ranking_entries e LEFT JOIN customer_accounts a ON e.participant='u:'||a.user_id LEFT JOIN monthly_ranking_guests g ON e.participant='g:'||g.id"+(exists?" LEFT JOIN owner_external_sales s ON s.id=e.sale_id":"")+" WHERE e.month=? UNION ALL SELECT e.id,e.participant,'orders',0,e.reason,e.created_at,e.voided_at,e.void_reason,COALESCE(a.alias,g.alias,a.name,'Cliente'),NULL,NULL,NULL,e.delta_orders,e.requested_count FROM monthly_ranking_order_adjustments e LEFT JOIN customer_accounts a ON e.participant='u:'||a.user_id LEFT JOIN monthly_ranking_guests g ON e.participant='g:'||g.id WHERE e.month=? ORDER BY 6 DESC,1 LIMIT 100").bind(month,month).all()).results;
 return {month,customers:customers.results,sales,history};
}
export async function mutateRanking(db,owner,b,now=Date.now()){
 await rankingSchema(db);
 if(!b||typeof b!=='object')throw fail('Solicitud inválida.');
 if(b.action==='guest'){
  const alias=normalizeAlias(b.alias);
  if(!validAlias(alias)||alias.length<2||alias.length>60||!uuid(b.id))throw fail('Escribe un alias válido.');
  const key=aliasKey(alias);
  if(await db.prepare('SELECT 1 FROM customer_accounts WHERE alias_key=?').bind(key).first())throw fail('Ese alias ya pertenece a un cliente registrado. Búscalo en la lista.',409);
  await db.prepare('INSERT OR IGNORE INTO monthly_ranking_guests(id,alias,alias_key,created_at) VALUES(?,?,?,?)').bind(b.id,alias,key,now).run();
  const guest=await db.prepare('SELECT id,alias FROM monthly_ranking_guests WHERE alias_key=?').bind(key).first();
  if(!guest)throw fail('No se pudo crear el cliente externo.',409);
  return {ok:true,participant:'g:'+guest.id,alias:guest.alias};
 }
 if(b.action==='void-orders'){
  if(!uuid(b.id))throw fail('Registro inválido.');
  const why=reason(b.reason);
  const r=await db.prepare('UPDATE monthly_ranking_order_adjustments SET voided_at=?,void_reason=?,voided_by=? WHERE id=? AND voided_at IS NULL').bind(now,why,owner,b.id).run();
  if(!r.meta.changes)throw fail('El ajuste de pedidos ya fue anulado o no existe.',409);
  return {ok:true};
 }
 if(b.action==='void'){
  if(!uuid(b.id))throw fail('Registro inválido.');
  const why=reason(b.reason);
  const r=await db.prepare('UPDATE monthly_ranking_entries SET voided_at=?,void_reason=?,voided_by=? WHERE id=? AND voided_at IS NULL').bind(now,why,owner,b.id).run();
  if(!r.meta.changes)throw fail('El registro ya fue anulado o no existe.',409);
  return {ok:true};
 }
 if(b.action==='orders'){
  if(!uuid(b.id)||!Number.isSafeInteger(b.orderCount)||b.orderCount<0||b.orderCount>100000)throw fail('Indica una cantidad total de pedidos entre 0 y 100000.');
  await participantExists(db,b.participant,owner);
  const range=rankingMonth(b.month,now),why=reason(b.reason),previous=await db.prepare('SELECT participant,month,requested_count,reason FROM monthly_ranking_order_adjustments WHERE id=?').bind(b.id).first();
  if(previous){
   if(previous.participant===b.participant&&previous.month===range.month&&previous.requested_count===b.orderCount&&previous.reason===why)return {ok:true,month:range.month,duplicate:true};
   throw fail('Identificador de operación ya utilizado.',409);
  }
  const tables=await rankingTables(db),{cte,args}=monthlyRankingQuery(tables,range,'participant=?',[b.participant]);
  // Set the total in one atomic statement: the delta is calculated against all
  // delivered web orders, linked sales and earlier corrections at insertion time.
  const change=await db.prepare(cte+"INSERT OR IGNORE INTO monthly_ranking_order_adjustments(id,participant,month,delta_orders,requested_count,reason,admin_id,created_at) SELECT ?,participant,?,?-rawOrders,?,?,?,? FROM monthly").bind(...args,b.id,range.month,b.orderCount,b.orderCount,why,owner,now).run();
  if(!change.meta.changes)throw fail('El comprador no tiene un importe positivo en ese mes o el ajuste ya fue registrado.',409);
  return {ok:true,month:range.month};
 }
 if(!['adjustment','external'].includes(b.action)||!uuid(b.id))throw fail('Operación inválida.');
 await participantExists(db,b.participant,owner);
 let month=rankingMonth(b.month,now).month,delta=0,saleId=null;
 const why=reason(b.reason);
 if(b.action==='adjustment'){
  if(!Number.isSafeInteger(b.deltaCent)||!b.deltaCent||Math.abs(b.deltaCent)>10000000)throw fail('Importe de ajuste inválido.');
  delta=b.deltaCent;
 }else{
  if(!uuid(b.saleId)||!await externalExists(db))throw fail('Venta externa no encontrada.',404);
  const sale=await db.prepare('SELECT occurred FROM owner_external_sales WHERE id=? AND voided_at IS NULL').bind(b.saleId).first();
  if(!sale)throw fail('La venta externa no existe o está anulada.',404);
  saleId=b.saleId;month=rankingMonth(new Date(sale.occurred-18000000).toISOString().slice(0,7),now).month;
 }
 const existing=await db.prepare('SELECT participant,kind,month,sale_id,delta_cent,reason FROM monthly_ranking_entries WHERE id=?').bind(b.id).first();
 if(existing){
  if(existing.participant===b.participant&&existing.kind===b.action&&existing.month===month&&existing.sale_id===saleId&&existing.delta_cent===delta&&existing.reason===why)return {ok:true,month,duplicate:true};
  throw fail('Identificador de operación ya utilizado.',409);
 }
 const r=await db.prepare('INSERT OR IGNORE INTO monthly_ranking_entries(id,participant,kind,month,sale_id,delta_cent,reason,admin_id,created_at) VALUES(?,?,?,?,?,?,?,?,?)').bind(b.id,b.participant,b.action,month,saleId,delta,why,owner,now).run();
 if(!r.meta.changes)throw fail('La venta externa ya está asignada al ranking. Anula su asignación antes de corregirla.',409);
 return {ok:true,month};
}
export async function rankingRoute(request,db,owner){
 const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
 try{
  const url=new URL(request.url);
  if(request.method==='GET')return json(await rankingManagement(db,owner,rankingMonth(url.searchParams.get('month')),url.searchParams.get('q')||'',url.searchParams.get('sale')||''));
  if(request.method!=='POST')return json({error:'Método no permitido.'},405);
  if(request.headers.get('Origin')!==url.origin||!request.headers.get('Content-Type')?.toLowerCase().startsWith('application/json'))return json({error:'Solicitud no autorizada.'},403);
  const raw=await request.text();if(raw.length>4096)return json({error:'Solicitud demasiado extensa.'},413);
  let body;try{body=JSON.parse(raw)}catch{return json({error:'Solicitud inválida.'},400)}
  return json(await mutateRanking(db,owner,body));
 }catch(e){if(e.status)return json({error:e.message},e.status);console.error('Ranking management unavailable',e?.name);return json({error:'No se pudo consultar o guardar el ranking. Reintenta.'},503)}
}
