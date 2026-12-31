import {promoOrderTableSQL} from './newyear-diamond-promo.js';
// VIP: amounts in cents, rates in basis points (100 bp = 1%).
const defaults=[{name:'Bronce',minCent:0,bps:0},{name:'Plata',minCent:25000,bps:10},{name:'Oro',minCent:100000,bps:50},{name:'Diamante',minCent:500000,bps:80},{name:'Leyenda',minCent:1000000,bps:100}];
export async function ensureVipAdjustments(db){
 await db.prepare('CREATE TABLE IF NOT EXISTS vip_rank_adjustments (id TEXT PRIMARY KEY,user_id TEXT NOT NULL,admin_id TEXT NOT NULL,delta_cent INTEGER NOT NULL,reason TEXT NOT NULL,created INTEGER NOT NULL)').run();
 await db.prepare('CREATE INDEX IF NOT EXISTS vip_rank_adjustments_user ON vip_rank_adjustments(user_id)').run();
}
export async function vipSchema(db){
 await ensureVipAdjustments(db);
 await db.batch([
  db.prepare("CREATE TABLE IF NOT EXISTS vip_settings (id INTEGER PRIMARY KEY CHECK(id=1), enabled INTEGER NOT NULL CHECK(enabled IN (0,1)), silver_min INTEGER NOT NULL, gold_min INTEGER NOT NULL, diamond_min INTEGER NOT NULL, legend_min INTEGER NOT NULL, silver_bps INTEGER NOT NULL, gold_bps INTEGER NOT NULL, diamond_bps INTEGER NOT NULL, legend_bps INTEGER NOT NULL)"),
  db.prepare("INSERT OR IGNORE INTO vip_settings VALUES(1,0,25000,100000,500000,1000000,10,50,80,100)"),
  db.prepare("CREATE INDEX IF NOT EXISTS yape_orders_vip_spend ON yape_orders(user_id,status,product_id)"),
  db.prepare(promoOrderTableSQL),
  db.prepare(`CREATE TRIGGER IF NOT EXISTS vip_skip_newyear_diamond_promo BEFORE INSERT ON wallet_adjustments
   WHEN NEW.admin_id='system:vip' AND EXISTS(SELECT 1 FROM newyear_diamond_promo_orders p WHERE NEW.id='cashback:'||p.order_id)
   BEGIN SELECT RAISE(IGNORE); END`),
  db.prepare(`CREATE TRIGGER IF NOT EXISTS vip_reward_delivery_v1 AFTER UPDATE OF status ON yape_orders
   WHEN OLD.status='paid' AND NEW.status='delivered' AND NEW.product_id>0 AND NEW.payment_id IS NOT NULL
   BEGIN
    INSERT OR IGNORE INTO wallet_adjustments(id,user_id,admin_id,delta_cent,reason,created,before_cent)
    SELECT 'cashback:'||NEW.id,NEW.user_id,'system:vip',reward,'Cashback VIP por pedido '||NEW.id,CAST(strftime('%s','now') AS INTEGER)*1000,
      (SELECT COALESCE(SUM(CASE WHEN product_id=0 AND status='paid' THEN cents WHEN product_id>0 AND status IN ('paid','delivered') AND payment_id LIKE 'wallet:%' THEN -cents ELSE 0 END),0) FROM yape_orders WHERE user_id=NEW.user_id)
      +(SELECT COALESCE(SUM(delta_cent),0) FROM wallet_adjustments WHERE user_id=NEW.user_id)
    FROM (
     SELECT CAST(NEW.cents*(CASE WHEN spent>=s.legend_min THEN s.legend_bps WHEN spent>=s.diamond_min THEN s.diamond_bps WHEN spent>=s.gold_min THEN s.gold_bps WHEN spent>=s.silver_min THEN s.silver_bps ELSE 0 END)/10000 AS INTEGER) AS reward,c.cost_cent
     FROM vip_settings s JOIN order_supplier_costs c ON c.order_id=NEW.id
     CROSS JOIN (SELECT COALESCE(SUM(cents),0) AS spent FROM yape_orders WHERE user_id=NEW.user_id AND product_id>0 AND status='delivered' AND payment_id IS NOT NULL AND id<>NEW.id)
     WHERE s.id=1 AND s.enabled=1
    ) WHERE reward>0 AND NEW.cents-cost_cent>reward;
   END`)
 ]);
}
export async function vipProfile(db,uid,owner=false){
 const {enabled,tiers}=await readVipSettings(db);
 await ensureVipAdjustments(db);
 const purchasesCent=(await db.prepare("SELECT COALESCE(SUM(cents),0) AS total FROM yape_orders WHERE user_id=? AND product_id>0 AND status='delivered' AND payment_id IS NOT NULL").bind(uid).first()).total;
 const adjustmentCent=(await db.prepare('SELECT COALESCE(SUM(delta_cent),0) AS total FROM vip_rank_adjustments WHERE user_id=?').bind(uid).first()).total;
 const spentCent=Math.max(0,purchasesCent+adjustmentCent);
 const cashbackCent=(await db.prepare("SELECT COALESCE(SUM(delta_cent),0) AS total FROM wallet_adjustments WHERE user_id=? AND admin_id='system:vip'").bind(uid).first()).total;
 const rank=tiers.reduce((n,t,i)=>spentCent>=t.minCent?i:n,0);
 return {enabled,tiers,spentCent,purchasesCent,adjustmentCent,cashbackCent,rank,canManage:owner};
}
export async function saveVip(db,body){
 const t=body.tiers;
 if(typeof body.enabled!=='boolean'||!Array.isArray(t)||t.length!==4||t.some(x=>!x||!Number.isSafeInteger(x.minCent)||x.minCent<100||x.minCent>100000000||!Number.isSafeInteger(x.bps)||x.bps<0||x.bps>100)||t.some((x,i)=>i>0&&(x.minCent<=t[i-1].minCent||x.bps<t[i-1].bps)))return false;
 await db.prepare("UPDATE vip_settings SET enabled=?,silver_min=?,gold_min=?,diamond_min=?,legend_min=?,silver_bps=?,gold_bps=?,diamond_bps=?,legend_bps=? WHERE id=1").bind(body.enabled?1:0,...t.map(x=>x.minCent),...t.map(x=>x.bps)).run();
 return true;
}

export async function readVipSettings(db){
 const exists=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='vip_settings'").first();
 const s=exists?await db.prepare("SELECT * FROM vip_settings WHERE id=1").first():null;
 const tiers=s?[defaults[0],...['silver','gold','diamond','legend'].map((k,i)=>({name:defaults[i+1].name,minCent:s[k+'_min'],bps:s[k+'_bps']}))]:defaults;
 return {enabled:!!s?.enabled,tiers};
}
export function rankForSpend(tiers,spentCent){return tiers.reduce((rank,t,i)=>spentCent>=t.minCent?i:rank,0)}

// Presentation-only royal distinction, never used for permissions or cashback.
export async function isQueenEmail(email){
 if(typeof email!=='string'||!email.trim())return false;
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('tn-royal-v1:'+email.trim().toLowerCase()));
 return Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('')==='3aba78122596c2baa0f2fbd29486af0fc362e03cb099990dc806df06320f5fc7';
}

