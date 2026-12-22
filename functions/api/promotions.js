import {catalog,isPublicFreeFireProduct,isMaxeoName} from './catalog.js';

const FLASH_END=Date.parse('2026-12-08T23:30:00-05:00');
export async function promotionRows(db){
 const products=await catalog(db);
 await db.prepare("CREATE TABLE IF NOT EXISTS storefront_promotions (id INTEGER PRIMARY KEY AUTOINCREMENT,title TEXT NOT NULL,product_id INTEGER,layout TEXT NOT NULL CHECK(layout IN ('banner','product')),image TEXT NOT NULL DEFAULT '',position INTEGER NOT NULL DEFAULT 0,active INTEGER NOT NULL DEFAULT 1)").run();
 await db.prepare("CREATE TABLE IF NOT EXISTS storefront_promo_meta (key TEXT PRIMARY KEY)").run();
 const max=products.find(p=>p.sku==='evo-max-1-7');
 // Seed the existing carousel only once; subsequent edits belong to the administrator.
 await db.batch([
 db.prepare("INSERT INTO storefront_promotions(title,layout,position) SELECT 'TheNabijo Recargas','banner',0 WHERE NOT EXISTS(SELECT 1 FROM storefront_promo_meta WHERE key='seed-v1')"),
 db.prepare("INSERT INTO storefront_promotions(title,product_id,layout,position) SELECT 'Maxeo de armas evolutivas',?,'product',10 WHERE ? IS NOT NULL AND NOT EXISTS(SELECT 1 FROM storefront_promo_meta WHERE key='seed-v1')").bind(max?.id??null,max?.id??null),
 db.prepare("INSERT INTO storefront_promotions(title,product_id,layout,position) SELECT 'Pase Booyah',7,'product',20 WHERE NOT EXISTS(SELECT 1 FROM storefront_promo_meta WHERE key='seed-v1')"),
 db.prepare("INSERT INTO storefront_promotions(title,product_id,layout,position) SELECT '6160 diamantes',6,'product',30 WHERE NOT EXISTS(SELECT 1 FROM storefront_promo_meta WHERE key='seed-v1')"),
 db.prepare("INSERT OR IGNORE INTO storefront_promo_meta(key) VALUES('seed-v1')")
 ]);
 await db.batch([
 db.prepare("UPDATE storefront_promotions SET active=0 WHERE (product_id IN (SELECT id FROM catalog WHERE lower(trim(name))='pase booyah') OR lower(title) LIKE '%booyah%' OR lower(trim(title))='pase') AND NOT EXISTS(SELECT 1 FROM storefront_promo_meta WHERE key='retire-booyah-promo-dec07')"),
 db.prepare("INSERT OR IGNORE INTO storefront_promo_meta(key) VALUES('retire-booyah-promo-dec07')")
 ]);
 // Retire the standalone 1000-fragment promotion as well as its linked package.
 await db.batch([
 db.prepare("UPDATE storefront_promotions SET active=0 WHERE (product_id IN (SELECT product_id FROM catalog_units WHERE sku='evo-token-1000') OR (lower(title) LIKE '%fragment%' AND (' '||replace(replace(title,'.',''),',','')||' ') GLOB '*[^0-9]1000[^0-9]*')) AND NOT EXISTS(SELECT 1 FROM storefront_promo_meta WHERE key='retire-1000-fragments-dec22-v1')"),
 db.prepare("INSERT OR IGNORE INTO storefront_promo_meta(key) VALUES('retire-1000-fragments-dec22-v1')")
 ]);
 // Publish the 6160-diamond offer first in the carousel, once only.
 const diamond=products.find(p=>p.id===6&&p.name.toLowerCase().trim()==='6160 diamantes');
 if(diamond&&Date.now()<FLASH_END){
 await db.batch([
 db.prepare("UPDATE storefront_promotions SET title='⚡ Oferta relámpago · 6160 diamantes',layout='product',image='',position=-10,active=1 WHERE id=(SELECT id FROM storefront_promotions WHERE product_id=6 ORDER BY active DESC,position,id LIMIT 1) AND NOT EXISTS(SELECT 1 FROM storefront_promo_meta WHERE key='diamond-6160-flash-dec08-v1')"),
 db.prepare("INSERT INTO storefront_promotions(title,product_id,layout,position) SELECT '⚡ Oferta relámpago · 6160 diamantes',6,'product',-10 WHERE NOT EXISTS(SELECT 1 FROM storefront_promotions WHERE product_id=6) AND NOT EXISTS(SELECT 1 FROM storefront_promo_meta WHERE key='diamond-6160-flash-dec08-v1')"),
 db.prepare("UPDATE storefront_promotions SET active=0 WHERE product_id=6 AND id<>(SELECT id FROM storefront_promotions WHERE product_id=6 ORDER BY active DESC,position,id LIMIT 1) AND NOT EXISTS(SELECT 1 FROM storefront_promo_meta WHERE key='diamond-6160-flash-dec08-v1')"),
 db.prepare("INSERT OR IGNORE INTO storefront_promo_meta(key) VALUES('diamond-6160-flash-dec08-v1')")
 ]);
 }
 const pass=products.find(p=>p.id===7&&p.name.toLowerCase().trim()==='pase booyah');
 if(pass&&Date.now()<FLASH_END){
 await db.batch([
 db.prepare("INSERT INTO storefront_promotions(title,product_id,layout,position) SELECT '⚡ Oferta relámpago · Pase Booyah',7,'product',-9 WHERE NOT EXISTS(SELECT 1 FROM storefront_promo_meta WHERE key='pass-flash-dec08-v1')"),
 db.prepare("INSERT OR IGNORE INTO storefront_promo_meta(key) VALUES('pass-flash-dec08-v1')")
 ]);
 }else if(Date.now()>=FLASH_END){
 await db.batch([
 db.prepare("UPDATE storefront_promotions SET active=0 WHERE product_id=7 AND title='⚡ Oferta relámpago · Pase Booyah'"),
 db.prepare("UPDATE storefront_promotions SET title='6160 diamantes',position=30 WHERE product_id=6 AND title='⚡ Oferta relámpago · 6160 diamantes'")
 ]);
 }
 return {products,rows:(await db.prepare("SELECT * FROM storefront_promotions ORDER BY position,id").all()).results};
}
export async function onRequestGet({env}){
 try{
 const {products,rows}=await promotionRows(env.DB);
 const active=new Set(products.filter(p=>p.active===1&&isPublicFreeFireProduct(p)).map(p=>p.id));
 return Response.json({promotions:rows.filter(p=>p.active===1&&!isMaxeoName(p.title)&&!(/fragment/i.test(p.title)&&/(?:^|[^0-9])1000(?:[^0-9]|$)/.test(p.title.replace(/[.,]/g,'')))&&(!p.product_id||active.has(p.product_id))).map(({id,title,product_id,layout,image})=>({id,title,productId:product_id,layout,image,...(Date.now()<FLASH_END&&((product_id===6&&title==='⚡ Oferta relámpago · 6160 diamantes')||(product_id===7&&title==='⚡ Oferta relámpago · Pase Booyah'))?{ends:FLASH_END}:{})}))},{headers:{'Cache-Control':'no-store'}});
 }catch{return Response.json({error:'Promociones no disponibles'},{status:503,headers:{'Cache-Control':'no-store'}})}
}
