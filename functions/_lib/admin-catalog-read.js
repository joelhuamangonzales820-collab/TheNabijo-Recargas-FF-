import {effectiveCategory, STOCK_GROUPS} from '../api/catalog.js';
// Admin GET only: read a single consistent snapshot of an already migrated catalog.
// If any prerequisite is missing, the caller runs the existing full initializer.
// No mutation, caching, price override or change to checkout/POST behavior.
// Keep REQUIRED_MIGRATIONS in sync with new catalog.js migrations; the regression test checks this.
const REQUIRED_MIGRATIONS=Object.freeze([
 'diamond-110-promo-380-320-v1','diamond-1166-label-v1','diamond-promotions-dec02-v1',
 'evo-token-reference-20','evo-max-2-7-price-205','evo-max-sale-prices-v1','maxeo-1-7-price-115-dec05','evo-token-1000-dec07',
 'diamond-sale-dec10-hexz-v1','booyah-flash-retired-dec07','booyah-restock-dec07','fragments-pause-dec07',
 'only-passes-diamonds-stock-dec07','only-passes-diamonds-other-dec07','direct-sales-dec10-v1','ff-gifts-paused-dec21-v1','ff-hexz-cards-dec22-v1','ff-retire-1000-fragments-dec22-v1','ff-572-price-1520-dec23-v1','ff-6160-newyear-coupon-dec26-v1'
]);
const REQUIRED_SKUS=Object.freeze(['evo-token','evo-crate','evo-token-1000',...Array.from({length:6},(_,i)=>'evo-max-'+(i+1)+'-7')]);
export async function readAdminCatalog(db,now=Date.now()){
 if(now<Date.parse('2026-12-08T23:30:00-05:00'))return null;
 try{
  const result=await db.batch([
   db.prepare('SELECT name FROM catalog_migrations'),
   db.prepare('SELECT c.*,g.category AS saved_category,u.sku,u.min_qty,u.max_qty FROM catalog c LEFT JOIN catalog_categories g ON g.product_id=c.id LEFT JOIN catalog_units u ON u.product_id=c.id ORDER BY c.id'),
   db.prepare('SELECT stock_group,paused FROM store_stock'),
   db.prepare('SELECT product_id,restored FROM dec08_flash_prices'),
   db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='store_stock'")
  ]);
  if(result.length!==5||result.some(r=>r.success===false||!Array.isArray(r.results)))return null;
  const [ms,ps,stock,flash,schema]=result.map(r=>r.results);
  const migrations=new Set(ms.map(x=>x.name)),ids=new Set(ps.map(p=>p.id)),skus=new Set(ps.filter(p=>Number.isSafeInteger(p.min_qty)&&Number.isSafeInteger(p.max_qty)&&p.min_qty>0&&p.max_qty>=p.min_qty).map(p=>p.sku));
  if(!REQUIRED_MIGRATIONS.every(m=>migrations.has(m))||!Array.from({length:9},(_,i)=>i+1).every(id=>ids.has(id))||!REQUIRED_SKUS.every(s=>skus.has(s)))return null;
  if(!schema[0]?.sql?.includes("'cards'")||!Object.keys(STOCK_GROUPS).every(key=>stock.some(r=>r.stock_group===key&&[0,1].includes(r.paused))))return null;
  if(flash.some(x=>x.restored!==1))return null;
  if(migrations.has('diamond-6160-flash-dec08-v1')&&ps.some(p=>p.id===6&&p.cents===12000&&String(p.name).trim().toLowerCase()==='6160 diamantes')&&!flash.some(x=>x.product_id===6))return null;
  return {products:ps.map(p=>({...p,category:effectiveCategory(p),unit:['evo-token','evo-crate'].includes(p.sku)})),pausedStock:new Set(stock.filter(r=>r.paused===1).map(r=>r.stock_group))};
 }catch{return null}
}
