// Fixed owner-approved New Year prices in PEN cents. Never rewrite the base catalog.
export const NEWYEAR_DIAMOND_START=Date.parse('2026-12-31T00:00:00-05:00');
export const NEWYEAR_DIAMOND_END=Date.parse('2027-01-01T22:00:00-05:00');
export const NEWYEAR_DIAMOND_PACKS=Object.freeze({
 1:[110,300],2:[341,900],3:[572,1400],4:[1166,2700],5:[2398,5350],6:[6160,12550]
});
export function newyearPromoPrice(p,now=Date.now()){
 const pack=NEWYEAR_DIAMOND_PACKS[p?.id];
 return pack&&p.category==='diamonds'&&p.active===1&&!p.unit&&String(p.name).trim().toLowerCase()===pack[0]+' diamantes'&&now>=NEWYEAR_DIAMOND_START&&now<NEWYEAR_DIAMOND_END?pack[1]:null;
}
export function withNewyearPromo(p,now=Date.now()){
 const cents=newyearPromoPrice(p,now);
 return cents===null?p:{...p,cents,old:p.cents>cents?p.cents:0,normalCents:p.cents,normalOld:p.old,promoNoCashback:true,promoEnds:NEWYEAR_DIAMOND_END};
}
export const promoOrderTableSQL="CREATE TABLE IF NOT EXISTS newyear_diamond_promo_orders (order_id TEXT PRIMARY KEY,product_id INTEGER NOT NULL,sale_cent INTEGER NOT NULL)";
export async function promoOrder(db,id){
 const table=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='newyear_diamond_promo_orders'").first();
 return table?await db.prepare("SELECT product_id,sale_cent FROM newyear_diamond_promo_orders WHERE order_id=?").bind(id).first():null;
}
export function matchesPromoOrder(record,productId,cents){
 return !!record&&record.product_id===productId&&record.sale_cent===cents&&NEWYEAR_DIAMOND_PACKS[productId]?.[1]===cents;
}
