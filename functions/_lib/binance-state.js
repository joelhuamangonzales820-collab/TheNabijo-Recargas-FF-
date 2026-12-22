// Persistent Binance selection, declarations and observations are shared by checkout and history.
export function binanceSchemaStatements(db){return [
 db.prepare("CREATE TABLE IF NOT EXISTS binance_preview_quotes(order_id TEXT PRIMARY KEY, user_id TEXT NOT NULL, note TEXT NOT NULL UNIQUE, amount_minor INTEGER NOT NULL CHECK(amount_minor>0), rate REAL NOT NULL CHECK(rate>0), rate_date TEXT NOT NULL, created INTEGER NOT NULL, expires INTEGER NOT NULL)"),
 db.prepare("CREATE TABLE IF NOT EXISTS binance_bridge_state(id INTEGER PRIMARY KEY CHECK(id=1), reported_at INTEGER NOT NULL, matched INTEGER NOT NULL)"),
 db.prepare("CREATE TABLE IF NOT EXISTS binance_short_note_bridge(id INTEGER PRIMARY KEY CHECK(id=1), reported_at INTEGER NOT NULL)"),
 db.prepare("CREATE TABLE IF NOT EXISTS binance_payment_evidence(transaction_id TEXT PRIMARY KEY, provider_order_id TEXT NOT NULL UNIQUE, order_id TEXT NOT NULL UNIQUE, note TEXT NOT NULL UNIQUE, amount_minor INTEGER NOT NULL, received INTEGER NOT NULL, observed INTEGER NOT NULL)"),
 db.prepare("CREATE TABLE IF NOT EXISTS binance_preview_checks(order_id TEXT PRIMARY KEY, transaction_id TEXT NOT NULL UNIQUE, provider_order_id TEXT NOT NULL UNIQUE, checked_at INTEGER NOT NULL)"),
 db.prepare("CREATE TABLE IF NOT EXISTS binance_owner_pilot(id INTEGER PRIMARY KEY CHECK(id=1), order_id TEXT NOT NULL UNIQUE, created INTEGER NOT NULL)"),
 db.prepare("CREATE TABLE IF NOT EXISTS binance_public_orders(order_id TEXT PRIMARY KEY, created INTEGER NOT NULL)"),
 db.prepare("CREATE TABLE IF NOT EXISTS binance_declared_orders(order_id TEXT PRIMARY KEY, declared_at INTEGER NOT NULL)"),
 db.prepare("CREATE TABLE IF NOT EXISTS binance_payment_observations(transaction_id TEXT PRIMARY KEY, order_id TEXT NOT NULL, provider_order_id TEXT NOT NULL, amount TEXT NOT NULL, received INTEGER NOT NULL, observed INTEGER NOT NULL)"),
 db.prepare("CREATE INDEX IF NOT EXISTS binance_payment_observations_order ON binance_payment_observations(order_id)")
];}
export const binanceSelected=(alias)=>"(EXISTS(SELECT 1 FROM binance_public_orders bp WHERE bp.order_id="+alias+".id) OR EXISTS(SELECT 1 FROM binance_owner_pilot bo WHERE bo.order_id="+alias+".id))";
export const binancePaymentFields=(alias)=>"CASE WHEN "+alias+".payment_id LIKE 'binance:%' THEN 'Binance Pay' WHEN "+alias+".payment_id LIKE 'wallet:%' THEN 'Mi saldo' WHEN "+alias+".payment_id IS NOT NULL THEN 'Yape' WHEN "+binanceSelected(alias)+" THEN 'Binance Pay' WHEN "+alias+".submitted IS NOT NULL THEN 'Yape' ELSE 'Sin confirmar' END AS payment_method, (SELECT q.amount_minor FROM binance_preview_quotes q WHERE q.order_id="+alias+".id) AS binance_amount_minor, (SELECT q.note FROM binance_preview_quotes q WHERE q.order_id="+alias+".id) AS binance_note, EXISTS(SELECT 1 FROM binance_declared_orders bd WHERE bd.order_id="+alias+".id) AS binance_declared, (EXISTS(SELECT 1 FROM binance_payment_observations ob WHERE ob.order_id="+alias+".id) OR EXISTS(SELECT 1 FROM binance_payment_evidence ev WHERE ev.order_id="+alias+".id)) AS binance_observed";
export async function markBinanceDeclared(db,id,uid,now){
 await db.prepare("INSERT OR IGNORE INTO binance_declared_orders(order_id,declared_at) SELECT o.id,? FROM yape_orders o WHERE o.id=? AND o.user_id=? AND o.status='awaiting' AND o.payment_id IS NULL AND o.expires>=? AND "+binanceSelected('o')).bind(now,id,uid,now).run();
 return !!await db.prepare("SELECT d.order_id FROM binance_declared_orders d JOIN yape_orders o ON o.id=d.order_id WHERE o.id=? AND o.user_id=? AND ((o.status='awaiting' AND o.payment_id IS NULL AND o.expires>=?) OR (o.status IN ('paid','delivered') AND o.payment_id LIKE 'binance:%'))").bind(id,uid,now).first();
}
