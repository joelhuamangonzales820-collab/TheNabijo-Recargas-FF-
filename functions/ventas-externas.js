import {ownerSession} from './api/ciru.js';
import {CHANNELS,GAME_NAMES,METHODS,localDateTime,validId,externalSchema,parseExternalSale,recordExternalSale,voidExternalSale,externalSummary} from './_lib/external-sales.js';
import {externalCostChoices} from './_lib/external-costs.js';
// Keep form POST Origin available on same-origin navigations without sending referrers to other sites.
const headers={'Content-Type':'text/html; charset=utf-8','Cache-Control':'private, no-store, max-age=0','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow','Referrer-Policy':'same-origin','Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"};
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=v=>(v<0?'−S/ ':'S/ ')+(Math.abs(v)/100).toFixed(2);
function monthRange(month){
 if(!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month))return null;
 const start=Date.parse(month+'-01T00:00:00-05:00'),end=new Date(start-18000000);end.setUTCMonth(end.getUTCMonth()+1);return [start,end.getTime()+18000000];
}
const response=(msg,status)=>new Response(msg,{status,headers});
const redirect=(request,month,notice)=>new Response(null,{status:303,headers:{...headers,Location:new URL('/ventas-externas?month='+month+'&notice='+notice,request.url).href}});
const options=(dict,value)=>Object.entries(dict).map(([key,label])=>'<option value="'+key+'"'+(key===value?' selected':'')+'>'+esc(label)+'</option>').join('');
const tile=(label,value,kind='')=>'<div class="tile '+kind+'"><small>'+esc(label)+'</small><strong>'+esc(value)+'</strong></div>';
const css='[hidden]{display:none!important}*{box-sizing:border-box}html{color-scheme:dark}body{margin:0;background:radial-gradient(ellipse at 25% 0,#352614,#110f0d 70%);color:#f5eddb;font:15px/1.5 system-ui}main{width:min(980px,100%);margin:auto;padding:18px 14px 50px}a{color:#ffe19a;font-weight:700;text-decoration:none}a:hover{text-decoration:underline}nav{display:flex;flex-wrap:wrap;gap:14px;font-size:13px;margin-bottom:20px}h1{font-size:clamp(25px,6vw,36px);margin:0 0 5px;letter-spacing:-.04em;color:#ffe3a3}h2{font-size:19px;margin:0 0 12px;color:#ffe3a3}p{margin:7px 0;color:#cfc5b4}section{background:#241d15;border:1px solid #785c34;border-radius:17px;padding:16px;margin:14px 0;box-shadow:0 7px 24px #0003}.tiles{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.tile{background:#16120d;border:1px solid #644c2f;padding:11px;border-radius:12px}.tile small{color:#d6c6a7}.tile strong{display:block;color:#ffe2a3;font-size:clamp(17px,4vw,25px);overflow-wrap:anywhere}.tile.profit strong,.positive{color:#a8e8b9}.negative{color:#ffadb3!important}.form-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.wide{grid-column:1/-1}label{display:grid;gap:5px;color:#f3e5c7;font-size:13px;font-weight:650;min-width:0}input,select,button{min-width:0;min-height:44px;width:100%;border-radius:10px;border:1px solid #8b704a;padding:9px 11px;font:15px system-ui;background:#17130e;color:#fff4d9}button{background:linear-gradient(145deg,#ffe5a6,#dfa940);color:#271a09;font-weight:850;cursor:pointer;border-color:#f4ce78}button:hover{filter:brightness(1.08)}button.secondary{background:#2b2419;color:#ffe3a5}button.danger{background:#4a2324;color:#ffd3d6;border-color:#785052}.check{display:flex;align-items:flex-start;gap:10px;margin-top:5px;font-weight:500}.check input{width:18px;min-height:18px;height:18px;flex:none;margin-top:3px;accent-color:#e3bb66}input:focus-visible,select:focus-visible,button:focus-visible,a:focus-visible{outline:2px solid #ffdf9b;outline-offset:2px}small,.muted{font-size:12px;color:#d3c3a8}.notice{background:#173d2b;border:1px solid #598a69;border-radius:12px;padding:12px;color:#bafbd0}.error{background:#4a2324;border-color:#c37479;color:#ffe2e4}.filter{display:flex;align-items:end;gap:8px;flex-wrap:wrap;margin-bottom:12px}.filter label{flex:1;min-width:130px}.filter button{width:auto}.entries{display:grid;gap:9px}.entry{background:#19150f;border:1px solid #645032;border-radius:13px;padding:12px}.entry header{display:flex;justify-content:space-between;gap:12px;align-items:start}.entry h3{margin:0;font-size:16px;overflow-wrap:anywhere}.entry p{font-size:12px;overflow-wrap:anywhere}.entry .figures{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;border-top:1px solid #665033;padding-top:9px;margin-top:8px}.entry .figures b{display:block;font-size:14px;overflow-wrap:anywhere}.entry .figures small{display:block}.entry.voided{opacity:.75}.entry details{margin-top:10px}.entry summary{color:#ffabb0;cursor:pointer;font-size:12px}.entry details form{margin-top:8px;display:grid;gap:7px}footer{display:flex;justify-content:space-between;gap:12px;padding-top:12px}.tag{font-size:11px;padding:3px 7px;background:#393021;border-radius:7px;color:#ffe3a6;white-space:nowrap}@media(min-width:680px){main{padding:28px}.tiles{grid-template-columns:repeat(4,minmax(0,1fr))}.form-grid{grid-template-columns:repeat(3,minmax(0,1fr))}}@media(max-width:350px){.form-grid{grid-template-columns:1fr}section{padding:12px}}';
function render({month,rows,summary,offset,today,notice,error,form,choices}){
 const value=(key,fallback='')=>esc(form?.get(key)??fallback);
 const id=validId(form?.get('id'))?form.get('id'):crypto.randomUUID();
 const saved=notice==='saved'?'Venta externa registrada. Ya forma parte de tus reportes.':notice==='voided'?'Venta anulada. Se conserva en el historial, pero ya no suma en los reportes.':'';
 const field=(label,html,wide=false)=>'<label'+(wide?' class="wide"':'')+'>'+label+html+'</label>';
 const catalogOptions=choices.map(p=>'<option value="'+esc(p.id)+'" data-game="'+esc(p.game)+'" data-product="'+esc(p.name)+'" data-unit="'+(p.unit?'yes':'no')+'" data-configured="'+esc(p.configured??'')+'" data-history="'+esc(p.history?.cost??'')+'" data-base="'+esc(p.history?.quantity??'')+'" data-date="'+esc(p.history?.date??'')+'"'+(String(p.id)===form?.get('catalog_choice')&&p.game===form?.get('game')?' selected':'')+'>'+esc(p.name)+'</option>').join('');
 const listing=rows.slice(0,50).map(r=>{
  const voided=r.voided_at!==null,profit=r.sale_cent-r.cost_cent;
  return '<article class="entry'+(voided?' voided':'')+'"><header><div><h3>'+esc(r.product)+'</h3><p>'+esc(GAME_NAMES[r.game])+' · '+esc(CHANNELS[r.channel])+' · '+esc(METHODS[r.method])+' · '+esc(localDateTime(r.occurred).replace('T',' '))+' · Cant. '+r.quantity+'</p></div><span class="tag">'+(voided?'Anulada':'Registrada')+'</span></header>'+
  (r.reference?'<p>Ref.: '+esc(r.reference)+'</p>':'')+(r.note?'<p>'+esc(r.note)+'</p>':'')+'<div class="figures"><div><small>Venta</small><b>'+money(r.sale_cent)+'</b></div><div><small>Costo</small><b>'+money(r.cost_cent)+'</b></div><div><small>Margen</small><b class="'+(profit<0?'negative':'positive')+'">'+money(profit)+'</b></div></div>'+
  (voided?'':'<p><a href="/clientes.html?rankMonth='+encodeURIComponent(localDateTime(r.occurred).slice(0,7))+'&amp;rankSale='+encodeURIComponent(r.id)+'#monthly-ranking">🏆 Vincular al ranking mensual</a></p>')+(voided?'<p>Motivo de anulación: '+esc(r.void_reason)+'</p>':'<details><summary>Anular registro (corregir o duplicado)</summary><form method="post"><input type="hidden" name="action" value="void"><input type="hidden" name="id" value="'+esc(r.id)+'"><label>Motivo<input name="reason" maxlength="180" required placeholder="Explica la corrección"></label><button class="danger" type="submit">Anular esta venta</button></form></details>')+'</article>';
 }).join('');
 return '<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Ventas externas · TheNabijo Admin</title><style>'+css+'</style></head><body><main><nav><a href="/admin">← Panel administrativo</a><a href="/ganancias.html">Ganancias diarias</a><a href="/estadisticas?month='+month+'">Estadísticas</a></nav><h1>Ventas externas</h1><p>Registra ventas realizadas fuera de TheNabijoStore en soles. No genera pedidos, cobros ni envíos automáticos.</p>'+(saved?'<p class="notice" role="status">'+esc(saved)+'</p>':'')+(error?'<p class="notice error" role="alert">'+esc(error)+'</p>':'')+
 '<section><h2>Registrar venta externa</h2><form id="external-sale-form" method="post" class="form-grid"><input type="hidden" name="action" value="record"><input type="hidden" name="id" value="'+id+'">'+
 field('Canal de venta','<select name="channel" required>'+options(CHANNELS,form?.get('channel')??'whatsapp')+'</select>')+
 field('Juego','<select name="game" required>'+options(GAME_NAMES,form?.get('game')??'ff')+'</select>')+
 '<label class="wide" id="external-catalog-field" hidden>Seleccionar producto<select name="catalog_choice"><option value="">Otro producto / escribir manualmente</option>'+catalogOptions+'</select></label>'+
 field('Producto o detalle de la orden','<input name="product" maxlength="120" required placeholder="Ej. 572 diamantes" value="'+value('product')+'">',true)+
 field('<span id="external-quantity-label">Cantidad de paquetes o unidades</span>','<input name="quantity" type="number" min="1" max="100000" step="1" required value="'+value('quantity','1')+'">')+
 field('Total cobrado (S/)','<input name="sale" inputmode="decimal" maxlength="11" placeholder="Ej. 15.00" value="'+value('sale')+'" required>')+
 '<label class="wide" id="external-mode-field" hidden>Origen del costo<select name="cost_mode"><option value="manual">Ingresar costo manualmente</option></select></label>'+
 field('Costo total (S/)', '<input name="cost" inputmode="decimal" maxlength="11" placeholder="Ej. 12.00" value="'+value('cost')+'" required>')+
 '<small class="wide" id="external-cost-help">Ingresa los importes totales de toda la orden. Incluye en el costo las comisiones directas, si las hubo.</small><p class="wide" id="external-margin-preview" aria-live="polite">Margen estimado: completa venta y costo.</p>'+
 field('Medio de pago','<select name="method" required>'+options(METHODS,form?.get('method')??'yape')+'</select>')+
 field('Fecha y hora (Perú)','<input name="occurred" type="datetime-local" max="'+today+'" value="'+value('occurred',today)+'" required>')+
 field('Referencia opcional','<input name="reference" maxlength="80" placeholder="N.º de orden externa" value="'+value('reference')+'">')+
 field('Nota opcional','<input name="note" maxlength="180" placeholder="Detalle adicional; no ingreses claves ni datos de pago" value="'+value('note')+'">',true)+
 '<label class="check wide"><input type="checkbox" name="confirmed" value="yes" required>Confirmo que ya recibí el pago y entregué el producto, que el costo ingresado es el costo real de esta orden y que esta venta no está registrada en la web.</label><button class="wide" type="submit">Registrar venta</button></form></section>'+
 '<section><h2>Resumen e historial del mes</h2><form method="get" class="filter"><label>Mes (Perú)<input type="month" name="month" value="'+month+'" required></label><button class="secondary">Consultar</button></form><div class="tiles">'+
 tile('Órdenes externas',summary.orders)+tile('Total vendido',money(summary.sales))+tile('Costo directo',money(summary.costs))+tile('Margen externo',money(summary.profit),summary.profit<0?'profit negative':'profit')+'</div><p class="muted">Las ventas anuladas quedan en el historial y no se suman. El margen es antes de gastos generales.</p><div class="entries">'+(listing||'<p>No hay ventas externas registradas en este mes.</p>')+'</div><footer>'+(offset?'<a href="?month='+month+'&offset='+(offset-50)+'">← Anterior</a>':'<span></span>')+(rows.length>50?'<a href="?month='+month+'&offset='+(offset+50)+'">Siguiente →</a>':'')+'</footer></section></main><script type="module" src="/assets/external-sale-costs.js?v=1"></script></body></html>';
}
export async function onRequest({request,env}){
 if(!await ownerSession(request,env))return response('Acceso exclusivo del propietario',403);
 if(!env.DB)return response('Base de datos no disponible',503);
 if(!['GET','POST'].includes(request.method))return response('Método no permitido',405);
 const db=env.DB,url=new URL(request.url),now=Date.now(),today=localDateTime(now),month=url.searchParams.get('month')||today.slice(0,7),range=monthRange(month),offset=Number(url.searchParams.get('offset')||0);
 if(!range||!Number.isSafeInteger(offset)||offset<0||offset>100000||offset%50)return response('Mes o paginación inválidos',400);
 let error='',form=null;
 try{
  await externalSchema(db);
  if(request.method==='POST'){
   if(request.headers.get('Origin')!==url.origin)return response('Origen no autorizado',403);
   if(!request.headers.get('Content-Type')?.toLowerCase().startsWith('application/x-www-form-urlencoded'))return response('Formato no autorizado',415);
   const declared=Number(request.headers.get('Content-Length')||0);if(declared>8192)return response('Solicitud demasiado extensa',413);
   const body=await request.text();if(body.length>8192)return response('Solicitud demasiado extensa',413);
   const f=new URLSearchParams(body);
   try{
    if(f.get('action')==='record'){form=f;const sale=parseExternalSale(f,now);await recordExternalSale(db,sale);return redirect(request,localDateTime(sale.occurred).slice(0,7),'saved')}
    if(f.get('action')==='void'){await voidExternalSale(db,f.get('id'),f.get('reason'),now);return redirect(request,month,'voided')}
    return response('Acción inválida',400);
   }catch(e){error=String(e?.message||'No se pudo registrar la venta.');if(error.length>250||/SQLITE|D1_ERROR|database|constraint|bind/i.test(error))error='No se pudo guardar. Verifica los datos y vuelve a intentar.';}
  }
  const [summary,result,choices]=await Promise.all([externalSummary(db,...range),db.prepare("SELECT * FROM owner_external_sales WHERE occurred>=? AND occurred<? ORDER BY occurred DESC,created_at DESC,id LIMIT 51 OFFSET ?").bind(...range,offset).all(),externalCostChoices(db).catch(()=>[])]);
  return new Response(render({month,rows:result.results,summary,offset,today,notice:url.searchParams.get('notice'),error,form,choices}),{status:error?400:200,headers});
 }catch(e){console.error('External ledger unavailable',e?.name);return response('No se pudo consultar el registro de ventas externas. Reintenta.',503);}
}

