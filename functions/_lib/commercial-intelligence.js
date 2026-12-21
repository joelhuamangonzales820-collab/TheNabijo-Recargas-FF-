// Commercial reports only. No writes, payment requests, customer identifiers or provider calls.
import {paymentTimeSQL,pendingPaidFilter} from './order-monitor.js';
import {EXTERNAL_PRODUCT_ID,EXTERNAL_PRODUCT_NAME,externalSummary} from './external-sales.js';
const DAY=86400000,OFFSET=18000000;
export const GAMES=Object.freeze({ff:'Free Fire',sus:'Super Sus',roblox:'Roblox',other:'Otros'});
const GAME_SQL="CASE WHEN o.product_id BETWEEN 900001 AND 900012 THEN 'sus' WHEN o.product_id BETWEEN 910001 AND 910006 THEN 'roblox' WHEN o.product_id BETWEEN 1 AND 899999 THEN 'ff' ELSE 'other' END";
export const dayKey=ms=>new Date(ms-OFFSET).toISOString().slice(0,10);
export function reportWindow(days,now=Date.now()){
 if(![7,30,90].includes(days)||!Number.isSafeInteger(now))return null;
 const today=Math.floor((now-OFFSET)/DAY)*DAY+OFFSET;
 return {start:today-(days-1)*DAY,end:now+1,today,days,historyStart:today-28*DAY};
}
function archiveFilter(names){return names.has('royal_test_orders')?" AND NOT EXISTS(SELECT 1 FROM royal_test_orders t WHERE t.order_id=o.id)":""}
export function salesSource(names){
 const {joins,paidAt}=paymentTimeSQL(names);
 const hasCost=names.has('order_supplier_costs')&&names.has('ciru_dispatch');
 const cost=hasCost?"CASE WHEN d.state='delivered' AND sc.cost_cent>0 THEN sc.cost_cent END":"NULL";
 const cashback=names.has('wallet_adjustments')?"COALESCE((SELECT SUM(w.delta_cent) FROM wallet_adjustments w WHERE w.id='cashback:'||o.id AND w.delta_cent>0),0)":"0";
 const referral=names.has('referral_awards')?"COALESCE((SELECT SUM(r.amount_cent) FROM referral_awards r WHERE r.order_id=o.id),0)":"0";
 const from=" FROM yape_orders o"+joins+(hasCost?" LEFT JOIN order_supplier_costs sc ON sc.order_id=o.id LEFT JOIN ciru_dispatch d ON d.order_id=o.id":"");
 const where=" WHERE o.status='delivered' AND o.product_id>0 AND o.payment_id IS NOT NULL AND o.cents>0"+archiveFilter(names);
 const dated=from+where+" AND "+paidAt+">=(SELECT start FROM bounds) AND "+paidAt+"<(SELECT end FROM bounds)";
 const external=names.has('owner_external_sales')?" UNION ALL SELECT "+EXTERNAL_PRODUCT_ID+","+EXTERNAL_PRODUCT_NAME+",sale_cent,game,occurred,cost_cent,0,0 FROM owner_external_sales WHERE voided_at IS NULL AND occurred>=(SELECT start FROM bounds) AND occurred<(SELECT end FROM bounds)":"";
 const externalFirst=names.has('owner_external_sales')?" UNION ALL SELECT game,occurred FROM owner_external_sales WHERE voided_at IS NULL AND occurred<(SELECT end FROM bounds)":"";
 return {cte:"WITH bounds(start,end) AS (VALUES(?,?)), sales AS (SELECT o.product_id,o.product_name,o.cents,"+GAME_SQL+" AS game,"+paidAt+" AS paid_at,"+cost+" AS cost,"+cashback+" AS cashback,"+referral+" AS referral"+dated+external+") ",first:"WITH bounds(end) AS (VALUES(?)), history AS (SELECT "+GAME_SQL+" AS game,"+paidAt+" AS paid_at"+from+where+" AND "+paidAt+"<(SELECT end FROM bounds)"+externalFirst+") SELECT game,MIN(paid_at) AS first FROM history GROUP BY game",hasCost,hasRewards:names.has('wallet_adjustments')&&names.has('referral_awards')};
}
const aggregate="COUNT(*) AS orders,COALESCE(SUM(cents),0) AS sales,COUNT(cost) AS known,COALESCE(SUM(cost),0) AS costs,COALESCE(SUM(CASE WHEN cost IS NOT NULL THEN cents ELSE 0 END),0) AS known_sales,COALESCE(SUM(cashback+referral),0) AS rewards,SUM(CASE WHEN cost IS NOT NULL THEN cents-cost-cashback-referral END) AS contribution,MAX(CASE WHEN cost IS NOT NULL THEN cost+cashback+referral END) AS max_direct";
const blank=()=>({orders:0,sales:0,known:0,costs:0,known_sales:0,rewards:0,contribution:null,max_direct:null});
const toRows=r=>{if(!Array.isArray(r?.results))throw Error('Invalid query result');return r.results;};
function totals(rows){
 const out=blank();
 for(const row of rows){for(const key of ['orders','sales','known','costs','known_sales','rewards'])out[key]+=row[key]||0;if(row.known)out.contribution=(out.contribution??0)+(row.contribution??0)}
 return out;
}
export function marginPercent(row){return row?.known_sales>0&&Number.isSafeInteger(row?.contribution)?100*row.contribution/row.known_sales:null}
export function priceReference(row,rewardsKnown){
 // Only fixed packages; historical variable quantities cannot be compared safely.
 const id=row.product_id,fixed=(id>=1&&id<=9)||(id>=900001&&id<=900012&&id!==900009)||(id>=910001&&id<=910006);
 if(!rewardsKnown||!fixed||row.orders<3||row.known!==row.orders||!Number.isSafeInteger(row.max_direct)||row.max_direct<=0)return null;
 // Illustrative price for 10% direct contribution using maximum recorded direct cost.
 // Not a supplier quote, and not an instruction to change retail prices.
 const cents=(BigInt(row.max_direct)*10n+8n)/9n;
 return cents<=BigInt(Number.MAX_SAFE_INTEGER)?Number(cents):null;
}
export function forecast(history,first,window){
 const days=Array(28).fill(null).map((_,i)=>({day:dayKey(window.historyStart+i*DAY),...blank()}));
 const dates=new Map(days.map(x=>[x.day,x]));
 for(const row of history){const current=dates.get(row.day);if(current){const total=totals([current,row]);Object.assign(current,total)}}
 const sum=totals(days),active=days.filter(x=>x.orders>0).length;
 if(!Number.isSafeInteger(first)||first>window.historyStart||sum.orders<14||active<7)return {ready:false,orders:sum.orders,activeDays:active};
 const weeks=[0,1,2,3].map(i=>totals(days.slice(i*7,(i+1)*7)));
 const recent=weeks[3],previous=weeks[2],costReady=sum.known===sum.orders;
 return {ready:true,orders:sum.orders,activeDays:active,expectedOrders:Math.round(sum.orders/4),sales:Math.round(sum.sales/4),min:Math.min(...weeks.map(x=>x.sales)),max:Math.max(...weeks.map(x=>x.sales)),recent:recent.sales,previous:previous.sales,change:previous.sales>0?100*(recent.sales-previous.sales)/previous.sales:null,cost:costReady?Math.ceil(sum.costs/4):null,known:sum.known};
}
export async function commercialReport(db,days,game='all',now=Date.now()){
 const window=reportWindow(days,now);if(!window||!(game==='all'||Object.hasOwn(GAMES,game)))throw Error('Invalid report filter');
 const names=new Set(toRows(await db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all()).map(r=>r.name));
 if(!names.has('yape_orders'))return null;
 const source=salesSource(names),q=(sql,start=window.start,end=window.end)=>db.prepare(source.cte+sql).bind(start,end);
 const pendingSQL="SELECT COUNT(*) AS orders,COALESCE(SUM(o.cents),0) AS sales FROM yape_orders o WHERE "+pendingPaidFilter(names);
 const expensesPresent=names.has('owner_business_expenses'),walletPresent=names.has('wallet_adjustments');
 const [games,products,hours,daily,history,first,pending,expenses,prizes,wallet,external]=await Promise.all([
  q("SELECT game,"+aggregate+" FROM sales GROUP BY game").all().then(toRows),
  (game==='all'?q("SELECT game,product_id,MAX(product_name) AS label,"+aggregate+" FROM sales GROUP BY game,product_id ORDER BY orders DESC,sales DESC,product_id LIMIT 40"):db.prepare(source.cte+"SELECT game,product_id,MAX(product_name) AS label,"+aggregate+" FROM sales WHERE game=? GROUP BY game,product_id ORDER BY orders DESC,sales DESC,product_id LIMIT 40").bind(window.start,window.end,game)).all().then(toRows),
  q("SELECT strftime('%H',paid_at/1000,'unixepoch','-5 hours') AS hour,"+aggregate+" FROM sales GROUP BY hour ORDER BY hour").all().then(toRows),
  q("SELECT strftime('%Y-%m-%d',paid_at/1000,'unixepoch','-5 hours') AS day,"+aggregate+" FROM sales GROUP BY day ORDER BY day",Math.max(window.start,window.today-13*DAY)).all().then(toRows),
  q("SELECT game,strftime('%Y-%m-%d',paid_at/1000,'unixepoch','-5 hours') AS day,"+aggregate+" FROM sales GROUP BY game,day ORDER BY day",window.historyStart,window.today).all().then(toRows),
  db.prepare(source.first).bind(window.end).all().then(toRows),
  db.prepare(pendingSQL).first(),
  expensesPresent?db.prepare("SELECT COUNT(CASE WHEN kind='operating' THEN 1 END) AS entries,COALESCE(SUM(CASE WHEN kind='operating' THEN cents ELSE 0 END),0) AS operating,COALESCE(SUM(CASE WHEN kind='supplier_deposit' THEN cents ELSE 0 END),0) AS deposits FROM owner_business_expenses WHERE occurred>=? AND occurred<?").bind(window.start,window.today+DAY).first():null,
  walletPresent?db.prepare("SELECT COALESCE(SUM(delta_cent),0) AS cents FROM wallet_adjustments WHERE id LIKE 'monthly-prize:%' AND delta_cent>0 AND created>=? AND created<?").bind(window.start,window.end).first():null,
  walletPresent?db.prepare("WITH movements AS (SELECT user_id,CASE WHEN product_id=0 AND status='paid' THEN cents WHEN product_id>0 AND status IN ('paid','delivered') AND payment_id LIKE 'wallet:%' THEN -cents ELSE 0 END AS delta FROM yape_orders UNION ALL SELECT user_id,delta_cent FROM wallet_adjustments), balances AS (SELECT user_id,SUM(delta) AS balance FROM movements GROUP BY user_id) SELECT COUNT(CASE WHEN balance>0 THEN 1 END) AS accounts,COALESCE(SUM(CASE WHEN balance>0 THEN balance ELSE 0 END),0) AS cents FROM balances").first():null,
  externalSummary(db,window.start,window.end)
 ]);
 const total=totals(games),allGames=Object.keys(GAMES).filter(g=>g!=='other'||games.some(x=>x.game===g)||history.some(x=>x.game===g)).map(g=>({game:g,...(games.find(x=>x.game===g)||blank()),forecast:forecast(history.filter(x=>x.game===g),first.find(x=>x.game===g)?.first,window)}));
 const forecastAll=forecast(history,first.length?Math.min(...first.map(x=>x.first)):null,window);
 const daysShown=Math.min(days,14),dailyFull=Array(daysShown).fill(null).map((_,i)=>{const day=dayKey(window.today-(daysShown-1-i)*DAY);return daily.find(x=>x.day===day)||{day,...blank()}});
 const peak=hours.filter(x=>x.orders>0).sort((a,b)=>b.orders-a.orders||b.sales-a.sales||a.hour.localeCompare(b.hour))[0]||null;
 const fullCost=source.hasCost&&total.orders===total.known;
 // Zero is meaningful only when the corresponding tables are available.
 const result=fullCost&&source.hasRewards&&expenses!==null&&prizes!==null?(total.contribution??0)-expenses.operating-prizes.cents:null;
 return {window,game,total,external,games:allGames,products,daily:dailyFull,hours,peak,pending,expenses,prizes,wallet,forecast:forecastAll,fullCost,rewardsKnown:source.hasRewards,result};
}
