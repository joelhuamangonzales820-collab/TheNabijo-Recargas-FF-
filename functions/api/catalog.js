export function categoryFor(name){
 const n=String(name).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 if(/fragment|token|evolutiv|maxeo|maxear|caja.*evo/.test(n))return 'evo';
 if(/pase|booyah/.test(n))return 'passes';
 if(/tarjeta|semanal|mensual|membresia/.test(n))return 'cards';
 if(/diamante/.test(n))return 'diamonds';
 return 'other';
}
export const names=['110 diamantes','341 diamantes','572 diamantes','1167 diamantes','2398 diamantes','6160 diamantes','Pase Booyah','Tarjeta semanal','Tarjeta mensual'];
const defaults=[320,1100,1500,2750,5300,12500,500,700,3000];
export async function catalog(db){await db.prepare('CREATE TABLE IF NOT EXISTS prices (id INTEGER PRIMARY KEY,cents INTEGER NOT NULL CHECK(cents>0))').run();await db.prepare('CREATE TABLE IF NOT EXISTS catalog (id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL,cents INTEGER NOT NULL,cost INTEGER NOT NULL DEFAULT 0,old INTEGER NOT NULL DEFAULT 0,image TEXT NOT NULL DEFAULT \'\',active INTEGER NOT NULL DEFAULT 1)').run();await db.batch(names.map((n,i)=>db.prepare('INSERT OR IGNORE INTO catalog(id,name,cents) VALUES(?,?,COALESCE((SELECT cents FROM prices WHERE id=?),?))').bind(i+1,n,i,defaults[i])));await db.prepare("CREATE TABLE IF NOT EXISTS catalog_categories (product_id INTEGER PRIMARY KEY REFERENCES catalog(id), category TEXT NOT NULL CHECK(category IN ('diamonds','passes','cards','evo','other')))").run();await db.prepare("CREATE TABLE IF NOT EXISTS catalog_units (product_id INTEGER PRIMARY KEY REFERENCES catalog(id), sku TEXT NOT NULL UNIQUE, min_qty INTEGER NOT NULL, max_qty INTEGER NOT NULL)").run();await db.batch([
 db.prepare("INSERT INTO catalog(name,cents,cost) SELECT 'Fragmentos evolutivos',15,0 WHERE NOT EXISTS(SELECT 1 FROM catalog_units WHERE sku='evo-token') AND NOT EXISTS(SELECT 1 FROM catalog WHERE lower(trim(name))='fragmentos evolutivos')"),
 db.prepare("INSERT OR IGNORE INTO catalog_units(product_id,sku,min_qty,max_qty) SELECT id,'evo-token',50,1450 FROM catalog WHERE lower(trim(name))='fragmentos evolutivos' AND NOT EXISTS(SELECT 1 FROM catalog_units WHERE sku='evo-token') ORDER BY id LIMIT 1"),
 db.prepare("UPDATE catalog SET cents=15,old=0 WHERE id=(SELECT product_id FROM catalog_units WHERE sku='evo-token') AND changes()=1")
]);return (await db.prepare('SELECT c.*,g.category AS saved_category,u.sku,u.min_qty,u.max_qty FROM catalog c LEFT JOIN catalog_categories g ON g.product_id=c.id LEFT JOIN catalog_units u ON u.product_id=c.id ORDER BY c.id').all()).results.map(p=>({...p,category:p.sku==='evo-token'?'evo':p.saved_category||categoryFor(p.name),unit:p.sku==='evo-token'}))}
export async function onRequestGet({env}){try{return Response.json({products:(await catalog(env.DB)).filter(p=>p.active===1).map(({id,name,cents,old,image,category,unit,min_qty,max_qty})=>({id,name,cents,old,image,category,unit,min_qty,max_qty}))},{headers:{'Cache-Control':'no-store'}})}catch{return Response.json({error:'Catálogo no disponible'},{status:503})}}