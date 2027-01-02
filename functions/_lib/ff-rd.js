// Product IDs reserved for verified RD promotions. They are never supplier-dispatched.
const packs=[[110,250],[341,800],[572,1300],[1166,2400],[2398,4400],[6160,10000]];
export const RD_PRODUCTS=Object.freeze(packs.map(([diamantes,cents],i)=>Object.freeze({id:950001+i,diamantes,cents,name:'Free Fire · '+diamantes.toLocaleString('en-US')+' diamantes · Promoción RD 50%'})));
export const isRdId=id=>Number.isSafeInteger(id)&&id>=950001&&id<=950006;
export const rdProduct=id=>RD_PRODUCTS.find(p=>p.id===id)||null;
export const rdByAmount=amount=>RD_PRODUCTS.find(p=>p.diamantes===amount)||null;
export const RD_ORDER_SCHEMA="CREATE TABLE IF NOT EXISTS ff_rd_orders (order_id TEXT PRIMARY KEY REFERENCES yape_orders(id), product_id INTEGER NOT NULL CHECK(product_id BETWEEN 950001 AND 950006), player_id TEXT NOT NULL, diamonds INTEGER NOT NULL CHECK(diamonds>0), sale_cent INTEGER NOT NULL CHECK(sale_cent>0), eligible_at INTEGER NOT NULL)";
// Prevent a paid or delivered one-use package from being sold again to the same Free Fire ID.
export const RD_PURCHASED_SQL="SELECT DISTINCT product_id FROM yape_orders WHERE player_id=? AND product_id BETWEEN 950001 AND 950006 AND status IN ('paid','delivered')";
export const RD_PURCHASED_INDEX="CREATE INDEX IF NOT EXISTS ff_rd_paid_by_player ON yape_orders(player_id,product_id) WHERE product_id BETWEEN 950001 AND 950006 AND status IN ('paid','delivered')";
export const RD_CACHE_SCHEMA="CREATE TABLE IF NOT EXISTS ff_rd_offer_cache (id TEXT PRIMARY KEY, data TEXT NOT NULL, expires INTEGER NOT NULL)";
export function rdCheckoutInput(body){
 const p=rdProduct(body?.productId);
 return p&&body.expectedBaseCents===p.cents&&body.quantity===1&&typeof body.playerId==='string'&&/^\d{5,20}$/.test(body.playerId)&&(!body.coupon||typeof body.coupon==='string'&&!body.coupon.trim())?p:null;
}
export function rdSnapshotMatches(order,snap){
 const p=rdProduct(order?.product_id);
 return !!(p&&snap&&snap.product_id===p.id&&snap.player_id===order.player_id&&snap.diamonds===p.diamantes&&snap.sale_cent===order.cents&&p.cents===order.cents);
}
export async function rdOrderSnapshot(db,id){
 await db.prepare(RD_ORDER_SCHEMA).run();
 return await db.prepare('SELECT * FROM ff_rd_orders WHERE order_id=?').bind(id).first();
}
