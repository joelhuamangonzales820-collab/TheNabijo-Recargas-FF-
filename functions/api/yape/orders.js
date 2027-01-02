import {NEWYEAR_DIAMOND_START,NEWYEAR_DIAMOND_END,promoOrder,matchesPromoOrder} from '../../_lib/newyear-diamond-promo.js';
import {isRdId,rdProduct,rdCheckoutInput,rdOrderSnapshot,rdSnapshotMatches,RD_ORDER_SCHEMA,RD_CACHE_SCHEMA} from '../../_lib/ff-rd.js';
import {onRequestPost as lookupRdOffers} from '../ff-rd-offers.js';
import {bankObservationSchema} from '../../_lib/bank-observations.js';
import {bankClaimInput,submitBankClaim} from '../../_lib/bank-claims.js';
import {ffCard} from '../../_lib/ff-card-products.js';
import {attachTrackingDelivery} from '../../_lib/order-tracking-snapshot.js';
import {cardCheckout,cardSnapshotSchema,cardSnapshotMatches} from '../../_lib/hexz-ff-cards.js';
import {binanceSchemaStatements,binanceSelected,binancePaymentFields} from '../../_lib/binance-state.js';
import {externalDaily,mergeExternalDaily} from '../../_lib/external-sales.js';
import {robloxProduct,robloxId,isRobloxId,robloxPilot,robloxSchema,robloxPreflight} from '../../_lib/roblox-delivery.js';
import {susStockState} from '../../_lib/super-sus-stock.js';
import {purchaseReceipt} from '../../_lib/purchase-receipt.js';
import {superSusYapeGate} from '../../_lib/super-sus-yape.js';
import {susId,susProduct,isSusId,susSchema,susMode,susPreflight,susPreflightDetail} from '../../_lib/super-sus-delivery.js';
import {isBloodId,bloodProduct,bloodOrderProduct,bloodMode,bloodCheckoutInput,bloodSchema,bloodPreflight} from '../../_lib/blood-strike-delivery.js';
import {ML_PILOT,isMobileId,mobileProduct,mobileMode,mobileCheckoutInput,mobileSnapshotMatches,mobileFailure} from '../../_lib/mobile-legends-checkout.js';
import {mobileSchema,mobilePreflightCheck} from '../../_lib/mobile-legends-delivery.js';
import {manualSalesPaused,emergencyPaused} from '../ciru.js';
import {maintenanceEnabled} from '../../_lib/maintenance.js';
import {settleReferralRewards} from '../../_lib/referrals.js';
import {hasAdminAccess,isOwner} from '../../_lib/admin-access.js';
import {getProfile,ensureProfiles} from '../../_lib/customer-profile.js';
import {walletCardSchema,getOrCreateWalletCard,validWalletCardBlocks,findWalletCardAccount,walletCardGuard} from '../../_lib/wallet-card.js';
import {catalog,saleCatalog,productGroup,stockState,isPublicFreeFireProduct} from '../catalog.js';
import {dispatchPaidOrder,syncDelivery,checkEvoCheckout,diamondCheckout,supplierSalesOpen,recoverPaidOrder,reconcileSupplierCosts,evoProviderLimits,diamondProduct,evoSelection} from '../ciru.js';
import {autoSchema,autoDiagnostics,tryAutoApprove,rejectAmountMismatch,sweepUnmatchedReviews} from '../../_lib/yape-auto.js';

import {campaignSchema,campaignAdmin,createCampaign,setCampaign,setPrizes,chooseCampaign,previewCoupon,campaignGuard,monthlyWinners,isFlashBooyah,ensureBooyahFlash} from '../../_lib/campaigns.js';
import {vipSchema,vipProfile,saveVip,isQueenEmail} from '../../_lib/vip.js';

