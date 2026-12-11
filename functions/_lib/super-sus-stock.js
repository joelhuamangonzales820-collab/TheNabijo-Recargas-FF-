// Independent Super Sus maintenance controls; never alter Free Fire stock.
export const SUS_STOCK_GROUPS={goldstar:'Goldstar (Estrellas de oro)',membership:'Pases y tarjetas'};
export async function susStockState(db){
 await db.prepare("CREATE TABLE IF NOT EXISTS super_sus_stock (stock_group TEXT PRIMARY KEY CHECK(stock_group IN ('goldstar','membership')), paused INTEGER NOT NULL CHECK(paused IN (0,1)))").run();
 // Owner-authorized Dec 11 reopening, once only; subsequent admin pauses remain effective.
 await db.prepare("CREATE TABLE IF NOT EXISTS super_sus_stock_migrations (name TEXT PRIMARY KEY)").run();
 await db.batch([
  ...Object.keys(SUS_STOCK_GROUPS).map(group=>db.prepare("INSERT INTO super_sus_stock(stock_group,paused) SELECT ?,0 WHERE NOT EXISTS(SELECT 1 FROM super_sus_stock_migrations WHERE name='reopen-dec11-v1') ON CONFLICT(stock_group) DO UPDATE SET paused=0").bind(group)),
  db.prepare("INSERT OR IGNORE INTO super_sus_stock_migrations(name) VALUES('reopen-dec11-v1')")
 ]);
 const rows=(await db.prepare('SELECT stock_group,paused FROM super_sus_stock').all()).results;
 return new Set(rows.filter(r=>r.paused===1).map(r=>r.stock_group));
}
export function susStockStatement(db,group,paused){
 if(!Object.hasOwn(SUS_STOCK_GROUPS,group)||typeof paused!=='boolean')throw Error('Stock Super Sus inválido');
 return db.prepare('INSERT INTO super_sus_stock(stock_group,paused) VALUES(?,?) ON CONFLICT(stock_group) DO UPDATE SET paused=excluded.paused').bind(group,paused?1:0);
}
// Public products keep their canonical order and prices; maintenance overrides supplier availability.
export function applySusStock(products,paused){
 return products.map(p=>({...p,stockPaused:paused.has(p.category),available:p.available&&!paused.has(p.category)}));
}
