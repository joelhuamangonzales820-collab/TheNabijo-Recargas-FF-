import {isRdId} from '../_lib/ff-rd.js';
import {isRobloxId,dispatchRoblox,syncRoblox} from '../_lib/roblox-delivery.js';
import {ffCard} from '../_lib/ff-card-products.js';
import {cardAvailability,dispatchHexzCard} from '../_lib/hexz-ff-cards.js';
import {hexzSettings,routesHexz,hexzMarket,hexzMarketCheck,hexzQuote,hexzDiamondPriceExceeded,isHexzDiamond,dispatchHexzDiamond,syncHexzDiamond} from '../_lib/hexz-diamonds.js';
import {settleReferralRewards} from '../_lib/referrals.js';
import {isSusId,dispatchSus} from '../_lib/super-sus-delivery.js';
import {isBloodId,dispatchBlood} from '../_lib/blood-strike-delivery.js';
import {isMobileId} from '../_lib/mobile-legends-checkout.js';
import {dispatchMobile,syncMobile} from '../_lib/mobile-legends-delivery.js';
import {maintenanceEnabled} from '../_lib/maintenance.js';
import {isOwner} from '../_lib/admin-access.js';
import {catalog} from './catalog.js';
const BASE='https://cirustore-api.cirustore-api.workers.dev/v1';
const MESSAGE='Gracias por tu compra en TheNabijoStore. Disfruta tu regalo y vuelve pronto.';
const ALLOWED_ORIGINS=new Set(['https://thenabijo.pages.dev','https://thenabijostore.com']);
// Official CiruStore gift-message contract, confirmed by the provider documentation.
const GIFT_PRODUCTS=new Set(['crate','token','pase-booyah','mx1','mx2','mx3','mx4','mx5','mx6']);
const MAXEO_COST={mx1:9000,mx2:9840,mx3:9440,mx4:8720,mx5:7280,mx6:4880};
function messageConfigured(){return MESSAGE.length>0&&MESSAGE.length<=100&&/^[A-Za-z0-9 .,]+$/.test(MESSAGE)}
function enabled(env){return env.CIRU_DISPATCH_ENABLED==='true'&&messageConfigured()}
function giftPayload(productId,cantidad,playerId,referencia){
 if(!GIFT_PRODUCTS.has(productId)||!messageConfigured())throw Error('Producto o mensaje de regalo no admitido');
 return {productId,cantidad,playerId,referencia,mensajeRegalo:MESSAGE};
}

const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const un64=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(s.length/4)*4,'=')),c=>c.charCodeAt(0));
export async function ownerSession(request,env){
 try{if(!env.SESSION_SECRET||env.SESSION_SECRET.length<32||!env.ADMIN_EMAIL)return false;const token=request.headers.get('Cookie')?.split(';').map(x=>x.trim()).find(x=>x.startsWith('session='))?.slice(8);const [p,h,...rest]=token.split('.'),enc=new TextEncoder(),key=await crypto.subtle.importKey('raw',enc.encode(env.SESSION_SECRET),{name:'HMAC',hash:'SHA-256'},false,['verify']);if(rest.length||!await crypto.subtle.verify('HMAC',key,un64(h),enc.encode(p)))return false;const u=JSON.parse(new TextDecoder().decode(un64(p)));return u.exp>Date.now()&&isOwner(env,u)}catch{return false}
}
async function ciru(env,path,body,timeout=25000){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeout);
 try{const r=await fetch(BASE+path,{method:body?'POST':'GET',headers:{'X-API-Key':env.CIRU_API_KEY,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined,redirect:'manual',signal:controller.signal});let data;try{data=await r.json()}catch{throw Error('Respuesta no JSON de CiruStore')};if(!r.ok||data?.ok!==true)throw Error('CiruStore rechazó la solicitud (HTTP '+r.status+')');return data}finally{clearTimeout(timer)}
}
// Owner operations monitor: read-only authenticated balance request, no dispatch.
export async function operationsSupplierStatus(env){
 const dispatchConfigured=enabled(env)&&!!env.CIRU_API_KEY;
 const reserveCent=env.CIRU_MIN_BALANCE_CENT===undefined?0:Number(env.CIRU_MIN_BALANCE_CENT);
 if(!env.CIRU_API_KEY)return {ok:false,configured:false,dispatchConfigured,reserveCent};
 try{const a=await ciru(env,'/saldo',undefined,5000);return {ok:true,configured:true,dispatchConfigured,reserveCent,saldoCent:a.saldoCent,planActive:a.plan?.activo===true}}catch{return {ok:false,configured:true,dispatchConfigured,reserveCent}}
}
// Global fail-closed gate for new purchases; no browser or administrator session needed.
export async function manualSalesPaused(db){
 await db.prepare("CREATE TABLE IF NOT EXISTS store_sales_pause (id INTEGER PRIMARY KEY CHECK(id=1), paused INTEGER NOT NULL CHECK(paused IN (0,1)))").run();
 const row=await db.prepare("SELECT paused FROM store_sales_pause WHERE id=1").first();
 return row?.paused===1;
}
export async function setManualSalesPaused(db,paused){
 if(typeof paused!=='boolean')throw Error('Estado inválido');
 await manualSalesPaused(db);
 await db.prepare("INSERT INTO store_sales_pause(id,paused) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET paused=excluded.paused").bind(paused?1:0).run();
}
export async function emergencyPaused(db){
 await db.prepare("CREATE TABLE IF NOT EXISTS ciru_emergency_pause (id INTEGER PRIMARY KEY CHECK(id=1), paused INTEGER NOT NULL CHECK(paused IN (0,1)), updated INTEGER NOT NULL)").run();
 const row=await db.prepare("SELECT paused FROM ciru_emergency_pause WHERE id=1").first();
 return row?.paused===1;
}
export async function supplierSalesOpen(env){
 try{
  if(await manualSalesPaused(env.DB)||await emergencyPaused(env.DB))return false;
  const hs=await hexzSettings(env.DB);const results=await Promise.allSettled([ciru(env,'/saldo',undefined,5000),sixo(env,'/me'),hs.mode!=='off'?hexzMarket(env):null]);
   if(results[2].status==='fulfilled'&&results[2].value?.available>0)return true;
  const account=results[0].status==='fulfilled'?results[0].value:null;
  const reserve=env.CIRU_MIN_BALANCE_CENT===undefined?0:Number(env.CIRU_MIN_BALANCE_CENT);
  const me=results[1].status==='fulfilled'?results[1].value:null;
  return (Number.isSafeInteger(reserve)&&reserve>=0&&Number.isSafeInteger(account?.saldoCent)&&account.saldoCent>reserve&&account.plan?.activo===true)||(Number.isFinite(sixoNumber(me?.customer?.balance))&&sixoNumber(me.customer.balance)>0&&me.license?.permissions?.includes('orders:create'));
 }catch{return false}
}
// Read-only provider limits; never expose supplier prices or credentials in the public catalog.
let evoLimitsCache=null;
const DEFAULT_MARGIN=10;
const marginGroup=p=>p.category==='diamonds'?'diamonds':['evo-token','evo-token-1000'].includes(p.sku)?'tokens':p.sku==='evo-crate'?'crates':/^evo-max-/.test(p.sku||'')?'maxeo':'passes';
const groups=['diamonds','tokens','crates','maxeo','passes'];
async function priceSettings(db){await db.prepare('CREATE TABLE IF NOT EXISTS ciru_price_settings (category TEXT PRIMARY KEY, margin INTEGER NOT NULL)').run();const rows=(await db.prepare('SELECT category,margin FROM ciru_price_settings').all()).results;return Object.fromEntries(groups.map(g=>[g,rows.find(r=>r.category===g)?.margin??DEFAULT_MARGIN]));}
export function profitable(cost,sale,margin){return Number.isSafeInteger(cost)&&cost>0&&Number.isSafeInteger(sale)&&sale>0&&cost<sale&&cost<=Math.floor(sale*(100-margin)/100);}

