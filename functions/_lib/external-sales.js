// Private manual sales ledger. Does not touch orders, payments, customer wallets or suppliers.
export const CHANNELS=Object.freeze({whatsapp:'WhatsApp',tiktok:'TikTok',facebook:'Facebook',instagram:'Instagram',presencial:'Presencial',other:'Otro medio'});
export const GAME_NAMES=Object.freeze({ff:'Free Fire',sus:'Super Sus',roblox:'Roblox',other:'Otro juego'});
export const METHODS=Object.freeze({yape:'Yape',plin:'Plin',binance:'Binance',transfer:'Transferencia',cash:'Efectivo',other:'Otro'});
export const EXTERNAL_TABLE='owner_external_sales';
export const MAX_CENT=100000000;
export const localDateTime=ms=>new Date(ms-18000000).toISOString().slice(0,16);
export const validId=id=>typeof id==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id);
export function moneyCent(value,zero=false){
 const v=String(value??'').trim().replace(',','.');
 if(!/^\d{1,7}(?:\.\d{1,2})?$/.test(v))throw Error('Introduce importes válidos en soles y con hasta dos decimales.');
 const [whole,fraction='']=v.split('.'),n=Number(whole)*100+Number(fraction.padEnd(2,'0'));
 if(!Number.isSafeInteger(n)||n>MAX_CENT||n<(zero?0:1))throw Error('Importe fuera del rango permitido.');
 return n;
}
const clean=(v,max,required=false)=>{const s=String(v??'').trim();if(s.length>max||(required&&!s)||/[\x00-\x1f\x7f]/.test(s))throw Error('Completa los campos de texto correctamente.');return s};
export function parseExternalSale(form,now=Date.now()){
 const id=form.get('id'),channel=form.get('channel'),game=form.get('game'),method=form.get('method'),date=form.get('occurred'),qty=String(form.get('quantity')||'');
 if(!validId(id)||!Object.hasOwn(CHANNELS,channel)||!Object.hasOwn(GAME_NAMES,game)||!Object.hasOwn(METHODS,method))throw Error('Selecciona canal, juego y medio de pago válidos.');
 if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(date||''))throw Error('Introduce la fecha y hora de la venta (Perú).');
 const occurred=Date.parse(date+':00-05:00');
 if(!Number.isSafeInteger(occurred)||localDateTime(occurred)!==date||occurred<946702800000||occurred>now)throw Error('La fecha debe ser real y no puede estar en el futuro.');
 if(!/^[1-9]\d{0,5}$/.test(qty)||Number(qty)>100000)throw Error('Indica una cantidad válida, de 1 a 100000.');
 if(form.get('confirmed')!=='yes')throw Error('Confirma que el pago y la entrega ya se realizaron fuera de la tienda.');
 return {id,channel,game,method,occurred,quantity:Number(qty),product:clean(form.get('product'),120,true),sale_cent:moneyCent(form.get('sale')),cost_cent:moneyCent(form.get('cost'),true),reference:clean(form.get('reference'),80),note:clean(form.get('note'),180),created_at:now};
}
export async function externalSchema(db){
 await db.prepare("CREATE TABLE IF NOT EXISTS owner_external_sales (id TEXT PRIMARY KEY,channel TEXT NOT NULL CHECK(channel IN ('whatsapp','tiktok','facebook','instagram','presencial','other')),game TEXT NOT NULL CHECK(game IN ('ff','sus','roblox','other')),method TEXT NOT NULL CHECK(method IN ('yape','plin','binance','transfer','cash','other')),occurred INTEGER NOT NULL,quantity INTEGER NOT NULL CHECK(quantity BETWEEN 1 AND 100000),product TEXT NOT NULL,sale_cent INTEGER NOT NULL CHECK(sale_cent BETWEEN 1 AND 100000000),cost_cent INTEGER NOT NULL CHECK(cost_cent BETWEEN 0 AND 100000000),reference TEXT NOT NULL DEFAULT '',note TEXT NOT NULL DEFAULT '',created_at INTEGER NOT NULL,voided_at INTEGER,void_reason TEXT)").run();
 await db.batch([
  db.prepare("CREATE INDEX IF NOT EXISTS owner_external_sales_date ON owner_external_sales(occurred DESC,id)"),
  db.prepare("CREATE UNIQUE INDEX IF NOT EXISTS owner_external_sales_reference ON owner_external_sales(channel,reference COLLATE NOCASE) WHERE reference<>'' AND voided_at IS NULL")
 ]);
}
export async function externalExists(db){return !!await db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='owner_external_sales'").first()}
export async function recordExternalSale(db,s){
 // Same form identifier is idempotent; custom references are unique per channel while active.
 const old=await db.prepare("SELECT id FROM owner_external_sales WHERE id=?").bind(s.id).first();
 if(old)return {ok:true,id:s.id,duplicate:true};
 if(s.reference&&await db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='yape_orders'").first()){
  if(await db.prepare("SELECT 1 FROM yape_orders WHERE id=?").bind(s.reference).first())throw Error('Esa orden ya existe en la tienda. No la registres como venta externa.');
 }
 const result=await db.prepare("INSERT OR IGNORE INTO owner_external_sales(id,channel,game,method,occurred,quantity,product,sale_cent,cost_cent,reference,note,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)").bind(s.id,s.channel,s.game,s.method,s.occurred,s.quantity,s.product,s.sale_cent,s.cost_cent,s.reference,s.note,s.created_at).run();
 if(result.meta?.changes===1)return {ok:true,id:s.id};
 if(await db.prepare("SELECT id FROM owner_external_sales WHERE id=?").bind(s.id).first())return {ok:true,id:s.id,duplicate:true};
 throw Error('Ya hay una venta activa con esa referencia en este canal.');
}
export async function voidExternalSale(db,id,reason,now=Date.now()){
 if(!validId(id))throw Error('Venta inválida.');
 const note=clean(reason,180,true);
 const r=await db.prepare("UPDATE owner_external_sales SET voided_at=?,void_reason=? WHERE id=? AND voided_at IS NULL").bind(now,note,id).run();
 if(r.meta?.changes===1)return true;
 throw Error('La venta no existe o ya fue anulada.');
}
export async function externalDaily(db,start,end){
 if(!await externalExists(db))return [];
 return (await db.prepare("SELECT strftime('%Y-%m-%d',occurred/1000,'unixepoch','-5 hours') AS day,COUNT(*) AS externalOrders,SUM(sale_cent) AS externalSalesCent,SUM(cost_cent) AS externalCostCent,SUM(sale_cent-cost_cent) AS externalProfitCent FROM owner_external_sales WHERE voided_at IS NULL AND occurred>=? AND occurred<? GROUP BY day ORDER BY day").bind(start,end).all()).results;
}
export function mergeExternalDaily(days,externalRows){
 const byDay=new Map(days.map(d=>[d.day,{...d,externalOrders:0,externalSalesCent:0,externalCostCent:0,externalProfitCent:0}]));
 for(const x of externalRows){
  const d=byDay.get(x.day)||{day:x.day,orders:0,salesCent:0,topupCent:0,verifiedSalesCent:0,supplierCostCent:0,confirmedProfitCent:0,cashbackCent:0,unknownOrders:0,approximateDates:0,estimatedOrders:0,estimatedCostCent:0,estimatedSalesCent:0};
  Object.assign(d,x);d.orders+=x.externalOrders;d.salesCent+=x.externalSalesCent;d.verifiedSalesCent+=x.externalSalesCent;d.supplierCostCent+=x.externalCostCent;d.confirmedProfitCent+=x.externalProfitCent;byDay.set(x.day,d);
 }
 return [...byDay.values()].sort((a,b)=>a.day.localeCompare(b.day));
}
export async function externalSummary(db,start,end){
 if(!await externalExists(db))return {orders:0,sales:0,costs:0,profit:0};
 return await db.prepare("SELECT COUNT(*) AS orders,COALESCE(SUM(sale_cent),0) AS sales,COALESCE(SUM(cost_cent),0) AS costs,COALESCE(SUM(sale_cent-cost_cent),0) AS profit FROM owner_external_sales WHERE voided_at IS NULL AND occurred>=? AND occurred<?").bind(start,end).first();
}
// Namespaced report grouping only, never actual product identifiers or customer accounts.
export const EXTERNAL_PRODUCT_ID="'ext:'||game||':'||lower(trim(product))";
export const EXTERNAL_PRODUCT_NAME="product||' · Externa'";
