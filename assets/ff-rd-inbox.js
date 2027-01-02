(()=>{
'use strict';
const nav=document.querySelector('.admin-nav');if(!nav)return;
const n=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e};
const style=n('style');style.textContent=`
#rd-inbox-launch{display:inline-flex;align-items:center;justify-content:center;gap:9px;min-height:44px;padding:11px 16px;border:1px solid #f4d38e;border-radius:13px;background:linear-gradient(145deg,#fff0ac,#dba63e);box-shadow:0 3px 0 #8f6827;color:#201804;font-weight:850;cursor:pointer}
#rd-inbox-count{min-width:25px;padding:4px;border-radius:16px;background:#1a273b;color:#fff0b2;font-size:12px;text-align:center}
#rd-inbox-dialog{width:min(620px,calc(100% - 24px));max-height:88dvh;padding:17px;border:1px solid #d8ad5b;border-radius:22px;background:linear-gradient(150deg,#182d46,#0b1524);color:#edf3fd;box-shadow:0 16px 48px #000a;overflow:auto}
#rd-inbox-dialog::backdrop{background:#000a;backdrop-filter:blur(7px)}
.rd-inbox-head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:8px}
.rd-inbox-head h2{font-size:20px;margin:0;color:#ffe3a0}
#rd-inbox-close{width:38px;min-height:38px;flex:none;padding:5px;border:1px solid #b39255;border-radius:10px;background:#283a51;color:#fff}
#rd-inbox-status{color:#cdd9e9;font-size:13px;line-height:1.4}
.rd-inbox-card{padding:14px;margin:12px 0;border:1px solid #92794a;border-radius:15px;background:linear-gradient(150deg,#233b55,#0f1e30);box-shadow:0 3px 0 #69552e;overflow-wrap:anywhere}
.rd-inbox-card h3{margin:8px 0;font-size:20px;color:#ffe09b}
.rd-inbox-paid{display:inline-block;border-radius:8px;background:#226040;color:#b4f9cf;font-size:12px;padding:5px 8px;font-weight:800}
.rd-inbox-card p{margin:6px 0;font-size:13px;color:#dee7f5}
.rd-inbox-id{display:flex;align-items:center;flex-wrap:wrap;gap:8px;margin:9px 0;font-size:16px;font-weight:800}
.rd-inbox-id button{padding:6px 8px;background:#213a57;border:1px solid #9c8756;border-radius:9px;color:#ffe4a7;font-size:12px}
.rd-inbox-send{width:100%;min-height:42px;background:linear-gradient(140deg,#a4f6b9,#43bc7a);color:#123b25;border:none;border-radius:12px;font-weight:850;margin-top:9px;cursor:pointer}
.rd-inbox-send:disabled{opacity:.5;cursor:wait}
.rd-inbox-ref{font-size:11px!important;color:#adc0d6!important}
`;document.head.append(style);
const launch=n('button','✉️ Promociones RD');launch.id='rd-inbox-launch';launch.type='button';launch.setAttribute('aria-haspopup','dialog');
const badge=n('span','0');badge.id='rd-inbox-count';badge.setAttribute('aria-live','polite');launch.append(badge);nav.prepend(launch);
const dialog=n('dialog');dialog.id='rd-inbox-dialog';dialog.setAttribute('aria-labelledby','rd-inbox-title');
const head=n('div',undefined,'rd-inbox-head'),title=n('h2','✉️ Recargas promocionales');title.id='rd-inbox-title';const close=n('button','✕');close.id='rd-inbox-close';close.type='button';close.setAttribute('aria-label','Cerrar buzón');head.append(title,close);
const status=n('p','Consultando pedidos…');status.id='rd-inbox-status';status.setAttribute('role','status');status.setAttribute('aria-live','polite');const list=n('div');dialog.append(head,status,list);document.body.append(dialog);
let loading=false,sending=false,signature='';
const date=ms=>new Date(ms).toLocaleString('es-PE',{timeZone:'America/Lima',dateStyle:'short',timeStyle:'short'});
function render(rows,total){
 list.replaceChildren();status.textContent=total?total+' pedido(s) pagado(s) pendiente(s) de envío manual.':'No hay recargas promocionales pendientes.';
 for(const order of rows){
  const card=n('section',undefined,'rd-inbox-card'),paid=n('span',order.auto_approved?'Pago confirmado por MacroDroid':'Pago confirmado','rd-inbox-paid'),h=n('h3',Number(order.diamonds).toLocaleString('es-PE')+' 💎 · S/ '+(order.cents/100).toFixed(2));
  const account=n('p','Jugador: '+(order.nickname||'Nombre no disponible')),id=n('div',undefined,'rd-inbox-id'),value=n('span','ID: '+order.player_id),copy=n('button','Copiar ID');copy.type='button';copy.onclick=async()=>{try{await navigator.clipboard.writeText(order.player_id);copy.textContent='Copiado ✓'}catch{copy.textContent='Selecciona el ID'}};id.append(value,copy);
  const payment=n('p','Método: '+order.payment_method),created=n('p','Pedido creado: '+date(order.created)),ref=n('p','Pedido: '+order.id,'rd-inbox-ref'),send=n('button','MARCAR COMO ENVIADO ✓','rd-inbox-send'),msg=n('p','');send.type='button';msg.setAttribute('role','status');
  send.onclick=async()=>{if(sending||!confirm('¿Ya entregaste '+order.diamonds+' diamantes al ID '+order.player_id+'? Confirma solo después de realizar la recarga manual.'))return;sending=true;send.disabled=true;msg.textContent='Registrando entrega…';try{const response=await fetch('/api/yape/orders',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'deliver',orderId:order.id,confirmed:true})});const j=await response.json();if(!response.ok||j.status!=='delivered')throw Error(j.error||'No se registró la entrega.');signature='';card.remove();status.textContent='Entrega registrada. El cliente ya puede ver el producto enviado.';}catch(e){msg.textContent=e.message;send.disabled=false}finally{sending=false;void load(true)}};
  card.append(paid,h,account,id,payment,created,ref,send,msg);list.append(card);
 }
 if(total>rows.length)list.append(n('p','Se muestran las 100 primeras recargas pendientes.'));
}
async function load(force=false){
 if(loading||sending||document.hidden&&!force)return;loading=true;
 try{const response=await fetch('/api/yape/orders?view=rd_inbox',{cache:'no-store',credentials:'same-origin'});const j=await response.json();if(!response.ok||j.ok!==true||!Array.isArray(j.orders)||!Number.isSafeInteger(j.total))throw Error('No se pudo consultar el buzón.');badge.textContent=String(j.total);badge.style.background=j.total?'#bc302a':'#1a273b';const next=j.total+':'+j.orders.map(o=>o.id).join(',');if(dialog.open&&(force||next!==signature)){signature=next;render(j.orders,j.total);}}
 catch{badge.textContent='—';if(dialog.open)status.textContent='No se pudo consultar el buzón. Intenta de nuevo.'}finally{loading=false}
}
launch.onclick=()=>{if(!dialog.open)dialog.showModal();signature='';status.textContent='Consultando pedidos…';void load(true)};close.onclick=()=>dialog.close();
document.addEventListener('visibilitychange',()=>{if(!document.hidden)void load(true)});setInterval(()=>void load(),15000);void load();
})();