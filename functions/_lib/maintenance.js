// Persistent maintenance mode. Only the authenticated owner may change it.
export async function maintenanceEnabled(db){
 if(!db)throw Error('DB no disponible');
 try{
  const row=await db.prepare('SELECT enabled FROM store_maintenance WHERE id=1').first();
  return row?.enabled===1;
 }catch(e){
  if(!/no such table:\s*store_maintenance\b/i.test(String(e?.message||e)))throw e;
  await db.prepare('CREATE TABLE IF NOT EXISTS store_maintenance (id INTEGER PRIMARY KEY CHECK(id=1), enabled INTEGER NOT NULL CHECK(enabled IN (0,1)), updated INTEGER NOT NULL)').run();
  const row=await db.prepare('SELECT enabled FROM store_maintenance WHERE id=1').first();
  return row?.enabled===1;
 }
}
export async function setMaintenance(db,enabled){
 if(typeof enabled!=='boolean')throw Error('Estado inválido');
 await maintenanceEnabled(db);
 await db.prepare('INSERT INTO store_maintenance(id,enabled,updated) VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET enabled=excluded.enabled,updated=excluded.updated').bind(enabled?1:0,Date.now()).run();
}
