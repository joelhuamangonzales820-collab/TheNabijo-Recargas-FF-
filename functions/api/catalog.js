import {withNewyearPromo} from '../_lib/newyear-diamond-promo.js';
import {FF_CARDS,ffCard} from '../_lib/ff-card-products.js';
import {publicFeatures} from '../_lib/store-features.js';
import {ensureBooyahFlash,campaignSchema,NEWYEAR_6160_COUPON_ID} from '../_lib/campaigns.js';
export function categoryFor(name){
 const n=String(name).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 if(/fragment|token|evolutiv|maxeo|maxear|caja.*evo/.test(n))return 'evo';
 if(/pase|booyah/.test(n))return 'passes';
 if(/tarjeta|semanal|mensual|membresia/.test(n))return 'cards';
 if(/diamante/.test(n))return 'diamonds';
 return 'other';
}
// An explicit direct diamond package name overrides an erroneous saved category, not membership labels.
export function effectiveCategory(p){
 if(['evo-token','evo-crate','evo-token-1000'].includes(p.sku)||/^evo-max-[1-6]-7$/.test(p.sku||''))return 'evo';
 const n=String(p.name||'').trim().toLowerCase();
 if(/^(?:diamantes?\s*[:\-]?\s*[0-9][0-9., +]*|[0-9][0-9., +]*\s*diamantes?)$/.test(n))return 'diamonds';
 if(categoryFor(n)==='cards')return 'cards';
 return p.saved_category||categoryFor(p.name);
}
export const STOCK_GROUPS={diamonds:'Diamantes',cards:'Tarjetas Free Fire',passes:'Pases Booyah',fragments:'Fragmentos evolutivos',crates:'Cajas evolutivas',maxeo:'Maxeos de armas'};
export function isMaxeoName(name){return /maxeo|maxear|maxim|nivel\s*[1-6]\s*(?:a|al|→|->|–|-)\s*(?:nivel\s*)?7|\bmx[1-6]\b/.test(String(name||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase())}
export function productGroup(p){
 if(['evo-token','evo-token-1000'].includes(p.sku))return 'fragments';
 if(p.sku==='evo-crate')return 'crates';
 if(/^evo-max-[1-6]-7$/.test(p.sku||'')||isMaxeoName(p.name))return 'maxeo';
 if(p.category!=='evo')return p.category;
 const name=String(p.name).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 if(/caja|crate/.test(name))return 'crates';
 return 'fragments';
}
// Hide these products from new customer purchases, retaining internal records and paid fulfillment.
export function isPublicFreeFireProduct(p){return p.sku!=='evo-token-1000'&&!/^1000 fragmentos evolutivos$/i.test(String(p.name||'').trim())&&(['diamonds','passes','fragments','crates'].includes(productGroup(p))||!!ffCard(p))}
export async function stockState(db){
 await db.prepare("CREATE TABLE IF NOT EXISTS store_stock (stock_group TEXT PRIMARY KEY CHECK(stock_group IN ('diamonds','fragments','crates','maxeo','passes','cards')), paused INTEGER NOT NULL CHECK(paused IN (0,1)))").run();
 const schema=await db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='store_stock'").first();
 if(!schema?.sql?.includes("'cards'")){
  // D1 batch is transactional; preserve all existing paused states.
  await db.batch([
   db.prepare("CREATE TABLE IF NOT EXISTS store_stock_v2 (stock_group TEXT PRIMARY KEY CHECK(stock_group IN ('diamonds','fragments','crates','maxeo','passes','cards')), paused INTEGER NOT NULL CHECK(paused IN (0,1)))"),
   db.prepare("INSERT OR REPLACE INTO store_stock_v2(stock_group,paused) SELECT stock_group,paused FROM store_stock"),
   db.prepare("DROP TABLE store_stock"),
   db.prepare("ALTER TABLE store_stock_v2 RENAME TO store_stock")
  ]);
 }
 const rows=(await db.prepare('SELECT stock_group,paused FROM store_stock').all()).results;
 return new Set(rows.filter(r=>r.paused===1).map(r=>r.stock_group));
}
export async function setStock(db,group,paused){
 if(!Object.hasOwn(STOCK_GROUPS,group)||typeof paused!=='boolean')throw Error('Stock inválido');
 await stockState(db);
 await db.prepare('INSERT INTO store_stock(stock_group,paused) VALUES(?,?) ON CONFLICT(stock_group) DO UPDATE SET paused=excluded.paused').bind(group,paused?1:0).run();
}
export const names=['110 diamantes','341 diamantes','572 diamantes','1166 diamantes','2398 diamantes','6160 diamantes','Pase Booyah','Tarjeta semanal','Tarjeta mensual'];
const defaults=[320,1000,1500,2700,5380,12500,500,700,3000];
export async function catalog(db){await db.prepare('CREATE TABLE IF NOT EXISTS prices (id INTEGER PRIMARY KEY,cents INTEGER NOT NULL CHECK(cents>0))').run();await db.prepare('CREATE TABLE IF NOT EXISTS catalog (id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL,cents INTEGER NOT NULL,cost INTEGER NOT NULL DEFAULT 0,old INTEGER NOT NULL DEFAULT 0,image TEXT NOT NULL DEFAULT \'\',active INTEGER NOT NULL DEFAULT 1)').run();await db.batch(names.map((n,i)=>db.prepare('INSERT OR IGNORE INTO catalog(id,name,cents) VALUES(?,?,COALESCE((SELECT cents FROM prices WHERE id=?),?))').bind(i+1,n,i,defaults[i])));await db.prepare("CREATE TABLE IF NOT EXISTS catalog_categories (product_id INTEGER PRIMARY KEY REFERENCES catalog(id), category TEXT NOT NULL CHECK(category IN ('diamonds','passes','cards','evo','other')))").run();await db.prepare("CREATE TABLE IF NOT EXISTS catalog_units (product_id INTEGER PRIMARY KEY REFERENCES catalog(id), sku TEXT NOT NULL UNIQUE, min_qty INTEGER NOT NULL, max_qty INTEGER NOT NULL)").run();await db.batch([
 db.prepare("INSERT INTO catalog(name,cents,cost) SELECT 'Fragmentos evolutivos',15,0 WHERE NOT EXISTS(SELECT 1 FROM catalog_units WHERE sku='evo-token') AND NOT EXISTS(SELECT 1 FROM catalog WHERE lower(trim(name))='fragmentos evolutivos')"),
 db.prepare("INSERT OR IGNORE INTO catalog_units(product_id,sku,min_qty,max_qty) SELECT id,'evo-token',50,1450 FROM catalog WHERE lower(trim(name))='fragmentos evolutivos' AND NOT EXISTS(SELECT 1 FROM catalog_units WHERE sku='evo-token') ORDER BY id LIMIT 1"),
 db.prepare("UPDATE catalog SET cents=15,old=0 WHERE id=(SELECT product_id FROM catalog_units WHERE sku='evo-token') AND changes()=1"),
 db.prepare("INSERT INTO catalog(name,cents,cost,old) SELECT 'Maxeo nivel 1 a 7',14500,0,21750 WHERE NOT EXISTS(SELECT 1 FROM catalog_units WHERE sku='evo-max-1-7') AND NOT EXISTS(SELECT 1 FROM catalog WHERE lower(trim(name))='maxeo nivel 1 a 7')"),
 db.prepare("INSERT OR IGNORE INTO catalog_units(product_id,sku,min_qty,max_qty) SELECT id,'evo-max-1-7',1450,1450 FROM catalog WHERE lower(trim(name))='maxeo nivel 1 a 7' AND NOT EXISTS(SELECT 1 FROM catalog_units WHERE sku='evo-max-1-7') ORDER BY id LIMIT 1"),
 db.prepare("UPDATE catalog SET cents=14500,old=21750 WHERE id=(SELECT product_id FROM catalog_units WHERE sku='evo-max-1-7') AND changes()=1"),
 db.prepare("INSERT INTO catalog(name,cents,cost,old) SELECT 'Cajas evolutivas',55,0,60 WHERE NOT EXISTS(SELECT 1 FROM catalog_units WHERE sku='evo-crate') AND NOT EXISTS(SELECT 1 FROM catalog WHERE lower(trim(name))='cajas evolutivas')"),
 db.prepare("INSERT OR IGNORE INTO catalog_units(product_id,sku,min_qty,max_qty) SELECT id,'evo-crate',10,500 FROM catalog WHERE lower(trim(name))='cajas evolutivas' AND NOT EXISTS(SELECT 1 FROM catalog_units WHERE sku='evo-crate') ORDER BY id LIMIT 1"),
 db.prepare("UPDATE catalog SET cents=55,old=60 WHERE id=(SELECT product_id FROM catalog_units WHERE sku='evo-crate') AND changes()=1")
]);await db.prepare("CREATE TABLE IF NOT EXISTS catalog_migrations (name TEXT PRIMARY KEY)").run();
await db.batch([
 db.prepare("UPDATE catalog SET cents=320,old=380 WHERE id=1 AND lower(trim(name))='110 diamantes' AND NOT EXISTS(SELECT 1 FROM catalog_migrations WHERE name='diamond-110-promo-380-320-v1')"),
 db.prepare("INSERT OR IGNORE INTO catalog_migrations(name) VALUES('diamond-110-promo-380-320-v1')")
]);
// Correct the package label in existing D1 catalogs, preserving product IDs, prices, assets and past orders.
await db.batch([
 db.prepare("UPDATE catalog SET name='1166 diamantes' WHERE id=4 AND lower(trim(name)) IN ('1167 diamantes','1,167 diamantes','1.167 diamantes','1 167 diamantes','diamantes 1167','diamantes 1,167','diamantes 1.167') AND NOT EXISTS(SELECT 1 FROM catalog_migrations WHERE name='diamond-1166-label-v1')"),
 db.prepare("INSERT OR IGNORE INTO catalog_migrations(name) VALUES('diamond-1166-label-v1')")
]);
await db.batch([
 db.prepare("UPDATE catalog SET cents=1000,old=1100 WHERE id=2 AND lower(trim(name))='341 diamantes' AND NOT EXISTS(SELECT 1 FROM catalog_migrations WHERE name='diamond-promotions-dec02-v1')"),
 db.prepare("UPDATE catalog SET cents=1500,old=1650 WHERE id=3 AND lower(trim(name))='572 diamantes' AND NOT EXISTS(SELECT 1 FROM catalog_migrations WHERE name='diamond-promotions-dec02-v1')"),
 db.prepare("UPDATE catalog SET cents=2700,old=2900 WHERE id=4 AND lower(trim(name))='1166 diamantes' AND NOT EXISTS(SELECT 1 FROM catalog_migrations WHERE name='diamond-promotions-dec02-v1')"),
 db.prepare("UPDATE catalog SET cents=5380,old=5500 WHERE id=5 AND lower(trim(name))='2398 diamantes' AND NOT EXISTS(SELECT 1 FROM catalog_migrations WHERE name='diamond-promotions-dec02-v1')"),
 db.prepare("UPDATE catalog SET cents=12500,old=13000 WHERE id=6 AND lower(trim(name))='6160 diamantes' AND NOT EXISTS(SELECT 1 FROM catalog_migrations WHERE name='diamond-promotions-dec02-v1')"),
 db.prepare("INSERT OR IGNORE INTO catalog_migrations(name) VALUES('diamond-promotions-dec02-v1')")
]);await db.batch([
 db.prepare("UPDATE catalog SET old=20 WHERE id=(SELECT product_id FROM catalog_units WHERE sku='evo-token') AND cents=15 AND old=0 AND NOT EXISTS(SELECT 1 FROM catalog_migrations WHERE name='evo-token-reference-20')"),
 db.prepare("INSERT OR IGNORE INTO catalog_migrations(name) VALUES('evo-token-reference-20')")
]);const maxBundles=[[2,1420],[3,1360],[4,1240],[5,1000],[6,600]];
await db.batch(maxBundles.flatMap(([level,qty])=>{
 const name='Maxeo nivel '+level+' a 7',sku='evo-max-'+level+'-7';
 return [
 db.prepare("INSERT INTO catalog(name,cents,cost,old,active) SELECT ?,0,0,?,0 WHERE NOT EXISTS(SELECT 1 FROM catalog_units WHERE sku=?) AND NOT EXISTS(SELECT 1 FROM catalog WHERE lower(trim(name))=lower(?))").bind(name,qty*15,sku,name),
 db.prepare("INSERT OR IGNORE INTO catalog_units(product_id,sku,min_qty,max_qty) SELECT id,?,?,? FROM catalog WHERE lower(trim(name))=lower(?) AND NOT EXISTS(SELECT 1 FROM catalog_units WHERE sku=?) AND NOT EXISTS(SELECT 1 FROM catalog_units u WHERE u.product_id=catalog.id) ORDER BY id LIMIT 1").bind(sku,qty,qty,name,sku)
 ];
}));
await db.batch([
 db.prepare("UPDATE catalog SET cents=20500,old=21300 WHERE id=(SELECT product_id FROM catalog_units WHERE sku='evo-max-2-7') AND NOT EXISTS(SELECT 1 FROM catalog_migrations WHERE name='evo-max-2-7-price-205')"),
 db.prepare("INSERT OR IGNORE INTO catalog_migrations(name) SELECT 'evo-max-2-7-price-205' WHERE EXISTS(SELECT 1 FROM catalog_units WHERE sku='evo-max-2-7')")
]);
const evoSalePrices=[[1,14500,9000,21750],[2,14000,9840,21300],[3,13500,9440,20400],[4,12000,8720,18600],[5,10000,7280,15000],[6,6500,4880,9000]];
await db.batch([
 ...evoSalePrices.map(([level,price,cost,reference])=>db.prepare("UPDATE catalog SET cents=?,cost=?,old=?,active=1 WHERE id=(SELECT product_id FROM catalog_units WHERE sku=?) AND NOT EXISTS(SELECT 1 FROM catalog_migrations WHERE name='evo-max-sale-prices-v1')").bind(price,cost,reference,'evo-max-'+level+'-7')),
 db.prepare("INSERT OR IGNORE INTO catalog_migrations(name) SELECT 'evo-max-sale-prices-v1' WHERE (SELECT COUNT(*) FROM catalog_units WHERE sku IN ('evo-max-1-7','evo-max-2-7','evo-max-3-7','evo-max-4-7','evo-max-5-7','evo-max-6-7'))=6")
]);await db.batch([
 db.prepare("UPDATE catalog SET cents=11500 WHERE id=(SELECT product_id FROM catalog_units WHERE sku='evo-max-1-7') AND NOT EXISTS(SELECT 1 FROM catalog_migrations WHERE name='maxeo-1-7-price-115-dec05')"),
 db.prepare("INSERT OR IGNORE INTO catalog_migrations(name) SELECT 'maxeo-1-7-price-115-dec05' WHERE EXISTS(SELECT 1 FROM catalog_units WHERE sku='evo-max-1-7')")
]);await db.batch([
 db.prepare("INSERT INTO catalog(name,cents,cost,old,active) SELECT '1000 fragmentos evolutivos',8500,0,0,1 WHERE NOT EXISTS(SELECT 1 FROM catalog_units WHERE sku='evo-token-1000') AND NOT EXISTS(SELECT 1 FROM catalog WHERE lower(trim(name))='1000 fragmentos evolutivos')"),
 db.prepare("INSERT OR IGNORE INTO catalog_units(product_id,sku,min_qty,max_qty) SELECT id,'evo-token-1000',1000,1000 FROM catalog WHERE lower(trim(name))='1000 fragmentos evolutivos' AND NOT EXISTS(SELECT 1 FROM catalog_units WHERE sku='evo-token-1000') AND NOT EXISTS(SELECT 1 FROM catalog_units u WHERE u.product_id=catalog.id) ORDER BY id LIMIT 1"),
 db.prepare("UPDATE catalog SET cents=8500,active=1 WHERE id=(SELECT product_id FROM catalog_units WHERE sku='evo-token-1000') AND NOT EXISTS(SELECT 1 FROM catalog_migrations WHERE name='evo-token-1000-dec07')"),
 db.prepare("INSERT OR IGNORE INTO catalog_migrations(name) SELECT 'evo-token-1000-dec07' WHERE EXISTS(SELECT 1 FROM catalog_units WHERE sku='evo-token-1000')")
]);// December 8 timed offers: preserve the previous prices, restore once at expiry.
const flashEnd=Date.parse('2026-12-08T23:30:00-05:00'),flashNow=Date.now();
await db.prepare("CREATE TABLE IF NOT EXISTS dec08_flash_prices (product_id INTEGER PRIMARY KEY,normal_cent INTEGER NOT NULL,normal_old INTEGER NOT NULL,offer_cent INTEGER NOT NULL,restored INTEGER NOT NULL DEFAULT 0)").run();
await db.batch([
 db.prepare("INSERT OR IGNORE INTO dec08_flash_prices(product_id,normal_cent,normal_old,offer_cent) SELECT id,CASE WHEN cents=12000 AND EXISTS(SELECT 1 FROM catalog_migrations WHERE name='diamond-6160-flash-dec08-v1') THEN CASE WHEN old>12000 THEN old ELSE 12500 END ELSE cents END,CASE WHEN cents=12000 AND EXISTS(SELECT 1 FROM catalog_migrations WHERE name='diamond-6160-flash-dec08-v1') THEN CASE WHEN old=12500 OR old<=12000 THEN 13000 ELSE 0 END ELSE old END,12000 FROM catalog WHERE id=6 AND lower(trim(name))='6160 diamantes' AND (?< ? OR (cents=12000 AND EXISTS(SELECT 1 FROM catalog_migrations WHERE name='diamond-6160-flash-dec08-v1')))").bind(flashNow,flashEnd),
 db.prepare("INSERT OR IGNORE INTO dec08_flash_prices(product_id,normal_cent,normal_old,offer_cent) SELECT id,cents,old,450 FROM catalog WHERE id=7 AND lower(trim(name))='pase booyah' AND ?< ?").bind(flashNow,flashEnd),
 db.prepare("UPDATE catalog SET old=CASE WHEN (SELECT normal_cent FROM dec08_flash_prices WHERE product_id=catalog.id)>cents THEN (SELECT normal_cent FROM dec08_flash_prices WHERE product_id=catalog.id) WHEN cents>(SELECT offer_cent FROM dec08_flash_prices WHERE product_id=catalog.id) THEN cents ELSE old END,cents=(SELECT offer_cent FROM dec08_flash_prices WHERE product_id=catalog.id) WHERE id IN (SELECT product_id FROM dec08_flash_prices WHERE restored=0) AND ?< ? AND NOT EXISTS(SELECT 1 FROM catalog_migrations WHERE name='dec08-timed-flash-applied-v1')").bind(flashNow,flashEnd),
 db.prepare("INSERT OR IGNORE INTO catalog_migrations(name) SELECT 'dec08-timed-flash-applied-v1' WHERE ?< ?").bind(flashNow,flashEnd),
 db.prepare("UPDATE catalog SET cents=(SELECT normal_cent FROM dec08_flash_prices WHERE product_id=catalog.id),old=(SELECT normal_old FROM dec08_flash_prices WHERE product_id=catalog.id) WHERE id IN (SELECT product_id FROM dec08_flash_prices WHERE restored=0 AND offer_cent=catalog.cents) AND ?>=?").bind(flashNow,flashEnd),
 db.prepare("UPDATE dec08_flash_prices SET restored=1 WHERE restored=0 AND ?>=?").bind(flashNow,flashEnd)
]);
 // Owner-approved diamond sale prices from Dec 10; apply once after expired flash restoration.
 const diamondSaleDec10=[[1,'110 diamantes',320],[2,'341 diamantes',1000],[3,'572 diamantes',1515],[4,'1166 diamantes',2850],[5,'2398 diamantes',5600],[6,'6160 diamantes',12700]];
 await db.batch([
  ...diamondSaleDec10.map(([id,name,cents])=>db.prepare("UPDATE catalog SET cents=?,old=CASE WHEN old>? THEN old ELSE 0 END WHERE id=? AND lower(trim(name))=? AND NOT EXISTS(SELECT 1 FROM catalog_migrations WHERE name='diamond-sale-dec10-hexz-v1')").bind(cents,cents,id,name)),
  db.prepare("INSERT OR IGNORE INTO catalog_migrations(name) SELECT 'diamond-sale-dec10-hexz-v1' WHERE (SELECT COUNT(*) FROM catalog WHERE (id=1 AND lower(trim(name))='110 diamantes') OR (id=2 AND lower(trim(name))='341 diamantes') OR (id=3 AND lower(trim(name))='572 diamantes') OR (id=4 AND lower(trim(name))='1166 diamantes') OR (id=5 AND lower(trim(name))='2398 diamantes') OR (id=6 AND lower(trim(name))='6160 diamantes'))=6")
 ]);

await stockState(db);
await db.batch([
 db.prepare("INSERT INTO store_stock(stock_group,paused) SELECT 'passes',0 WHERE NOT EXISTS(SELECT 1 FROM catalog_migrations WHERE name='booyah-restock-dec07') ON CONFLICT(stock_group) DO UPDATE SET paused=0"),
 db.prepare("INSERT OR IGNORE INTO catalog_migrations(name) VALUES('booyah-flash-retired-dec07')"),
 db.prepare("INSERT OR IGNORE INTO catalog_migrations(name) VALUES('booyah-restock-dec07')"),
 db.prepare("INSERT INTO store_stock(stock_group,paused) SELECT 'fragments',1 WHERE NOT EXISTS(SELECT 1 FROM catalog_migrations WHERE name='fragments-pause-dec07') ON CONFLICT(stock_group) DO UPDATE SET paused=1"),
 db.prepare("INSERT OR IGNORE INTO catalog_migrations(name) VALUES('fragments-pause-dec07')"),
 ...['fragments','crates','maxeo'].map(group=>db.prepare("INSERT INTO store_stock(stock_group,paused) SELECT ?,1 WHERE NOT EXISTS(SELECT 1 FROM catalog_migrations WHERE name='only-passes-diamonds-stock-dec07') ON CONFLICT(stock_group) DO UPDATE SET paused=1").bind(group)),
 db.prepare("INSERT OR IGNORE INTO catalog_migrations(name) VALUES('only-passes-diamonds-stock-dec07')")
]);
if(!await db.prepare("SELECT 1 FROM catalog_migrations WHERE name='only-passes-diamonds-other-dec07'").first()){
 const limitedSaleRows=(await db.prepare('SELECT c.*,g.category AS saved_category,u.sku FROM catalog c LEFT JOIN catalog_categories g ON g.product_id=c.id LEFT JOIN catalog_units u ON u.product_id=c.id WHERE c.active=1').all()).results;
 await db.batch([
 ...limitedSaleRows.filter(p=>!['diamonds','passes','evo'].includes(effectiveCategory(p))).map(p=>db.prepare("UPDATE catalog SET active=0 WHERE id=? AND NOT EXISTS(SELECT 1 FROM catalog_migrations WHERE name='only-passes-diamonds-other-dec07')").bind(p.id)),
 db.prepare("INSERT OR IGNORE INTO catalog_migrations(name) VALUES('only-passes-diamonds-other-dec07')")
 ]);
}
// Owner requested reopening direct sales and pausing gift categories on Dec 10.
// One-time transaction; preserve later admin edits, emergency pause and provider checks.
await db.prepare("CREATE TABLE IF NOT EXISTS store_sales_pause (id INTEGER PRIMARY KEY CHECK(id=1), paused INTEGER NOT NULL CHECK(paused IN (0,1)))").run();
await db.batch([
 ...[['diamonds',0],['passes',1],['fragments',1],['crates',1],['maxeo',1]].map(([group,paused])=>db.prepare("INSERT INTO store_stock(stock_group,paused) SELECT ?,? WHERE NOT EXISTS(SELECT 1 FROM catalog_migrations WHERE name='direct-sales-dec10-v1') ON CONFLICT(stock_group) DO UPDATE SET paused=excluded.paused").bind(group,paused)),
 db.prepare("UPDATE catalog SET active=1 WHERE id BETWEEN 1 AND 6 AND cents>0 AND (name LIKE '%diamantes' OR name LIKE 'diamantes%') AND NOT EXISTS(SELECT 1 FROM catalog_migrations WHERE name='direct-sales-dec10-v1')"),
 db.prepare("INSERT INTO store_sales_pause(id,paused) SELECT 1,0 WHERE NOT EXISTS(SELECT 1 FROM catalog_migrations WHERE name='direct-sales-dec10-v1') ON CONFLICT(id) DO UPDATE SET paused=0"),
 db.prepare("INSERT OR IGNORE INTO catalog_migrations(name) VALUES('direct-sales-dec10-v1')")
]);
// Owner requested hiding maxeos and suspending non-diamond sales on Dec 21. Do not change diamond/provider availability or past orders.
await db.batch([
 ...['passes','fragments','crates','maxeo'].map(group=>db.prepare("INSERT INTO store_stock(stock_group,paused) SELECT ?,1 WHERE NOT EXISTS(SELECT 1 FROM catalog_migrations WHERE name='ff-gifts-paused-dec21-v1') ON CONFLICT(stock_group) DO UPDATE SET paused=1").bind(group)),
 db.prepare("INSERT OR IGNORE INTO catalog_migrations(name) VALUES('ff-gifts-paused-dec21-v1')")
]);
// Dec 22: exact three memberships, owner-approved prices and artwork.
await db.batch([
 db.prepare("INSERT INTO catalog(name,cents,cost,old,image,active) SELECT 'Tarjeta semanal básica',180,142,0,'',1 WHERE NOT EXISTS(SELECT 1 FROM catalog WHERE lower(trim(name)) IN ('tarjeta semanal básica','tarjeta semanal basica'))"),
 db.prepare("UPDATE catalog SET name='Tarjeta semanal básica',cents=180,cost=142,old=0,image='',active=1 WHERE lower(trim(name)) IN ('tarjeta semanal básica','tarjeta semanal basica') AND NOT EXISTS(SELECT 1 FROM catalog_migrations WHERE name='ff-hexz-cards-dec22-v1')"),
 ...FF_CARDS.filter(p=>p.key!=='weekly-basic').map(p=>db.prepare("UPDATE catalog SET cents=?,cost=?,old=0,image='',active=1 WHERE lower(trim(name))=lower(?) AND NOT EXISTS(SELECT 1 FROM catalog_migrations WHERE name='ff-hexz-cards-dec22-v1')").bind(p.cents,p.cost,p.name)),
 ...[['cards',0],['passes',1],['fragments',1],['crates',1],['maxeo',1]].map(([group,paused])=>db.prepare("INSERT INTO store_stock(stock_group,paused) SELECT ?,? WHERE NOT EXISTS(SELECT 1 FROM catalog_migrations WHERE name='ff-hexz-cards-dec22-v1') ON CONFLICT(stock_group) DO UPDATE SET paused=excluded.paused").bind(group,paused)),
 db.prepare("INSERT OR IGNORE INTO catalog_migrations(name) VALUES('ff-hexz-cards-dec22-v1')"),
 db.prepare("UPDATE catalog SET active=0 WHERE (id=(SELECT product_id FROM catalog_units WHERE sku='evo-token-1000') OR lower(trim(name))='1000 fragmentos evolutivos') AND NOT EXISTS(SELECT 1 FROM catalog_migrations WHERE name='ff-retire-1000-fragments-dec22-v1')"),
 db.prepare("INSERT OR IGNORE INTO catalog_migrations(name) VALUES('ff-retire-1000-fragments-dec22-v1')")
]);
// Dec 23: owner requested updating only the retail price of 572 diamonds.
await db.batch([
 db.prepare("UPDATE catalog SET cents=1520,old=CASE WHEN old>1520 THEN old ELSE 0 END WHERE id=3 AND lower(trim(name))='572 diamantes' AND NOT EXISTS(SELECT 1 FROM catalog_migrations WHERE name='ff-572-price-1520-dec23-v1')"),
 db.prepare("INSERT OR IGNORE INTO catalog_migrations(name) SELECT 'ff-572-price-1520-dec23-v1' WHERE EXISTS(SELECT 1 FROM catalog WHERE id=3 AND lower(trim(name))='572 diamantes')")
]);
// Dec 26: owner-approved normal price S/128 and one-use NABIJO2027 coupon for S/125 until noon Peru time.
if(!await db.prepare("SELECT 1 FROM catalog_migrations WHERE name='ff-6160-newyear-coupon-dec26-v1'").first()){
 await campaignSchema(db);
 const start=Date.parse('2026-12-26T00:00:00-05:00'),end=Date.parse('2026-12-26T12:00:00-05:00');
 await db.batch([
  db.prepare("UPDATE catalog SET cents=12800,old=CASE WHEN old>12800 THEN old ELSE 0 END WHERE id=6 AND lower(trim(name))='6160 diamantes' AND NOT EXISTS(SELECT 1 FROM catalog_migrations WHERE name='ff-6160-newyear-coupon-dec26-v1')"),
  db.prepare("INSERT OR IGNORE INTO sale_campaigns(id,kind,code,title,product_id,bps,starts,ends,max_uses,enabled) SELECT ?,'coupon','NABIJO2027','Año Nuevo: 6,160 diamantes a S/ 125',id,235,?,?,10000,1 FROM catalog WHERE id=6 AND lower(trim(name))='6160 diamantes' AND cents=12800 AND active=1 AND ?<? AND NOT EXISTS(SELECT 1 FROM catalog_migrations WHERE name='ff-6160-newyear-coupon-dec26-v1')").bind(NEWYEAR_6160_COUPON_ID,start,end,Date.now(),end),
  db.prepare("INSERT OR IGNORE INTO catalog_migrations(name) SELECT 'ff-6160-newyear-coupon-dec26-v1' WHERE EXISTS(SELECT 1 FROM catalog WHERE id=6 AND lower(trim(name))='6160 diamantes')")
 ]);
}
return (await db.prepare('SELECT c.*,g.category AS saved_category,u.sku,u.min_qty,u.max_qty FROM catalog c LEFT JOIN catalog_categories g ON g.product_id=c.id LEFT JOIN catalog_units u ON u.product_id=c.id ORDER BY c.id').all()).results.map(p=>({...p,category:effectiveCategory(p),unit:['evo-token','evo-crate'].includes(p.sku)}))}
export async function saleCatalog(db,now=Date.now()){return (await catalog(db)).map(p=>withNewyearPromo(p,now))}
export async function onRequestGet({env}){
 try{
  const all=await saleCatalog(env.DB),paused=await stockState(env.DB),items=all.filter(p=>p.active===1&&isPublicFreeFireProduct(p));
  let limits,diamondReady=new Map(),cardReady=new Map(),sixoReady=new Set(),salesOpen=false,diamondStatus='check_unavailable';try{const {publicCatalogAvailability}=await import('./ciru.js');({limits,diamondReady,cardReady,sixoReady,salesOpen,diamondStatus}=await publicCatalogAvailability(env,items.filter(p=>!paused.has(productGroup(p)))))}catch{}
  await ensureBooyahFlash(env.DB);
  const products=items.map(({id,name,cents,old,image,category,unit,min_qty,max_qty,sku,promoNoCashback,promoEnds,normalCents,normalOld})=>{
   const remote=unit?limits?.get(sku==='evo-crate'?'crate':'token'):null;
   if(remote?.porUnidad===true){min_qty=remote.min;max_qty=remote.max;}
   return {id,name,cents,old,image,category,unit,min_qty,max_qty,sku,promoNoCashback,promoEnds,normalCents,normalOld,stockPaused:!salesOpen||paused.has(productGroup({name,category,sku}))||(category==='diamonds'?!diamondReady.has(id):category==='cards'?!cardReady.has(id):['passes','evo'].includes(category)?!sixoReady.has(id):true),available:category==='diamonds'?diamondReady.has(id):category==='cards'?cardReady.has(id):undefined,cardArt:ffCard({category,name,unit,sku})?.art,bundleQty:sku==='evo-token-1000'?1000:/^evo-max-[1-6]-7$/.test(sku||'')?min_qty:null};
  });
  return Response.json({products,availability:{diamonds:diamondStatus},features:await publicFeatures(env.DB)},{headers:{'Cache-Control':'no-store'}});
 }catch{return Response.json({error:'Catálogo no disponible'},{status:503})}
}
