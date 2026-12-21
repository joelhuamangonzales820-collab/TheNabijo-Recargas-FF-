// Owner-only, read-only references. Never treated as the actual cost of a new external sale.
import {superSusRetail} from './super-sus-retail.js';
import {robloxProduct} from './roblox-delivery.js';
import {MAX_CENT,localDateTime} from './external-sales.js';

const positive=n=>Number.isSafeInteger(n)&&n>0&&n<=MAX_CENT;
const unitSku=sku=>['evo-token','evo-crate'].includes(sku);
export async function externalCostChoices(db){
 const products=[
  ...superSusRetail([],{includeRetired:true}).map(p=>({id:p.id,name:p.name,game:'sus',unit:false})),
  ...Array.from({length:6},(_,i)=>robloxProduct(910001+i)).filter(Boolean).map(p=>({id:p.id,name:p.name,game:'roblox',unit:false}))
 ];
 let tables;
 try{tables=new Set((await db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all()).results.map(x=>x.name));}catch{return products}
 if(tables.has('catalog')){
  try{
   const cols=tables.has('catalog_units')?' LEFT JOIN catalog_units u ON u.product_id=c.id':'';
   const rows=(await db.prepare("SELECT c.id,c.name,c.cost,"+(cols?'u.sku':'NULL AS sku')+" FROM catalog c"+cols+" WHERE c.id>0 AND c.id<900001 ORDER BY c.id").all()).results;
   products.unshift(...rows.filter(p=>typeof p.name==='string'&&p.name.trim()&&p.name.length<=120).map(p=>({id:p.id,name:p.name,game:'ff',unit:unitSku(p.sku)||(!p.sku&&/^(fragmentos|cajas) evolutiv[oa]s$/i.test(p.name.trim())),knownUnit:unitSku(p.sku),configured:positive(p.cost)&&(!!p.sku||!/^(fragmentos|cajas) evolutiv[oa]s$/i.test(p.name.trim()))?p.cost:null})));
  }catch{}
 }
 if(!['yape_orders','ciru_dispatch','order_supplier_costs'].every(t=>tables.has(t)))return products;
 try{
  const byId=new Map(products.map(p=>[p.id,p]));
  const hasQty=tables.has('yape_order_quantities'),hasUnits=tables.has('catalog_units');
  const costColumns=(await db.prepare("PRAGMA table_info(order_supplier_costs)").all()).results.map(x=>x.name);
  const date=costColumns.includes('recorded_at')?'sc.recorded_at':'COALESCE(o.submitted,o.created)';
  // Variable products need the actual purchased unit count; fixed packages are one package per web order.
  const variable=hasUnits?"EXISTS(SELECT 1 FROM catalog_units u WHERE u.product_id=o.product_id AND u.sku IN ('evo-token','evo-crate'))":"0";
  const qty=hasQty?"CASE WHEN "+variable+" THEN q.quantity ELSE 1 END":"CASE WHEN "+variable+" THEN NULL ELSE 1 END";
  const sql="WITH known AS (SELECT o.product_id,sc.cost_cent,"+date+" AS cost_date,"+qty+" AS units,ROW_NUMBER() OVER(PARTITION BY o.product_id ORDER BY "+date+" DESC,o.id DESC) AS rank FROM yape_orders o JOIN ciru_dispatch d ON d.order_id=o.id JOIN order_supplier_costs sc ON sc.order_id=o.id"+(hasQty?" LEFT JOIN yape_order_quantities q ON q.order_id=o.id":"")+" WHERE o.status IN ('paid','delivered') AND d.state='delivered' AND sc.cost_cent>0 AND o.product_id>0"+(hasUnits?" AND (NOT "+variable+(hasQty?" OR q.quantity>0":"")+")":"")+") SELECT product_id,cost_cent,cost_date,units FROM known WHERE rank=1";
  const rows=(await db.prepare(sql).all()).results;
  for(const r of rows){
   const p=byId.get(r.product_id);
   if(!p||(p.unit&&(!hasUnits||!hasQty||!p.knownUnit))||!positive(r.cost_cent)||!Number.isSafeInteger(r.units)||r.units<1||r.units>100000||!Number.isSafeInteger(r.cost_date)||r.cost_date<=0||r.cost_date>Date.now()||(!p.unit&&r.units!==1))continue;
   p.history={cost:r.cost_cent,quantity:r.units,date:localDateTime(r.cost_date).slice(0,10)};
  }
 }catch{}
 return products;
}