// Accept only unambiguous fixed direct diamond packages, never gift products or region-specific labels.
// Scheduled read-only supplier comparison. Costs are private and sale prices never change here.
export async function monitorDiamondPrices(env,now=Date.now()){
 const db=env.DB;
 if(!env.CIRU_API_KEY||!db)return null;
 const rows=(await db.prepare("SELECT id,name,cents FROM catalog WHERE active=1 ORDER BY id LIMIT 100").all()).results;
 const diamonds=rows.filter(p=>diamondAmount(p.name)).map(p=>({...p,category:'diamonds',unit:false}));
 if(!diamonds.length)return {low:false,increased:false,checked:0};
 const [products,margins]=await Promise.all([evoProviderLimits(env,true),priceSettings(db)]);
 await db.prepare("CREATE TABLE IF NOT EXISTS monitor_diamond_costs (product_id INTEGER PRIMARY KEY,cents INTEGER NOT NULL,previous INTEGER,changed INTEGER)").run();
 const matched=diamonds.map(local=>({local,p:diamondProduct(local,products)})).filter(x=>Number.isSafeInteger(x.p?.precioCent)&&x.p.precioCent>0);
 if(!matched.length)return null;
 await db.batch(matched.map(({local,p})=>db.prepare("INSERT INTO monitor_diamond_costs(product_id,cents) VALUES(?,?) ON CONFLICT(product_id) DO UPDATE SET previous=monitor_diamond_costs.cents,cents=excluded.cents,changed=? WHERE monitor_diamond_costs.cents<>excluded.cents").bind(local.id,p.precioCent,now)));
 const ids=matched.map(x=>x.local.id),history=(await db.prepare("SELECT cents,previous,changed FROM monitor_diamond_costs WHERE product_id IN ("+ids.map(()=>'?').join(',')+")").bind(...ids).all()).results;
 return {checked:matched.length,low:matched.some(({local,p})=>!profitable(p.precioCent,local.cents,local.id===6&&local.cents===12000&&now<Date.parse('2026-12-08T23:30:00-05:00')?Math.min(margins.diamonds,9):margins.diamonds)),increased:history.some(h=>h.previous!==null&&h.cents>h.previous&&h.changed>=now-30*60000)};
}
export function diamondAmount(name){
 const text=String(name||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase().replace(/\s+/g,' ');
 const m=/^(?:diamantes?\s*[:\-]?\s*([0-9][0-9., ]*(?:\s*\+\s*[0-9][0-9., ]*)?)|([0-9][0-9., ]*(?:\s*\+\s*[0-9][0-9., ]*)?)\s*diamantes?)$/.exec(text);
 if(!m)return null;
 const nums=(m[1]||m[2]).split('+').map(v=>v.trim()).map(v=>/^(?:\d+|\d{1,3}(?:[., ]\d{3})+)$/.test(v)?Number(v.replace(/[., ]/g,'')):NaN);
 const n=nums.reduce((a,b)=>a+b,0);return Number.isSafeInteger(n)&&n>0?n:null;
}
export function diamondProduct(local,products){
 const amount=diamondAmount(local.name);if(local.category!=='diamonds'||local.unit||!amount)return null;
 const matches=[...products.values()].filter(p=>!GIFT_PRODUCTS.has(p.id)&&p.porUnidad===false&&p.min<=1&&p.max>=1&&diamondAmount(p.nombre)===amount);
 return matches.length===1?matches[0]:null;
}
export async function publicCatalogAvailability(env,items){
 const diagnostic={status:'check_unavailable'},result={salesOpen:false,limits:null,diamondReady:new Map(),cardReady:new Map(),sixoReady:new Set(),diamondStatus:'check_unavailable'};
 try{
 if(await manualSalesPaused(env.DB)||await emergencyPaused(env.DB)){result.diamondStatus='sales_paused';return result;}
 const [diamonds,products,account,cards]=await Promise.allSettled([diamondAvailability(env,items,diagnostic),sixo(env,'/products'),sixo(env,'/me'),cardAvailability(env,items)]);
 if(cards.status==='fulfilled')result.cardReady=cards.value;
 if(diamonds.status==='fulfilled'){result.diamondReady=diamonds.value;result.diamondStatus=diagnostic.status;}
 if(products.status==='fulfilled'&&account.status==='fulfilled'&&Array.isArray(products.value)&&account.value?.license?.permissions?.includes('orders:create')){
 for(const local of items){const m=sixoSelection(local,local.unit?local.min_qty:1);if(!m)continue;const p=products.value.find(x=>x.id===m.id);
 if(sixoProductReady(p,account.value,m))result.sixoReady.add(local.id);}
 }
 if(items.some(local=>!isBooyah(local)&&!result.sixoReady.has(local.id)&&!!sixoSelection(local,1))&&await sixoBackupEnabled(env.DB)&&env.CIRU_API_KEY&&enabled(env)){
 try{const [p,a]=await Promise.all([evoProviderLimits(env),ciru(env,'/saldo',undefined,5000)]);
 for(const local of items){if(isBooyah(local)||result.sixoReady.has(local.id)||!sixoSelection(local,1))continue;const qty=local.unit?local.min_qty:1;if(await backupQuote(env,local,qty,local.cents*qty,p,a))result.sixoReady.add(local.id);}
 }catch{}
 }
 result.salesOpen=result.diamondReady.size>0||result.sixoReady.size>0||result.cardReady.size>0;
 }catch{}return result;
}
export async function diamondAvailability(env,items,diagnostic){
 const result=new Map();const status=value=>{if(diagnostic)diagnostic.status=value};status('not_confirmed');
 if(env.YAPE_CHECKOUT_ENABLED!=='true'){status('payment_unavailable');return result;}
 try{
 const settings=await hexzSettings(env.DB),margins=await priceSettings(env.DB);
 const hexzItems=items.filter(p=>p.category==='diamonds'&&!p.unit&&routesHexz(settings,diamondAmount(p.name)));
 const pricePaused=new Set();
 if(hexzItems.length){
  try{const check=await hexzMarketCheck(env),market=check.market;status(check.status);for(const local of hexzItems){const amount=diamondAmount(local.name);if(hexzDiamondPriceExceeded(market,amount)){pricePaused.add(local.id);continue}const p=hexzQuote(market,amount,settings.rate,local.cents,margins.diamonds);if(p&&(!local.promoNoCashback||p.precioCent<local.cents))result.set(local.id,p)}}catch{}
 }
 // For the two owner-requested packages, check CiruStore only before order creation
 // when Hexz has no valid quote. Never retry an already submitted order on another provider.
 const remaining=items.filter(p=>p.category==='diamonds'&&!p.unit&&!result.has(p.id)&&!pricePaused.has(p.id)&&(!routesHexz(settings,diamondAmount(p.name))||((p.id===4&&diamondAmount(p.name)===1166)||(p.id===6&&diamondAmount(p.name)===6160))));
 if(remaining.length&&enabled(env)){
  try{const [products,account]=await Promise.all([evoProviderLimits(env,true),ciru(env,'/saldo',undefined,5000)]);
  for(const local of remaining){const p=diamondProduct(local,products);if(p&&profitable(p.precioCent,local.cents,local.promoNoCashback?0:local.id===6&&local.cents===12000&&Date.now()<Date.parse('2026-12-08T23:30:00-05:00')?Math.min(margins.diamonds,9):margins.diamonds)&&Number.isSafeInteger(account.saldoCent)&&account.saldoCent>=p.precioCent&&account.plan?.activo===true)result.set(local.id,p)}}catch{}
 }
 }catch{status('check_unavailable')}if(diagnostic?.status==='verified')status(result.size?'available':'not_confirmed');return result;
}
export async function diamondCheckout(env,local,total){
 const p=(await diamondAvailability(env,[{...local,cents:total}])).get(local.id);
 return p?{providerId:p.id,amount:diamondAmount(local.name),maxCost:total}:null;
}
export function directDiamondPayload(productId,playerId,referencia){return {productId,cantidad:1,playerId,referencia};}

export async function evoProviderLimits(env,fresh=false){
 if(!env.CIRU_API_KEY)throw Error('Proveedor no configurado');
 if(!fresh&&evoLimitsCache&&evoLimitsCache.expires>Date.now())return evoLimitsCache.products;
 const data=await ciru(env,'/productos',undefined,5000);
 if(!Array.isArray(data.productos))throw Error('Catálogo del proveedor inválido');
 const products=new Map();
 for(const p of data.productos){if(typeof p.id==='string'&&p.id.length>0&&p.id.length<=200&&Number.isSafeInteger(p.min)&&p.min>0&&Number.isSafeInteger(p.max)&&p.max>=p.min&&typeof p.porUnidad==='boolean'&&Number.isSafeInteger(p.precioCent)&&p.precioCent>0)products.set(p.id,p);}
 evoLimitsCache={products,expires:Date.now()+30000};return products;
}
function isBooyah(local){return local.category==='passes'&&!local.unit&&/^pase\s+booyah$/i.test(String(local.name||'').trim())}
export function evoSelection(local,quantity){
 if(local.sku==='evo-token-1000')return {id:'token',quantity:1000,unit:true};
 if(isBooyah(local))return {id:'pase-booyah',quantity:1,unit:false};
 if(local.sku==='evo-token'||local.sku==='evo-crate')return {id:local.sku==='evo-crate'?'crate':'token',quantity,unit:true};
 const match=/^evo-max-([1-6])-7$/.exec(local.sku||'');
 if(match)return {id:'mx'+match[1],quantity:1,unit:false};
 return null;
}
export async function checkEvoCheckout(env,local,quantity,total,ownStockOnly=false){
 const selection=evoSelection(local,quantity);if(!selection)return null;
 if(sixoSelection(local,quantity)){try{await sixoCheck(env,local,quantity);return null}catch{if(!ownStockOnly&&await backupAvailable(env,local,quantity,total))return null;return 'Producto temporalmente no disponible en Sixolabs ni en su respaldo.';}}
 try{
  if(!enabled(env))return 'Envíos temporalmente no disponibles.';
  const p=(await evoProviderLimits(env,true)).get(selection.id);
  if(!p||p.porUnidad!==selection.unit)return 'Producto temporalmente no disponible.';
  if(!Number.isSafeInteger(selection.quantity)||selection.quantity<p.min||selection.quantity>p.max)return local.unit?'Selecciona entre '+p.min+' y '+p.max+' unidades.':'Este paquete no está disponible temporalmente.';
  const cost=p.porUnidad?p.precioCent*selection.quantity:p.precioCent;
  if(!profitable(cost,total,(await priceSettings(env.DB))[marginGroup(local)])||(Object.hasOwn(MAXEO_COST,selection.id)&&cost>MAXEO_COST[selection.id]))return 'Producto temporalmente no disponible. Contacta a soporte.';
  const account=await ciru(env,'/saldo',undefined,5000);
  if(!Number.isSafeInteger(account.saldoCent)||account.saldoCent<cost||account.plan?.activo!==true)return 'Producto temporalmente no disponible. No realices pagos todavía.';
  return null;
 }catch{return 'No se pudo verificar la disponibilidad. No realices pagos todavía.'}
}
export async function onRequest({request,env}){
 if(!ALLOWED_ORIGINS.has(new URL(request.url).origin)||!await ownerSession(request,env))return json({error:'Acceso restringido'},403);
 if(!env.DB||!env.CIRU_API_KEY)return json({error:'Falta DB o CIRU_API_KEY'},503);
 try{
  await env.DB.batch([
   env.DB.prepare("CREATE TABLE IF NOT EXISTS ciru_mapping (product_id INTEGER PRIMARY KEY, provider_id TEXT NOT NULL, quantity INTEGER NOT NULL CHECK(quantity>0), max_cost INTEGER NOT NULL CHECK(max_cost>0))"),
   env.DB.prepare("CREATE TABLE IF NOT EXISTS ciru_dispatch (order_id TEXT PRIMARY KEY, reference TEXT NOT NULL UNIQUE, provider_id TEXT NOT NULL, quantity INTEGER NOT NULL, state TEXT NOT NULL, remote_id TEXT, remote_state TEXT, updated INTEGER NOT NULL)")
  ]);
  const eligible=(await catalog(env.DB)).filter(p=>p.active===1&&['passes','evo','diamonds'].includes(p.category));
  const q=new URL(request.url).searchParams;
  if(request.method==='GET'){
   const view=q.get('view')||'setup';
   if(view==='message-preview'){
    return json({test:true,providerCalled:false,field:'mensajeRegalo',fieldConfigured:messageConfigured(),message:MESSAGE,payload:giftPayload('crate',100,'123456789','thenabijo-ejemplo-no-enviar')});
   }
   if(view==='readiness'){
    const autoYape=env.YAPE_CHECKOUT_ENABLED==='true'&&env.YAPE_AUTO_ENABLED!=='false'&&typeof env.YAPE_WEBHOOK_SECRET==='string'&&env.YAPE_WEBHOOK_SECRET.length>=32;
    const [products,account]=await Promise.all([evoProviderLimits(env),ciru(env,'/saldo',undefined,5000)]);
    const planActive=account.plan?.activo===true,balanceCent=account.saldoCent;
    const checks=['evo-token','evo-crate',...Array.from({length:6},(_,i)=>'evo-max-'+(i+1)+'-7')].map(sku=>{
      const local=eligible.find(x=>x.sku===sku),sel=evoSelection({sku},1),p=products.get(sel.id);
      const min=p?.min??null,max=p?.max??null,qty=sel.unit?min:1,costCent=p&&qty?p.precioCent*qty:null,saleCent=local&&qty?local.cents*qty:null;
      const ready=!!local&&!!p&&p.porUnidad===sel.unit&&Number.isSafeInteger(qty)&&qty>=p.min&&qty<=p.max&&Number.isSafeInteger(costCent)&&costCent>0&&Number.isSafeInteger(saleCent)&&costCent<=saleCent&&(!Object.hasOwn(MAXEO_COST,sel.id)||costCent<=MAXEO_COST[sel.id])&&Number.isSafeInteger(balanceCent)&&balanceCent>=costCent&&planActive&&enabled(env);
      return {sku,producto:local?.name||sku,providerId:sel.id,min,max,costoMinimoCent:costCent,ventaMinimaCent:saleCent,listo:ready};
    });
    for(const local of eligible.filter(isBooyah)){
      const p=products.get('pase-booyah'),cost=p?.precioCent??null;
      checks.push({sku:local.sku||null,producto:local.name,providerId:p?.id??null,min:p?.min??null,max:p?.max??null,costoMinimoCent:cost,ventaMinimaCent:local.cents,listo:!!p&&p.porUnidad===false&&p.min<=1&&p.max>=1&&cost<=local.cents&&Number.isSafeInteger(balanceCent)&&balanceCent>=cost&&planActive&&enabled(env),motivo:!p?'Pase no confirmado en catálogo':null});
    }
    for(const local of eligible.filter(x=>x.category==='diamonds')){
      const p=diamondProduct(local,products),cost=p?.precioCent??null;
      checks.push({sku:local.sku||null,producto:local.name,providerId:p?.id??null,min:1,max:1,costoMinimoCent:cost,ventaMinimaCent:local.cents,listo:!!p&&cost<=local.cents&&Number.isSafeInteger(balanceCent)&&balanceCent>=cost&&planActive&&enabled(env),motivo:!p?'Sin coincidencia exacta y única en catálogo':null});
    }
    return json({sinCompras:true,yapeHabilitado:env.YAPE_CHECKOUT_ENABLED==='true',verificacionAutomaticaConfigurada:autoYape,enviosHabilitados:enabled(env),planActivo:planActive,saldoCent:balanceCent,productos:checks,listo:autoYape&&checks.every(p=>p.listo),nota:'Verificación de configuración y disponibilidad actual. No realiza pagos ni envíos. No confirma recepción de notificaciones reales.'});
   }
   if(view==='price-control'){
    const margins=await priceSettings(env.DB),products=await evoProviderLimits(env,true);
    await env.DB.prepare('CREATE TABLE IF NOT EXISTS ciru_price_seen (product_id TEXT PRIMARY KEY, cents INTEGER NOT NULL, previous INTEGER, changed INTEGER)').run();
    for(const p of products.values())await env.DB.prepare('INSERT INTO ciru_price_seen(product_id,cents) VALUES(?,?) ON CONFLICT(product_id) DO UPDATE SET previous=ciru_price_seen.cents,cents=excluded.cents,changed=? WHERE ciru_price_seen.cents<>excluded.cents').bind(p.id,p.precioCent,Date.now()).run();
    const seen=(await env.DB.prepare('SELECT * FROM ciru_price_seen').all()).results;
    const rows=eligible.filter(x=>x.category==='diamonds'||evoSelection(x,1)).map(x=>{const sel=evoSelection(x,1),p=sel?products.get(sel.id):diamondProduct(x,products),g=marginGroup(x),cost=p?.precioCent??null,valid=!!p&&p.porUnidad===!!x.unit&&(x.unit||p.min<=1&&p.max>=1),history=seen.find(z=>z.product_id===p?.id);return {id:x.id,name:x.name,group:g,unit:!!x.unit,sale:x.cents,cost,previous:history?.previous??null,changed:history?.changed??null,margin:margins[g],minimum:cost===null?null:Math.max(cost+1,Math.ceil(cost*100/(100-margins[g]))),allowed:valid&&profitable(cost,x.cents,margins[g])&&(!sel||!Object.hasOwn(MAXEO_COST,sel.id)||cost<=MAXEO_COST[sel.id])};});
    return json({ok:true,margins,rows,checked:Date.now()});
   }
   if(view==='products')return json(await ciru(env,'/productos'));
   if(view==='balance')return json(await ciru(env,'/saldo'));
   if(view==='movements')return json(await ciru(env,'/movimientos'));
   if(view==='status'){
    const id=q.get('orderId')||'',row=await env.DB.prepare('SELECT * FROM ciru_dispatch WHERE order_id=?').bind(id).first();
    if(!row?.remote_id)return json({error:'No existe identificador confirmado en el proveedor. Reconciliar por referencia antes de repetir.'},409);
    return json(await syncDelivery(env,id));
   }
   const mappings=(await env.DB.prepare('SELECT * FROM ciru_mapping').all()).results;
   const exists=await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='yape_orders'").first();
   await recoverySchema(env.DB);
   const paid=exists?(await env.DB.prepare("SELECT o.id,o.product_id,o.product_name,o.player_id,o.cents,d.state,d.remote_id,d.reference,r.error AS dispatch_error,r.attempted AS last_attempt FROM yape_orders o LEFT JOIN ciru_dispatch d ON d.order_id=o.id LEFT JOIN ciru_recovery r ON r.order_id=o.id WHERE o.status='paid' AND o.product_id>0 ORDER BY o.created DESC LIMIT 100").all()).results:[];
   const emergency=await emergencyPaused(env.DB);
   const syncTable=await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='ciru_sync_health'").first();
   const syncHealth=syncTable?await env.DB.prepare('SELECT started,finished,checked,delivered,errors FROM ciru_sync_health WHERE id=1').first():null;
   const heartbeatTable=await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='yape_heartbeat'").first();
   const heartbeat=heartbeatTable?await env.DB.prepare('SELECT received FROM yape_heartbeat WHERE id=1').first():null;
   const queueHealth=await env.DB.prepare('SELECT finished,checked,delivered,errors FROM ciru_queue_health WHERE id=1').first();
   return json({syncConfigured:typeof env.CIRU_SYNC_SECRET==='string'&&env.CIRU_SYNC_SECRET.length>=32,syncHealth,heartbeat:heartbeat?.received??null,queueHealth,message:MESSAGE,emergencyPaused:emergency,live:enabled(env)&&!emergency,messageConfigured:messageConfigured(),eligible:eligible.map(({id,name,cents,category,unit,min_qty,max_qty,sku})=>({id,name,cents,category,unit,min_qty,max_qty,sku,bundleQty:/^evo-max-[1-6]-7$/.test(sku||'')?min_qty:null})),mappings,paid});
  }
  if(request.method!=='POST'||request.headers.get('Origin')!==new URL(request.url).origin)return json({error:'Solicitud no autorizada'},403);
  const raw=await request.text();if(raw.length>4000)return json({error:'Solicitud demasiado larga'},400);
  const b=JSON.parse(raw);
  if(b.action==='emergency-pause'){
   if(typeof b.paused!=='boolean'||b.confirmed!==true)return json({error:'Confirma el cambio de seguridad.'},400);
   await emergencyPaused(env.DB);
   await env.DB.prepare("INSERT INTO ciru_emergency_pause(id,paused,updated) VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET paused=excluded.paused,updated=excluded.updated").bind(b.paused?1:0,Date.now()).run();
   return json({ok:true,emergencyPaused:b.paused});
  }
  if(b.action==='price-settings'){
   if(!b.margins||groups.some(g=>!Number.isInteger(b.margins[g])||b.margins[g]<0||b.margins[g]>40))return json({error:'Margen inválido (0–40%)'},400);
   await priceSettings(env.DB);await env.DB.batch(groups.map(g=>env.DB.prepare('INSERT INTO ciru_price_settings VALUES(?,?) ON CONFLICT(category) DO UPDATE SET margin=excluded.margin').bind(g,b.margins[g])));return json({ok:true});
  }
  if(b.action==='map'){
   const p=eligible.find(x=>x.id===b.productId);
   if(!p||p.category==='diamonds'||isBooyah(p)||p.unit||p.sku==='evo-token-1000'||/^evo-max-[1-6]-7$/.test(p.sku||'')||typeof b.providerId!=='string'||!GIFT_PRODUCTS.has(b.providerId)||!Number.isSafeInteger(b.quantity)||b.quantity<1||b.quantity>10000||!Number.isSafeInteger(b.maxCost)||b.maxCost<1||b.maxCost>p.cents)return json({error:'Mapeo o límite de costo inválido'},400);
   await env.DB.prepare("INSERT INTO ciru_mapping VALUES(?,?,?,?) ON CONFLICT(product_id) DO UPDATE SET provider_id=excluded.provider_id,quantity=excluded.quantity,max_cost=excluded.max_cost").bind(p.id,b.providerId,b.quantity,b.maxCost).run();
   return json({ok:true});
  }
  if(b.action==='recover-pending'){await recoverPendingOrders(env);return json({ok:true});}
  if(b.action==='dispatch'){
   if(!enabled(env))return json({error:'Envíos deshabilitados por configuración o mensaje personalizado inválido.'},409);
   if(b.confirmed!==true||typeof b.orderId!=='string'||!/^[a-f0-9-]{36}$/i.test(b.orderId))return json({error:'Confirma el envío del pedido pagado.'},400);
   return await dispatchPaidOrder(env,b.orderId);
  }
  return json({error:'Acción no disponible'},400);
 }catch(e){return json({error:e?.name==='AbortError'?'CiruStore no respondió a tiempo.':'No se pudo completar la operación de CiruStore.'},502)}
}

// Internal server-only dispatch; callers must authorize the action before calling.
export async function recoverySchema(db){
 await db.batch([
  db.prepare("CREATE TABLE IF NOT EXISTS ciru_recovery (order_id TEXT PRIMARY KEY, attempted INTEGER NOT NULL, error TEXT NOT NULL)"),
  db.prepare("CREATE TABLE IF NOT EXISTS ciru_queue_health (id INTEGER PRIMARY KEY CHECK(id=1), finished INTEGER NOT NULL, checked INTEGER NOT NULL, delivered INTEGER NOT NULL, errors INTEGER NOT NULL)"),
  db.prepare("CREATE TABLE IF NOT EXISTS ciru_dispatch (order_id TEXT PRIMARY KEY, reference TEXT NOT NULL UNIQUE, provider_id TEXT NOT NULL, quantity INTEGER NOT NULL, state TEXT NOT NULL, remote_id TEXT, remote_state TEXT, updated INTEGER NOT NULL)"),
 db.prepare("CREATE INDEX IF NOT EXISTS ciru_dispatch_pending_v2 ON ciru_dispatch(updated,order_id) WHERE state='submitted' AND remote_id IS NOT NULL"),
 db.prepare("CREATE INDEX IF NOT EXISTS ciru_dispatch_hexz_review_v1 ON ciru_dispatch(updated,order_id) WHERE state='needs_review' AND remote_id IS NOT NULL"),
 db.prepare("CREATE INDEX IF NOT EXISTS ciru_recovery_attempted_v2 ON ciru_recovery(attempted,order_id)")
 ]);
 // Queue the delivery atomically with payment confirmation, before any external call.
 const orders=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='yape_orders'").first();
 if(orders){await db.prepare("CREATE TRIGGER IF NOT EXISTS ff_rd_no_auto_recovery_v1 AFTER INSERT ON ciru_recovery WHEN EXISTS(SELECT 1 FROM yape_orders WHERE id=NEW.order_id AND product_id BETWEEN 950001 AND 950006) BEGIN DELETE FROM ciru_recovery WHERE order_id=NEW.order_id; END").run();
 await db.prepare("CREATE TRIGGER IF NOT EXISTS ciru_enqueue_paid_v1 AFTER UPDATE OF status,payment_id ON yape_orders WHEN OLD.payment_id IS NULL AND NEW.payment_id IS NOT NULL AND NEW.status='paid' AND NEW.product_id>0 BEGIN INSERT OR IGNORE INTO ciru_recovery(order_id,attempted,error) VALUES(NEW.id,CAST(strftime('%s','now') AS INTEGER)*1000,'Pago confirmado; envío automático en cola.'); END").run();}
}
export async function dispatchPaidOrder(env,orderId){
 let response;try{response=await dispatchPaidOrderCore(env,orderId)}catch(e){console.error('Ciru dispatch failed before result',e?.name);response=json({error:'No se pudo iniciar el envío automático. Se conserva el pedido pagado.'},502)}
 if(env.DB&&typeof orderId==='string'&&/^[a-f0-9-]{36}$/i.test(orderId)){
  try{await recoverySchema(env.DB);if(response.ok){await env.DB.prepare('DELETE FROM ciru_recovery WHERE order_id=?').bind(orderId).run();}else{
   const data=await response.clone().json();
   await env.DB.prepare("INSERT INTO ciru_recovery(order_id,attempted,error) SELECT id,?,? FROM yape_orders WHERE id=? AND status='paid' AND product_id>0 AND product_id NOT BETWEEN 950001 AND 950006 ON CONFLICT(order_id) DO UPDATE SET attempted=excluded.attempted,error=excluded.error").bind(Date.now(),String(data.error||'Envío pendiente').slice(0,300),orderId).run();
  }}catch(e){console.error('Ciru recovery audit failed',e?.name)}
 }
 return response;
}
// Only retry orders created with the new recovery audit, never historical/manual orders without evidence.
// Only explicit pre-acceptance rejects are retryable; never retry a timeout or a remote order.
const safeSixoPassReject=(alias='d')=>alias+".state='sixo_rejected' AND "+alias+".reference='sixo-'||"+alias+".order_id AND "+alias+".provider_id='cmxall00j3gf42enxdqit3lcz' AND "+alias+".quantity=1 AND "+alias+".remote_id IS NULL AND "+alias+".remote_state IN ('OUT_OF_STOCK','PRODUCT_UNAVAILABLE','INSUFFICIENT_BALANCE')";
const recoverableDispatch="(o.product_id NOT BETWEEN 950001 AND 950006 AND (NOT EXISTS(SELECT 1 FROM ciru_dispatch d WHERE d.order_id=o.id) OR (lower(trim(o.product_name))='pase booyah' AND EXISTS(SELECT 1 FROM ciru_dispatch d WHERE d.order_id=o.id AND "+safeSixoPassReject()+"))))";
export async function recoverPaidOrder(env,orderId){
 if(!env.DB||typeof orderId!=='string'||!/^[a-f0-9-]{36}$/i.test(orderId))return false;
 if(await emergencyPaused(env.DB)||await maintenanceEnabled(env.DB))return false;
 await recoverySchema(env.DB);
 const table=await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='ciru_dispatch'").first();
 if(!table)return false;
 const now=Date.now();
 const claim=await env.DB.prepare("UPDATE ciru_recovery SET attempted=? WHERE order_id=? AND attempted<=? AND EXISTS(SELECT 1 FROM yape_orders o WHERE o.id=ciru_recovery.order_id AND o.status='paid' AND o.product_id>0 AND o.payment_id IS NOT NULL AND "+recoverableDispatch+")").bind(now,orderId,now-60000).run();
 if(claim.meta.changes!==1)return false;
 await dispatchPaidOrder(env,orderId);return true;
}
// Owner-targeted pass diagnosis; no new charge, no override of uncertain dispatches.
export async function inspectPaidPass(env,id){
 if(!env.DB||typeof id!=='string'||!/^[a-f0-9-]{36}$/i.test(id))return null;
 await recoverySchema(env.DB);
 const row=await env.DB.prepare("SELECT o.id,o.status,o.player_id,o.cents,o.payment_id IS NOT NULL AS paid,d.state,d.remote_id,d.remote_state,d.reference,r.attempted,r.error,CASE WHEN "+recoverableDispatch+" THEN 1 ELSE 0 END AS safe_dispatch FROM yape_orders o LEFT JOIN ciru_dispatch d ON d.order_id=o.id LEFT JOIN ciru_recovery r ON r.order_id=o.id WHERE o.id=? AND o.product_id>0 AND lower(trim(o.product_name))='pase booyah'").bind(id).first();
 if(!row)return null;
 const rejected=row.state==='sixo_rejected'&&row.safe_dispatch===1;
 return {...row,retryable:row.status==='paid'&&row.paid===1&&row.safe_dispatch===1&&(row.attempted!=null||rejected),syncable:row.status==='paid'&&row.paid===1&&!!row.remote_id&&row.reference==='sixo-'+id&&['submitted','needs_review'].includes(row.state)};
}
export async function recoverSpecificPass(env,id){
 const row=await inspectPaidPass(env,id);
 if(!row)return json({error:'No se encontró el pase indicado.'},404);
 if(row.status==='delivered')return json({ok:true,status:'delivered'});
 if(row.syncable){await syncDelivery(env,id);return json({ok:true,order:await inspectPaidPass(env,id)});}
 if(!row.retryable)return json({error:'No existe evidencia suficiente para repetir este envío. Revisa la referencia en Sixolabs.',order:row},409);
 if(await emergencyPaused(env.DB)||await maintenanceEnabled(env.DB))return json({error:'Envíos suspendidos por mantenimiento o seguridad.'},409);
 if(row.state==='sixo_rejected')await env.DB.prepare("INSERT OR IGNORE INTO ciru_recovery(order_id,attempted,error) SELECT order_id,updated,'Rechazo explícito de Sixolabs' FROM ciru_dispatch d WHERE order_id=? AND "+safeSixoPassReject()).bind(id).run();
 const attempted=await recoverPaidOrder(env,id);
 return json({ok:true,attempted,order:await inspectPaidPass(env,id)});
}
export async function recoverPendingOrders(env,limit=2){
 if(!env.DB)return 0;
 if(await emergencyPaused(env.DB))return 0;
 await recoverySchema(env.DB);
 const exists=await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='ciru_dispatch'").first();
 if(!exists)return;
 // Restore the queue only for documented, definitively rejected pass requests.
 await env.DB.prepare("INSERT OR IGNORE INTO ciru_recovery(order_id,attempted,error) SELECT o.id,d.updated,'Sixolabs rechazó sin aceptar; pendiente de stock.' FROM ciru_dispatch d JOIN yape_orders o ON o.id=d.order_id WHERE o.status='paid' AND o.payment_id IS NOT NULL AND o.product_id>0 AND lower(trim(o.product_name))='pase booyah' AND "+safeSixoPassReject()).run();
 const rows=(await env.DB.prepare("SELECT r.order_id FROM ciru_recovery r JOIN yape_orders o ON o.id=r.order_id WHERE o.status='paid' AND o.payment_id IS NOT NULL AND o.product_id>0 AND "+recoverableDispatch+" AND r.attempted<=? ORDER BY r.attempted,r.order_id LIMIT ?").bind(Date.now()-60000,Math.max(1,Math.min(2,limit))).all()).results;
 let attempted=0;for(const row of rows)if(await recoverPaidOrder(env,row.order_id))attempted++;return attempted;
}
// Server-side authenticated heartbeat; never sends an order with a previous provider claim.
export async function processSupplierQueue(env,{reconcileOnly=false,recoveryLimit=2}={}){
 if(!env.DB)throw Error('Base de datos no disponible');
 await recoverySchema(env.DB);
 // A stopped invocation after the unique claim is ambiguous: never resend it.
 await env.DB.prepare("UPDATE ciru_dispatch SET state='needs_review',updated=? WHERE state='sending' AND remote_id IS NULL AND updated<=?").bind(Date.now(),Date.now()-120000).run();
 // Read-only delivery reconciliation is safe even if new sales have been disabled.
 const pending=(await env.DB.prepare("SELECT d.order_id FROM ciru_dispatch d JOIN yape_orders o ON o.id=d.order_id WHERE o.status='paid' AND o.payment_id IS NOT NULL AND d.remote_id IS NOT NULL AND d.state='submitted' AND d.updated<=? ORDER BY d.updated,d.order_id LIMIT 8").bind(Date.now()-20000).all()).results;
 const late=(await env.DB.prepare("SELECT d.order_id FROM ciru_dispatch d JOIN yape_orders o ON o.id=d.order_id WHERE o.product_id BETWEEN 910001 AND 910006 AND d.state='delivered' AND d.remote_id IS NOT NULL AND o.created>=? AND d.updated<=? ORDER BY d.updated LIMIT 2").bind(Date.now()-7*86400000,Date.now()-300000).all()).results;
 // Recheck a bounded set of previously submitted Hexz orders with known remote IDs.
 // Do not resend or relax the dedicated Roblox partial-delivery rules.
 const review=(await env.DB.prepare("SELECT d.order_id FROM ciru_dispatch d JOIN yape_orders o ON o.id=d.order_id WHERE o.status='paid' AND o.product_id>0 AND o.payment_id IS NOT NULL AND d.remote_id IS NOT NULL AND d.state='needs_review' AND d.reference='hexz-'||d.order_id AND d.provider_id LIKE 'hexz:%' AND o.product_id NOT BETWEEN 910001 AND 910006 AND d.updated<=? ORDER BY d.updated,d.order_id LIMIT 2").bind(Date.now()-120000).all()).results;
 pending.push(...review,...late);
 let recoveryError=0,recoveryAttempted=0;const recovery=reconcileOnly?Promise.resolve():recoverPendingOrders(env,recoveryLimit).then(n=>{recoveryAttempted=n||0}).catch(e=>{recoveryError=1;console.error('Ciru recovery failed',e?.name)});
 const results=[];
 for(let i=0;i<pending.length;i+=4)results.push(...await Promise.allSettled(pending.slice(i,i+4).map(row=>syncDelivery(env,row.order_id))));
 await recovery;
 let referralRewards=0;try{referralRewards=await settleReferralRewards(env.DB)}catch(e){console.error('Referral settlement failed',e?.name)}
 const summary={referralRewards,recoveryAttempted,queued:pending.length,checked:results.filter(x=>x.status==='fulfilled'&&x.value.checked).length,delivered:results.filter(x=>x.status==='fulfilled'&&x.value.checked&&x.value.state==='delivered').length,errors:recoveryError+results.filter(x=>x.status==='rejected').length};
 if(!reconcileOnly)await env.DB.prepare('INSERT INTO ciru_queue_health(id,finished,checked,delivered,errors) VALUES(1,?,?,?,?) ON CONFLICT(id) DO UPDATE SET finished=excluded.finished,checked=excluded.checked,delivered=excluded.delivered,errors=excluded.errors').bind(Date.now(),summary.checked,summary.delivered,summary.errors).run();
 return summary;
}

export async function sixoBackupEnabled(db){
 await db.prepare("CREATE TABLE IF NOT EXISTS sixo_backup_settings (id INTEGER PRIMARY KEY CHECK(id=1), enabled INTEGER NOT NULL CHECK(enabled IN (0,1)))").run();
 const row=await db.prepare("SELECT enabled FROM sixo_backup_settings WHERE id=1").first();
 return row?.enabled!==0;
}
export async function setSixoBackup(db,enabled){
 await sixoBackupEnabled(db);
 await db.prepare("INSERT INTO sixo_backup_settings(id,enabled) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET enabled=excluded.enabled").bind(enabled?1:0).run();
}
async function backupQuote(env,local,qty,total,products,account){
 if(!env.CIRU_API_KEY||!enabled(env)||!await sixoBackupEnabled(env.DB))return null;
 const m=evoSelection(local,qty);if(!m)return null;
 const p=products?.get(m.id);if(!p||p.porUnidad!==m.unit||m.quantity<p.min||m.quantity>p.max)return null;
 if(local.unit&&(qty<local.min_qty||qty>local.max_qty))return null;
 if(/^evo-max-/.test(local.sku||'')&&(!Number.isSafeInteger(local.min_qty)||local.min_qty!==local.max_qty))return null;
 const cost=p.porUnidad?p.precioCent*m.quantity:p.precioCent;
 if(!Number.isSafeInteger(cost)||cost<=0||cost>=total||(Object.hasOwn(MAXEO_COST,m.id)&&cost>MAXEO_COST[m.id]))return null;
 if(!Number.isSafeInteger(account?.saldoCent)||account.saldoCent<cost||account.plan?.activo!==true)return null;
 return {cost};
}
async function backupAvailable(env,local,qty,total){
 try{const [products,account]=await Promise.all([evoProviderLimits(env,true),ciru(env,'/saldo',undefined,5000)]);return !!await backupQuote(env,local,qty,total,products,account)}catch{return false}
}
const SIXO_BASE='https://api.sixolabs.com/v1';
const SIXO_IDS={pass:'cmxall00j3gf42enxdqit3lcz',token:'cmxaln91r3ggs2enxnk22tjgw',crate:'cmxaloajp3gi42enx063izhw0'};
function sixoSelection(local,qty){
 if(local.sku==='evo-token-1000')return {id:SIXO_IDS.token,quantity:1000};
 if(isBooyah(local))return {id:SIXO_IDS.pass,quantity:1};
 if(local.sku==='evo-token'||local.sku==='evo-crate')return {id:local.sku==='evo-token'?SIXO_IDS.token:SIXO_IDS.crate,quantity:qty};
 if(/^evo-max-[1-6]-7$/.test(local.sku||''))return {id:SIXO_IDS.token,quantity:local.min_qty};
 return null;
}
async function sixo(env,path,body){
 if(!env.SIXOLABS_API_KEY||String(env.SIXOLABS_API_URL||'').replace(/\/$/,'')!==SIXO_BASE)throw Error('Sixolabs no configurado');
 const c=new AbortController(),timer=setTimeout(()=>c.abort(),body?25000:8000);
 try{const r=await fetch(SIXO_BASE+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+env.SIXOLABS_API_KEY,'Content-Type':'application/json',Accept:'application/json'},body:body?JSON.stringify(body):undefined,redirect:'manual',signal:c.signal});if(r.status>=300&&r.status<400)throw Error('SIXO_PROVIDER_REDIRECT');const j=await r.json();if(!r.ok||j.status!==true){const err=Error(typeof j?.error==='string'&&/^[A-Z_]+$/.test(j.error)?j.error:'SIXO_PROVIDER_ERROR');err.safeReject=body&&j?.status===false&&((r.status===402&&err.message==='INSUFFICIENT_BALANCE')||(r.status===409&&['OUT_OF_STOCK','PRODUCT_UNAVAILABLE'].includes(err.message)));throw err}return j.data;}finally{clearTimeout(timer)}
}
function sixoNumber(v){return typeof v==='number'||(typeof v==='string'&&v.trim()!==''&&/^\d+(\.\d+)?$/.test(v.trim()))?Number(v):NaN}
function sixoProductReady(p,me,m){
 return !!p&&p.available===true&&p.reservation?.only!==true&&Array.isArray(p.fields)&&!p.fields.some(x=>x.required&&x.type!=='GAME_ACCOUNT')&&m.quantity>=sixoNumber(p.purchase?.min??1)&&(p.purchase?.max==null||m.quantity<=sixoNumber(p.purchase.max))&&Number.isFinite(sixoNumber(p.price))&&sixoNumber(p.price)>0&&Number.isFinite(sixoNumber(me?.customer?.balance))&&sixoNumber(me.customer.balance)+1e-8>=sixoNumber(p.price)*m.quantity&&me.license?.permissions?.includes('orders:create');
}
export async function operationsSixoStatus(env){
 const configured=!!env.SIXOLABS_API_KEY&&String(env.SIXOLABS_API_URL||'').replace(/\/$/,'')===SIXO_BASE;
 if(!configured)return {configured:false,ok:false};
 try{
  const [products,me]=await Promise.all([sixo(env,'/products'),sixo(env,'/me')]);
  if(!Array.isArray(products)||!me?.license)return {configured:true,ok:false};
  const permission=me.license.permissions?.includes('orders:create')===true;
  const pass=products.find(p=>p.id===SIXO_IDS.pass);
  return {configured:true,ok:true,permission,passReady:!!sixoProductReady(pass,me,{id:SIXO_IDS.pass,quantity:1}),catalogSize:products.length};
 }catch{return {configured:true,ok:false}}
}
export async function supplierDiagnostics(env,items){
 const [manual,emergency,products,me]=await Promise.allSettled([manualSalesPaused(env.DB),emergencyPaused(env.DB),sixo(env,'/products'),sixo(env,'/me')]);
 const data=products.status==='fulfilled'?products.value:null,account=me.status==='fulfilled'?me.value:null;
 return {manualPause:manual.status==='fulfilled'?manual.value:null,emergencyPause:emergency.status==='fulfilled'?emergency.value:null,productsResponse:products.status==='fulfilled'?(Array.isArray(data)?'array':'unexpected shape'):String(products.reason?.message||'error'),accountResponse:me.status==='fulfilled'?'ok':String(me.reason?.message||'error'),balanceType:typeof account?.customer?.balance,ordersPermission:account?.license?.permissions?.includes('orders:create')===true,items:items.filter(x=>sixoSelection(x,1)).map(local=>{
 const m=sixoSelection(local,local.unit?local.min_qty:1),p=Array.isArray(data)?data.find(x=>x.id===m.id):null;
 return {name:local.name,quantity:m.quantity,found:!!p,available:p?.available,price:p?.price,purchase:p?.purchase,fields:p?.fields?.map?.(x=>({type:x.type,required:x.required})),reservationOnly:p?.reservation?.only,ready:sixoProductReady(p,account,m)};
 })};
}
async function sixoCheck(env,local,qty){
 const m=sixoSelection(local,qty);if(!m||!Number.isSafeInteger(m.quantity)||m.quantity<1||m.quantity>1450)throw Error('Cantidad inválida');
 if(local.unit&&(qty<local.min_qty||qty>local.max_qty))throw Error('Cantidad fuera del rango');
 const [products,me]=await Promise.all([sixo(env,'/products'),sixo(env,'/me')]);
 const p=Array.isArray(products)?products.find(x=>x.id===m.id):null;
 if(!sixoProductReady(p,me,m))throw Error('Producto o saldo Sixolabs no disponible');
 return {...m,creditTotal:sixoNumber(p.price)*m.quantity};
}
function sixoState(status){return status==='COMPLETED'?'delivered':status==='PAID'||status==='PROCESSING'?'submitted':status==='FAILED'?'failed':status==='CANCELLED'||status==='REFUNDED'?'cancelled':'needs_review'}
async function sixoSave(env,row,p){
 if(String(p.code)!==String(row.remote_id||p.code)||p.requestId!==row.reference||!p.code)throw Error('Referencia Sixolabs no coincide');
 const state=sixoState(p.status);
 await env.DB.batch([
 env.DB.prepare('UPDATE ciru_dispatch SET state=?,remote_id=?,remote_state=?,updated=? WHERE order_id=? AND reference=?').bind(state,String(p.code),String(p.status),Date.now(),row.order_id,row.reference),
 env.DB.prepare("UPDATE yape_orders SET status='delivered' WHERE id=? AND status='paid' AND payment_id IS NOT NULL AND EXISTS(SELECT 1 FROM ciru_dispatch WHERE order_id=? AND state='delivered' AND reference=?)").bind(row.order_id,row.order_id,row.reference)]);
 if(state==='delivered')await settleReferralRewards(env.DB,row.order_id);
 return {state,remoteState:p.status,checked:true};
}
async function dispatchSixo(env,o,local,retryRejectedPass=false){
 if(!/^\d{8,12}$/.test(o.player_id))return json({error:'UID Sixolabs inválido'},409);
 const units=local.unit?await env.DB.prepare('SELECT quantity FROM yape_order_quantities WHERE order_id=?').bind(o.id).first():null;
 if(local.unit&&!units)return json({error:'Cantidad no confirmada'},409);
 const qty=units?.quantity??1;
 let m;try{m=await sixoCheck(env,local,qty)}catch(e){
  // No POST was attempted. A fresh, profitable backup may be used.
  if(!isBooyah(local)&&await backupAvailable(env,local,qty,o.cents))return await dispatchPaidOrderCore(env,o.id,true);
  return json({error:'Sixolabs no disponible y respaldo no autorizado o sin margen.'},409)
 }
 const reference='sixo-'+o.id;
 const claim=retryRejectedPass?
 await env.DB.prepare("UPDATE ciru_dispatch AS d SET state='sending',remote_state=NULL,updated=? WHERE order_id=? AND "+safeSixoPassReject()+" AND updated<=? AND EXISTS(SELECT 1 FROM yape_orders o WHERE o.id=d.order_id AND o.status='paid' AND o.payment_id IS NOT NULL AND o.product_id>0 AND lower(trim(o.product_name))='pase booyah') AND NOT EXISTS(SELECT 1 FROM ciru_emergency_pause WHERE id=1 AND paused=1) AND NOT EXISTS(SELECT 1 FROM store_maintenance WHERE id=1 AND enabled=1)").bind(Date.now(),o.id,Date.now()-60000).run():
 await env.DB.prepare("INSERT OR IGNORE INTO ciru_dispatch(order_id,reference,provider_id,quantity,state,updated) SELECT id,?,?,?,'sending',? FROM yape_orders WHERE id=? AND status='paid' AND payment_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM ciru_emergency_pause WHERE id=1 AND paused=1)").bind(reference,m.id,m.quantity,Date.now(),o.id).run();
 if(claim.meta.changes!==1)return json({error:'Pedido ya reclamado o suspendido'},409);
 try{const p=await sixo(env,'/orders',{productId:m.id,quantity:m.quantity,playerId:o.player_id,requestId:reference,giftMessage:'Gracias por comprar en TheNabijoStore'});
 const result=await sixoSave(env,{order_id:o.id,reference},p);
 return json({ok:true,...result,id:String(p.code),reference});
 }catch(e){
 if(e.safeReject===true){
  const rejected=await env.DB.prepare("UPDATE ciru_dispatch SET state='sixo_rejected',remote_state=?,updated=? WHERE order_id=? AND reference=? AND state='sending' AND remote_id IS NULL").bind(e.message,Date.now(),o.id,reference).run();
  if(!isBooyah(local)&&rejected.meta.changes===1&&await backupAvailable(env,local,qty,o.cents))return await dispatchPaidOrderCore(env,o.id,true);
  return json({error:'Sixolabs rechazó el pedido; respaldo no disponible.',reference},409);
 }
 await env.DB.prepare("UPDATE ciru_dispatch SET state='needs_review',updated=? WHERE order_id=? AND state='sending'").bind(Date.now(),o.id).run();return json({error:'Resultado Sixolabs incierto. No se enviará por CiruStore.',reference},502)
 }
}

