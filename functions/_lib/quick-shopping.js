const json=(v,status=200)=>Response.json(v,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
export async function quickRoute(r,env,u){
 const db=env.DB;if(!db)return json({error:'Base de datos no disponible'},503);
 const q=new URL(r.url).searchParams;
 if(r.method==='GET'&&q.has('repeat')){
  const id=q.get('repeat');if(!/^[a-f0-9-]{36}$/i.test(id))return json({error:'Pedido inválido'},400);
  const names=new Set((await db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all()).results.map(x=>x.name));
  if(!names.has('yape_orders'))return json({error:'Pedido no disponible'},404);
  const quantity=names.has('yape_order_quantities')?"COALESCE((SELECT quantity FROM yape_order_quantities WHERE order_id=o.id),1)":"1";
  const archived=names.has('royal_test_orders')?" AND NOT EXISTS(SELECT 1 FROM royal_test_orders WHERE order_id=o.id)":"";
  const hidden=names.has('admin_hidden_orders')?" AND NOT EXISTS(SELECT 1 FROM admin_hidden_orders WHERE order_id=o.id AND user_id=o.user_id)":"";
  const o=await db.prepare("SELECT o.product_id,o.player_id,"+quantity+" AS quantity FROM yape_orders o WHERE o.id=? AND o.user_id=? AND o.status='delivered' AND o.payment_id IS NOT NULL AND o.product_id>0"+archived+hidden).bind(id,u.sub).first();
  return o?json({order:o}):json({error:'Pedido no disponible'},404);
 }
 await db.prepare("CREATE TABLE IF NOT EXISTS customer_favorites(user_id TEXT NOT NULL,product_id INTEGER NOT NULL,created INTEGER NOT NULL,PRIMARY KEY(user_id,product_id))").run();
 if(r.method==='GET'){const rows=await db.prepare("SELECT product_id FROM customer_favorites WHERE user_id=? ORDER BY created DESC LIMIT 100").bind(u.sub).all();return json({favorites:rows.results.map(x=>x.product_id)})}
 if(r.method!=='POST'||r.headers.get('Origin')!==new URL(r.url).origin)return json({error:'Solicitud no autorizada'},403);
 let b;try{const raw=await r.text();if(raw.length>512)throw Error();b=JSON.parse(raw)}catch{return json({error:'Solicitud inválida'},400)}
 if(!Number.isSafeInteger(b?.productId)||b.productId<=0||typeof b.favorite!=='boolean')return json({error:'Producto inválido'},400);
 if(b.favorite){
  const p=await db.prepare("SELECT id FROM catalog WHERE id=? AND active=1").bind(b.productId).first();if(!p)return json({error:'Producto no disponible'},404);
  await db.prepare("INSERT OR IGNORE INTO customer_favorites(user_id,product_id,created) SELECT ?,?,? WHERE (SELECT COUNT(*) FROM customer_favorites WHERE user_id=?)<100").bind(u.sub,b.productId,Date.now(),u.sub).run();
 }else await db.prepare("DELETE FROM customer_favorites WHERE user_id=? AND product_id=?").bind(u.sub,b.productId).run();
 const saved=!!await db.prepare("SELECT 1 FROM customer_favorites WHERE user_id=? AND product_id=?").bind(u.sub,b.productId).first();
 return saved===b.favorite?json({ok:true,favorite:saved}):json({error:'Límite de favoritos alcanzado'},409);
}
