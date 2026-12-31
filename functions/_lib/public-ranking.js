// The public top five contains public aliases and monthly, aggregated amounts only.
// Never return account IDs, real names, individual payments/orders or raw notes.
import {rankingMonth,rankingTables,rankingWebSource,rankingExternalSource,monthlyRankingQuery} from './monthly-ranking.js';

const units=Object.freeze({
 ff:{label:'Free Fire',unit:'Diamantes'},sus:{label:'Super Sus',unit:'Goldstar'},
 roblox:{label:'Roblox',unit:'Robux'},blood:{label:'Blood Strike',unit:'Gold'},
 ml:{label:'Mobile Legends',unit:'Diamantes'}
});
const gameFromId=id=>id>=900001&&id<=900012?'sus':id>=910001&&id<=910006?'roblox':id>=930001&&id<=930008?'blood':id>=940001&&id<950000?'ml':id>0&&id<900000?'ff':null;
const prefixGames={'free fire':'ff','super sus':'sus','roblox':'roblox','blood strike':'blood','mobile legends':'ml'};
const unitPattern={ff:'diamantes?',ml:'diamantes?',sus:'(?:goldstars?|oro\\s*estrellas?)',roblox:'robux',blood:'gold'};
const numberToken='(?:[0-9]{1,3}(?:[.,\\s][0-9]{3})+|[0-9]+)';
const countToken=numberToken+'(?:\\s*\\+\\s*'+numberToken+')*';
const normalize=v=>String(v||'').normalize('NFKC').trim().toLowerCase();
function amountOf(value){
 const parts=value.split('+').map(p=>Number(p.replace(/[.,\s]/g,'')));
 if(parts.some(n=>!Number.isSafeInteger(n)||n<0||n>1000000))return null;
 const result=parts.reduce((a,b)=>a+b,0);return result>0&&result<=1000000?result:null;
}
export function productUnits(product,game,qty=1){
 let name=normalize(product);
 const prefix=name.match(/^(free fire|super sus|roblox|blood strike|mobile legends)\s*(?:[·:–-]\s*)/i);
 if(prefix){const explicit=prefixGames[prefix[1]];if(game&&game!=='other'&&explicit!==game)return null;game=explicit;name=name.slice(prefix[0].length)}
 if(!Object.hasOwn(units,game)||!Number.isSafeInteger(qty)||qty<1||qty>100000)return null;
 // The order snapshot already contains the package, and quantity is the number
 // of packages. A suffix only corroborates it; never multiply twice.
 const multiply=name.match(/\s*[×x]\s*(\d{1,6})$/i);
 if(multiply){const stated=Number(multiply[1]);if(stated<1||stated>100000||(qty!==1&&qty!==stated))return null;qty=stated;name=name.slice(0,multiply.index).trim()}
 const pattern=unitPattern[game];
 const m=name.match(new RegExp('^('+countToken+')\\s*'+pattern+'$','i'))||name.match(new RegExp('^'+pattern+'\\s*[:–-]?\\s*('+countToken+')$','i'));
 if(!m)return null;
 const amount=amountOf(m[1]);if(amount===null)return null;
 const total=amount*qty;return Number.isSafeInteger(total)?{game,amount:total}:null;
}
function aliasOnly(alias){
 const v=String(alias||'').trim().slice(0,60);
 // Do not fall back to a legal name, and avoid publishing an email/phone used as an alias.
 return v&&!/[@]|[\p{Cc}\p{Cs}\u202A-\u202E\u2066-\u2069]/u.test(v)&&!(v.replace(/\D/g,'').length>=8&&/^[\d\s()+.\-]+$/.test(v))?v:'Comprador anónimo';
}
function exclusion(tables,email){
 const checks=[],args=[];
 if(tables.has('customer_emails')){checks.push("SELECT 'u:'||user_id FROM customer_emails WHERE lower(trim(email))=?");args.push(email)}
 if(tables.has('auth_email_identities')){checks.push("SELECT 'u:'||user_id FROM auth_email_identities WHERE email_key=?");args.push(email)}
 return {where:checks.length?'participant NOT IN ('+checks.join(' UNION ')+')':'1=1',args};
}
async function listMonths(db,tables,current,exclude){
 const {joins,paidAt,eligible}=rankingWebSource(tables),parts=[];
 if(tables.has('yape_orders'))parts.push("SELECT 'u:'||o.user_id AS participant,strftime('%Y-%m',"+paidAt+"/1000,'unixepoch','-5 hours') AS month FROM yape_orders o"+joins+" WHERE "+eligible);
 if(rankingExternalSource(tables))parts.push("SELECT e.participant,strftime('%Y-%m',s.occurred/1000,'unixepoch','-5 hours') AS month FROM monthly_ranking_entries e JOIN owner_external_sales s ON s.id=e.sale_id WHERE e.kind='external' AND e.voided_at IS NULL AND s.voided_at IS NULL");
 if(tables.has('monthly_ranking_entries'))parts.push("SELECT participant,month FROM monthly_ranking_entries WHERE kind='adjustment' AND voided_at IS NULL");
 if(!parts.length){const out=[],cursor=new Date(current+'-01T12:00:00Z'),earliest=current<'2026-12'?current:'2026-12';while(cursor.toISOString().slice(0,7)>=earliest){out.push(cursor.toISOString().slice(0,7));cursor.setUTCMonth(cursor.getUTCMonth()-1)}return out}
 const rows=(await db.prepare("WITH activity AS ("+parts.join(' UNION ALL ')+") SELECT MIN(month) AS first_month FROM activity WHERE "+exclude.where+" AND month>=? AND month<=?").bind(...exclude.args,'2000-01',current).all()).results;
 const first=rows[0]?.first_month,launch='2026-12';
 const earliest=first&&first<launch?first:launch<current?launch:current;
 const out=[],cursor=new Date(current+'-01T12:00:00Z');
 while(cursor.toISOString().slice(0,7)>=earliest){out.push(cursor.toISOString().slice(0,7));cursor.setUTCMonth(cursor.getUTCMonth()-1)}
 return out;
}
async function rechargeDetails(db,tables,range,participants){
 const result=new Map(participants.map(p=>[p,new Map()]));
 if(!participants.length)return result;
 const {start,end}=range,{joins,paidAt,eligible}=rankingWebSource(tables),placeholders=participants.map(()=>'?').join(',');
 const queries=[];
 if(tables.has('yape_orders')){
  const quantity=tables.has('yape_order_quantities');
  queries.push(db.prepare("SELECT 'u:'||o.user_id AS participant,o.product_id,o.product_name AS product,"+(quantity?'COALESCE(q.quantity,1)':'1')+" AS quantity,COUNT(*) AS copies FROM yape_orders o"+joins+(quantity?' LEFT JOIN yape_order_quantities q ON q.order_id=o.id':'')+" WHERE "+eligible+" AND "+paidAt+">=? AND "+paidAt+"<? AND 'u:'||o.user_id IN ("+placeholders+") GROUP BY o.user_id,o.product_id,o.product_name,"+(quantity?"COALESCE(q.quantity,1)":"quantity")).bind(start,end,...participants));
 }
 if(rankingExternalSource(tables))queries.push(db.prepare("SELECT e.participant,s.game,s.product,s.quantity,COUNT(*) AS copies FROM monthly_ranking_entries e JOIN owner_external_sales s ON s.id=e.sale_id WHERE e.kind='external' AND e.voided_at IS NULL AND s.voided_at IS NULL AND s.occurred>=? AND s.occurred<? AND e.participant IN ("+placeholders+") GROUP BY e.participant,s.game,s.product,s.quantity").bind(start,end,...participants));
 if(!queries.length)return result;
 const rows=(await db.batch(queries)).flatMap(r=>r.results);
 for(const r of rows){
  const parsed=productUnits(r.product,r.game||gameFromId(r.product_id),Number(r.quantity)),map=result.get(r.participant);
  if(!map||!parsed)continue;
  const sum=(map.get(parsed.game)||0)+parsed.amount*Number(r.copies||1);if(Number.isSafeInteger(sum))map.set(parsed.game,sum);
 }
 return result;
}
export async function publicMonthlyRanking(db,ownerEmail,requestedMonth,now=Date.now()){
 const current=rankingMonth(null,now).month,range=rankingMonth(requestedMonth,now);
 if(range.month>current)throw Object.assign(Error('Ese mes todavía no está disponible.'),{status:400});
 const email=String(ownerEmail||'').trim().toLowerCase();
 if(!email)throw Error('Owner not configured');
 const tables=await rankingTables(db);
 const exclude=exclusion(tables,email),{cte,args}=monthlyRankingQuery(tables,range,exclude.where,exclude.args);
 const account=tables.has('customer_accounts'),guest=tables.has('monthly_ranking_guests');
 const alias=account&&guest?'COALESCE(a.alias,g.alias)':account?'a.alias':guest?'g.alias':'NULL';
 const query=db.prepare(cte+"SELECT m.participant,m.spentCent,m.orders,"+alias+" AS alias FROM monthly m"+
  (account?" LEFT JOIN customer_accounts a ON m.participant='u:'||a.user_id":"")+
  (guest?" LEFT JOIN monthly_ranking_guests g ON m.participant='g:'||g.id":"")+
  " ORDER BY m.spentCent DESC,m.orders DESC,m.participant LIMIT 5").bind(...args);
 const [top,months]=await Promise.all([query.all(),listMonths(db,tables,current,exclude)]);
 const details=await rechargeDetails(db,tables,range,top.results.map(x=>x.participant));
 return {month:range.month,currentMonth:current,months,ranking:top.results.map((x,i)=>{
  const data=details.get(x.participant),recharges=Object.keys(units).filter(k=>data?.has(k)).map(k=>({game:units[k].label,unit:units[k].unit,amount:data.get(k)}));
  return {position:i+1,alias:aliasOnly(x.alias),spentCent:x.spentCent,orders:x.orders,recharges};
 })};
}