async function dispatchPaidOrderCore(env,orderId,backup=false){
 if(!env.DB)return json({error:'Base de datos no disponible.'},409);
 if(typeof orderId!=='string'||!/^[a-f0-9-]{36}$/i.test(orderId))return json({error:'Pedido inválido'},400);
 try{
  if(await emergencyPaused(env.DB))return json({error:'Envíos suspendidos por seguridad. El pedido pagado permanece pendiente.'},409);
  await env.DB.batch([
   env.DB.prepare("CREATE TABLE IF NOT EXISTS ciru_mapping (product_id INTEGER PRIMARY KEY, provider_id TEXT NOT NULL, quantity INTEGER NOT NULL CHECK(quantity>0), max_cost INTEGER NOT NULL CHECK(max_cost>0))"),
   env.DB.prepare("CREATE TABLE IF NOT EXISTS ciru_dispatch (order_id TEXT PRIMARY KEY, reference TEXT NOT NULL UNIQUE, provider_id TEXT NOT NULL, quantity INTEGER NOT NULL, state TEXT NOT NULL, remote_id TEXT, remote_state TEXT, updated INTEGER NOT NULL)")
  ]);
   const o=await env.DB.prepare("SELECT id,product_id,player_id,cents FROM yape_orders WHERE id=? AND status='paid' AND product_id>0 AND payment_id IS NOT NULL").bind(orderId).first();
   if(o&&isRdId(o.product_id))return json({ok:true,state:'manual_pending',message:'Pedido RD pagado; pendiente de entrega manual.'});
   if(o&&isRobloxId(o.product_id)){if(await maintenanceEnabled(env.DB))return json({error:'Envíos suspendidos por mantenimiento.'},409);return await dispatchRoblox(env,o);}
   if(o&&isMobileId(o.product_id)){if(await maintenanceEnabled(env.DB))return json({error:'Envíos suspendidos por mantenimiento.'},409);return await dispatchMobile(env,o);}
   if(o&&isBloodId(o.product_id)){if(await maintenanceEnabled(env.DB))return json({error:'Envíos suspendidos por mantenimiento.'},409);return await dispatchBlood(env,o);}
   if(o&&isSusId(o.product_id)){
    if(await maintenanceEnabled(env.DB))return json({error:'Envíos suspendidos por mantenimiento.'},409);
    return await dispatchSus(env,o);
   }
   const eligible=(await catalog(env.DB)).filter(p=>(p.active===1||p.sku==='evo-token-1000')&&(['passes','evo','diamonds'].includes(p.category)||!!ffCard(p)));
   if(!o||!/^\d{5,20}$/.test(o.player_id)||!eligible.some(x=>x.id===o.product_id))return json({error:'Pedido pagado no disponible para CiruStore.'},409);
   const local=eligible.find(x=>x.id===o.product_id);
   if(ffCard(local)){
    if(backup)return json({error:'Las tarjetas solo se entregan por HEXZ.'},409);
    if(await maintenanceEnabled(env.DB))return json({error:'Envíos suspendidos por mantenimiento.'},409);
    if(await env.DB.prepare('SELECT state FROM ciru_dispatch WHERE order_id=?').bind(o.id).first())return json({error:'Pedido ya reclamado; consulta su estado.'},409);
    return await dispatchHexzCard(env,o,local);
   }
   if(sixoSelection(local,1)&&!backup){
    const prior=await env.DB.prepare('SELECT state,reference,remote_id,remote_state,provider_id,quantity FROM ciru_dispatch WHERE order_id=?').bind(o.id).first();
    if(prior?.state==='sixo_rejected'&&prior.reference==='sixo-'+o.id){
     if(isBooyah(local)){
      if(prior.remote_id!==null||prior.provider_id!==SIXO_IDS.pass||prior.quantity!==1||!['OUT_OF_STOCK','PRODUCT_UNAVAILABLE','INSUFFICIENT_BALANCE'].includes(prior.remote_state)||await maintenanceEnabled(env.DB))return json({error:'Pase pendiente de revisión; no se repetirá un envío incierto.'},409);
      return await dispatchSixo(env,o,local,true);
     }
     return await dispatchPaidOrderCore(env,o.id,true);
    }
    if(prior)return json({error:'Pedido ya reclamado; consulta su estado.'},409);
    return await dispatchSixo(env,o,local);
   }
   if(backup&&(isBooyah(local)||!sixoSelection(local,1)||!await sixoBackupEnabled(env.DB)))return json({error:'Respaldo desactivado'},409);
   if(local.category==='diamonds'){
     const table=await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='ciru_diamond_orders'").first();
     const snap=table?await env.DB.prepare('SELECT provider_id,diamond_amount,max_cost FROM ciru_diamond_orders WHERE order_id=?').bind(o.id).first():null;
     if(snap&&isHexzDiamond(snap.provider_id)){
      if(await maintenanceEnabled(env.DB))return json({error:'Envíos suspendidos por mantenimiento.'},409);
      const prior=await env.DB.prepare('SELECT state FROM ciru_dispatch WHERE order_id=?').bind(o.id).first();
      if(prior)return json({error:'Pedido ya reclamado; consulta su estado.'},409);
      return await dispatchHexzDiamond(env,o,snap,diamondAmount(local.name),(await priceSettings(env.DB)).diamonds);
     }
    }
    if(!env.CIRU_API_KEY||!enabled(env))return json({error:'Envíos CiruStore deshabilitados.'},409);
   let m;const direct=local.category==='diamonds';
   if(direct){
    const table=await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='ciru_diamond_orders'").first();
    const snap=table?await env.DB.prepare('SELECT provider_id,diamond_amount,max_cost FROM ciru_diamond_orders WHERE order_id=?').bind(o.id).first():null;
    if(!snap)return json({error:'Pedido antiguo o sin vínculo directo confirmado. Revisión del propietario necesaria.'},409);
    m={provider_id:snap.provider_id,quantity:1,max_cost:snap.max_cost,diamond_amount:snap.diamond_amount};
   }else if(isBooyah(local)){m={provider_id:'pase-booyah',quantity:1,max_cost:o.cents};}
   else if(local.sku==='evo-token-1000'){m={provider_id:'token',quantity:1000,max_cost:o.cents-1};}
   else if(local.unit){
    const units=await env.DB.prepare("SELECT quantity FROM yape_order_quantities WHERE order_id=?").bind(o.id).first();
    if(!units||!Number.isSafeInteger(units.quantity)||units.quantity<1)return json({error:'Cantidad de unidades no confirmada.'},409);
    m={provider_id:local.sku==='evo-crate'?'crate':'token',quantity:units.quantity,max_cost:o.cents};
   }else if(/^evo-max-[1-6]-7$/.test(local.sku||'')){const selected=evoSelection(local,1);if(!Number.isSafeInteger(local.min_qty)||local.min_qty!==local.max_qty||local.min_qty<50||local.min_qty>1450||!Object.hasOwn(MAXEO_COST,selected.id))return json({error:'Configuración del paquete de maxeo inválida.'},409);m={provider_id:selected.id,quantity:1,max_cost:Math.min(MAXEO_COST[selected.id],o.cents)};}
   else m=await env.DB.prepare('SELECT * FROM ciru_mapping WHERE product_id=?').bind(o.product_id).first();
   if(!m||(!direct&&!GIFT_PRODUCTS.has(m.provider_id))||(direct&&GIFT_PRODUCTS.has(m.provider_id)))return json({error:'Vincula primero un producto de regalo compatible de CiruStore.'},409);
   const previous=await env.DB.prepare('SELECT state,reference,remote_id FROM ciru_dispatch WHERE order_id=?').bind(o.id).first();
   if(previous&&!(backup&&previous.state==='sixo_rejected'&&previous.reference==='sixo-'+o.id&&!previous.remote_id))return json({error:'Este pedido ya tiene un intento de envío. Consulta su estado; no lo repitas.',dispatch:previous},409);
   // Fetch both read-only checks concurrently; never dispatch until both are validated.
   const [products,account]=await Promise.all([ciru(env,'/productos',undefined,5000),ciru(env,'/saldo',undefined,5000)]);
   const p=products.productos?.find(x=>x.id===m.provider_id);
   if(!p||!Number.isSafeInteger(p.min)||!Number.isSafeInteger(p.max)||!Number.isSafeInteger(p.precioCent)||p.precioCent<=0||typeof p.porUnidad!=='boolean'||m.quantity<p.min||m.quantity>p.max)return json({error:'Producto o cantidad no confirmados en el catálogo del proveedor.'},409);
   if(direct&&(p.porUnidad!==false||diamondAmount(p.nombre)!==m.diamond_amount))return json({error:'El paquete directo cambió. Revisión necesaria.'},409);
   if(isBooyah(local)&&p.porUnidad!==false)return json({error:'El proveedor no confirma el precio fijo del pase.'},409);
   if((local.unit||local.sku==='evo-token-1000')&&p.porUnidad!==true)return json({error:'CiruStore no confirma el precio unitario del producto.'},409);
   if(/^evo-max-[1-6]-7$/.test(local.sku||'')&&p.porUnidad!==false)return json({error:'CiruStore no confirma el precio fijo del maxeo completo.'},409);
   const cost=p.porUnidad?p.precioCent*m.quantity:p.precioCent;
   if(!Number.isSafeInteger(cost)||cost<=0||cost>m.max_cost||cost>=o.cents)return json({error:'El costo actual supera el límite autorizado.'},409);
   if(!Number.isSafeInteger(account.saldoCent)||account.saldoCent<cost||account.plan?.activo!==true)return json({error:'Saldo insuficiente o plan de CiruStore no activo.'},409);
   await env.DB.prepare("CREATE TABLE IF NOT EXISTS order_supplier_costs (order_id TEXT PRIMARY KEY, cost_cent INTEGER NOT NULL CHECK(cost_cent>0), recorded_at INTEGER NOT NULL)").run();
   const reference='thenabijo-'+o.id;
   // Persist a unique claim before contacting the provider. Never auto-retry an ambiguous request.
   const claim=backup&&previous?await env.DB.prepare("UPDATE ciru_dispatch SET reference=?,provider_id=?,quantity=?,state='sending',remote_state='BACKUP_AFTER_SIXO_REJECTION',updated=? WHERE order_id=? AND reference=? AND state='sixo_rejected' AND remote_id IS NULL AND EXISTS(SELECT 1 FROM yape_orders WHERE id=? AND status='paid' AND payment_id IS NOT NULL) AND NOT EXISTS(SELECT 1 FROM ciru_emergency_pause WHERE id=1 AND paused=1) AND NOT EXISTS(SELECT 1 FROM sixo_backup_settings WHERE id=1 AND enabled=0)").bind(reference,m.provider_id,m.quantity,Date.now(),o.id,'sixo-'+o.id,o.id).run():await env.DB.prepare("INSERT OR IGNORE INTO ciru_dispatch(order_id,reference,provider_id,quantity,state,updated) SELECT id,?,?,?,'sending',? FROM yape_orders WHERE id=? AND status='paid' AND payment_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM ciru_emergency_pause WHERE id=1 AND paused=1)"+(backup?" AND NOT EXISTS(SELECT 1 FROM sixo_backup_settings WHERE id=1 AND enabled=0)":"")).bind(reference,m.provider_id,m.quantity,Date.now(),o.id).run();
   if(claim.meta.changes!==1)return json({error:'El pedido cambió o ya fue reclamado para envío.'},409);
   try{
    const payload=direct?directDiamondPayload(m.provider_id,o.player_id,reference):giftPayload(m.provider_id,m.quantity,o.player_id,reference);
    const response=await ciru(env,'/pedidos',payload);
    if(typeof response.id!=='string'||!response.id||response.id.length>200||typeof response.estado!=='string')throw Error('Respuesta de creación incompleta');
    const state=Number.isSafeInteger(response.totalCent)&&response.totalCent===cost?(response.estado==='enviado'?'delivered':'submitted'):'needs_review';
    await env.DB.batch([
      env.DB.prepare('UPDATE ciru_dispatch SET state=?,remote_id=?,remote_state=?,updated=? WHERE order_id=?').bind(state,response.id,response.estado.slice(0,100),Date.now(),o.id),
      env.DB.prepare("INSERT OR IGNORE INTO order_supplier_costs(order_id,cost_cent,recorded_at) SELECT ?,?,? WHERE ?=1").bind(o.id,Number.isSafeInteger(response.totalCent)&&response.totalCent>0?response.totalCent:0,Date.now(),state==='needs_review'?0:1),
      env.DB.prepare("UPDATE yape_orders SET status='delivered' WHERE id=? AND status='paid' AND payment_id IS NOT NULL AND EXISTS(SELECT 1 FROM ciru_dispatch WHERE order_id=? AND state='delivered' AND remote_id=?)").bind(o.id,o.id,response.id)
    ]);
    if(state==='delivered')await settleReferralRewards(env.DB,o.id);
    return json({ok:true,state,id:response.id,estado:response.estado,totalCent:response.totalCent,saldoCent:response.saldoCent,reference});
   }catch(e){
    await env.DB.prepare("UPDATE ciru_dispatch SET state='needs_review',updated=? WHERE order_id=? AND state='sending'").bind(Date.now(),o.id).run();
    return json({error:'Resultado incierto. Revisa CiruStore con esta referencia antes de cualquier otro envío.',reference},502);
   }
 }catch(e){return json({error:'No se pudo completar la operación de CiruStore. Consulta el estado antes de repetir.'},502)}
}

