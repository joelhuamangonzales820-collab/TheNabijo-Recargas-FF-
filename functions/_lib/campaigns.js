// Campaigns are disabled until the owner explicitly activates them.
export async function campaignSchema(db){
 await db.batch([
 db.prepare("CREATE TABLE IF NOT EXISTS sale_campaigns (id TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK(kind IN ('coupon','flash')), code TEXT UNIQUE, title TEXT NOT NULL, product_id INTEGER NOT NULL, bps INTEGER NOT NULL CHECK(bps BETWEEN 1 AND 5000), starts INTEGER NOT NULL, ends INTEGER NOT NULL, max_uses INTEGER NOT NULL CHECK(max_uses>0), enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1)))"),
 db.prepare("CREATE TABLE IF NOT EXISTS campaign_orders (order_id TEXT PRIMARY KEY, campaign_id TEXT NOT NULL, user_id TEXT NOT NULL, base_cent INTEGER NOT NULL, discount_cent INTEGER NOT NULL)"),
 db.prepare("CREATE INDEX IF NOT EXISTS campaign_orders_uses ON campaign_orders(campaign_id,user_id)"),
 db.prepare("CREATE TABLE IF NOT EXISTS monthly_prize_settings (id INTEGER PRIMARY KEY CHECK(id=1), enabled INTEGER NOT NULL DEFAULT 0, first_cent INTEGER NOT NULL DEFAULT 0, second_cent INTEGER NOT NULL DEFAULT 0, third_cent INTEGER NOT NULL DEFAULT 0)"),
 db.prepare("INSERT OR IGNORE INTO monthly_prize_settings(id) VALUES(1)")
 ]);
}
const live="enabled=1 AND starts<=? AND ends>?";
const reserved="(o.payment_id IS NOT NULL OR o.status IN ('paid','delivered','review') OR (o.status='awaiting' AND o.expires>=?))";
// Keep the existing campaign ID: all three packages share the same account-use ledger,
// including any reservations or redemptions made before the promotion was extended.
export const NEWYEAR_6160_COUPON_ID='d2612026-1226-4000-8000-000000001250';
const NEWYEAR_TARGETS=Object.freeze({
 4:{base:2850,discount:100,name:'1166 diamantes'},
 5:{base:5600,discount:200,name:'2398 diamantes'},
 6:{base:12800,discount:300,name:'6160 diamantes'}
});
const newyearIds=Object.keys(NEWYEAR_TARGETS).join(',');
const newyearPriceMatch=Object.entries(NEWYEAR_TARGETS).map(([id,t])=>"(p.id="+id+" AND p.cents="+t.base+" AND lower(trim(p.name))='"+t.name+"')").join(' OR ');
const NEWYEAR_TITLE='Año Nuevo: 1,166, 2,398 y 6,160 diamantes';
export const BOOYAH_FLASH_ID='b0062026-1206-4000-8000-000000000003';
export function isFlashBooyah(p){return p.category==='passes'&&/^pase\s+booyah$/i.test(String(p.name||'').trim())}
export async function ensureBooyahFlash(db){
 await campaignSchema(db);
 // Retire only the December limited-stock promotion; keep its purchase audit.
 await db.prepare('UPDATE sale_campaigns SET enabled=0,ends=0 WHERE id=? AND (enabled<>0 OR ends<>0)').bind(BOOYAH_FLASH_ID).run();
}
export async function booyahFlashStatus(db,now=Date.now()){
 await ensureBooyahFlash(db);
 const row=await db.prepare("SELECT c.*,(SELECT COUNT(*) FROM campaign_orders r JOIN yape_orders o ON o.id=r.order_id WHERE r.campaign_id=c.id AND "+reserved+") AS used FROM sale_campaigns c WHERE c.id=?").bind(now,BOOYAH_FLASH_ID).first();
 return row?{...row,remaining:row.enabled===1?Math.max(0,3-row.used):0}:null;
}
export async function booyahFlashChoice(db,p,base,now){
 const c=await booyahFlashStatus(db,now);
 if(!c||c.product_id!==p.id||c.remaining<1)return {error:'Oferta agotada o unidades reservadas. No realices pagos.'};
 if(base<350)return {error:'Precio base incompatible con la oferta.'};
 return {campaign:c,discount:base-350,total:350};
}
export function booyahFlashGuard(now){
 return {sql:" AND EXISTS(SELECT 1 FROM sale_campaigns c WHERE c.id=? AND c.enabled=1 AND (SELECT COUNT(*) FROM campaign_orders r JOIN yape_orders o ON o.id=r.order_id WHERE r.campaign_id=c.id AND "+reserved+")<3)",args:[BOOYAH_FLASH_ID,now]};
}
export async function publicCampaigns(db,now=Date.now()){
 const exists=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='sale_campaigns'").first();
 if(!exists)return {flash:[],coupons:false,couponProducts:[]};
 await ensureBooyahFlash(db);
 const rows=(await db.prepare("SELECT c.id,c.title,c.product_id,c.bps,c.ends,p.name AS product_name FROM sale_campaigns c JOIN catalog p ON p.id=c.product_id WHERE p.active=1 AND c.kind='flash' AND c.enabled=1 AND c.starts<=? AND c.ends>? AND (SELECT COUNT(*) FROM campaign_orders r JOIN yape_orders o ON o.id=r.order_id WHERE r.campaign_id=c.id AND "+reserved+")<c.max_uses ORDER BY c.bps DESC,c.id").bind(now,now,now).all()).results;
 const couponProducts=(await db.prepare("SELECT p.id AS product_id,MAX(c.ends) AS ends FROM sale_campaigns c JOIN catalog p ON (p.id=c.product_id OR (c.id=? AND p.id IN ("+newyearIds+"))) WHERE p.active=1 AND c.kind='coupon' AND c.enabled=1 AND c.starts<=? AND c.ends>? AND (c.id<>? OR ("+newyearPriceMatch+")) GROUP BY p.id").bind(NEWYEAR_6160_COUPON_ID,now,now,NEWYEAR_6160_COUPON_ID).all()).results;
 const special=await booyahFlashStatus(db,now);return {flash:rows.map(r=>r.id===BOOYAH_FLASH_ID?{...r,priceCent:350,remaining:special?.remaining??0,limitedStock:true}:r).filter(r=>r.id!==BOOYAH_FLASH_ID||r.remaining>0),coupons:couponProducts.length>0,couponProducts};
}
export async function campaignAdmin(db){
 await campaignSchema(db);
 return {campaigns:(await db.prepare("SELECT * FROM sale_campaigns ORDER BY starts DESC LIMIT 200").all()).results.map(c=>c.id===NEWYEAR_6160_COUPON_ID?{...c,title:NEWYEAR_TITLE,productIds:Object.keys(NEWYEAR_TARGETS).map(Number)}:c),prizes:await db.prepare("SELECT * FROM monthly_prize_settings WHERE id=1").first()};
}
export async function createCampaign(db,b,products){
 const kind=b.kind,code=typeof b.code==='string'?b.code.trim().toUpperCase():'',title=typeof b.title==='string'?b.title.trim():'';
 if(!['coupon','flash'].includes(kind)||!title||title.length>80||kind==='coupon'&&!/^[A-Z0-9-]{3,24}$/.test(code)||!Number.isSafeInteger(b.productId)||!products.some(p=>p.id===b.productId&&p.active===1&&p.category!=='cards'&&p.cents>0)||!Number.isInteger(b.bps)||b.bps<1||b.bps>5000||!Number.isSafeInteger(b.starts)||!Number.isSafeInteger(b.ends)||b.ends<=Math.max(b.starts,Date.now())||!Number.isInteger(b.maxUses)||b.maxUses<1||b.maxUses>10000)return false;
 const result=await db.prepare("INSERT OR IGNORE INTO sale_campaigns(id,kind,code,title,product_id,bps,starts,ends,max_uses,enabled) VALUES(?,?,?,?,?,?,?,?,?,0)").bind(crypto.randomUUID(),kind,kind==='coupon'?code:null,title,b.productId,b.bps,b.starts,b.ends,b.maxUses).run();
 return result.meta.changes===1;
}
export async function setCampaign(db,b){
 if(typeof b.id!=='string'||!/^[a-f0-9-]{36}$/i.test(b.id)||typeof b.enabled!=='boolean')return false;
 return (await db.prepare("UPDATE sale_campaigns SET enabled=? WHERE id=? AND (?=0 OR ends>?)").bind(b.enabled?1:0,b.id,b.enabled?1:0,Date.now()).run()).meta.changes===1;
}
export async function setPrizes(db,b){
 if(typeof b.enabled!=='boolean'||!Array.isArray(b.amounts)||b.amounts.length!==3||b.amounts.some(x=>!Number.isSafeInteger(x)||x<0||x>100000)||b.amounts.some((x,i)=>i&&x>b.amounts[i-1]))return false;
 await db.prepare("UPDATE monthly_prize_settings SET enabled=?,first_cent=?,second_cent=?,third_cent=? WHERE id=1").bind(b.enabled?1:0,...b.amounts).run();return true;
}
export async function chooseCampaign(db,p,base,code,uid,now){
 const supplied=typeof code==='string'?code.trim().toUpperCase():'';
 if(supplied&&!/^[A-Z0-9-]{3,24}$/.test(supplied))return {error:'Cupón inválido.'};
 const rows=(await db.prepare("SELECT c.* FROM sale_campaigns c WHERE (c.product_id=? OR (c.id=? AND ? IN ("+newyearIds+"))) AND "+live+" AND "+(supplied?"c.kind='coupon' AND c.code=?":"c.kind='flash'")+" ORDER BY bps DESC,id").bind(p.id,NEWYEAR_6160_COUPON_ID,p.id,now,now,...(supplied?[supplied]:[])).all()).results;
 for(const c of rows){
 const special=c.id===NEWYEAR_6160_COUPON_ID,target=special?NEWYEAR_TARGETS[p.id]:null;
 if(special&&(!target||base!==target.base))continue;
 const used=await db.prepare("SELECT COUNT(*) AS total,COALESCE(SUM(CASE WHEN r.user_id=? THEN 1 ELSE 0 END),0) AS personal FROM campaign_orders r JOIN yape_orders o ON o.id=r.order_id WHERE r.campaign_id=? AND "+reserved).bind(uid,c.id,now).first();
 if(used.personal>0){if(supplied)return {error:'Ya utilizaste este cupón o lo tienes reservado en un pedido.',code:'COUPON_USED'};continue}
 if(used.total>=c.max_uses){if(supplied)return {error:'El cupón alcanzó su límite de canjes.',code:'COUPON_LIMIT'};continue}
 const discount=special?target.discount:Math.floor(base*c.bps/10000);
 if(discount<1||base-discount<=0)continue;
 // Campaigns apply only to automatic supplier products; live provider margin checks follow.
 return {campaign:special?{...c,title:NEWYEAR_TITLE,targetProductId:p.id}:c,discount,total:base-discount};
 }
 return supplied?{error:'Cupón no disponible para este producto, vencido o ya utilizado.'}:{total:base,discount:0,campaign:null};
}
// Read-only preview for authenticated checkout. This never reserves or redeems a campaign.
export async function previewCoupon(db,p,base,code,uid,now=Date.now()){
 if(typeof code!=='string'||!code.trim()||!Number.isSafeInteger(base)||base<=0)return {error:'Ingresa un cupón válido.'};
 const result=await chooseCampaign(db,p,base,code,uid,now);
 if(result.error)return result;
 if(!result.campaign||result.discount<=0)return {error:'Cupón no disponible para este producto.'};
 return {ok:true,productId:p.id,baseCent:base,discountCent:result.discount,cents:result.total,expires:result.campaign.ends,campaign:result.campaign.title};
}
// Included inside the same atomic INSERT as the order; concurrent requests cannot exceed limits.
export function campaignGuard(c,uid,now){
 const special=c.id===NEWYEAR_6160_COUPON_ID,target=special?NEWYEAR_TARGETS[c.targetProductId]:null;
 if(special&&!target)return {sql:' AND 1=0',args:[]};
 return {sql:" AND EXISTS(SELECT 1 FROM sale_campaigns c WHERE c.id=? AND c.enabled=1 AND c.starts<=? AND c.ends>? AND c.bps=? AND (SELECT COUNT(*) FROM campaign_orders r JOIN yape_orders o ON o.id=r.order_id WHERE r.campaign_id=c.id AND "+reserved+")<c.max_uses AND NOT EXISTS(SELECT 1 FROM campaign_orders r JOIN yape_orders o ON o.id=r.order_id WHERE r.campaign_id=c.id AND r.user_id=? AND "+reserved+"))"+(special?" AND EXISTS(SELECT 1 FROM catalog WHERE id=? AND active=1 AND cents=? AND lower(trim(name))=?)":""),args:[c.id,now,now,c.bps,now,uid,now,...(special?[c.targetProductId,target.base,target.name]:[])]};
}
export async function monthlyWinners(db,month,ownerId){
 if(typeof month!=='string'||!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)||month<'2000-01'||month>='2100-01')throw Error('Mes inválido');
 const start=Date.parse(month+'-01T00:00:00-05:00'),d=new Date(start-18000000);d.setUTCMonth(d.getUTCMonth()+1);const end=d.getTime()+18000000;
 const rows=(await db.prepare("WITH eligible AS (SELECT o.user_id,o.cents,COALESCE(aa.approved_at,ma.approved_at,o.submitted,o.created) AS paid_at FROM yape_orders o LEFT JOIN yape_auto_audit aa ON aa.order_id=o.id LEFT JOIN yape_approval_audit ma ON ma.order_id=o.id WHERE o.product_id>0 AND o.status='delivered' AND o.payment_id IS NOT NULL AND o.cents>0 AND o.user_id<>?) SELECT e.user_id,SUM(e.cents) AS spentCent,COUNT(*) AS orders,a.alias,a.name FROM eligible e JOIN customer_accounts a ON a.user_id=e.user_id WHERE paid_at>=? AND paid_at<? GROUP BY e.user_id ORDER BY spentCent DESC,orders DESC,e.user_id LIMIT 3").bind(ownerId,start,end).all()).results;
 const awards=(await db.prepare("SELECT id,user_id,delta_cent FROM wallet_adjustments WHERE id LIKE ?").bind('monthly-prize:'+month+':%').all()).results;
 return {month,closed:end<=Date.now(),winners:rows.map((r,i)=>({...r,position:i+1,award:awards.find(x=>x.id==='monthly-prize:'+month+':'+(i+1))||null})),awards};
}