const ALLOWED_ORIGINS=new Set(['https://thenabijo.pages.dev','https://thenabijostore.com']);
const TTL=15*60*1000;
const orderPaymentFields=alias=>binancePaymentFields(alias).replace('CASE WHEN ',"CASE WHEN EXISTS(SELECT 1 FROM bank_payment_claims bc WHERE bc.order_id="+alias+".id) THEN 'Otros bancos a Yape' WHEN ") + ", (SELECT reference FROM bank_payment_claims bc WHERE bc.order_id="+alias+".id) AS bank_declared_ref";
// Security decisions and counters are committed atomically in D1.
const HOUR=3600000;
const NETWORK_WINDOW=10*60*1000;
const NETWORK_LIMITS={checkout:30,verify:60,coupon:30};
const unlockedSQL="NOT EXISTS(SELECT 1 FROM yape_security_lock l WHERE l.user_id=? AND l.blocked_until>?)";
async function securitySchema(db){
 await db.batch([
  db.prepare("CREATE TABLE IF NOT EXISTS yape_security_lock (user_id TEXT PRIMARY KEY, failures INTEGER NOT NULL, window_start INTEGER NOT NULL, blocked_until INTEGER NOT NULL DEFAULT 0)"),
  db.prepare("CREATE TABLE IF NOT EXISTS yape_network_limits (network_key TEXT NOT NULL, scope TEXT NOT NULL, window_start INTEGER NOT NULL, hits INTEGER NOT NULL, PRIMARY KEY(network_key,scope))"),
  db.prepare("CREATE INDEX IF NOT EXISTS yape_network_limits_expiry ON yape_network_limits(window_start)"),
  db.prepare("CREATE TABLE IF NOT EXISTS yape_security_decision (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, outcome TEXT NOT NULL)"),
  db.prepare("CREATE TABLE IF NOT EXISTS yape_order_code_failures (order_id TEXT PRIMARY KEY, failures INTEGER NOT NULL CHECK(failures>0))"),
  db.prepare("CREATE INDEX IF NOT EXISTS yape_orders_code_recent ON yape_orders(code,submitted)"),
  db.prepare("CREATE TABLE IF NOT EXISTS yape_security_unlock_audit (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, admin_id TEXT NOT NULL, reason TEXT NOT NULL, previous_until INTEGER NOT NULL, failures INTEGER NOT NULL, created INTEGER NOT NULL)")
 ]);
}
async function securityLock(db,uid){return (await db.prepare("SELECT blocked_until FROM yape_security_lock WHERE user_id=? AND blocked_until>?").bind(uid,Date.now()).first())?.blocked_until||0;}
// Cloudflare supplies the connecting IP. Never trust a customer-supplied forwarded address.
async function networkLimit(request,env,scope,now){
 const address=request.headers.get('CF-Connecting-IP');
 if(!address||address.length>80)return {limited:false,unavailable:true};
 const enc=new TextEncoder(),key=await crypto.subtle.importKey('raw',enc.encode(env.SESSION_SECRET),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 // Normalize case; use a keyed digest, not the raw network address in D1.
 const hash=Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',key,enc.encode('yape-network-v1:'+address.trim().toLowerCase()))),b=>b.toString(16).padStart(2,'0')).join('');
 const windowStart=Math.floor(now/NETWORK_WINDOW)*NETWORK_WINDOW;
 const limit=NETWORK_LIMITS[scope];
 const rows=await env.DB.batch([
  env.DB.prepare("INSERT INTO yape_network_limits(network_key,scope,window_start,hits) VALUES(?,?,?,1) ON CONFLICT(network_key,scope) DO UPDATE SET hits=CASE WHEN yape_network_limits.window_start<excluded.window_start THEN 1 ELSE MIN(yape_network_limits.hits+1,?) END,window_start=MAX(yape_network_limits.window_start,excluded.window_start)").bind(hash,scope,windowStart,limit+1),
  env.DB.prepare("SELECT hits,window_start FROM yape_network_limits WHERE network_key=? AND scope=?").bind(hash,scope),
  env.DB.prepare("DELETE FROM yape_network_limits WHERE rowid IN (SELECT rowid FROM yape_network_limits WHERE window_start<? LIMIT 100)").bind(now-24*HOUR)
 ]);
 const row=rows[1].results[0];
 if(!row)throw Error('Network rate limit unavailable');
 return {limited:row.hits>limit,retryAfter:Math.max(1,Math.ceil((row.window_start+NETWORK_WINDOW-now)/1000))};
}
async function codeAttempt(db,uid,id,code,now){
 const key=crypto.randomUUID(),valid=typeof code==='string'&&/^\d{3}$/.test(code),value=valid?code:'';
 const match=(expr)=>"EXISTS(SELECT 1 FROM yape_inbox p WHERE p.code="+expr+" AND p.cents=o.cents AND p.received BETWEEN o.created AND o.expires AND p.status='review' AND NOT EXISTS(SELECT 1 FROM yape_orders used WHERE used.payment_id=p.id))";
 const newMatch=match('i.code'),oldMatch=match('o.code');
 const anyAmount="EXISTS(SELECT 1 FROM yape_inbox p WHERE p.cents=o.cents AND p.received BETWEEN o.created AND o.expires)";
 const previouslyUsed="EXISTS(SELECT 1 FROM yape_orders prior WHERE prior.id<>o.id AND prior.code=i.code AND prior.payment_id IS NOT NULL AND prior.submitted>=i.cutoff)";
 const priorFailure="EXISTS(SELECT 1 FROM yape_order_code_failures f WHERE f.order_id=o.id)";
 const decision="WITH input(id,uid,code,ts,cutoff,attempt) AS (VALUES(?,?,?,?,?,?)) INSERT INTO yape_security_decision(id,user_id,outcome) SELECT i.attempt,i.uid,CASE WHEN EXISTS(SELECT 1 FROM yape_security_lock l WHERE l.user_id=i.uid AND l.blocked_until>i.ts) THEN 'locked' WHEN o.status IN ('paid','delivered') AND o.code=i.code THEN 'retry' WHEN o.id IS NULL OR o.status NOT IN ('awaiting','review') OR o.expires<i.ts OR o.payment_id IS NOT NULL OR "+binanceSelected('o')+" OR EXISTS(SELECT 1 FROM bank_payment_claims b WHERE b.order_id=o.id) OR EXISTS(SELECT 1 FROM yape_closed_windows cw WHERE cw.order_id=o.id AND cw.closed_at<o.created) THEN 'unavailable' WHEN length(i.code)<>3 THEN 'invalid' WHEN "+priorFailure+" AND NOT "+newMatch+" AND NOT "+oldMatch+" AND NOT "+anyAmount+" THEN 'cancel_invalid' WHEN o.status='review' AND o.code=i.code AND ("+newMatch+" OR NOT "+anyAmount+") AND (NOT "+previouslyUsed+" OR "+newMatch+") THEN 'retry' WHEN "+newMatch+" AND (o.status='awaiting' OR NOT "+oldMatch+") THEN 'accept' WHEN o.status='review' OR "+anyAmount+" OR "+previouslyUsed+" THEN 'invalid' ELSE 'pending' END FROM input i LEFT JOIN yape_orders o ON o.id=i.id AND o.user_id=i.uid";
 const tally="INSERT INTO yape_security_lock(user_id,failures,window_start,blocked_until) SELECT user_id,1,?,0 FROM yape_security_decision WHERE id=? AND outcome IN ('invalid','cancel_invalid') ON CONFLICT(user_id) DO UPDATE SET failures=CASE WHEN yape_security_lock.window_start<=excluded.window_start-3600000 OR (yape_security_lock.blocked_until>0 AND yape_security_lock.blocked_until<=excluded.window_start) THEN 1 ELSE yape_security_lock.failures+1 END, blocked_until=CASE WHEN yape_security_lock.window_start<=excluded.window_start-3600000 OR (yape_security_lock.blocked_until>0 AND yape_security_lock.blocked_until<=excluded.window_start) THEN 0 WHEN yape_security_lock.failures+1>=5 THEN excluded.window_start+3600000 ELSE 0 END, window_start=CASE WHEN yape_security_lock.window_start<=excluded.window_start-3600000 OR (yape_security_lock.blocked_until>0 AND yape_security_lock.blocked_until<=excluded.window_start) THEN excluded.window_start ELSE yape_security_lock.window_start END";
 const result=await db.batch([
  db.prepare(decision).bind(id,uid,value,now,now-86400000,key),
  db.prepare(tally).bind(now,key),
  db.prepare("INSERT INTO yape_order_code_failures(order_id,failures) SELECT ?,1 FROM yape_security_decision WHERE id=? AND outcome IN ('invalid','cancel_invalid') ON CONFLICT(order_id) DO UPDATE SET failures=failures+1").bind(id,key),
  db.prepare("UPDATE yape_orders SET status='cancelled' WHERE id=? AND user_id=? AND status IN ('awaiting','review') AND payment_id IS NULL AND bank_ref IS NULL AND EXISTS(SELECT 1 FROM yape_security_decision WHERE id=? AND outcome='cancel_invalid') AND NOT EXISTS(SELECT 1 FROM bank_payment_claims b WHERE b.order_id=yape_orders.id)").bind(id,uid,key),
  db.prepare("INSERT INTO yape_cancel_audit(order_id,admin_id,reason,cancelled_at) SELECT id,'system:invalid-code',?,? FROM yape_orders WHERE id=? AND status='cancelled' AND changes()=1").bind('Pedido cancelado por intentos de verificación sin un pago nuevo válido. Si ya pagaste, contacta a soporte y no vuelvas a pagar.',now,id),
  db.prepare("UPDATE yape_orders SET code=?,submitted=?,status='review' WHERE id=? AND user_id=? AND EXISTS(SELECT 1 FROM yape_security_decision WHERE id=? AND outcome IN ('accept','pending'))").bind(value,now,id,uid,key),
  db.prepare("SELECT d.outcome,COALESCE(l.failures,0) AS failures,COALESCE(l.blocked_until,0) AS blocked_until FROM yape_security_decision d LEFT JOIN yape_security_lock l ON l.user_id=d.user_id WHERE d.id=?").bind(key),
  db.prepare("DELETE FROM yape_security_decision WHERE id=?").bind(key)
 ]);
 return result[6].results[0];
}

// Merchant authorized live checkout; deployment must explicitly enable payments.
const LIVE_PAYMENTS=true;
const receiver={number:'927806395',name:'Joel Hua*',qr:'/assets/yape-qr.png'};
const balanceSQL="COALESCE(SUM(CASE WHEN product_id=0 AND status='paid' THEN cents WHEN product_id>0 AND status IN ('paid','delivered') AND payment_id LIKE 'wallet:%' THEN -cents ELSE 0 END),0)";
const accountBalanceSQL="(SELECT "+balanceSQL+" FROM yape_orders WHERE user_id=?) + (SELECT COALESCE(SUM(delta_cent),0) FROM wallet_adjustments WHERE user_id=?)";
async function balance(db,user){return (await db.prepare("SELECT "+accountBalanceSQL+" AS cents").bind(user,user).first()).cents;}
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const un64=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(s.length/4)*4,'=')),c=>c.charCodeAt(0));
async function session(request,env){
  try{
    if(!env.SESSION_SECRET||env.SESSION_SECRET.length<32)return null;
    const token=request.headers.get('Cookie')?.split(';').map(s=>s.trim()).find(s=>s.startsWith('session='))?.slice(8);
    const [p,h,...rest]=token.split('.');
    const enc=new TextEncoder(),key=await crypto.subtle.importKey('raw',enc.encode(env.SESSION_SECRET),{name:'HMAC',hash:'SHA-256'},false,['verify']);
    if(rest.length||!await crypto.subtle.verify('HMAC',key,un64(h),enc.encode(p)))return null;
    const u=JSON.parse(new TextDecoder().decode(un64(p)));
    return typeof u.sub==='string'&&u.sub&&typeof u.email==='string'&&u.exp>Date.now()?u:null;
  }catch{return null}
}
async function readReceipt(value){
 if(typeof value!=='string'||value.length<20||value.length>700000||!/^[A-Za-z0-9+/]+={0,2}$/.test(value))return null;
 try{const bytes=Uint8Array.from(atob(value),c=>c.charCodeAt(0));if(bytes.length>524288||bytes.length<12)return null;
 const mime=bytes[0]===255&&bytes[1]===216&&bytes[2]===255?'image/jpeg':bytes[0]===137&&bytes[1]===80&&bytes[2]===78&&bytes[3]===71&&bytes[4]===13&&bytes[5]===10&&bytes[6]===26&&bytes[7]===10?'image/png':String.fromCharCode(...bytes.slice(0,4))==='RIFF'&&String.fromCharCode(...bytes.slice(8,12))==='WEBP'?'image/webp':null;
 if(!mime)return null;const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');return {mime,hash,data:value};
 }catch{return null}
}
// A three-digit code is not globally unique. Keep one open payment window per exact amount.
const amountFree="NOT EXISTS(SELECT 1 FROM yape_orders existing WHERE existing.cents=? AND existing.expires>=? AND NOT EXISTS(SELECT 1 FROM (SELECT ? AS cutoff) t WHERE EXISTS(SELECT 1 FROM yape_cancel_audit ca WHERE ca.order_id=existing.id AND ca.cancelled_at<t.cutoff) OR EXISTS(SELECT 1 FROM yape_closed_windows cw WHERE cw.order_id=existing.id AND cw.closed_at<t.cutoff)))";
async function amountBusy(db,cents,now){return !(await db.prepare("SELECT CASE WHEN "+amountFree+" THEN 1 ELSE 0 END AS free").bind(cents,now,now).first())?.free}
const busyAmount=()=>json({error:'Hay un pago por Yape del mismo importe aún pendiente de confirmación. Podrás intentar nuevamente cuando se confirme, se cancele o venza su plazo (máximo 15 minutos). No realices pagos todavía.',code:'AMOUNT_BUSY'},409);
async function approvedResult(env,orderId,message){
 const order=await env.DB.prepare('SELECT product_id FROM yape_orders WHERE id=?').bind(orderId).first();
 if(isRdId(order?.product_id))return json({ok:true,status:'paid',dispatch:'manual_pending',message:'Pago confirmado. Tu promoción está pendiente de entrega manual.'});
 if(isSusId(order?.product_id)||isRobloxId(order?.product_id)||isBloodId(order?.product_id)||isMobileId(order?.product_id)){
  try{const response=await dispatchPaidOrder(env,orderId),result=await response.json();return json({ok:true,status:'paid',dispatch:response.ok?result.state:'needs_attention',message:'Pago confirmado. Consulta el estado de entrega en Mis pedidos.'});}
  catch{return json({ok:true,status:'paid',dispatch:'needs_attention',message:'Pago confirmado. Entrega pendiente de revisión.'})}
 }
 if(order?.product_id===0)return json({ok:true,status:'paid',message:'Recarga de billetera acreditada.'});
 try{const p=(await catalog(env.DB)).find(x=>x.id===order?.product_id);if(p&&(['passes','evo','diamonds'].includes(p.category)||!!ffCard(p))){
 const response=await dispatchPaidOrder(env,orderId),result=await response.json();
 if(response.ok&&result.ok)return json({ok:true,status:'paid',dispatch:result.state,message:'Pago aprobado. Pedido enviado automáticamente; entrega aún por confirmar.'});
 return json({ok:true,status:'paid',dispatch:'needs_attention',message:'Pago aprobado. Entrega automática pendiente de revisión por el propietario.'});
 }}catch{return json({ok:true,status:'paid',dispatch:'needs_attention',message:'Pago aprobado. No se pudo comprobar el envío; consulta al propietario antes de repetir.'})}
 return json({ok:true,status:'paid',message:message||'Pago aprobado. Entrega manual pendiente.'});
}
// Historical unpaid security tests only. Never change payment state or security counters.
const royalTestCandidates="SELECT o.id,o.product_name,o.created,o.cents FROM yape_orders o JOIN yape_cancel_audit c ON c.order_id=o.id WHERE o.user_id=? AND c.cancelled_at<=? AND o.status='cancelled' AND o.product_id>0 AND o.payment_id IS NULL AND o.bank_ref IS NULL AND (c.admin_id IN ('system:invalid-code','system:amount-mismatch') OR EXISTS(SELECT 1 FROM yape_fraud_cancel_audit f WHERE f.order_id=o.id)) AND NOT EXISTS(SELECT 1 FROM bank_payment_claims b WHERE b.order_id=o.id) AND NOT EXISTS(SELECT 1 FROM payment_receipts r WHERE r.order_id=o.id) AND NOT EXISTS(SELECT 1 FROM yape_approval_audit a WHERE a.order_id=o.id) AND NOT EXISTS(SELECT 1 FROM yape_delivery_audit d WHERE d.order_id=o.id) AND NOT EXISTS(SELECT 1 FROM ciru_dispatch d WHERE d.order_id=o.id) AND NOT EXISTS(SELECT 1 FROM royal_test_orders t WHERE t.order_id=o.id) ORDER BY o.created DESC";
async function rdEligible(request,env,playerId,p){
 const req=new Request(request.url,{method:'POST',headers:{Origin:new URL(request.url).origin,'Content-Type':'application/json','CF-Connecting-IP':request.headers.get('CF-Connecting-IP')||'unknown'},body:JSON.stringify({playerId})});
 const response=await lookupRdOffers({request:req,env}),j=await response.json();
 return response.ok&&j.ok===true&&j.playerId===playerId&&Array.isArray(j.ofertas)&&j.ofertas.some(o=>o.productId===p.id&&o.diamantes===p.diamantes&&o.descuento===50&&o.precioCent===p.cents);
}
async function schema(db){
  await db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS yape_inbox (id TEXT PRIMARY KEY, cents INTEGER NOT NULL, code TEXT NOT NULL, received INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'review')"),
    db.prepare("CREATE TABLE IF NOT EXISTS yape_orders (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, product_id INTEGER NOT NULL, product_name TEXT NOT NULL, player_id TEXT NOT NULL, nickname TEXT NOT NULL, cents INTEGER NOT NULL, created INTEGER NOT NULL, expires INTEGER NOT NULL, code TEXT, submitted INTEGER, status TEXT NOT NULL DEFAULT 'awaiting', payment_id TEXT UNIQUE, bank_ref TEXT UNIQUE)"),
    db.prepare(cardSnapshotSchema),
    db.prepare(RD_ORDER_SCHEMA),db.prepare(RD_CACHE_SCHEMA),
    db.prepare("CREATE TABLE IF NOT EXISTS ciru_diamond_orders (order_id TEXT PRIMARY KEY REFERENCES yape_orders(id), provider_id TEXT NOT NULL, diamond_amount INTEGER NOT NULL CHECK(diamond_amount>0), max_cost INTEGER NOT NULL CHECK(max_cost>0))"),
    db.prepare("CREATE TABLE IF NOT EXISTS yape_fraud_cancel_audit (order_id TEXT PRIMARY KEY, admin_id TEXT NOT NULL, marked_at INTEGER NOT NULL)"),
    db.prepare("CREATE TABLE IF NOT EXISTS royal_test_orders (order_id TEXT PRIMARY KEY REFERENCES yape_orders(id), user_id TEXT NOT NULL, archived_by TEXT NOT NULL, archived_at INTEGER NOT NULL, reason TEXT NOT NULL)"),
    db.prepare("CREATE TABLE IF NOT EXISTS admin_hidden_orders (order_id TEXT PRIMARY KEY REFERENCES yape_orders(id), user_id TEXT NOT NULL, hidden_at INTEGER NOT NULL)"),
    db.prepare("CREATE TABLE IF NOT EXISTS yape_approval_audit (order_id TEXT PRIMARY KEY, payment_id TEXT NOT NULL UNIQUE, bank_ref TEXT NOT NULL UNIQUE, admin_id TEXT NOT NULL, approved_at INTEGER NOT NULL)"),
    db.prepare("CREATE TABLE IF NOT EXISTS bank_payment_claims (order_id TEXT PRIMARY KEY REFERENCES yape_orders(id), method TEXT NOT NULL CHECK(method IN ('plin','bank')), sender TEXT NOT NULL, reference TEXT NOT NULL, bank_name TEXT NOT NULL)"),
    db.prepare("CREATE TABLE IF NOT EXISTS payment_receipts (order_id TEXT PRIMARY KEY REFERENCES yape_orders(id), mime TEXT NOT NULL, image_base64 TEXT NOT NULL, digest TEXT NOT NULL UNIQUE, created INTEGER NOT NULL)"),
    db.prepare("CREATE TABLE IF NOT EXISTS yape_order_quantities (order_id TEXT PRIMARY KEY REFERENCES yape_orders(id), quantity INTEGER NOT NULL CHECK(quantity>0))"),
    db.prepare("CREATE TABLE IF NOT EXISTS yape_cancel_audit (order_id TEXT PRIMARY KEY REFERENCES yape_orders(id), admin_id TEXT NOT NULL, reason TEXT NOT NULL, cancelled_at INTEGER NOT NULL)"),
    db.prepare("CREATE TABLE IF NOT EXISTS yape_delivery_audit (order_id TEXT PRIMARY KEY REFERENCES yape_orders(id), admin_id TEXT NOT NULL, delivered_at INTEGER NOT NULL)"),
    db.prepare("CREATE TABLE IF NOT EXISTS order_ratings (order_id TEXT PRIMARY KEY REFERENCES yape_orders(id), stars INTEGER NOT NULL CHECK(stars BETWEEN 1 AND 5), comment TEXT NOT NULL DEFAULT '' CHECK(length(comment)<=500), rated_at INTEGER NOT NULL)"),
    db.prepare("CREATE TABLE IF NOT EXISTS review_publication (order_id TEXT PRIMARY KEY REFERENCES order_ratings(order_id), visible INTEGER NOT NULL DEFAULT 1 CHECK(visible IN (0,1)))"),
    db.prepare("CREATE TABLE IF NOT EXISTS review_identity (order_id TEXT PRIMARY KEY REFERENCES order_ratings(order_id), public_id TEXT NOT NULL UNIQUE, alias TEXT NOT NULL)"),
    db.prepare("CREATE TABLE IF NOT EXISTS order_supplier_costs (order_id TEXT PRIMARY KEY, cost_cent INTEGER NOT NULL CHECK(cost_cent>0), recorded_at INTEGER NOT NULL)"),
    db.prepare("CREATE TABLE IF NOT EXISTS wallet_adjustments (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, admin_id TEXT NOT NULL, delta_cent INTEGER NOT NULL CHECK(delta_cent<>0), reason TEXT NOT NULL, created INTEGER NOT NULL, before_cent INTEGER NOT NULL)"),
    db.prepare("CREATE TABLE IF NOT EXISTS yape_manual_claims (payment_id TEXT PRIMARY KEY, bank_ref TEXT NOT NULL UNIQUE, admin_id TEXT NOT NULL, created INTEGER NOT NULL, note TEXT NOT NULL)"),
    db.prepare("CREATE INDEX IF NOT EXISTS yape_manual_claims_created ON yape_manual_claims(created)"),
    db.prepare("CREATE INDEX IF NOT EXISTS wallet_adjustments_user ON wallet_adjustments(user_id,created)"),
    db.prepare("CREATE INDEX IF NOT EXISTS yape_orders_user_created ON yape_orders(user_id,created)"),
    db.prepare("CREATE INDEX IF NOT EXISTS yape_orders_amount_expiry ON yape_orders(cents,expires)"),
    db.prepare("CREATE INDEX IF NOT EXISTS yape_paid_delivery_age ON yape_orders(created,id) WHERE status=\'paid\' AND product_id>0 AND payment_id IS NOT NULL"),
    db.prepare("CREATE INDEX IF NOT EXISTS yape_orders_user_player_created ON yape_orders(user_id,player_id,created DESC,id DESC)"),
    db.prepare("CREATE INDEX IF NOT EXISTS yape_inbox_match ON yape_inbox(cents,code,received)"),
    ...binanceSchemaStatements(db)
  ]);
}
export async function onRequest({request,env,waitUntil}){
  if(!ALLOWED_ORIGINS.has(new URL(request.url).origin))return json({error:'Origen no autorizado'},403);
  if(!env.DB)return json({error:'Base de datos no configurada'},503);
  const u=await session(request,env);
  if(!u)return json({error:'Inicia sesión con Google'},401);
  const admin=await hasAdminAccess(env,u),owner=isOwner(env,u);
  try{
    await schema(env.DB);
    await vipSchema(env.DB);
    await autoSchema(env.DB);
    await securitySchema(env.DB);
    if(request.method==='GET'){
      const query=new URL(request.url).searchParams;
      if(query.get('view')==='rd_inbox'){
        if(!owner)return json({error:'Solo el propietario puede consultar el buzón de promociones.'},403);
        const clause=" FROM ff_rd_orders r JOIN yape_orders o ON o.id=r.order_id AND o.product_id=r.product_id AND o.player_id=r.player_id AND o.cents=r.sale_cent WHERE o.status='paid' AND o.payment_id IS NOT NULL";
        const total=(await env.DB.prepare('SELECT COUNT(*) AS total'+clause).first())?.total||0;
        const rows=await env.DB.prepare("SELECT o.id,o.player_id,o.nickname,r.diamonds,o.cents,o.created,CASE WHEN o.payment_id LIKE 'wallet:%' THEN 'Mi billetera' WHEN o.payment_id LIKE 'binance:%' THEN 'Binance Pay' WHEN EXISTS(SELECT 1 FROM bank_payment_claims b WHERE b.order_id=o.id) THEN 'Otros bancos a Yape' ELSE 'Yape' END AS payment_method,EXISTS(SELECT 1 FROM yape_auto_audit a WHERE a.order_id=o.id) AS auto_approved"+clause+' ORDER BY o.created ASC,o.id LIMIT 100').all();
        return json({ok:true,total,orders:rows.results});
      }
      if(query.get('view')==='purchase_receipt')return await purchaseReceipt(env.DB,u.sub,query.get('orderId'),owner,u.email);
      if(query.get('view')==='campaign_admin'||query.get('view')==='campaign_winners'){
 if(!owner)return json({error:'Solo el propietario puede gestionar campañas.'},403);
 await campaignSchema(env.DB);await ensureProfiles(env.DB);
 if(query.get('view')==='campaign_winners'){try{return json(await monthlyWinners(env.DB,query.get('month'),u.sub))}catch{return json({error:'No se pudo consultar ese mes.'},400)}}
 return json({...await campaignAdmin(env.DB),products:(await catalog(env.DB)).filter(p=>p.active===1&&(p.category==='diamonds'||evoSelection(p,1))).map(p=>({id:p.id,name:p.name,cents:p.cents}))});
 }
 if(query.get('view')==='vip')return json({...await vipProfile(env.DB,u.sub,owner),...(!owner&&await isQueenEmail(u.email)?{specialRank:'queen'}:{})});
      if(query.get('view')==='automation_status'){
        if(!owner)return json({error:'Acceso restringido'},403);
        const db=env.DB;
        const table=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='yape_heartbeat'").first();
        const heartbeat=table?await db.prepare('SELECT received FROM yape_heartbeat WHERE id=1').first():null;
        const last=await db.prepare('SELECT MAX(received) AS received FROM yape_inbox').first();
        const queue=await db.prepare("SELECT COUNT(*) AS total FROM ciru_recovery r JOIN yape_orders o ON o.id=r.order_id WHERE o.status='paid' AND NOT EXISTS(SELECT 1 FROM ciru_dispatch d WHERE d.order_id=o.id)").first();
        const uncertain=await db.prepare("SELECT COUNT(*) AS total FROM ciru_dispatch WHERE state IN ('sending','needs_review')").first();
        return json({ok:true,serverAutomationVersion:'heartbeat-v2',yapeAutomatic:env.YAPE_CHECKOUT_ENABLED==='true'&&env.YAPE_AUTO_ENABLED!=='false'&&typeof env.YAPE_WEBHOOK_SECRET==='string'&&env.YAPE_WEBHOOK_SECRET.length>=32,supplierDispatch:env.CIRU_DISPATCH_ENABLED==='true'&&!!env.CIRU_API_KEY,lastHeartbeat:heartbeat?.received??null,heartbeatRecent:!!heartbeat&&Date.now()-heartbeat.received<180000,lastPaymentNotification:last?.received??null,queued:queue?.total??0,uncertain:uncertain?.total??0,now:Date.now()});
      }
      if(query.get('view')==='bank_notifications'){
        if(!admin)return json({error:'Acceso restringido'},403);
        await bankObservationSchema(env.DB);
        const rows=await env.DB.prepare("SELECT sender,cents,first_seen,last_seen,seen_count FROM bank_notification_observations WHERE last_seen>=? ORDER BY last_seen DESC LIMIT 30").bind(Date.now()-7*86400000).all();
        return json({ok:true,mode:'diagnostic_only',notifications:rows.results});
      }
      if(query.get('view')==='webhook_diagnostics'){
        if(!admin)return json({error:'Acceso restringido'},403);
        const id=query.get('orderId')||'';if(!/^[a-f0-9-]{36}$/i.test(id))return json({error:'Pedido inválido'},400);
        const o=await env.DB.prepare('SELECT id,cents,code,created,expires FROM yape_orders WHERE id=?').bind(id).first();
        if(!o)return json({error:'Pedido no encontrado'},404);
        const last=await env.DB.prepare("SELECT MAX(received) AS last_received,COUNT(*) AS total FROM yape_inbox").first();
        const rows=await env.DB.prepare("SELECT p.received,p.cents,CASE WHEN p.code=? THEN 1 ELSE 0 END AS code_matches,CASE WHEN p.received BETWEEN ? AND ? THEN 1 ELSE 0 END AS in_window,CASE WHEN EXISTS(SELECT 1 FROM yape_orders used WHERE used.payment_id=p.id) THEN 1 ELSE 0 END AS already_used,p.status FROM yape_inbox p WHERE p.received BETWEEN ? AND ? OR (p.cents=? AND p.code=? AND p.received>=?) ORDER BY p.received DESC LIMIT 50").bind(o.code,o.created,o.expires,o.created-300000,o.expires+3600000,o.cents,o.code,o.created-86400000).all();
        return json({order:{cents:o.cents,created:o.created,expires:o.expires},lastReceived:last.last_received,total:last.total,notifications:rows.results,automatic:await autoDiagnostics(env,id)});
      }
      if(query.get('view')==='receipt'){
        if(!admin)return json({error:'Acceso restringido'},403);
        const id=query.get('orderId')||'';if(!/^[a-f0-9-]{36}$/i.test(id))return json({error:'Pedido inválido'},400);
        const receipt=await env.DB.prepare('SELECT mime,image_base64 FROM payment_receipts WHERE order_id=?').bind(id).first();
        if(!receipt)return json({error:'Comprobante no disponible'},404);
        return new Response(Uint8Array.from(atob(receipt.image_base64),c=>c.charCodeAt(0)),{headers:{'Content-Type':receipt.mime,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; sandbox",'Cross-Origin-Resource-Policy':'same-origin'}});
      }
      if(query.get('view')==='security_locks'){
        if(!owner)return json({error:'Acceso restringido'},403);
        await ensureProfiles(env.DB);
        const offset=Number(query.get('offset')||0),now=Date.now();
        if(!Number.isSafeInteger(offset)||offset<0)return json({error:'Paginación inválida'},400);
        const rows=await env.DB.prepare("SELECT l.user_id,l.failures,l.blocked_until,a.alias,a.name FROM yape_security_lock l LEFT JOIN customer_accounts a ON a.user_id=l.user_id WHERE l.blocked_until>? ORDER BY l.blocked_until DESC,l.user_id LIMIT 51 OFFSET ?").bind(now,offset).all();
        const audit=await env.DB.prepare("SELECT x.user_id,x.reason,x.created,x.previous_until,x.failures,a.alias,a.name FROM yape_security_unlock_audit x LEFT JOIN customer_accounts a ON a.user_id=x.user_id ORDER BY x.created DESC LIMIT 20").all();
        return json({locks:rows.results.slice(0,50),next:rows.results.length>50?offset+50:null,audit:audit.results});
      }
      if(query.get('view')==='daily_profit'){
        if(!owner)return json({error:'Solo el propietario puede consultar las ganancias.'},403);
        const month=query.get('month')||new Date(Date.now()-18000000).toISOString().slice(0,7);
        if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)||Number(month.slice(0,4))<2000||Number(month.slice(0,4))>2099)return json({error:'Mes inválido'},400);
        const start=Date.parse(month+'-01T00:00:00-05:00'),endDate=new Date(start-18000000);endDate.setUTCMonth(endDate.getUTCMonth()+1);const end=endDate.getTime()+18000000;
        const rows=await env.DB.prepare("WITH paid AS (SELECT o.product_id,o.cents,COALESCE(aa.approved_at,ma.approved_at,o.submitted,o.created) AS paid_at,CASE WHEN aa.approved_at IS NULL AND ma.approved_at IS NULL THEN 1 ELSE 0 END AS approximate_date,CASE WHEN d.state NOT IN ('failed','cancelled','needs_review') THEN sc.cost_cent ELSE NULL END AS confirmed_cost,COALESCE((SELECT delta_cent FROM wallet_adjustments WHERE id='cashback:'||o.id AND admin_id='system:vip'),0) AS cashback FROM yape_orders o LEFT JOIN yape_auto_audit aa ON aa.order_id=o.id LEFT JOIN yape_approval_audit ma ON ma.order_id=o.id LEFT JOIN order_supplier_costs sc ON sc.order_id=o.id LEFT JOIN ciru_dispatch d ON d.order_id=o.id WHERE o.status IN ('paid','delivered')), daily AS (SELECT strftime('%Y-%m-%d',paid_at/1000,'unixepoch','-5 hours') AS day,* FROM paid WHERE paid_at>=? AND paid_at<?) SELECT day,COUNT(CASE WHEN product_id>0 THEN 1 END) AS orders,COALESCE(SUM(CASE WHEN product_id>0 THEN cents ELSE 0 END),0) AS salesCent,COALESCE(SUM(CASE WHEN product_id=0 THEN cents ELSE 0 END),0) AS topupCent,COALESCE(SUM(CASE WHEN product_id>0 AND confirmed_cost IS NOT NULL THEN cents ELSE 0 END),0) AS verifiedSalesCent,COALESCE(SUM(CASE WHEN product_id>0 AND confirmed_cost IS NOT NULL THEN confirmed_cost ELSE 0 END),0) AS supplierCostCent,COALESCE(SUM(CASE WHEN product_id>0 AND confirmed_cost IS NOT NULL THEN cents-confirmed_cost-cashback ELSE 0 END),0) AS confirmedProfitCent,COALESCE(SUM(cashback),0) AS cashbackCent,COUNT(CASE WHEN product_id>0 AND confirmed_cost IS NULL THEN 1 END) AS unknownOrders,COUNT(CASE WHEN product_id>0 AND approximate_date=1 THEN 1 END) AS approximateDates FROM daily GROUP BY day ORDER BY day").bind(start,end).all();
        // Exact historical costs take priority. Current provider prices are estimates only,
        // calculated at read time and never persisted as actual charges.
        const days=rows.results.map(r=>({...r,estimatedOrders:0,estimatedCostCent:0,estimatedSalesCent:0}));
        let catalogAvailable=true;
        if(days.some(r=>r.unknownOrders>0)){
          try{
            const [prices,local]=await Promise.all([evoProviderLimits(env,true),catalog(env.DB)]);
            const products=new Map(local.map(p=>[p.id,p]));
            const missing=(await env.DB.prepare("SELECT o.product_id,o.product_name,o.cents,COALESCE(aa.approved_at,ma.approved_at,o.submitted,o.created) AS paid_at,d.provider_id,d.quantity AS dispatch_qty,d.state,dd.provider_id AS diamond_provider,oq.quantity AS order_qty FROM yape_orders o LEFT JOIN yape_auto_audit aa ON aa.order_id=o.id LEFT JOIN yape_approval_audit ma ON ma.order_id=o.id LEFT JOIN order_supplier_costs sc ON sc.order_id=o.id LEFT JOIN ciru_dispatch d ON d.order_id=o.id LEFT JOIN ciru_diamond_orders dd ON dd.order_id=o.id LEFT JOIN yape_order_quantities oq ON oq.order_id=o.id WHERE o.product_id>0 AND o.status IN ('paid','delivered') AND sc.order_id IS NULL AND (d.state IS NULL OR d.state IN ('submitted','delivered')) AND COALESCE(aa.approved_at,ma.approved_at,o.submitted,o.created)>=? AND COALESCE(aa.approved_at,ma.approved_at,o.submitted,o.created)<?").bind(start,end).all()).results;
            const byDay=new Map(days.map(r=>[r.day,r]));
            for(const o of missing){
              let p=null,qty=null,unit=null;
              const localProduct=products.get(o.product_id);
              if(o.provider_id){p=prices.get(o.provider_id);qty=o.dispatch_qty;unit=p?.porUnidad;}
              else if(o.diamond_provider){p=prices.get(o.diamond_provider);qty=1;unit=false;}
              else if(localProduct){
                const sel=evoSelection({...localProduct,name:localProduct.unit?localProduct.name:o.product_name},o.order_qty);
                if(sel){p=prices.get(sel.id);qty=sel.quantity;unit=sel.unit;}
                else if(localProduct.category==='diamonds'){p=diamondProduct({...localProduct,name:o.product_name},prices);qty=1;unit=false;}
              }
              if(!p||p.porUnidad!==unit||!Number.isSafeInteger(qty)||qty<1||(!unit&&qty!==1))continue;
              const cost=p.precioCent*(unit?qty:1);
              if(!Number.isSafeInteger(cost)||cost<=0)continue;
              const day=byDay.get(new Date(o.paid_at-18000000).toISOString().slice(0,10));
              if(!day)continue;
              day.estimatedOrders++;day.estimatedCostCent+=cost;day.estimatedSalesCent+=o.cents;
            }
          }catch{catalogAvailable=false;}
        }
        return json({month,days:mergeExternalDaily(days,await externalDaily(env.DB,start,end)),catalogAvailable});
      }
      if(query.get('view')==='royal_tests'){
        if(!owner)return json({error:'Acceso restringido'},403);
        const uid=(query.get('account')||'').trim();if(!uid||uid.length>200)return json({error:'Cuenta inválida'},400);
        await ensureProfiles(env.DB);
        const identity=await env.DB.prepare('SELECT email FROM customer_emails WHERE user_id=?').bind(uid).first();
        if(!await isQueenEmail(identity?.email))return json({error:'Solo disponible para la cuenta de Reina.'},403);
        const rows=await env.DB.prepare(royalTestCandidates).bind(uid,1796331487000).all();
        return json({orders:rows.results,count:rows.results.length});
      }
      if(query.get('view')==='admin_history'){
        if(!owner)return json({error:'Solo el propietario puede consultar el historial general.'},403);
        await ensureProfiles(env.DB);await walletCardSchema(env.DB);
        const type=query.get('type')||'all',state=query.get('state')||'all';
        if(!['all','orders','topups'].includes(type)||!['all','confirmed','awaiting','review','paid','delivered','expired','cancelled'].includes(state))return json({error:'Filtro inválido'},400);
        const q=(query.get('q')||'').trim().slice(0,100),offset=Number(query.get('offset')||0);
        if(!Number.isSafeInteger(offset)||offset<0)return json({error:'Paginación inválida'},400);
        function day(value){if(!value)return null;if(!/^\d{4}-\d{2}-\d{2}$/.test(value))throw Error('Fecha inválida');const t=Date.parse(value+'T00:00:00-05:00');if(!Number.isFinite(t)||new Date(t-18000000).toISOString().slice(0,10)!==value)throw Error('Fecha inválida');return t}
        let from,to;try{from=day(query.get('from'));to=day(query.get('to'));if(to!==null)to+=86400000;if(from!==null&&to!==null&&from>=to)throw Error()}catch{return json({error:'Rango de fechas inválido'},400)}
        const account=(query.get('account')||'').trim();if(account.length>200)return json({error:'Cuenta inválida'},400);
        const now=Date.now(),pattern='%'+q+'%';
        const cte="WITH history AS (SELECT o.id,o.user_id,a.alias,a.name,CASE WHEN o.product_id=0 OR o.payment_id LIKE 'wallet:%' THEN wc.number ELSE NULL END AS cardNumber,o.product_id,o.product_name,o.player_id,o.nickname,o.cents,o.created,CASE WHEN o.status='awaiting' AND o.expires<? THEN 'expired' ELSE o.status END AS status,CASE WHEN o.payment_id LIKE 'binance:%' THEN 'Binance Pay' WHEN o.payment_id LIKE 'wallet:%' THEN 'Billetera' WHEN b.method IN ('plin','bank') THEN 'Otros bancos a Yape' WHEN o.payment_id IS NOT NULL THEN 'Yape' ELSE 'Sin confirmar' END AS method,COALESCE(aa.approved_at,ma.approved_at) AS approved_at,EXISTS(SELECT 1 FROM royal_test_orders t WHERE t.order_id=o.id) AS is_test FROM yape_orders o LEFT JOIN customer_accounts a ON a.user_id=o.user_id LEFT JOIN wallet_cards wc ON wc.user_id=o.user_id LEFT JOIN bank_payment_claims b ON b.order_id=o.id LEFT JOIN yape_auto_audit aa ON aa.order_id=o.id LEFT JOIN yape_approval_audit ma ON ma.order_id=o.id WHERE (?='' OR o.user_id=?) AND (? IS NULL OR o.created>=?) AND (? IS NULL OR o.created<?) AND (?='' OR COALESCE(a.alias,'') LIKE ? OR COALESCE(a.name,'') LIKE ? OR o.user_id LIKE ? OR o.player_id LIKE ? OR o.id LIKE ? OR o.product_name LIKE ? OR o.nickname LIKE ? OR ((o.product_id=0 OR o.payment_id LIKE 'wallet:%') AND wc.number=?))), filtered AS (SELECT * FROM history WHERE (?='all' OR (?='orders' AND product_id>0) OR (?='topups' AND product_id=0)) AND (?='all' OR (?='confirmed' AND status IN ('paid','delivered')) OR status=?)) ";
        const cardQuery=q.replace(/[\s-]/g,'');
        const args=[now,account,account,from,from,to,to,q,pattern,pattern,pattern,pattern,pattern,pattern,pattern,/^\d{12}$/.test(cardQuery)?cardQuery:null,type,type,type,state,state,state];
        const [rows,summary]=await env.DB.batch([
          env.DB.prepare(cte+"SELECT * FROM filtered ORDER BY created DESC,id DESC LIMIT 41 OFFSET ?").bind(...args,offset),
          env.DB.prepare(cte+"SELECT COUNT(*) AS total,COALESCE(SUM(CASE WHEN product_id>0 AND status IN ('paid','delivered') THEN cents ELSE 0 END),0) AS purchaseCent,COALESCE(SUM(CASE WHEN product_id=0 AND status='paid' THEN cents ELSE 0 END),0) AS topupCent,COALESCE(SUM(CASE WHEN status IN ('awaiting','review') THEN 1 ELSE 0 END),0) AS pending FROM filtered").bind(...args)
        ]);
        return json({items:rows.results.slice(0,40),next:rows.results.length>40?offset+40:null,summary:summary.results[0]});
      }
      if(query.get('view')==='manual_yape_claims'){
        if(!owner)return json({error:'Acceso restringido'},403);
        const rows=await env.DB.prepare("SELECT c.bank_ref,c.created,c.note,p.cents,p.code,p.received FROM yape_manual_claims c JOIN yape_inbox p ON p.id=c.payment_id ORDER BY c.created DESC LIMIT 50").all();
        return json({ok:true,claims:rows.results});
      }
      if(query.get('view')==='admin_wallet_card'){
        if(!owner)return json({error:'Acceso restringido'},403);
        const first=query.get('cardFirst'),last=query.get('cardLast');
        if(!validWalletCardBlocks(first,last))return json({error:'Ingresa los primeros y últimos 4 dígitos.'},400);
        await ensureProfiles(env.DB);
        const account=await findWalletCardAccount(env.DB,first,last);
        return json({customers:account?[{...account,balanceCent:await balance(env.DB,account.user_id)}]:[],next:null});
      }
      if(query.get('view')==='admin_wallet'){
        if(!owner)return json({error:'Acceso restringido'},403);
        await ensureProfiles(env.DB);await walletCardSchema(env.DB);
        const q=(query.get('q')||'').trim().slice(0,100),offset=Number(query.get('offset')||0);
        if(!Number.isSafeInteger(offset)||offset<0)return json({error:'Paginación inválida'},400);
        const pattern='%'+q+'%';
        const rows=await env.DB.prepare("SELECT a.user_id,a.alias,a.name,c.number AS cardNumber, (SELECT "+balanceSQL+" FROM yape_orders WHERE user_id=a.user_id)+(SELECT COALESCE(SUM(delta_cent),0) FROM wallet_adjustments WHERE user_id=a.user_id) AS balanceCent FROM customer_accounts a LEFT JOIN wallet_cards c ON c.user_id=a.user_id WHERE COALESCE(a.alias,'') LIKE ? OR a.name LIKE ? OR a.user_id LIKE ? ORDER BY a.registered_at DESC,a.user_id LIMIT 51 OFFSET ?").bind(pattern,pattern,pattern,offset).all();
        const adjustments=await env.DB.prepare("SELECT w.id,w.user_id,a.alias,a.name,c.number AS cardNumber,w.delta_cent,w.reason,w.created,w.before_cent,w.admin_id FROM wallet_adjustments w LEFT JOIN customer_accounts a ON a.user_id=w.user_id LEFT JOIN wallet_cards c ON c.user_id=w.user_id ORDER BY w.created DESC,w.id DESC LIMIT 50").all();
        return json({customers:rows.results.slice(0,50),next:rows.results.length>50?offset+50:null,adjustments:adjustments.results});
      }
      if(query.get('view')==='track_player'){
        const player=(query.get('playerId')||'').trim(),cursor=query.get('before'),cursorId=query.get('beforeId');
        const game=query.get('game')||'free-fire';
        if(!['free-fire','roblox','super-sus','blood-strike','mobile-legends'].includes(game)||!(game==='roblox'?/^[A-Za-z0-9_]{3,20}$/.test(player):game==='super-sus'?/^\d{1,24}$/.test(player):(game==='blood-strike'||game==='mobile-legends')?/^\d{4,20}$/.test(player):/^\d{5,20}$/.test(player)))return json({error:'Usuario o ID de jugador inválido'},400);
        const gameFilter=game==='roblox'?'o.product_id BETWEEN 910001 AND 910006':game==='super-sus'?'o.product_id BETWEEN 900001 AND 900012':game==='blood-strike'?'o.product_id BETWEEN 930001 AND 930008':game==='mobile-legends'?'o.product_id BETWEEN 940001 AND 940002':'o.product_id NOT BETWEEN 900001 AND 900012 AND o.product_id NOT BETWEEN 910001 AND 910006 AND o.product_id NOT BETWEEN 930001 AND 930008 AND o.product_id NOT BETWEEN 940001 AND 940002';
        const playerFilter=game==='roblox'?'lower(o.player_id)=lower(?)':'o.player_id=?';
        const before=cursor===null?null:Number(cursor);
        if((cursor===null)!==(cursorId===null)||before!==null&&(!Number.isSafeInteger(before)||before<0||!(/^[a-f0-9-]{36}$/i.test(cursorId))))return json({error:'Paginación inválida'},400);
        const rows=await env.DB.prepare("SELECT o.id,o.product_id,o.product_name,o.player_id,o.nickname,o.cents,o.created,o.expires,CASE WHEN o.status='awaiting' AND o.expires<? THEN 'expired' ELSE o.status END AS status,"+orderPaymentFields('o')+" FROM yape_orders o WHERE o.user_id=? AND "+playerFilter+" AND ("+gameFilter+") AND o.product_id>0 AND NOT EXISTS(SELECT 1 FROM royal_test_orders t WHERE t.order_id=o.id AND t.user_id=o.user_id) AND (? IS NULL OR o.created<? OR (o.created=? AND o.id<?)) ORDER BY o.created DESC,o.id DESC LIMIT 31").bind(Date.now(),u.sub,player,before,before,before,cursorId).all();
        const orders=rows.results.slice(0,30),last=orders[orders.length-1];
        if(game==='mobile-legends'){await mobileSchema(env.DB);for(const order of orders){const snap=await env.DB.prepare('SELECT zone_id FROM mobile_legends_orders WHERE order_id=?').bind(order.id).first();order.zone_id=snap?.zone_id??null;}}
        await attachTrackingDelivery(env.DB,u.sub,orders);
        return json({orders,next:rows.results.length>30?{before:last.created,beforeId:last.id}:null});
      }
      if(query.get('view')==='track'){
        const id=(query.get('orderId')||'').trim().toLowerCase();
        if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(id))return json({error:'ID de pedido inválido'},400);
        const order=await env.DB.prepare("SELECT id,product_id,product_name,player_id,nickname,cents,created,expires,CASE WHEN status='awaiting' AND expires<? THEN 'expired' ELSE status END AS status,"+orderPaymentFields('yape_orders')+" FROM yape_orders WHERE id=? AND user_id=? AND product_id>0 AND NOT EXISTS(SELECT 1 FROM royal_test_orders t WHERE t.order_id=yape_orders.id AND t.user_id=yape_orders.user_id)").bind(Date.now(),id,u.sub).first();
        if(!order)return json({error:'Pedido no encontrado en tu cuenta'},404);
        if(isMobileId(order.product_id)){await mobileSchema(env.DB);const snap=await env.DB.prepare('SELECT zone_id FROM mobile_legends_orders WHERE order_id=?').bind(order.id).first();order.zone_id=snap?.zone_id??null;}
        await attachTrackingDelivery(env.DB,u.sub,[order]);
        return json({order});
      }
      if(query.get('view')==='wallet_movements'){
        const administrative=query.get('admin')==='1';
        if(administrative&&!owner)return json({error:'Acceso restringido'},403);
        await ensureProfiles(env.DB);await walletCardSchema(env.DB);
        const account=administrative?(query.get('account')||'').trim().slice(0,200):u.sub;
        const kind=query.get('kind')||'all',offset=Number(query.get('offset')||0);
        if(!['all','credit','debit','pending'].includes(kind)||!Number.isSafeInteger(offset)||offset<0)return json({error:'Filtros inválidos'},400);
        const scope=administrative&&!account?null:account;
        const cte="WITH movements AS (SELECT o.id,o.user_id,o.product_name,o.cents,o.created,o.expires,CASE WHEN o.status='awaiting' AND o.expires<? THEN 'expired' ELSE o.status END AS status,CASE WHEN o.product_id=0 THEN 'credit' ELSE 'debit' END AS kind,CASE WHEN o.product_id=0 AND o.status='paid' THEN o.cents WHEN o.product_id>0 AND o.status IN ('paid','delivered') AND o.payment_id LIKE 'wallet:%' THEN -o.cents ELSE 0 END AS deltaCent,NULL AS reason,NULL AS beforeCent FROM yape_orders o WHERE (? IS NULL OR o.user_id=?) AND (o.product_id=0 OR o.payment_id LIKE 'wallet:%') UNION ALL SELECT id,user_id,CASE WHEN admin_id='system:vip' THEN 'Cashback VIP' ELSE 'Ajuste administrativo' END,ABS(delta_cent),created,NULL,'paid',CASE WHEN admin_id='system:vip' THEN 'cashback' WHEN delta_cent>0 THEN 'adjust_credit' ELSE 'adjust_debit' END,delta_cent,reason,before_cent FROM wallet_adjustments WHERE (? IS NULL OR user_id=?)) ";
        const filter=" WHERE (?='all' OR (?='credit' AND deltaCent>0) OR (?='debit' AND deltaCent<0) OR (?='pending' AND deltaCent=0))";
        const args=[Date.now(),scope,scope,scope,scope,kind,kind,kind,kind];
        const select=administrative?"SELECT m.*,a.alias,a.name,c.number AS cardNumber FROM movements m LEFT JOIN customer_accounts a ON a.user_id=m.user_id LEFT JOIN wallet_cards c ON c.user_id=m.user_id":"SELECT m.id,m.product_name,m.cents,m.created,m.expires,m.status,m.kind,m.deltaCent,m.reason,m.beforeCent,c.number AS cardNumber FROM movements m LEFT JOIN wallet_cards c ON c.user_id=m.user_id";
        const rows=await env.DB.prepare(cte+select+filter+(administrative?" ORDER BY m.created DESC,m.id DESC LIMIT 51 OFFSET ?":" ORDER BY created DESC,id DESC LIMIT 51 OFFSET ?")).bind(...args,offset).all();
        const totals=await env.DB.prepare(cte+"SELECT COALESCE(SUM(CASE WHEN deltaCent>0 THEN deltaCent ELSE 0 END),0) AS credits,COALESCE(SUM(CASE WHEN deltaCent<0 THEN -deltaCent ELSE 0 END),0) AS debits FROM movements").bind(...args.slice(0,5)).first();
        return json({movements:rows.results.slice(0,50),next:rows.results.length>50?offset+50:null,totals});
      }
      if(query.get('view')==='wallet_balance')return json({balanceCent:await balance(env.DB,u.sub)});
      if(query.get('view')==='wallet'){
        const rows=await env.DB.prepare("SELECT id,product_name,cents,created,expires,(SELECT reason FROM yape_cancel_audit WHERE order_id=yape_orders.id) AS cancel_reason,CASE WHEN status='awaiting' AND expires<? THEN 'expired' ELSE status END AS status,CASE WHEN product_id=0 THEN 'credit' ELSE 'debit' END AS kind FROM yape_orders WHERE user_id=? AND (product_id=0 OR payment_id LIKE 'wallet:%') ORDER BY created DESC LIMIT 100").bind(Date.now(),u.sub).all();
        const adjustments=await env.DB.prepare("SELECT id,ABS(delta_cent) AS cents,created,'paid' AS status,CASE WHEN admin_id='system:vip' THEN 'cashback' WHEN delta_cent>0 THEN 'adjust_credit' ELSE 'adjust_debit' END AS kind,reason FROM wallet_adjustments WHERE user_id=? ORDER BY created DESC LIMIT 100").bind(u.sub).all();
        let walletCard=null;
        // Card allocation is independent of the balance/ledger; never block them if allocation fails.
        try{await ensureProfiles(env.DB);walletCard=await getOrCreateWalletCard(env.DB,u.sub)}catch(e){console.error('Wallet card unavailable',e?.name)}
        return json({balanceCent:await balance(env.DB,u.sub),walletCard,movements:[...rows.results,...adjustments.results].sort((a,b)=>b.created-a.created).slice(0,100).map(m=>({...m,cardNumber:walletCard?.number??null}))});
      }
      if(query.get('view')==='delivery_status'){
        const id=query.get('orderId')||'';if(!/^[a-f0-9-]{36}$/i.test(id))return json({error:'Pedido inválido'},400);
        const order=await env.DB.prepare("SELECT id,status,product_id FROM yape_orders WHERE id=? AND user_id=? AND product_id>0").bind(id,u.sub).first();
        if(!order)return json({error:'Pedido no disponible'},404);
        if(isRdId(order.product_id))return json({status:order.status,providerState:order.status==='paid'?'manual_pending':null,remoteState:null});
        if(order.status==='paid'){try{await recoverPaidOrder(env,id)}catch(e){console.error('Ciru safe recovery failed',e?.name)}}
        const table=await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='ciru_dispatch'").first();
        if(!table||order.status!=='paid')return json({status:order.status,providerState:null});
        const state=await syncDelivery(env,id);
        const current=await env.DB.prepare("SELECT status FROM yape_orders WHERE id=? AND user_id=?").bind(id,u.sub).first();
        return json({status:current.status,providerState:state.state,remoteState:state.remoteState});
      }
      if(query.get('view')==='mine'){
        await sweepUnmatchedReviews(env);
        // Never accept a user ID from the browser. Scope all rows to the verified session.
        const cursor=query.get('before'),cursorId=query.get('beforeId');
        if((cursor===null)!==(cursorId===null))return json({error:'Paginación inválida'},400);
        const before=cursor===null?null:Number(cursor);
        if(before!==null&&(!Number.isSafeInteger(before)||before<0||!(/^[a-f0-9-]{36}$/i.test(cursorId))))return json({error:'Paginación inválida'},400);
        const now=Date.now();
        const rows=await env.DB.prepare("SELECT id,product_id,product_name,player_id,nickname,cents,created,expires,submitted,(SELECT reason FROM yape_cancel_audit WHERE order_id=yape_orders.id) AS cancel_reason,CASE WHEN status='awaiting' AND expires<? THEN 'expired' ELSE status END AS status,(SELECT stars FROM order_ratings WHERE order_id=yape_orders.id) AS rating,(SELECT comment FROM order_ratings WHERE order_id=yape_orders.id) AS rating_comment,"+orderPaymentFields('yape_orders')+" FROM yape_orders WHERE user_id=? AND product_id>0 AND NOT EXISTS(SELECT 1 FROM royal_test_orders t WHERE t.order_id=yape_orders.id AND t.user_id=yape_orders.user_id) AND (?=0 OR NOT EXISTS(SELECT 1 FROM admin_hidden_orders h WHERE h.order_id=yape_orders.id AND h.user_id=yape_orders.user_id)) AND (? IS NULL OR created<? OR (created=? AND id<?)) ORDER BY created DESC,id DESC LIMIT 31").bind(now,u.sub,owner?1:0,before,before,before,cursorId).all();
        const items=rows.results.slice(0,30),last=items[items.length-1];
        await attachTrackingDelivery(env.DB,u.sub,items);
        return json({orders:items,canHideOwnOrders:owner,next:rows.results.length>30?{before:last.created,beforeId:last.id}:null});
      }
      if(!admin)return json({error:'Acceso restringido'},403);
      await sweepUnmatchedReviews(env);
      const rows=await env.DB.prepare("SELECT o.id,o.product_id,o.product_name,o.player_id,o.nickname,o.cents,o.created,o.expires,o.submitted,o.status,o.code,"+orderPaymentFields('o')+",(SELECT reason FROM yape_cancel_audit WHERE order_id=o.id) AS cancel_reason,EXISTS(SELECT 1 FROM payment_receipts WHERE order_id=o.id) AS has_receipt,(SELECT method FROM bank_payment_claims WHERE order_id=o.id) AS bank_method,(SELECT sender FROM bank_payment_claims WHERE order_id=o.id) AS bank_sender,(SELECT reference FROM bank_payment_claims WHERE order_id=o.id) AS bank_reference,(SELECT bank_name FROM bank_payment_claims WHERE order_id=o.id) AS bank_name,(SELECT stars FROM order_ratings WHERE order_id=o.id) AS rating,(SELECT comment FROM order_ratings WHERE order_id=o.id) AS rating_comment,(SELECT visible FROM review_publication WHERE order_id=o.id) AS review_visible,COALESCE((SELECT a.approved_at FROM yape_approval_audit a WHERE a.order_id=o.id),(SELECT a.approved_at FROM yape_auto_audit a WHERE a.order_id=o.id)) AS approved_at,EXISTS(SELECT 1 FROM yape_auto_audit a WHERE a.order_id=o.id) AS auto_approved,(SELECT COUNT(*) FROM yape_inbox p WHERE p.cents=o.cents AND p.code=o.code AND p.received BETWEEN o.created AND o.expires AND p.status='review' AND NOT EXISTS(SELECT 1 FROM yape_orders used WHERE used.payment_id=p.id)) AS candidates,(SELECT COUNT(*) FROM yape_orders other WHERE other.id<>o.id AND other.status='review' AND other.cents=o.cents AND other.code=o.code AND other.created<=o.expires AND other.expires>=o.created) AS competing_claims FROM yape_orders o WHERE (?=0 OR o.status='review') AND (?=0 OR (o.status='paid' AND o.product_id>0 AND o.payment_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM royal_test_orders t WHERE t.order_id=o.id))) ORDER BY o.created DESC LIMIT 100").bind(query.get('view')==='pending'?1:0,query.get('view')==='delivery_pending'?1:0).all();
      const ratings=await env.DB.prepare('SELECT COUNT(*) AS total, AVG(stars) AS average FROM order_ratings').first();
      const orders=rows.results;try{const evidence=await env.DB.prepare("SELECT e.order_id,e.amount_minor FROM binance_payment_evidence e JOIN yape_orders o ON o.id=e.order_id WHERE o.payment_id LIKE 'binance:%' AND o.bank_ref='binance:'||e.provider_order_id ORDER BY o.created DESC LIMIT 100").all();const amounts=new Map(evidence.results.map(e=>[e.order_id,e.amount_minor]));for(const o of orders)if(o.payment_method==='Binance Pay')o.binance_amount_minor=amounts.get(o.id)??o.binance_amount_minor??null;}catch{}return json({orders,ratings});
    }
    if(request.method!=='POST'||request.headers.get('Origin')!==new URL(request.url).origin)return json({error:'Solicitud no autorizada'},403);
    const raw=await request.text();
    if(raw.length>720000)return json({error:'Solicitud demasiado larga'},400);
    let body;try{body=JSON.parse(raw)}catch{return json({error:'Solicitud inválida'},400)}
    if(!body||typeof body!=='object')return json({error:'Solicitud inválida'},400);
    if(raw.length>8000)return json({error:'Solicitud demasiado larga'},400);
    const now=Date.now();
    if(['campaign_create','campaign_toggle','campaign_prizes','campaign_award'].includes(body.action)){
 if(!owner)return json({error:'Solo el propietario puede gestionar campañas.'},403);
 await campaignSchema(env.DB);
 if(body.action==='campaign_award'){
  if(body.confirmed!==true||!Number.isInteger(body.position)||body.position<1||body.position>3)return json({error:'Confirma el premio.'},400);
  await ensureProfiles(env.DB);
  let ranking;try{ranking=await monthlyWinners(env.DB,body.month,u.sub)}catch{return json({error:'Mes inválido o no disponible.'},400)}
  const settings=(await campaignAdmin(env.DB)).prizes,winner=ranking.winners[body.position-1],field=['first_cent','second_cent','third_cent'][body.position-1],amount=settings[field];
  if(!settings.enabled||!ranking.closed||!winner||winner.user_id!==body.userId||!amount||amount!==body.expectedCents||winner.award)return json({error:'Premio desactivado, mes abierto, premio ya otorgado o clasificación modificada. Actualiza.'},409);
  const prefix='monthly-prize:'+body.month+':',awardId=prefix+body.position;
  const result=await env.DB.prepare("INSERT OR IGNORE INTO wallet_adjustments(id,user_id,admin_id,delta_cent,reason,created,before_cent) SELECT ?,?,?,?,?,?,("+accountBalanceSQL+") WHERE EXISTS(SELECT 1 FROM monthly_prize_settings WHERE id=1 AND enabled=1 AND "+field+"=?) AND NOT EXISTS(SELECT 1 FROM wallet_adjustments WHERE user_id=? AND id LIKE ?)").bind(awardId,winner.user_id,u.sub,amount,'Premio ranking mensual '+body.month+' · Puesto '+body.position,now,winner.user_id,winner.user_id,amount,winner.user_id,prefix+'%').run();
  if(result.meta.changes!==1)return json({error:'El premio ya fue otorgado o la configuración cambió.'},409);
  return json({ok:true,message:'Premio acreditado en la billetera del ganador.'});
 }
 let ok=false;
 if(body.action==='campaign_create')ok=await createCampaign(env.DB,body,(await catalog(env.DB)).filter(p=>p.category==='diamonds'||evoSelection(p,1)));
 if(body.action==='campaign_toggle')ok=await setCampaign(env.DB,body);
 if(body.action==='campaign_prizes')ok=await setPrizes(env.DB,body);
 return ok?json({ok:true}):json({error:'Configuración inválida, vencida o código ya existente.'},400);
 }
 if(body.action==='vip_settings'){
      if(!owner)return json({error:'Solo el propietario puede administrar VIP.'},403);
      if(!await saveVip(env.DB,body))return json({error:'Montos o porcentajes inválidos. Máximo 1% y rangos ascendentes.'},400);
      return json(await vipProfile(env.DB,u.sub,true));
    }
    if(body.action==='reconcile_profit_costs'){
      if(!owner)return json({error:'Acceso restringido'},403);
      const month=body.month,cursor=body.cursor||'';
      if(typeof month!=='string'||!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)||Number(month.slice(0,4))<2000||Number(month.slice(0,4))>2099||typeof cursor!=='string'||(cursor&&!/^[a-f0-9-]{36}$/i.test(cursor)))return json({error:'Filtros inválidos'},400);
      const start=Date.parse(month+'-01T00:00:00-05:00'),d=new Date(start-18000000);d.setUTCMonth(d.getUTCMonth()+1);
      return json(await reconcileSupplierCosts(env,start,d.getTime()+18000000,cursor));
    }
    const blockedReply=until=>json({error:'Cuenta temporalmente bloqueada por seguridad. Podrás comprar o verificar nuevamente en '+Math.max(1,Math.ceil((until-Date.now())/60000))+' min. Comunícate con el administrador si necesitas ayuda. No realices nuevos pagos.',code:'SECURITY_LOCK',blockedUntil:until},429);
    if(['start','wallet_topup','wallet_buy','submit','submit_bank','coupon_preview'].includes(body.action)){const until=await securityLock(env.DB,u.sub);if(until)return blockedReply(until);}
    // Network-wide limits complement, but never reset, the per-account antifraud counter.
    // Existing paid orders and read-only tracking remain accessible.
    if(['start','wallet_topup','submit','submit_bank','coupon_preview'].includes(body.action)){
      const limit=await networkLimit(request,env,body.action==='coupon_preview'?'coupon':['submit','submit_bank'].includes(body.action)?'verify':'checkout',now);
      if(limit.limited)return new Response(JSON.stringify({error:'Demasiadas solicitudes desde esta conexión. Espera unos minutos. Si ya pagaste, no vuelvas a pagar y contacta a soporte.',code:'NETWORK_RATE_LIMIT',retryAfter:limit.retryAfter}),{status:429,headers:{'Content-Type':'application/json','Cache-Control':'no-store','Retry-After':String(limit.retryAfter),'X-Content-Type-Options':'nosniff'}});
    }
    if(['start','wallet_topup','wallet_buy','coupon_preview'].includes(body.action)&&!await getProfile(env.DB,u.sub))return json({error:'Crea tu alias en Perfil antes de comprar o recargar.',code:'ALIAS_REQUIRED'},403);
    if(body.action==='coupon_preview'){
      if(!Number.isSafeInteger(body.productId)||!Number.isSafeInteger(body.quantity)||body.quantity<1||typeof body.coupon!=='string'||!body.coupon.trim()||body.coupon.length>24)return json({error:'Producto o cupón inválido.'},400);
      const p=(await saleCatalog(env.DB)).find(x=>x.id===body.productId&&x.active===1&&isPublicFreeFireProduct(x));
      if(p?.promoNoCashback)return json({error:'Esta oferta ya incluye descuento y no admite cupones adicionales.'},409);
      if(!p||!(p.category==='diamonds'||evoSelection(p,body.quantity))||(!p.unit&&body.quantity!==1))return json({error:'Cupón no disponible para este producto.'},409);
      if((await stockState(env.DB)).has(productGroup(p)))return json({error:'Producto temporalmente sin stock.'},409);
      const base=p.cents*body.quantity;
      if(!Number.isSafeInteger(base)||base<=0||body.expectedBaseCents!==base)return json({error:'El precio cambió. Actualiza la tienda antes de verificar.',code:'PRICE_CHANGED'},409);
      const exists=await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='sale_campaigns'").first();
      if(!exists)return json({error:'No hay cupones disponibles.'},409);
      const quote=await previewCoupon(env.DB,p,base,body.coupon,u.sub,Date.now());
      return quote.error?json(quote,409):json(quote);
    }
    if(body.action==='archive_royal_tests'){
      if(!owner)return json({error:'Acceso restringido'},403);
      const uid=body.userId,ids=body.orderIds;
      if(typeof uid!=='string'||!uid||uid.length>200||!Array.isArray(ids)||ids.length<1||ids.length>50||new Set(ids).size!==ids.length||ids.some(x=>typeof x!=='string'||!/^[a-f0-9-]{36}$/i.test(x))||body.confirmed!==true)return json({error:'Confirma las órdenes de prueba.'},400);
      await ensureProfiles(env.DB);
      const identity=await env.DB.prepare('SELECT email FROM customer_emails WHERE user_id=?').bind(uid).first();
      if(!await isQueenEmail(identity?.email))return json({error:'Solo disponible para la cuenta de Reina.'},403);
      const writes=ids.map(id=>env.DB.prepare("INSERT OR IGNORE INTO royal_test_orders(order_id,user_id,archived_by,archived_at,reason) SELECT candidate.id,?,?,?,? FROM ("+royalTestCandidates+") candidate WHERE candidate.id=?").bind(uid,u.sub,now,'Prueba histórica de la tienda confirmada por el propietario',uid,1796331487000,id));
      const saved=await env.DB.batch(writes);
      return json({ok:true,archived:saved.reduce((n,x)=>n+Number(x.meta.changes||0),0)});
    }
    if(body.action==='hide_own_order'){
      if(!owner)return json({error:'Acceso restringido'},403);
      if(typeof body.orderId!=='string'||!/^[a-f0-9-]{36}$/i.test(body.orderId)||body.confirmed!==true)return json({error:'Confirma el pedido que deseas quitar de tu historial.'},400);
      const own=await env.DB.prepare("SELECT id FROM yape_orders WHERE id=? AND user_id=? AND product_id>0").bind(body.orderId,u.sub).first();
      if(!own)return json({error:'Pedido propio no encontrado'},404);
      await env.DB.prepare("INSERT OR IGNORE INTO admin_hidden_orders(order_id,user_id,hidden_at) SELECT id,user_id,? FROM yape_orders WHERE id=? AND user_id=? AND product_id>0").bind(now,body.orderId,u.sub).run();
      return json({ok:true,hidden:true});
    }
    if(body.action==='security_unlock'){
      if(!owner)return json({error:'Acceso restringido'},403);
      const {userId,expectedUntil}=body,reason=typeof body.reason==='string'?body.reason.trim():'';
      if(typeof userId!=='string'||!userId||userId.length>200||!Number.isSafeInteger(expectedUntil)||reason.length<5||reason.length>300||body.confirmed!==true)return json({error:'Confirma el desbloqueo e indica un motivo (5 a 300 caracteres).'},400);
      const result=await env.DB.batch([
        env.DB.prepare("INSERT INTO yape_security_unlock_audit(id,user_id,admin_id,reason,previous_until,failures,created) SELECT ?,user_id,?,?,blocked_until,failures,? FROM yape_security_lock WHERE user_id=? AND blocked_until=? AND blocked_until>?").bind(crypto.randomUUID(),u.sub,reason,now,userId,expectedUntil,now),
        env.DB.prepare("UPDATE yape_security_lock SET failures=0,window_start=?,blocked_until=0 WHERE user_id=? AND blocked_until=? AND changes()=1").bind(now,userId,expectedUntil)
      ]);
      if(result[0].meta.changes!==1||result[1].meta.changes!==1)return json({error:'El bloqueo venció o cambió. Actualiza la lista.'},409);
      return json({ok:true,message:'Cuenta desbloqueada. El contador de intentos se reinició.'});
    }
    if(body.action==='manual_yape_lookup'){
      if(!owner)return json({error:'Acceso restringido'},403);
      const {code,cents}=body;
      if(typeof code!=='string'||!/^\d{3}$/.test(code)||!Number.isSafeInteger(cents)||cents<=0||cents>999999999)return json({error:'Ingresa el código de tres cifras y el importe exacto.'},400);
      const rows=await env.DB.prepare("SELECT p.id,p.cents,p.code,p.received,CASE WHEN EXISTS(SELECT 1 FROM yape_manual_claims c WHERE c.payment_id=p.id) OR EXISTS(SELECT 1 FROM yape_orders o WHERE o.payment_id=p.id) OR p.status<>'review' THEN 'used' ELSE 'review' END AS status FROM yape_inbox p WHERE p.code=? AND p.cents=? ORDER BY p.received DESC LIMIT 30").bind(code,cents).all();
      return json({ok:true,payments:rows.results});
    }
    if(body.action==='manual_yape_consume'){
      if(!owner)return json({error:'Acceso restringido'},403);
      const {paymentId,code,cents}=body,ref=typeof body.bankRef==='string'?body.bankRef.trim().toUpperCase().replace(/[\s-]/g,''):'',note=typeof body.note==='string'?body.note.trim():'';
      if(body.confirmed!==true||typeof paymentId!=='string'||!/^[a-f0-9]{64}$/.test(paymentId)||typeof code!=='string'||!/^\d{3}$/.test(code)||!Number.isSafeInteger(cents)||cents<=0||cents>999999999||! /^[A-Z0-9]{6,64}$/.test(ref)||note.length>300)return json({error:'Confirma el movimiento real e ingresa su número de operación completo.'},400);
      // D1 batch is transactional: a payment may be consumed either here or by checkout, never both.
      const out=await env.DB.batch([
        env.DB.prepare("INSERT OR IGNORE INTO yape_manual_claims(payment_id,bank_ref,admin_id,created,note) SELECT p.id,?,?,?,? FROM yape_inbox p WHERE p.id=? AND p.code=? AND p.cents=? AND p.status='review' AND NOT EXISTS(SELECT 1 FROM yape_orders o WHERE o.payment_id=p.id OR o.bank_ref=?) AND NOT EXISTS(SELECT 1 FROM yape_approval_audit a WHERE a.payment_id=p.id OR a.bank_ref=?)").bind(ref,u.sub,now,note,paymentId,code,cents,ref,ref),
        env.DB.prepare("UPDATE yape_inbox SET status='used' WHERE id=? AND status='review' AND EXISTS(SELECT 1 FROM yape_manual_claims c WHERE c.payment_id=yape_inbox.id AND c.bank_ref=?)").bind(paymentId,ref)
      ]);
      if(out[0].meta.changes!==1||out[1].meta.changes!==1)return json({error:'El pago ya fue utilizado, el número de operación está registrado o la notificación cambió. No vuelvas a acreditar saldo.'},409);
      return json({ok:true,message:'Pago marcado como utilizado. No se modificó ningún saldo.'});
    }
    if(body.action==='wallet_adjust'){
      if(!owner)return json({error:'Acceso restringido'},403);
      await ensureProfiles(env.DB);
      const {userId,requestId,expectedCents,deltaCents}=body,reason=typeof body.reason==='string'?body.reason.trim():'';
      if(typeof userId!=='string'||!userId||userId.length>200||typeof requestId!=='string'||!/^[a-f0-9-]{36}$/i.test(requestId)||!Number.isSafeInteger(expectedCents)||expectedCents<0||!Number.isSafeInteger(deltaCents)||!deltaCents||Math.abs(deltaCents)>1000000||reason.length<5||reason.length>300||body.confirmed!==true)return json({error:'Confirma un ajuste válido e indica el motivo (5 a 300 caracteres).'},400);
      const cardLookup=body.cardFirst!==undefined||body.cardLast!==undefined;
      if(cardLookup&&!validWalletCardBlocks(body.cardFirst,body.cardLast))return json({error:'Verifica ambos bloques de la tarjeta.'},400);
      if(cardLookup)await walletCardSchema(env.DB);
      const cardGuard=cardLookup?walletCardGuard(userId,body.cardFirst,body.cardLast):{sql:'',args:[]};
      const saved=await env.DB.prepare("INSERT OR IGNORE INTO wallet_adjustments(id,user_id,admin_id,delta_cent,reason,created,before_cent) SELECT ?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM customer_accounts WHERE user_id=?) AND ("+accountBalanceSQL+")=? AND ?+?>=0"+cardGuard.sql).bind(requestId,userId,u.sub,deltaCents,reason,now,expectedCents,userId,userId,userId,expectedCents,expectedCents,deltaCents,...cardGuard.args).run();
      if(saved.meta.changes!==1){const old=await env.DB.prepare("SELECT user_id,admin_id,delta_cent,reason,before_cent FROM wallet_adjustments WHERE id=?").bind(requestId).first();if(!old||old.user_id!==userId||old.admin_id!==u.sub||old.delta_cent!==deltaCents||old.reason!==reason||old.before_cent!==expectedCents)return json({error:'El saldo cambió, la tarjeta no coincide, el ajuste dejaría saldo negativo o el cliente no existe. Actualiza y revisa.'},409);}
      return json({ok:true,balanceCent:await balance(env.DB,userId)});
    }
    if(body.action==='rate'){
      if(typeof body.orderId!=='string'||!/^[a-f0-9-]{36}$/i.test(body.orderId)||!Number.isInteger(body.stars)||body.stars<1||body.stars>5)return json({error:'Selecciona entre 1 y 5 estrellas'},400);
      if(body.comment!==undefined&&typeof body.comment!=='string')return json({error:'Comentario inválido'},400);
      const comment=(body.comment||'').trim();
      if(comment.length>500)return json({error:'El comentario admite hasta 500 caracteres'},400);
      // Ownership, completed delivery and a single review per order are enforced in one SQL statement.
      const publish=body.publishProfile===true;
      if(comment&&!publish)return json({error:'Acepta publicar tu alias, foto y comentario, o envía solo las estrellas.'},400);
      const profile=publish?await getProfile(env.DB,u.sub):null;
      if(publish&&!profile)return json({error:'Crea tu alias en Perfil antes de publicar una opinión.'},403);
      // Only new reviews with explicit consent may expose an identity. Existing anonymous reviews remain anonymous.
      const saved=await env.DB.batch([
        env.DB.prepare("INSERT INTO order_ratings(order_id,stars,comment,rated_at) SELECT id,?,?,? FROM yape_orders WHERE id=? AND user_id=? AND status='delivered' AND product_id>0 ON CONFLICT(order_id) DO NOTHING").bind(body.stars,comment,now,body.orderId,u.sub),
        env.DB.prepare("INSERT INTO review_publication(order_id,visible) SELECT ?,1 WHERE changes()=1 AND ?=1 ON CONFLICT(order_id) DO NOTHING").bind(body.orderId,publish?1:0),
        env.DB.prepare("INSERT INTO review_identity(order_id,public_id,alias) SELECT ?,?,? WHERE changes()=1 AND ?=1 ON CONFLICT(order_id) DO NOTHING").bind(body.orderId,crypto.randomUUID(),profile?.alias||'',publish?1:0)
      ]);
      if(saved[0].meta.changes!==1)return json({error:'Solo puedes calificar una vez tus propios pedidos entregados.'},409);
      return json({ok:true,rating:body.stars,comment,message:'¡Gracias por compartir tu experiencia!'});
    }
    if(body.action==='hide_review'){
      if(!admin)return json({error:'Acceso restringido'},403);
      if(typeof body.orderId!=='string'||!/^[a-f0-9-]{36}$/i.test(body.orderId))return json({error:'Pedido inválido'},400);
      // Hide public text for privacy/abuse; never remove its stars from the score.
      const saved=await env.DB.prepare("UPDATE review_publication SET visible=0 WHERE order_id=? AND visible=1").bind(body.orderId).run();
      if(saved.meta.changes!==1)return json({error:'Comentario no publicado o ya oculto'},409);
      return json({ok:true,message:'Comentario ocultado. Las estrellas siguen contando.'});
    }
    if(body.action==='deliver'){
      if(!admin)return json({error:'Acceso restringido'},403);
      if(body.confirmed!==true||typeof body.orderId!=='string'||!/^[a-f0-9-]{36}$/i.test(body.orderId))return json({error:'Confirma que ya entregaste el producto'},400);
      const saved=await env.DB.batch([
        env.DB.prepare("UPDATE yape_orders SET status='delivered' WHERE id=? AND product_id>0 AND status='paid' AND payment_id IS NOT NULL").bind(body.orderId),
        env.DB.prepare("INSERT OR IGNORE INTO yape_delivery_audit(order_id,admin_id,delivered_at) SELECT ?,?,? WHERE changes()=1").bind(body.orderId,u.sub,now),
        env.DB.prepare("DELETE FROM ff_rd_offer_cache WHERE id=(SELECT player_id FROM yape_orders WHERE id=? AND product_id BETWEEN 950001 AND 950006 AND status='delivered')").bind(body.orderId)
      ]);
      if(saved[0].meta.changes!==1)return json({error:'Solo se pueden marcar como entregados los pedidos pagados pendientes de entrega'},409);
      await settleReferralRewards(env.DB,body.orderId);
      return json({ok:true,status:'delivered',message:'Entrega registrada. El cliente ya puede calificar la atención.'});
    }
    if(body.action==='cancel_own'){
      if(body.confirmed!==true||typeof body.orderId!=='string'||!/^[a-f0-9-]{36}$/i.test(body.orderId))return json({error:'Confirma la cancelación del pedido.'},400);
      const reason='Cancelado por el cliente antes de pagar.';
      // Do not release the payment window if a possible deposit already exists.
      const saved=await env.DB.batch([
        env.DB.prepare("UPDATE yape_orders AS o SET status='cancelled' WHERE o.id=? AND o.user_id=? AND o.status='awaiting' AND o.payment_id IS NULL AND o.bank_ref IS NULL AND o.submitted IS NULL AND o.code IS NULL AND NOT EXISTS(SELECT 1 FROM bank_payment_claims b WHERE b.order_id=o.id) AND NOT EXISTS(SELECT 1 FROM payment_receipts r WHERE r.order_id=o.id) AND NOT EXISTS(SELECT 1 FROM ciru_dispatch d WHERE d.order_id=o.id) AND NOT EXISTS(SELECT 1 FROM binance_declared_orders bd WHERE bd.order_id=o.id) AND NOT EXISTS(SELECT 1 FROM binance_payment_observations ob WHERE ob.order_id=o.id) AND NOT EXISTS(SELECT 1 FROM binance_payment_evidence ev WHERE ev.order_id=o.id) AND (NOT "+binanceSelected('o')+" OR (EXISTS(SELECT 1 FROM binance_bridge_state bs WHERE bs.id=1 AND bs.reported_at>=?) AND EXISTS(SELECT 1 FROM binance_short_note_bridge sb WHERE sb.id=1 AND sb.reported_at>=?))) AND (EXISTS(SELECT 1 FROM yape_closed_windows cw WHERE cw.order_id=o.id AND cw.closed_at<o.created) OR NOT EXISTS(SELECT 1 FROM yape_inbox p WHERE p.cents=o.cents AND p.received BETWEEN o.created AND o.expires AND p.status='review' AND NOT EXISTS(SELECT 1 FROM yape_orders used WHERE used.payment_id=p.id)))").bind(body.orderId,u.sub,now-90000,now-90000),
        env.DB.prepare("INSERT INTO yape_cancel_audit(order_id,admin_id,reason,cancelled_at) SELECT id,?,?,? FROM yape_orders WHERE id=? AND user_id=? AND status='cancelled' AND changes()=1").bind(u.sub,reason,now,body.orderId,u.sub)
      ]);
      if(saved[0].meta.changes!==1){
        const existing=await env.DB.prepare("SELECT status FROM yape_orders WHERE id=? AND user_id=?").bind(body.orderId,u.sub).first();
        if(existing?.status==='cancelled')return json({ok:true,status:'cancelled',message:'El pedido ya está cancelado.'});
        return json({error:'No se puede cancelar: el pedido no está disponible o podría existir un pago. Si ya pagaste, contacta a soporte y no vuelvas a pagar.'},409);
      }
      return json({ok:true,status:'cancelled',message:'Pedido cancelado. Puedes iniciar una nueva compra.'});
    }
    if(body.action==='cancel'){
      if(!admin)return json({error:'Acceso restringido'},403);
      const reason=typeof body.reason==='string'?body.reason.trim():'';
      if(body.confirmed!==true||typeof body.orderId!=='string'||!/^[a-f0-9-]{36}$/i.test(body.orderId)||reason.length<5||reason.length>300)return json({error:'Confirma la cancelación e indica un motivo de 5 a 300 caracteres.'},400);
      // Cancel only orders not credited or sent. No refund or balance modification is implied.
      await env.DB.prepare("CREATE TABLE IF NOT EXISTS yape_fraud_cancel_audit (order_id TEXT PRIMARY KEY, admin_id TEXT NOT NULL, marked_at INTEGER NOT NULL)").run();
      const saved=await env.DB.batch([
        env.DB.prepare("UPDATE yape_orders SET status='cancelled' WHERE id=? AND status IN ('awaiting','review','expired') AND payment_id IS NULL AND bank_ref IS NULL").bind(body.orderId),
        env.DB.prepare("INSERT INTO yape_cancel_audit(order_id,admin_id,reason,cancelled_at) SELECT id,?,?,? FROM yape_orders WHERE id=? AND status='cancelled' AND changes()=1").bind(u.sub,reason,now,body.orderId),
        env.DB.prepare("INSERT OR IGNORE INTO yape_fraud_cancel_audit(order_id,admin_id,marked_at) SELECT order_id,admin_id,cancelled_at FROM yape_cancel_audit WHERE order_id=? AND changes()=1 AND ?=1").bind(body.orderId,body.fraud===true?1:0)
      ]);
      if(saved[0].meta.changes!==1)return json({error:'El pedido ya fue procesado, cancelado o no existe. Actualiza el panel. Los pagos aprobados requieren un procedimiento separado.'},409);
      return json({ok:true,status:'cancelled',message:'Pedido cancelado. No se ha realizado ningún reembolso ni envío.'});
    }
    if(body.action==='check_auto'){
      if(typeof body.orderId!=='string'||!/^[a-f0-9-]{36}$/i.test(body.orderId))return json({error:'Pedido inválido'},400);
      const own=await env.DB.prepare("SELECT status,product_id,submitted FROM yape_orders WHERE id=? AND user_id=?").bind(body.orderId,u.sub).first();
      if(!own)return json({error:'Pedido no encontrado'},404);
      const bank=await env.DB.prepare('SELECT 1 AS found FROM bank_payment_claims WHERE order_id=?').bind(body.orderId).first();
      if(bank)return json({ok:true,status:own.status,message:own.status==='review'?'Transferencia pendiente de revisión por el administrador. No vuelvas a pagar.':own.status==='cancelled'?'Pedido cancelado. Contacta a soporte si pagaste.':'Consulta el estado de entrega en Mis pedidos.'});
      if(own.status==='review'&&own.submitted!=null){try{
        await tryAutoApprove(env,body.orderId,null,task=>waitUntil(task));
        const pending=await env.DB.prepare("SELECT code FROM yape_orders WHERE id=? AND user_id=? AND status='review'").bind(body.orderId,u.sub).first();
        if(pending)await rejectAmountMismatch(env.DB,body.orderId,pending.code);
      }catch(e){console.error('Yape automatic recheck failed',e?.name)}}
      const current=await env.DB.prepare("SELECT status,product_id FROM yape_orders WHERE id=? AND user_id=?").bind(body.orderId,u.sub).first();
      if(current.status==='cancelled'){const audit=await env.DB.prepare('SELECT reason FROM yape_cancel_audit WHERE order_id=?').bind(body.orderId).first();return json({ok:true,status:'cancelled',message:audit?.reason||'Pedido cancelado. Contacta a soporte si ya pagaste.'});}
       return json({ok:true,status:current.status,message:['paid','delivered'].includes(current.status)?(current.product_id===0?'Recarga acreditada automáticamente.':'Pago confirmado automáticamente. Consulta el estado de entrega en Mis pedidos.'):'Seguimos verificando el pago. No vuelvas a pagar.'});
    }
    if(body.action==='retry_auto'){
      if(!admin)return json({error:'Acceso restringido'},403);
      if(typeof body.orderId!=='string'||!/^[a-f0-9-]{36}$/i.test(body.orderId))return json({error:'Pedido inválido'},400);
      const approved=await tryAutoApprove(env,body.orderId,null,task=>waitUntil(task));
      return json({ok:true,approved,automatic:await autoDiagnostics(env,body.orderId),message:approved?'Pago confirmado automáticamente.':'No cumple todas las condiciones de confirmación automática.'});
    }
    if(body.action==='approve'){
      if(!admin)return json({error:'Acceso restringido'},403);
      if(body.confirmed!==true||typeof body.orderId!=='string'||!/^[a-f0-9-]{36}$/i.test(body.orderId)||typeof body.bankRef!=='string')return json({error:'Confirma la operación real en Yape e ingresa su número de operación'},400);
      const ref=body.bankRef.trim().toUpperCase().replace(/[\s-]/g,'');
      if(!/^[A-Z0-9]{6,64}$/.test(ref)||/^\d{3}$/.test(ref))return json({error:'Ingresa el identificador completo de la operación, no el código de seguridad'},400);
      const bankClaim=await env.DB.prepare("SELECT method FROM bank_payment_claims WHERE order_id=?").bind(body.orderId).first();
      if(bankClaim){
        // Administrator must verify the incoming transfer in the recipient account, never the customer's assertion alone.
        const saved=await env.DB.batch([
          env.DB.prepare("UPDATE OR IGNORE yape_orders SET status='paid',bank_ref=?,payment_id=? WHERE id=? AND status='review' AND payment_id IS NULL AND EXISTS(SELECT 1 FROM bank_payment_claims WHERE order_id=yape_orders.id) AND NOT EXISTS(SELECT 1 FROM yape_manual_claims c WHERE c.bank_ref=?)").bind(ref,'bank:'+ref,body.orderId,ref),
          env.DB.prepare("INSERT OR IGNORE INTO yape_approval_audit(order_id,payment_id,bank_ref,admin_id,approved_at) SELECT id,payment_id,bank_ref,?,? FROM yape_orders WHERE id=? AND status='paid' AND bank_ref=? AND changes()=1").bind(u.sub,now,body.orderId,ref)
        ]);
        if(saved[0].meta.changes!==1)return json({error:'Operación ya utilizada o pedido no disponible. Revisa el movimiento real.'},409);
        return await approvedResult(env,body.orderId,'Pago interbancario aprobado. Entrega manual pendiente.');
      }
      // Re-evaluate matches and competing claims atomically at approval time.
      // Unique payment_id and bank_ref prevent double allocation, including concurrent approvals.
      const available="p.cents=yape_orders.cents AND p.code=yape_orders.code AND p.received BETWEEN yape_orders.created AND yape_orders.expires AND p.status='review' AND NOT EXISTS(SELECT 1 FROM yape_orders used WHERE used.payment_id=p.id)";
      const result=await env.DB.batch([
        env.DB.prepare("UPDATE OR IGNORE yape_orders SET status='paid',bank_ref=?,payment_id=(SELECT p.id FROM yape_inbox p WHERE "+available+") WHERE id=? AND status='review' AND (SELECT COUNT(*) FROM yape_inbox p WHERE "+available+")=1 AND NOT EXISTS(SELECT 1 FROM yape_orders other WHERE other.id<>yape_orders.id AND other.status='review' AND other.cents=yape_orders.cents AND other.code=yape_orders.code AND other.created<=yape_orders.expires AND other.expires>=yape_orders.created) AND NOT EXISTS(SELECT 1 FROM yape_manual_claims c WHERE c.bank_ref=?)").bind(ref,body.orderId,ref),
        env.DB.prepare("INSERT OR IGNORE INTO yape_approval_audit(order_id,payment_id,bank_ref,admin_id,approved_at) SELECT id,payment_id,bank_ref,?,? FROM yape_orders WHERE id=? AND status='paid' AND bank_ref=?").bind(u.sub,now,body.orderId,ref)
      ]);
      if(result[0].meta.changes!==1)return json({error:'No se aprobó: el pedido cambió, el pago ya se usó o no existe una coincidencia única. Actualiza y revisa manualmente.'},409);
      return await approvedResult(env,body.orderId,'Pago aprobado. Entrega manual pendiente.');
    }
    if(body.action==='wallet_topup'){
      if(!await supplierSalesOpen(env))return json({error:'Compras temporalmente suspendidas. No realices pagos todavía. Intenta más tarde.'},503);
      if(!LIVE_PAYMENTS||env.YAPE_CHECKOUT_ENABLED!=='true')return json({error:'Recargas aún no habilitadas. No realices transferencias.'},503);
      const cents=body.cents;
      if(!Number.isSafeInteger(cents)||cents<100||cents>50000)return json({error:'Ingresa un importe entre S/ 1 y S/ 500'},400);
      const id=crypto.randomUUID(),expires=now+TTL;
      const created=await env.DB.prepare("INSERT INTO yape_orders(id,user_id,product_id,product_name,player_id,nickname,cents,created,expires) SELECT ?,?,0,'Recarga de billetera','','',?,?,? WHERE (SELECT COUNT(*) FROM yape_orders WHERE user_id=? AND created>?)<5 AND "+amountFree+" AND "+unlockedSQL).bind(id,u.sub,cents,now,expires,u.sub,now-TTL,cents,now,now,u.sub,Date.now()).run();
      if(created.meta.changes!==1){const until=await securityLock(env.DB,u.sub);if(until)return blockedReply(until);if(await amountBusy(env.DB,cents,now))return busyAmount();return json({error:'Demasiados pedidos recientes. Espera 15 minutos.'},429);}
      return json({orderId:id,cents,expires,receiver,status:'awaiting'});
    }
    if(body.action==='wallet_buy'){
      if(!LIVE_PAYMENTS||env.YAPE_CHECKOUT_ENABLED!=='true')return json({error:'Compras con saldo aún no habilitadas'},503);
      if(typeof body.orderId!=='string'||!/^[a-f0-9-]{36}$/i.test(body.orderId)||!Number.isSafeInteger(body.expectedCents)||body.expectedCents<=0)return json({error:'Pedido inválido'},400);
      const id=body.orderId,tag='wallet:'+id;
      const o=await env.DB.prepare('SELECT id,product_id,player_id,cents,status,payment_id FROM yape_orders WHERE id=? AND user_id=? AND product_id>0').bind(id,u.sub).first();
      if(!o||o.cents!==body.expectedCents)return json({error:'Pedido o precio inválido'},409);
      if(await env.DB.prepare('SELECT id FROM yape_orders WHERE id=? AND user_id=? AND '+binanceSelected('yape_orders')).bind(id,u.sub).first())return json({error:'Este pedido está vinculado a Binance. Verifica ese pago o cancela antes de pagar con otro método.'},409);
      if(o.payment_id===tag&&['paid','delivered'].includes(o.status))return json({ok:true,orderId:id,status:o.status,...(isRdId(o.product_id)&&o.status==='paid'?{dispatch:'manual_pending'}:{}),balanceCent:await balance(env.DB,u.sub)});
      if(isRdId(o.product_id)){
       const product=rdProduct(o.product_id),snap=await rdOrderSnapshot(env.DB,id);
       if(!rdSnapshotMatches(o,snap))return json({error:'El pedido promocional no coincide. No se descontó saldo.'},409);
       if(await manualSalesPaused(env.DB)||await emergencyPaused(env.DB)||await maintenanceEnabled(env.DB))return json({error:'Compras en mantenimiento. No se descontó saldo.'},409);
       if(!await rdEligible(request,env,o.player_id,product))return json({error:'No se pudo confirmar tu promoción. No se descontó saldo. Verifica nuevamente tu ID.'},409);
       const debit=await env.DB.prepare("UPDATE OR IGNORE yape_orders SET status='paid',payment_id=? WHERE id=? AND user_id=? AND product_id=? AND cents=? AND status='awaiting' AND expires>=? AND payment_id IS NULL AND NOT "+binanceSelected('yape_orders')+" AND ("+accountBalanceSQL+")>=? AND "+unlockedSQL+" AND EXISTS(SELECT 1 FROM ff_rd_orders r WHERE r.order_id=yape_orders.id AND r.product_id=yape_orders.product_id AND r.player_id=yape_orders.player_id AND r.sale_cent=yape_orders.cents AND r.diamonds=?) AND NOT EXISTS(SELECT 1 FROM store_sales_pause WHERE id=1 AND paused=1) AND NOT EXISTS(SELECT 1 FROM ciru_emergency_pause WHERE id=1 AND paused=1) AND NOT EXISTS(SELECT 1 FROM store_maintenance WHERE id=1 AND enabled=1)").bind(tag,id,u.sub,o.product_id,o.cents,Date.now(),u.sub,u.sub,o.cents,u.sub,Date.now(),product.diamantes).run();
       if(debit.meta.changes!==1){const prior=await env.DB.prepare('SELECT status FROM yape_orders WHERE id=? AND user_id=? AND payment_id=?').bind(id,u.sub,tag).first();if(prior)return json({ok:true,orderId:id,status:prior.status,dispatch:prior.status==='paid'?'manual_pending':null,balanceCent:await balance(env.DB,u.sub)});return json({error:'Saldo insuficiente o pedido no disponible. No se descontó saldo.',code:'INSUFFICIENT_BALANCE'},409);}
       return json({ok:true,orderId:id,status:'paid',dispatch:'manual_pending',balanceCent:await balance(env.DB,u.sub),message:'Pago con billetera confirmado. Entrega manual pendiente.'});
      }
      if(isRobloxId(o.product_id)){
       if(!robloxPilot(env,owner,o.product_id))return json({error:'Pagos Roblox todavía no habilitados.'},409);
       await manualSalesPaused(env.DB);
       if(await emergencyPaused(env.DB)||await maintenanceEnabled(env.DB))return json({error:'Compras en mantenimiento. No se descontó saldo.'},409);
       await robloxSchema(env.DB);
       const p=robloxProduct(o.product_id),snap=await env.DB.prepare('SELECT * FROM roblox_orders WHERE order_id=? AND product_id=?').bind(id,o.product_id).first();
       const q=snap&&p&&p.cents===o.cents&&snap.username===o.player_id?await robloxPreflight(env,p,o.player_id,snap.rate):null;
       if(!q||q.pid!==snap.hexz_product_id||q.field!==snap.target_field||q.accountId!==snap.account_id||q.cost>snap.quoted_cent)return json({error:'Recarga no confirmada. No se descontó saldo.'},409);
       const debit=await env.DB.prepare("UPDATE OR IGNORE yape_orders SET status='paid',payment_id=? WHERE id=? AND user_id=? AND cents=? AND status='awaiting' AND expires>=? AND payment_id IS NULL AND NOT "+binanceSelected('yape_orders')+" AND ("+accountBalanceSQL+")>=? AND "+unlockedSQL+" AND NOT EXISTS(SELECT 1 FROM ciru_emergency_pause WHERE id=1 AND paused=1) AND NOT EXISTS(SELECT 1 FROM store_maintenance WHERE id=1 AND enabled=1)").bind(tag,id,u.sub,o.cents,Date.now(),u.sub,u.sub,o.cents,u.sub,Date.now()).run();
       if(debit.meta.changes!==1){const existing=await env.DB.prepare("SELECT status FROM yape_orders WHERE id=? AND user_id=? AND payment_id=?").bind(id,u.sub,tag).first();if(existing)return json({ok:true,orderId:id,status:existing.status,balanceCent:await balance(env.DB,u.sub)});const available=await balance(env.DB,u.sub);return json({error:'Saldo insuficiente o pedido no disponible.',code:'INSUFFICIENT_BALANCE',balanceCent:available,missingCent:Math.max(0,o.cents-available)},409);}
       const result=await (await approvedResult(env,id)).json();return json({...result,orderId:id,balanceCent:await balance(env.DB,u.sub)});
      }
      if(isMobileId(o.product_id)){
       const p=mobileProduct(o.product_id);
       if(!mobileMode(env,owner,o.product_id))return json({error:'La prueba de Mobile Legends es exclusiva del propietario o no está disponible.'},409);
       if(await manualSalesPaused(env.DB)||await emergencyPaused(env.DB)||await maintenanceEnabled(env.DB))return json({error:'Compras en mantenimiento. No se descontó saldo.'},409);
       await mobileSchema(env.DB);
       const snap=await env.DB.prepare('SELECT * FROM mobile_legends_orders WHERE order_id=? AND product_id=?').bind(id,o.product_id).first();
       const check=snap&&p&&p.cents===o.cents?await mobilePreflightCheck(env,p,o.player_id,snap.zone_id,snap.rate):{error:'SNAPSHOT'},q=check.quote;
       if(!q)return json(mobileFailure(check),409);
       if(!mobileSnapshotMatches(snap,q,p,o.player_id,snap?.zone_id))return json(mobileFailure({error:'SNAPSHOT'}),409);
       const debit=await env.DB.prepare("UPDATE OR IGNORE yape_orders SET status='paid',payment_id=? WHERE id=? AND user_id=? AND product_id=? AND cents=? AND status='awaiting' AND expires>=? AND payment_id IS NULL AND NOT "+binanceSelected('yape_orders')+" AND ("+accountBalanceSQL+")>=? AND "+unlockedSQL+" AND EXISTS(SELECT 1 FROM mobile_legends_orders m WHERE m.order_id=yape_orders.id AND m.product_id=yape_orders.product_id AND m.hexz_product_id=? AND m.zone_id=? AND m.player_key=? AND m.zone_key=?) AND NOT EXISTS(SELECT 1 FROM store_sales_pause WHERE id=1 AND paused=1) AND NOT EXISTS(SELECT 1 FROM ciru_emergency_pause WHERE id=1 AND paused=1) AND NOT EXISTS(SELECT 1 FROM store_maintenance WHERE id=1 AND enabled=1)").bind(tag,id,u.sub,o.product_id,o.cents,Date.now(),u.sub,u.sub,o.cents,u.sub,Date.now(),snap.hexz_product_id,snap.zone_id,snap.player_key,snap.zone_key).run();
       if(debit.meta.changes!==1){const current=await env.DB.prepare("SELECT status FROM yape_orders WHERE id=? AND user_id=? AND payment_id=?").bind(id,u.sub,tag).first();if(current)return json({ok:true,orderId:id,status:current.status,balanceCent:await balance(env.DB,u.sub)});return json({error:'Saldo insuficiente o pedido no disponible.',code:'INSUFFICIENT_BALANCE',balanceCent:await balance(env.DB,u.sub)},409);}
       const result=await (await approvedResult(env,id)).json();return json({...result,orderId:id,balanceCent:await balance(env.DB,u.sub)});
      }
      if(isBloodId(o.product_id)){
       const p=bloodOrderProduct(o.product_id,o.cents);
       if(!bloodMode(env,owner,o.product_id))return json({error:'Los pagos de Blood Strike no están disponibles temporalmente.'},409);
       if(await manualSalesPaused(env.DB)||await emergencyPaused(env.DB)||await maintenanceEnabled(env.DB))return json({error:'Compras en mantenimiento. No se descontó saldo.'},409);
       await bloodSchema(env.DB);
       const snap=await env.DB.prepare('SELECT * FROM blood_strike_orders WHERE order_id=? AND product_id=?').bind(id,o.product_id).first();
       const q=snap&&p&&p.cents===o.cents?await bloodPreflight(env,p,o.player_id,snap.rate):null;
       if(!q||q.pid!==snap.hexz_product_id||q.cost>snap.quoted_cent)return json({error:'Recarga no confirmada. No se descontó saldo.'},409);
       const debit=await env.DB.prepare("UPDATE OR IGNORE yape_orders SET status='paid',payment_id=? WHERE id=? AND user_id=? AND product_id=? AND cents=? AND status='awaiting' AND expires>=? AND payment_id IS NULL AND NOT "+binanceSelected('yape_orders')+" AND ("+accountBalanceSQL+")>=? AND "+unlockedSQL+" AND NOT EXISTS(SELECT 1 FROM store_sales_pause WHERE id=1 AND paused=1) AND NOT EXISTS(SELECT 1 FROM ciru_emergency_pause WHERE id=1 AND paused=1) AND NOT EXISTS(SELECT 1 FROM store_maintenance WHERE id=1 AND enabled=1)").bind(tag,id,u.sub,o.product_id,o.cents,Date.now(),u.sub,u.sub,o.cents,u.sub,Date.now()).run();
       if(debit.meta.changes!==1){const current=await env.DB.prepare("SELECT status FROM yape_orders WHERE id=? AND user_id=? AND payment_id=?").bind(id,u.sub,tag).first();if(current)return json({ok:true,orderId:id,status:current.status,balanceCent:await balance(env.DB,u.sub)});return json({error:'Saldo insuficiente o pedido no disponible.',code:'INSUFFICIENT_BALANCE',balanceCent:await balance(env.DB,u.sub)},409);}
       const result=await (await approvedResult(env,id)).json();return json({...result,orderId:id,balanceCent:await balance(env.DB,u.sub)});
      }
      if(isSusId(o.product_id)){
       const p=susProduct(o.product_id);
       if(!await susMode(env,owner,o.product_id))return json({error:'Piloto de Super Sus no disponible para esta cuenta o producto.'},409);
       // Initialise the global pause table, but a private owner pilot is independent of the ordinary sales pause.
       await manualSalesPaused(env.DB);
       if(await emergencyPaused(env.DB))return json({error:'Envíos bloqueados por seguridad. Revisa la pausa de emergencia en el panel.'},409);
       if(await maintenanceEnabled(env.DB))return json({error:'Modo mantenimiento activo. Desactívalo desde el panel antes de pagar.'},409);
       await susSchema(env.DB);
       const snap=await env.DB.prepare('SELECT * FROM super_sus_orders WHERE order_id=? AND product_id=?').bind(id,o.product_id).first();
       const q=snap&&p&&p.cents===o.cents?await susPreflight(env,p,o.player_id,snap.rate):null;
       if(!q||q.pid!==snap.hexz_product_id||q.cost>snap.quoted_cent)return json({error:'Hexz no disponible. No se descontó saldo.'},409);
       const debit=await env.DB.prepare("UPDATE OR IGNORE yape_orders SET status='paid',payment_id=? WHERE id=? AND user_id=? AND status='awaiting' AND expires>=? AND payment_id IS NULL AND NOT "+binanceSelected('yape_orders')+" AND ("+accountBalanceSQL+")>=? AND "+unlockedSQL+" AND NOT EXISTS(SELECT 1 FROM ciru_emergency_pause WHERE id=1 AND paused=1) AND NOT EXISTS(SELECT 1 FROM store_maintenance WHERE id=1 AND enabled=1)").bind(tag,id,u.sub,Date.now(),u.sub,u.sub,o.cents,u.sub,Date.now()).run();
       if(debit.meta.changes!==1){const current=await env.DB.prepare("SELECT status FROM yape_orders WHERE id=? AND user_id=? AND payment_id=?").bind(id,u.sub,tag).first();if(current)return json({ok:true,orderId:id,status:current.status,balanceCent:await balance(env.DB,u.sub)});return json({error:'Saldo insuficiente o pedido no disponible.',code:'INSUFFICIENT_BALANCE'},409);}
       const result=await (await approvedResult(env,id)).json();return json({...result,orderId:id,balanceCent:await balance(env.DB,u.sub)});
      }
      if(!await supplierSalesOpen(env))return json({error:'Compras temporalmente suspendidas. No realices pagos todavía. Intenta más tarde.'},503);
      let p=(await saleCatalog(env.DB)).find(x=>x.id===o.product_id&&x.active===1&&isPublicFreeFireProduct(x));
      const savedPromo=await promoOrder(env.DB,id),marked=matchesPromoOrder(savedPromo,o.product_id,o.cents);
      if(marked&&p?.category==='diamonds')p={...p,cents:o.cents,promoNoCashback:true};
      const units=await env.DB.prepare("SELECT quantity FROM yape_order_quantities WHERE order_id=?").bind(id).first();
      const qty=units?.quantity||1;
      const campaignTable=await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='campaign_orders'").first();
 const campaign=campaignTable?await env.DB.prepare("SELECT base_cent,discount_cent FROM campaign_orders WHERE order_id=? AND user_id=?").bind(id,u.sub).first():null;
 if(!p||(p.unit&&(!units||!Number.isSafeInteger(qty)||qty<1))||(!p.unit&&units)||(campaign?(p.cents*qty!==campaign.base_cent||campaign.base_cent-campaign.discount_cent!==o.cents):p.cents*qty!==o.cents))return json({error:'El producto o precio cambió. Actualiza la tienda.'},409);
      if(p.category==='cards'){
        const snap=await env.DB.prepare('SELECT * FROM hexz_ff_card_orders WHERE order_id=?').bind(id).first();
        const selected=snap&&ffCard(p)?await cardCheckout(env,p,o.player_id,o.cents):null;
        if(!cardSnapshotMatches(snap,p,selected))return json({error:'Tarjeta temporalmente no disponible. No se descontó saldo.'},409);
      }
      if((await stockState(env.DB)).has(productGroup(p)))return json({error:'Producto sin stock. No se descontó saldo.'},409);
      if(p.category==='diamonds'){
        const snap=await env.DB.prepare('SELECT provider_id,diamond_amount,max_cost FROM ciru_diamond_orders WHERE order_id=?').bind(id).first();
        const selected=await diamondCheckout(env,p,o.cents);
        if(!snap||!selected||selected.providerId!==snap.provider_id||selected.amount!==snap.diamond_amount||selected.maxCost!==snap.max_cost)return json({error:'Paquete temporalmente no disponible. No se descontó saldo.'},409);
      }
      const supplierError=await checkEvoCheckout(env,p,qty,o.cents,isFlashBooyah(p));if(supplierError)return json({error:supplierError},409);
      // Transition the existing unpaid order and debit its owner's balance in one atomic statement.
      const debit=await env.DB.prepare("UPDATE OR IGNORE yape_orders SET status='paid',payment_id=? WHERE id=? AND user_id=? AND product_id>0 AND cents=? AND status='awaiting' AND expires>=? AND payment_id IS NULL AND NOT "+binanceSelected('yape_orders')+" AND ("+accountBalanceSQL+")>=? AND NOT EXISTS(SELECT 1 FROM store_stock WHERE stock_group=? AND paused=1) AND "+unlockedSQL).bind(tag,id,u.sub,o.cents,Date.now(),u.sub,u.sub,o.cents,productGroup(p),u.sub,Date.now()).run();
      if(debit.meta.changes!==1){const until=await securityLock(env.DB,u.sub);if(until)return blockedReply(until);
        const existing=await env.DB.prepare("SELECT status FROM yape_orders WHERE id=? AND user_id=? AND payment_id=?").bind(id,u.sub,tag).first();
        if(existing&&['paid','delivered'].includes(existing.status))return json({ok:true,orderId:id,status:existing.status,balanceCent:await balance(env.DB,u.sub)});
        const pending=await env.DB.prepare("SELECT id FROM yape_orders WHERE id=? AND user_id=? AND status='awaiting' AND expires>=? AND payment_id IS NULL").bind(id,u.sub,Date.now()).first();
        const available=await balance(env.DB,u.sub);
        if(pending&&available<o.cents)return json({error:'Saldo insuficiente',code:'INSUFFICIENT_BALANCE',balanceCent:available,missingCent:o.cents-available},409);
        return json({error:'Pedido vencido o no disponible. Actualiza e intenta nuevamente.'},409);
      }
      const fulfillment=await approvedResult(env,id,'Pago con billetera confirmado. Entrega manual pendiente.');const result=await fulfillment.json();
      return json({...result,ok:true,orderId:id,status:'paid',balanceCent:await balance(env.DB,u.sub)});
    }
    if(body.action==='start'){
      if(isRdId(body.productId)){
       const p=rdCheckoutInput(body);
       if(!p||(body.game&&body.game!=='free-fire'))return json({error:'Producto, precio o ID promocional inválido.'},409);
       if(!LIVE_PAYMENTS||env.YAPE_CHECKOUT_ENABLED!=='true')return json({error:'Pagos no habilitados. No realices transferencias.'},503);
       if(await manualSalesPaused(env.DB)||await emergencyPaused(env.DB)||await maintenanceEnabled(env.DB))return json({error:'Compras en mantenimiento. No realices pagos.'},503);
       if((await catalog(env.DB)).some(x=>x.id===p.id))return json({error:'Conflicto de catálogo. Contacta a soporte.'},409);
       if(!await rdEligible(request,env,body.playerId,p))return json({error:'La promoción no pudo confirmarse para este ID. Verifica nuevamente tu cuenta antes de pagar.',code:'RD_OFFER_CHANGED'},409);
       const record=await env.DB.prepare('SELECT data FROM player_cache WHERE id=? AND expires>?').bind(body.playerId,Date.now()).first();
       let player;try{player=JSON.parse(record?.data||'null')}catch{}
       if(player?.valido!==true||typeof player.nickname!=='string'||!player.nickname.trim())return json({error:'Verifica nuevamente tu ID.'},409);
       const total=p.cents,walletOnly=body.walletOnly===true;
       if(walletOnly&&await balance(env.DB,u.sub)<total)return json({error:'Saldo insuficiente',code:'INSUFFICIENT_BALANCE'},409);
       const id=crypto.randomUUID(),createdAt=Date.now(),expires=createdAt+TTL;
       const statements=[
        env.DB.prepare("INSERT INTO yape_orders(id,user_id,product_id,product_name,player_id,nickname,cents,created,expires) SELECT ?,?,?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM yape_orders WHERE user_id=? AND created>?)<5 AND ("+amountFree+" OR ?=1) AND "+unlockedSQL+" AND NOT EXISTS(SELECT 1 FROM store_sales_pause WHERE id=1 AND paused=1) AND NOT EXISTS(SELECT 1 FROM ciru_emergency_pause WHERE id=1 AND paused=1) AND NOT EXISTS(SELECT 1 FROM store_maintenance WHERE id=1 AND enabled=1) AND NOT EXISTS(SELECT 1 FROM yape_orders WHERE player_id=? AND product_id=? AND (status IN ('paid','review','delivered') OR (status='awaiting' AND expires>=?)))").bind(id,u.sub,p.id,p.name,body.playerId,player.nickname.slice(0,120),total,createdAt,expires,u.sub,createdAt-TTL,total,createdAt,createdAt,walletOnly?1:0,u.sub,createdAt,body.playerId,p.id,createdAt),
        env.DB.prepare("INSERT INTO ff_rd_orders(order_id,product_id,player_id,diamonds,sale_cent,eligible_at) SELECT id,product_id,player_id,?,?,? FROM yape_orders WHERE id=? AND changes()=1").bind(p.diamantes,total,createdAt,id)
       ];
       if(walletOnly)statements.push(env.DB.prepare("INSERT INTO yape_closed_windows(order_id,closed_at) SELECT id,created-1 FROM yape_orders WHERE id=?").bind(id));
       const [created]=await env.DB.batch(statements);
       if(created.meta.changes!==1){if(!walletOnly&&await amountBusy(env.DB,total,createdAt))return busyAmount();return json({error:'Esta promoción ya fue utilizada o tiene un pedido pendiente para este ID. No realices pagos.'},409);}
       return json({orderId:id,game:'free-fire',manualDelivery:true,product:p.name,playerId:body.playerId,playerName:player.nickname,cents:total,baseCent:total,discountCent:0,quantity:1,expires,walletOnly,receiver:walletOnly?null:receiver,status:'awaiting'});
      }
      if(body.game==='mobile-legends'){
       const p=mobileCheckoutInput(body);
       if(!p)return json({error:'Producto, ID o precio inválido. Actualiza la tienda.'},409);
       if(!LIVE_PAYMENTS||!mobileMode(env,owner,p.id))return json({error:'Mobile Legends: prueba de 55 diamantes exclusiva del propietario. No realices transferencias.',code:'ML_PILOT_ONLY'},409);
       if(await manualSalesPaused(env.DB)||await emergencyPaused(env.DB)||await maintenanceEnabled(env.DB))return json({error:'Compras en mantenimiento. No realices pagos.'},503);
       if((await catalog(env.DB)).some(x=>x.id===p.id))return json({error:'Conflicto de catálogo. Contacta a soporte.'},409);
       await mobileSchema(env.DB);
       const check=await mobilePreflightCheck(env,p,body.playerId,body.zoneId),q=check.quote;
       if(!q)return json(mobileFailure(check),409);
       if(q.name!==body.expectedName)return json(mobileFailure({error:'NAME_MISMATCH'}),409);
       const total=p.cents,walletOnly=body.walletOnly===true;
       if(walletOnly&&await balance(env.DB,u.sub)<total)return json({error:'Saldo insuficiente',code:'INSUFFICIENT_BALANCE'},409);
       const id=crypto.randomUUID(),createdAt=Date.now(),expires=createdAt+TTL,productName='Mobile Legends · '+p.name;
       const statements=[
        env.DB.prepare("INSERT INTO yape_orders(id,user_id,product_id,product_name,player_id,nickname,cents,created,expires) SELECT ?,?,?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM yape_orders WHERE user_id=? AND created>?)<5 AND ("+amountFree+" OR ?=1) AND "+unlockedSQL+" AND NOT EXISTS(SELECT 1 FROM store_sales_pause WHERE id=1 AND paused=1) AND NOT EXISTS(SELECT 1 FROM ciru_emergency_pause WHERE id=1 AND paused=1) AND NOT EXISTS(SELECT 1 FROM store_maintenance WHERE id=1 AND enabled=1) AND NOT EXISTS(SELECT 1 FROM yape_orders WHERE user_id=? AND product_id=940002 AND (status IN ('paid','review','delivered') OR (status='awaiting' AND expires>=?)))").bind(id,u.sub,p.id,productName,body.playerId,q.name,total,createdAt,expires,u.sub,createdAt-TTL,total,createdAt,createdAt,walletOnly?1:0,u.sub,createdAt,u.sub,createdAt),
        env.DB.prepare("INSERT INTO mobile_legends_orders(order_id,product_id,hexz_product_id,zone_id,player_key,zone_key,rate,quoted_cent) SELECT id,?,?,?,?,?,?,? FROM yape_orders WHERE id=? AND changes()=1").bind(p.id,q.pid,body.zoneId,q.playerKey,q.zoneKey,q.rate,q.cost,id)
       ];
       if(walletOnly)statements.push(env.DB.prepare("INSERT INTO yape_closed_windows(order_id,closed_at) SELECT id,created-1 FROM yape_orders WHERE id=?").bind(id));
       const [created]=await env.DB.batch(statements);
       if(created.meta.changes!==1){if(!walletOnly&&await amountBusy(env.DB,total,createdAt))return busyAmount();return json({error:'Hay una prueba pendiente o completada, o las compras no están disponibles. No realices pagos.'},409);}
       return json({orderId:id,game:'mobile-legends',product:productName,playerId:body.playerId,zoneId:body.zoneId,playerName:q.name,cents:total,baseCent:total,discountCent:0,quantity:1,expires,walletOnly,receiver:walletOnly?null:receiver,status:'awaiting'});
      }
      if(body.game==='blood-strike'){
       const p=bloodCheckoutInput(body);
       if(!p)return json({error:'Producto, ID o precio inválido. Actualiza la tienda.'},409);
       if(!LIVE_PAYMENTS||!bloodMode(env,owner,p.id))return json({error:'Los pagos de Blood Strike están temporalmente suspendidos. No realices transferencias.',code:'BLOOD_DELIVERY_PENDING'},409);
       if(await manualSalesPaused(env.DB)||await emergencyPaused(env.DB)||await maintenanceEnabled(env.DB))return json({error:'Compras en mantenimiento. No realices pagos.'},503);
       if((await catalog(env.DB)).some(x=>x.id===p.id))return json({error:'Conflicto de catálogo. Contacta a soporte.'},409);
       await bloodSchema(env.DB);
       const q=await bloodPreflight(env,p,body.playerId);
       if(!q)return json({error:'No se pudo confirmar el jugador, stock, saldo o costo de la recarga. No realices pagos.',code:'BLOOD_PREFLIGHT'},409);
       const total=p.cents,walletOnly=body.walletOnly===true;
       if(walletOnly&&await balance(env.DB,u.sub)<total)return json({error:'Saldo insuficiente',code:'INSUFFICIENT_BALANCE'},409);
       const id=crypto.randomUUID(),createdAt=Date.now(),expires=createdAt+TTL,productName='Blood Strike · '+p.name;
       const statements=[
        env.DB.prepare("INSERT INTO yape_orders(id,user_id,product_id,product_name,player_id,nickname,cents,created,expires) SELECT ?,?,?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM yape_orders WHERE user_id=? AND created>?)<5 AND ("+amountFree+" OR ?=1) AND "+unlockedSQL+" AND NOT EXISTS(SELECT 1 FROM store_sales_pause WHERE id=1 AND paused=1) AND NOT EXISTS(SELECT 1 FROM ciru_emergency_pause WHERE id=1 AND paused=1) AND NOT EXISTS(SELECT 1 FROM store_maintenance WHERE id=1 AND enabled=1) AND NOT EXISTS(SELECT 1 FROM yape_orders WHERE user_id=? AND product_id BETWEEN 930001 AND 930008 AND (status IN ('paid','review') OR (status='awaiting' AND expires>=?)))").bind(id,u.sub,p.id,productName,body.playerId,q.name,total,createdAt,expires,u.sub,createdAt-TTL,total,createdAt,createdAt,walletOnly?1:0,u.sub,createdAt,u.sub,createdAt),
        env.DB.prepare("INSERT INTO blood_strike_orders(order_id,product_id,hexz_product_id,rate,quoted_cent) SELECT id,?,?,?,? FROM yape_orders WHERE id=? AND changes()=1").bind(p.id,q.pid,q.rate,q.cost,id)
       ];
       if(walletOnly)statements.push(env.DB.prepare("INSERT INTO yape_closed_windows(order_id,closed_at) SELECT id,created-1 FROM yape_orders WHERE id=?").bind(id));
       const [created]=await env.DB.batch(statements);
       if(created.meta.changes!==1){if(!walletOnly&&await amountBusy(env.DB,total,createdAt))return busyAmount();return json({error:'Tienes un pedido pendiente o las compras no están disponibles. No realices pagos.'},409);}
       return json({orderId:id,game:'blood-strike',product:productName,cents:total,baseCent:total,discountCent:0,quantity:1,expires,walletOnly,receiver:walletOnly?null:receiver,status:'awaiting'});
      }
      if(body.game==='roblox'){
       const pid=robloxId(body.amount),p=robloxProduct(pid);
       if(!p||body.expectedBaseCents!==p.cents||body.quantity!==1||typeof body.playerId!=='string'||!/^[A-Za-z0-9_]{3,20}$/.test(body.playerId)||body.eligible!==true)return json({error:'Producto, precio o cuenta inválidos.'},409);
       if(!robloxPilot(env,owner,pid))return json({error:'Roblox temporalmente no disponible. No realices transferencias.',code:'ROBLOX_DELIVERY_PENDING'},409);
       await manualSalesPaused(env.DB);
       if(await emergencyPaused(env.DB)||await maintenanceEnabled(env.DB))return json({error:'Compras en mantenimiento.'},503);
       if((await catalog(env.DB)).some(x=>x.id===pid))return json({error:'Conflicto de catálogo.'},409);
       await robloxSchema(env.DB);
       const q=await robloxPreflight(env,p,body.playerId);
       if(!q)return json({error:'No se pudo confirmar cuenta, disponibilidad o costo de la recarga. No realices pagos.'},409);
       const total=p.cents,walletOnly=body.walletOnly===true;
       if(walletOnly&&await balance(env.DB,u.sub)<total)return json({error:'Saldo insuficiente',code:'INSUFFICIENT_BALANCE'},409);
       const id=crypto.randomUUID(),createdAt=Date.now(),expires=createdAt+TTL,productName='Roblox · '+p.name;
       const statements=[
        env.DB.prepare("INSERT INTO yape_orders(id,user_id,product_id,product_name,player_id,nickname,cents,created,expires) SELECT ?,?,?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM yape_orders WHERE user_id=? AND created>?)<5 AND ("+amountFree+" OR ?=1) AND "+unlockedSQL+" AND NOT EXISTS(SELECT 1 FROM ciru_emergency_pause WHERE id=1 AND paused=1) AND NOT EXISTS(SELECT 1 FROM store_maintenance WHERE id=1 AND enabled=1) AND NOT EXISTS(SELECT 1 FROM yape_orders WHERE user_id=? AND product_id BETWEEN 910001 AND 910006 AND (status IN ('paid','review') OR (status='awaiting' AND expires>=?)))").bind(id,u.sub,pid,productName,q.username,q.name,total,createdAt,expires,u.sub,createdAt-TTL,total,createdAt,createdAt,walletOnly?1:0,u.sub,createdAt,u.sub,createdAt),
        env.DB.prepare("INSERT INTO roblox_orders(order_id,product_id,hexz_product_id,target_field,account_id,username,rate,quoted_cent) SELECT id,?,?,?,?,?,?,? FROM yape_orders WHERE id=? AND changes()=1").bind(pid,q.pid,q.field,q.accountId,q.username,q.rate,q.cost,id)
       ];
       if(walletOnly)statements.push(env.DB.prepare("INSERT INTO yape_closed_windows(order_id,closed_at) SELECT id,created-1 FROM yape_orders WHERE id=?").bind(id));
       const [created]=await env.DB.batch(statements);
       if(created.meta.changes!==1){if(!walletOnly&&await amountBusy(env.DB,total,createdAt))return busyAmount();return json({error:'Pedido no disponible. No realices pagos.'},409);}
       return json({orderId:id,game:'roblox',product:productName,cents:total,baseCent:total,discountCent:0,quantity:1,expires,walletOnly,receiver:walletOnly?null:receiver,status:'awaiting'});
      }
      if(body.game==='super-sus'){
       const requestedSus=susProduct(susId(body.product));
       if(requestedSus&&(await susStockState(env.DB)).has(requestedSus.category))return json({error:'Esta categoría de Super Sus está en mantenimiento. No realices pagos.',code:'SUPER_SUS_MAINTENANCE'},409);
       if(body.preview===true){const result=superSusYapeGate(body);return json(result.body,result.status);}
       const pid=susId(body.product),p=susProduct(pid);
       if(!p||!/^\d{1,24}$/.test(typeof body.playerId==='string'?body.playerId:'')||body.expectedBaseCents!==p.cents||body.quantity!==1)return json({error:'Producto, ID o precio inválido.'},409);
       if(!await susMode(env,owner,pid))return json({error:'Super Sus en piloto privado. No realices transferencias.',code:'SUPER_SUS_DELIVERY_PENDING'},409);
       await manualSalesPaused(env.DB);
       if(await emergencyPaused(env.DB))return json({error:'Envíos bloqueados por seguridad. Revisa la pausa de emergencia del panel. No realices pagos.'},503);
       if(await maintenanceEnabled(env.DB))return json({error:'Modo mantenimiento activo. Desactívalo desde el panel antes de pagar.'},503);
       if((await catalog(env.DB)).some(x=>x.id===pid))return json({error:'Conflicto de catálogo. Contacta a soporte.'},409);
       await susSchema(env.DB);
       const check=await susPreflightDetail(env,p,body.playerId),q=check.quote;
       if(!q){const messages={RATE:'Tipo de cambio del proveedor pendiente de configurar.',CONNECTION:'Proveedor temporalmente desconectado.',CATALOG:'No se pudo consultar el catálogo.',OFFER:'Paquete no confirmado por el proveedor.',STOCK:'Paquete sin stock.',BALANCE_CHECK:'No se pudo comprobar disponibilidad de fondos del proveedor.',BALANCE:'Fondos del proveedor insuficientes.',PRICE:'Costo del proveedor no confirmado.',MARGIN:'Precio temporalmente no disponible por actualización de costos.',PLAYER_INVALID:'ID de jugador inválido o incompatible.',PLAYER_UNCONFIRMED:'El proveedor todavía no confirmó el jugador. Intenta nuevamente.'};return json({error:(messages[check.error]||'Recarga temporalmente no disponible.')+' No realices pagos.',code:'SUS_'+check.error},409);}
       const total=p.cents,walletOnly=body.walletOnly===true;
       if(walletOnly&&await balance(env.DB,u.sub)<total)return json({error:'Saldo insuficiente',code:'INSUFFICIENT_BALANCE'},409);
       const id=crypto.randomUUID(),createdAt=Date.now(),expires=createdAt+TTL,productName='Super Sus · '+p.name;
       const statements=[
        env.DB.prepare("INSERT INTO yape_orders(id,user_id,product_id,product_name,player_id,nickname,cents,created,expires) SELECT ?,?,?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM yape_orders WHERE user_id=? AND created>?)<5 AND ("+amountFree+" OR ?=1) AND "+unlockedSQL+" AND NOT EXISTS(SELECT 1 FROM ciru_emergency_pause WHERE id=1 AND paused=1) AND NOT EXISTS(SELECT 1 FROM store_maintenance WHERE id=1 AND enabled=1) AND NOT EXISTS(SELECT 1 FROM super_sus_stock WHERE stock_group=? AND paused=1)").bind(id,u.sub,pid,productName,body.playerId,q.name,total,createdAt,expires,u.sub,createdAt-TTL,total,createdAt,createdAt,walletOnly?1:0,u.sub,createdAt,p.category),
        env.DB.prepare("INSERT INTO super_sus_orders(order_id,product_id,hexz_product_id,rate,quoted_cent) SELECT id,?,?,?,? FROM yape_orders WHERE id=? AND changes()=1").bind(pid,q.pid,q.rate,q.cost,id)
       ];
       if(walletOnly)statements.push(env.DB.prepare("INSERT INTO yape_closed_windows(order_id,closed_at) SELECT id,created-1 FROM yape_orders WHERE id=?").bind(id));
       const [created]=await env.DB.batch(statements);
       if(created.meta.changes!==1){if(!walletOnly&&await amountBusy(env.DB,total,createdAt))return busyAmount();return json({error:'Pedido no disponible. No realices pagos.'},409);}
       return json({orderId:id,game:'super-sus',product:productName,cents:total,baseCent:total,discountCent:0,quantity:1,expires,walletOnly,receiver:walletOnly?null:receiver,status:'awaiting'});
      }
      if(!await supplierSalesOpen(env))return json({error:'Compras temporalmente suspendidas. No realices pagos todavía. Intenta más tarde.'},503);
      // Payments stay disabled until the merchant explicitly enables the reviewed checkout.
      const number='927806395',name='Joel Hua*';
      // The supplied QR and the number are one fixed merchant destination.
      if(!LIVE_PAYMENTS||env.YAPE_CHECKOUT_ENABLED!=='true')return json({error:'Pagos aún no habilitados. No realices transferencias.'},503);
      if(!Number.isSafeInteger(body.productId)||typeof body.playerId!=='string'||!/^\d{5,20}$/.test(body.playerId))return json({error:'Producto o ID inválido'},400);
      const p=(await saleCatalog(env.DB)).find(x=>x.id===body.productId&&x.active===1&&isPublicFreeFireProduct(x));
      if(!p)return json({error:'Producto no disponible'},404);
      if(p.category==='cards'&&!ffCard(p))return json({error:'Tarjeta no disponible. No realices pagos.'},409);
      if((await stockState(env.DB)).has(productGroup(p)))return json({error:'Producto sin stock. No realices pagos todavía.'},409);
      if(['passes','evo'].includes(p.category)&&body.mailboxEmpty!==true)return json({error:'Confirma que el correo del juego está vacío para recibir el regalo.'},400);
      const verified=await env.DB.prepare('SELECT data FROM player_cache WHERE id=? AND expires>?').bind(body.playerId,now).first();
      let player;try{player=JSON.parse(verified?.data||'null')}catch{}
      if(player?.valido!==true)return json({error:'Verifica nuevamente tu ID de Free Fire'},409);
      const qty=body.quantity===undefined?1:body.quantity;
      if(!Number.isSafeInteger(qty)||(p.unit?qty<1:qty!==1))return json({error:'Cantidad inválida'},400);
      const base=p.cents*qty,productName=p.unit?p.name+' × '+qty:p.name;
 if(!Number.isSafeInteger(base)||base<=0)return json({error:'Importe inválido'},400);
 // Reject stale checkout clients or changed catalogue prices before creating any order.
 if(!Number.isSafeInteger(body.expectedBaseCents)||body.expectedBaseCents!==base)return json({error:'El precio cambió o tu tienda está desactualizada. Actualiza la página antes de pagar.',code:'PRICE_CHANGED'},409);
 if(body.coupon!==undefined&&typeof body.coupon!=='string')return json({error:'Cupón inválido'},400);
 const campaignReady=await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='sale_campaigns'").first();
 if(isFlashBooyah(p))await ensureBooyahFlash(env.DB);
 const discount=p.promoNoCashback?(body.coupon?.trim()?{error:'Esta promoción no admite cupones adicionales.'}:{total:base,discount:0,campaign:null}):campaignReady&&(p.category==='diamonds'||evoSelection(p,qty))?await chooseCampaign(env.DB,p,base,body.coupon,u.sub,now):body.coupon?.trim()?{error:'Cupón no disponible para este producto.'}:{total:base,discount:0,campaign:null};
 if(discount.error)return json({error:discount.error},409);
 const total=discount.total;
      // Explicit wallet-only orders never open a Yape payment window.
      const walletOnly=body.walletOnly===true;
      if(walletOnly){const available=await balance(env.DB,u.sub);if(available<total)return json({error:'Saldo insuficiente para comprar sin esperar el pago por Yape.',code:'INSUFFICIENT_BALANCE',balanceCent:available,missingCent:total-available},409);}
      const card=ffCard(p)?await cardCheckout(env,p,body.playerId,total):null;
      if(p.category==='cards'&&!card)return json({error:'No se pudo verificar la tarjeta con HEXZ. No realices pagos todavía.'},409);
      const diamond=p.category==='diamonds'?await diamondCheckout(env,p,total):null;
      if(p.category==='diamonds'&&!diamond)return json({error:'Paquete temporalmente no disponible. No realices pagos todavía.'},409);
      const supplierError=await checkEvoCheckout(env,p,qty,total,isFlashBooyah(p));if(supplierError)return json({error:supplierError},409);
      const id=crypto.randomUUID(),expires=now+TTL,guard=discount.campaign?campaignGuard(discount.campaign,u.sub,Date.now()):p.promoNoCashback?{sql:" AND ?>= ? AND ?< ? AND EXISTS(SELECT 1 FROM catalog WHERE id=? AND active=1 AND lower(trim(name))=?)",args:[Date.now(),NEWYEAR_DIAMOND_START,Date.now(),NEWYEAR_DIAMOND_END,p.id,p.name.toLowerCase().trim()]}:{sql:'',args:[]};
      // One atomic statement bounds new orders even for simultaneous requests.
      const statements=[env.DB.prepare("INSERT INTO yape_orders(id,user_id,product_id,product_name,player_id,nickname,cents,created,expires) SELECT ?,?,?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM yape_orders WHERE user_id=? AND created>?)<5 AND NOT EXISTS(SELECT 1 FROM store_stock WHERE stock_group=? AND paused=1) AND ("+amountFree+" OR ?=1) AND "+unlockedSQL+guard.sql).bind(id,u.sub,p.id,productName,body.playerId,String(player.nickname||'').slice(0,120),total,now,expires,u.sub,now-TTL,productGroup(p),total,now,now,walletOnly?1:0,u.sub,Date.now(),...guard.args)];
      if(p.unit)statements.push(env.DB.prepare("INSERT INTO yape_order_quantities(order_id,quantity) SELECT id,? FROM yape_orders WHERE id=? AND changes()=1").bind(qty,id));
      if(card)statements.push(env.DB.prepare("INSERT INTO hexz_ff_card_orders(order_id,product_id,card_key,hexz_product_id,sale_cent,quoted_cent,rate) SELECT id,?,?,?,?,?,? FROM yape_orders WHERE id=? AND changes()=1").bind(p.id,card.key,card.pid,total,card.cost,card.rate,id));
      if(diamond)statements.push(env.DB.prepare("INSERT INTO ciru_diamond_orders(order_id,provider_id,diamond_amount,max_cost) SELECT id,?,?,? FROM yape_orders WHERE id=? AND changes()=1").bind(diamond.providerId,diamond.amount,diamond.maxCost,id));
      if(p.promoNoCashback)statements.push(env.DB.prepare("INSERT INTO newyear_diamond_promo_orders(order_id,product_id,sale_cent) SELECT id,product_id,cents FROM yape_orders WHERE id=?").bind(id));
      if(discount.campaign)statements.push(env.DB.prepare("INSERT INTO campaign_orders(order_id,campaign_id,user_id,base_cent,discount_cent) SELECT id,?,?,?,? FROM yape_orders WHERE id=?").bind(discount.campaign.id,u.sub,base,discount.discount,id));
 if(walletOnly)statements.push(env.DB.prepare("INSERT INTO yape_closed_windows(order_id,closed_at) SELECT id,created-1 FROM yape_orders WHERE id=?").bind(id));
 const [created]=await env.DB.batch(statements);
      if(created.meta.changes!==1){const until=await securityLock(env.DB,u.sub);if(until)return blockedReply(until);if((await stockState(env.DB)).has(productGroup(p)))return json({error:'Producto sin stock. No realices pagos todavía.'},409);if(!walletOnly&&await amountBusy(env.DB,total,now))return busyAmount();if(discount.campaign||p.promoNoCashback)return json({error:'La promoción cambió o alcanzó su límite. Actualiza e intenta nuevamente.'},409);return json({error:'Demasiados pedidos recientes. Espera 15 minutos o contacta a soporte.'},429);}
      return json({orderId:id,cents:total,baseCent:base,discountCent:discount.discount,campaign:p.promoNoCashback?'Año Nuevo 2027 · Sin cashback':discount.campaign?.title||null,promoNoCashback:!!p.promoNoCashback,product:productName,quantity:qty,expires,walletOnly,receiver:walletOnly?null:{number,name,qr:'/assets/yape-qr.png'},status:'awaiting'});
    }
    if(body.action==='submit_bank'){
      if(!LIVE_PAYMENTS||env.YAPE_CHECKOUT_ENABLED!=='true')return json({error:'Pagos no habilitados. Contacta a soporte si ya pagaste.'},503);
      const claim=bankClaimInput(body);
      if(!claim)return json({error:'Ingresa correctamente el banco, nombre completo y número de operación. No repitas la transferencia.'},400);
      const result=await submitBankClaim(env.DB,u.sub,claim,now);
      if(!result)return json({error:'Pedido vencido, datos ya registrados o método no disponible. Si ya pagaste, contacta a soporte con tu comprobante. No vuelvas a pagar.'},409);
      return json({ok:true,orderId:claim.id,status:result.status,message:result.status==='review'?'Transferencia registrada. El administrador comprobará el movimiento real en Yape. No vuelvas a pagar.':'Consulta el estado de entrega en Mis pedidos.'});
    }
    if(body.action==='submit'){
      if(typeof body.orderId!=='string'||!/^[a-f0-9-]{36}$/i.test(body.orderId))return json({error:'Pedido inválido'},400);
      if(!LIVE_PAYMENTS||env.YAPE_CHECKOUT_ENABLED!=='true')return json({error:'Pagos no habilitados'},503);
      if(await env.DB.prepare('SELECT id FROM yape_orders WHERE id=? AND user_id=? AND '+binanceSelected('yape_orders')).bind(body.orderId,u.sub).first())return json({error:'Este pedido utiliza Binance. Introduce el ID de orden de Binance en Mis pedidos.'},409);
      const attempt=await codeAttempt(env.DB,u.sub,body.orderId,body.code,Date.now());
      if(['accept','pending','retry','invalid'].includes(attempt.outcome)&&await rejectAmountMismatch(env.DB,body.orderId,body.code)){
        return json({ok:true,orderId:body.orderId,status:'cancelled',code:'AMOUNT_MISMATCH',message:'Pedido cancelado: el importe recibido no coincide con el total. Contacta a soporte si ya pagaste. No vuelvas a pagar.'});
      }
      if(attempt.blocked_until>Date.now())return blockedReply(attempt.blocked_until);
      if(attempt.outcome==='locked')return json({error:'Cuenta temporalmente bloqueada. No realices pagos.',code:'SECURITY_LOCK'},429);
      if(attempt.outcome==='cancel_invalid')return json({ok:true,orderId:body.orderId,status:'cancelled',code:'INVALID_CODE_CANCELLED',remaining:Math.max(0,5-attempt.failures),message:'Pedido cancelado: no existe un pago nuevo válido para verificar estos intentos. Te quedan '+Math.max(0,5-attempt.failures)+' intentos antes del bloqueo. Si ya pagaste, contacta a soporte y no vuelvas a pagar.'});
      if(attempt.outcome==='unavailable')return json({error:'Pedido vencido, ya enviado o no disponible. Contacta a soporte si realizaste un pago.'},409);
      if(attempt.outcome==='invalid')return json({error:'Código incorrecto o no válido para este pedido. Te quedan '+Math.max(0,5-attempt.failures)+' intentos. Si ya pagaste, revisa tu comprobante y no vuelvas a pagar.',code:'CODE_INVALID',remaining:Math.max(0,5-attempt.failures)},409);
      try{await tryAutoApprove(env,body.orderId,null,task=>waitUntil(task))}catch(e){console.error('Yape automatic approval failed',e?.name)}
      const current=await env.DB.prepare("SELECT status,product_id FROM yape_orders WHERE id=? AND user_id=?").bind(body.orderId,u.sub).first();
      if(current?.status==='cancelled')return json({ok:true,orderId:body.orderId,status:'cancelled',message:'Pedido cancelado. Contacta a soporte si ya pagaste. No vuelvas a pagar.'});
      if(current&&['paid','delivered'].includes(current.status))return json({ok:true,orderId:body.orderId,status:current.status,message:current.product_id===0?'Recarga acreditada automáticamente.':'Pago confirmado automáticamente. Consulta el estado de entrega en Mis pedidos.'});
      return json({ok:true,orderId:body.orderId,status:'review',message:'Estamos verificando tu pago. Si no hay una coincidencia segura, se revisará manualmente. No vuelvas a pagar.'});
    }
    return json({error:'Acción inválida'},400);
  }catch(e){console.error('Yape order operation failed',e?.name);return json({error:'No se pudo procesar la solicitud. Contacta a soporte si ya pagaste.'},503)}
}