// Historical cost reconciliation: GET only, never sends or repeats a supplier order.
export async function reconcileSupplierCosts(env,start,end,cursor){
 if(!env.CIRU_API_KEY)throw Error('CiruStore no está configurado.');
 const rows=(await env.DB.prepare("SELECT o.id,o.status,d.state,d.remote_id,d.reference FROM yape_orders o JOIN ciru_dispatch d ON d.order_id=o.id LEFT JOIN order_supplier_costs c ON c.order_id=o.id LEFT JOIN yape_auto_audit aa ON aa.order_id=o.id LEFT JOIN yape_approval_audit ma ON ma.order_id=o.id WHERE o.product_id>0 AND o.status IN ('paid','delivered') AND d.remote_id IS NOT NULL AND d.reference NOT LIKE 'sixo-%' AND d.reference NOT LIKE 'hexz-%' AND d.state NOT IN ('failed','cancelled','needs_review') AND c.order_id IS NULL AND COALESCE(aa.approved_at,ma.approved_at,o.submitted,o.created)>=? AND COALESCE(aa.approved_at,ma.approved_at,o.submitted,o.created)<? AND o.id>? ORDER BY o.id LIMIT 6").bind(start,end,cursor).all()).results;
 const batch=rows.slice(0,5);if(!batch.length)return {checked:0,recovered:0,ledgerRecovered:0,next:null};
 // Match actual debit movements by exact remote order ID, never by price or player alone.
 let movements=[];try{const ledger=await ciru(env,'/movimientos',undefined,5000);if(Array.isArray(ledger.movimientos))movements=ledger.movimientos}catch{}
 const results=await Promise.allSettled(batch.map(async r=>{
  const matching=movements.filter(m=>m&&typeof m.orderId==='string'&&m.orderId===r.remote_id);
  const debits=matching.filter(m=>m.tipo==='pedido'&&Number.isSafeInteger(m.montoCent)&&m.montoCent<0);
  const refunded=matching.some(m=>Number.isSafeInteger(m.montoCent)&&m.montoCent>0||m.tipo==='devolucion'||m.tipo==='devolución'||m.tipo==='reembolso');
  if(refunded)return null;
  let cost=null,source=null;
  // For a locally confirmed delivery, a single unrefunded matching debit is a historical cost.
  if(r.status==='delivered'&&r.state==='delivered'&&debits.length===1&&matching.length===1){cost=-debits[0].montoCent;source='ledger'}
  else{
   const data=await ciru(env,'/pedidos/'+encodeURIComponent(r.remote_id),undefined,5000);
   const p=data.pedido&&typeof data.pedido==='object'?data.pedido:data;
   if(p.id!=null&&String(p.id)!==r.remote_id)return null;
   if(p.referencia!=null&&String(p.referencia)!==r.reference)return null;
   if(p.estado!=='enviado'||p.reembolsado===true||data.reembolsado===true)return null;
   const total=p.totalCent??data.totalCent;
   if(debits.length===1&&matching.length===1){cost=-debits[0].montoCent;source='ledger';if(Number.isSafeInteger(total)&&total>0&&total!==cost)return null}
   else if(Number.isSafeInteger(total)&&total>0){cost=total;source='detail'}
  }
  if(!Number.isSafeInteger(cost)||cost<=0)return null;
  const saved=await env.DB.prepare("INSERT OR IGNORE INTO order_supplier_costs(order_id,cost_cent,recorded_at) VALUES(?,?,?)").bind(r.id,cost,Date.now()).run();
  return saved.meta.changes===1?source:null;
 }));
 return {checked:batch.length,recovered:results.filter(x=>x.status==='fulfilled'&&x.value).length,ledgerRecovered:results.filter(x=>x.status==='fulfilled'&&x.value==='ledger').length,next:rows.length>5?batch[batch.length-1].id:null};
}

