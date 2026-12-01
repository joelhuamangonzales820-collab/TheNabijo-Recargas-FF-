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
export async function catalog(db){await db.prepare('CREATE TABLE IF NOT EXISTS prices (id INTEGER PRIMARY KEY,cents INTEGER NOT NULL CHECK(cents>0))').run();await db.prepare('CREATE TABLE IF NOT EXISTS catalog (id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL,cents INTEGER NOT NULL,cost INTEGER NOT NULL DEFAULT 0,old INTEGER NOT NULL DEFAULT 0,image TEXT NOT NULL DEFAULT \'\',active INTEGER NOT NULL DEFAULT 1)').run();await db.batch(names.map((n,i)=>db.prepare('INSERT OR IGNORE INTO catalog(id,name,cents) VALUES(?,?,COALESCE((SELECT cents FROM prices WHERE id=?),?))').bind(i+1,n,i,defaults[i])));await db.prepare("CREATE TABLE IF NOT EXISTS catalog_categories (product_id INTEGER PRIMARY KEY REFERENCES catalog(id), category TEXT NOT NULL CHECK(category IN ('diamonds','passes','cards','evo','other')))").run();return (await db.prepare('SELECT c.*,g.category AS saved_category FROM catalog c LEFT JOIN catalog_categories g ON g.product_id=c.id ORDER BY c.id').all()).results.map(p=>({...p,category:p.saved_category||categoryFor(p.name)}))}
export async function onRequestGet({env}){try{return Response.json({products:(await catalog(env.DB)).filter(p=>p.active===1).map(({id,name,cents,old,image,category})=>({id,name,cents,old,image,category}))},{headers:{'Cache-Control':'no-store'}})}catch{return Response.json({error:'Catálogo no disponible'},{status:503})}}