// Read-only provider lookup; no new purchase or refund is initiated here.
// A short database lease limits simultaneous polling across customer/admin tabs.
export async function syncDelivery(env,orderId){
 const row=await env.DB.prepare('SELECT * FROM ciru_dispatch WHERE order_id=?').bind(orderId).first();
 if(!row?.remote_id)return {state:row?.state||null,remoteState:row?.remote_state||null,checked:false};
 const result=()=>({state:row.state,remoteState:row.remote_state,checked:false});
 const product=row.reference.startsWith('hexz-')?(await env.DB.prepare('SELECT product_id FROM yape_orders WHERE id=?').bind(orderId).first())?.product_id:null;
 const rb=isRobloxId(product),ml=isMobileId(product);
 if((['delivered','failed','cancelled'].includes(row.state)&&!(rb&&row.state==='delivered'))||(!row.reference.startsWith('sixo-')&&!row.reference.startsWith('hexz-')&&!env.CIRU_API_KEY))return result();
 const now=Date.now();
 const lease=await env.DB.prepare('UPDATE ciru_dispatch SET updated=? WHERE order_id=? AND updated<=? AND state=? AND remote_id=?').bind(now,orderId,now-20000,row.state,row.remote_id).run();
 if(lease.meta.changes!==1)return result();
 if(ml)return await syncMobile(env,row,now);
 if(rb)return await syncRoblox(env,row,now);
 if(row.reference.startsWith('hexz-'))return await syncHexzDiamond(env,row,now);
 if(row.reference.startsWith('sixo-'))return await sixoSave(env,row,await sixo(env,'/orders/'+encodeURIComponent(row.remote_id)));
 const data=await ciru(env,'/pedidos/'+encodeURIComponent(row.remote_id),undefined,8000);
 const p=data.pedido&&typeof data.pedido==='object'?data.pedido:data;
 if(p.id!=null&&String(p.id)!==row.remote_id)throw Error('Identificador de pedido no coincide');
 if(p.referencia!=null&&String(p.referencia)!==row.reference)throw Error('Referencia de pedido no coincide');
 const remote=p.estado;
 if(!['procesando','enviado','fallido','cancelado'].includes(remote))return result();
 const refunded=p.reembolsado===true||data.reembolsado===true;
 // Failed deliveries never credit a customer's wallet automatically.
 // Only an exact provider confirmation can transition a submitted order to delivered.
 const next=row.state==='needs_review'?'needs_review':remote==='enviado'&&!refunded?'delivered':remote==='fallido'?(refunded?'failed':'submitted'):remote==='cancelado'?(refunded?'cancelled':'submitted'):'submitted';
 await env.DB.batch([
  env.DB.prepare('UPDATE ciru_dispatch SET state=?,remote_state=?,updated=? WHERE order_id=? AND remote_id=? AND updated=?').bind(next,remote,Date.now(),orderId,row.remote_id,now),
  env.DB.prepare("UPDATE yape_orders SET status='delivered' WHERE id=? AND status='paid' AND payment_id IS NOT NULL AND EXISTS(SELECT 1 FROM ciru_dispatch WHERE order_id=? AND state='delivered' AND remote_id=?)").bind(orderId,orderId,row.remote_id)
 ]);
 if(next==='delivered')await settleReferralRewards(env.DB,orderId);
 return {state:next,remoteState:remote,refunded,checked:true};
}

