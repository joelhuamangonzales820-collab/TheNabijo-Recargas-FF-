(()=>{
 const $=s=>document.querySelector(s),root=$('#ranking-management'),month=$('#ranking-month');
 if(!root||!month)return;
 const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n};
 const label=(text,input)=>{const n=el('label',text);n.append(input);return n};
 const input=(type,placeholder)=>Object.assign(el('input'),{type,placeholder});
 const button=(text,type='button')=>Object.assign(el('button',text),{type});
 const opt=(value,text)=>Object.assign(el('option',text),{value});
 const money=cent=>(cent<0?'−':'')+'S/ '+(Math.abs(cent)/100).toFixed(2);
 const date=ms=>new Date(ms).toLocaleString('es-PE',{timeZone:'America/Lima',dateStyle:'short',timeStyle:'short'});
 const requestedSale=new URLSearchParams(location.search).get('rankSale')||'';
 const box=el('details',undefined,'tn-rank-tools'),summary=el('summary','🏆 Gestionar ranking y compras externas'),hint=el('p','Vincula una venta externa ya registrada o corrige un importe. Los cambios no afectan saldos, envíos, ganancias ni rango VIP.');
 const link=el('a','Registrar venta externa ↗');link.href='/ventas-externas';
 const searchForm=el('form',undefined,'tn-rank-grid'),search=input('search','Alias o nombre');search.maxLength=60;searchForm.append(label('Buscar comprador',search),button('Buscar','submit'));
 const guestForm=el('form',undefined,'tn-rank-grid'),guest=input('text','Alias de la persona sin cuenta');guest.required=true;guest.minLength=2;guest.maxLength=60;guestForm.append(label('Nuevo cliente externo (sin cuenta)',guest),button('Agregar','submit'));
 const form=el('form'),person=el('select'),mode=el('select'),sale=el('select'),sign=el('select'),amount=input('number','Ej. 25.00'),reason=input('text','Ej. Corrección de una recarga externa'),save=button('Guardar en ranking','submit');
 person.required=true;mode.append(opt('external','Vincular una venta externa'),opt('adjustment','Ajuste manual del ranking'),opt('orders','Actualizar cantidad de pedidos'));sign.append(opt('1','Sumar importe (+)'),opt('-1','Restar importe (−)'));amount.min='0.01';amount.max='100000';amount.step='0.01';reason.required=true;reason.minLength=3;reason.maxLength=200;
 const orderCount=input('number','Ej. 25');orderCount.min='0';orderCount.max='100000';orderCount.step='1';const ordersLabel=label('Cantidad TOTAL de pedidos del mes',orderCount);
 const saleLabel=label('Venta externa sin asignar',sale),adjust=el('div',undefined,'tn-rank-grid');adjust.append(label('Tipo de ajuste',sign),label('Importe (S/)',amount));
 form.append(label('Comprador',person),label('Operación',mode),saleLabel,adjust,ordersLabel,label('Motivo obligatorio',reason),save);
 const msg=el('p','');msg.setAttribute('role','status');msg.setAttribute('aria-live','polite');
 const history=el('div',undefined,'tn-rank-history');
 box.append(summary,hint,link,searchForm,guestForm,form,msg,el('h3','Historial de correcciones y vínculos'),history);
 root.append(box);
 let seq=0,writing=false,attempt=null,activeMonth='',prefill=requestedSale,selectedGuest=null,selectedBuyer=null;
 const allowed=()=>!$('#monthly-ranking').hidden&&!$('#private').hidden;
 function syncMode(){const external=mode.value==='external',orders=mode.value==='orders';saleLabel.hidden=!external;sale.required=external;adjust.hidden=external||orders;amount.required=!external&&!orders;ordersLabel.hidden=!orders;orderCount.required=orders;save.disabled=writing||!person.value||(external&&!sale.value)}
 mode.onchange=syncMode;person.onchange=syncMode;sale.onchange=syncMode;syncMode();
 async function api(url,body){const r=await fetch(url,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{cache:'no-store'});let j;try{j=await r.json()}catch{throw Error('Respuesta inválida del servidor.')};if(!r.ok)throw Error(j.error||'No se pudo completar la operación.');return j}
 async function load(){
  if(!box.open||!allowed())return;
  const seqNo=++seq,currentMonth=month.value,oldPerson=person.value,oldSale=sale.value;msg.textContent='Cargando opciones…';save.disabled=true;
  try{
   const j=await api('/api/auth/ranking-management?'+new URLSearchParams({month:currentMonth,q:search.value.trim(),sale:prefill}));
   if(seqNo!==seq||!allowed())return;
   activeMonth=j.month;person.replaceChildren(opt('','Selecciona un comprador'));
   for(const u of j.customers)person.append(opt(u.participant,(u.alias||u.name||'Sin alias')+(u.guest?' · Sin cuenta':u.alias&&u.name?' · '+u.name:'')+' · '+(u.guest?'Externo':'Registrado')));
   if(selectedGuest&&!Array.from(person.options).some(o=>o.value===selectedGuest.participant))person.append(opt(selectedGuest.participant,selectedGuest.alias+' · Externo'));
   if(selectedBuyer){if(!Array.from(person.options).some(o=>o.value===selectedBuyer.participant))person.append(opt(selectedBuyer.participant,selectedBuyer.alias));person.value=selectedBuyer.participant;orderCount.value=String(selectedBuyer.orders);mode.value='orders';selectedBuyer=null}else if(selectedGuest){person.value=selectedGuest.participant;selectedGuest=null}else person.value=Array.from(person.options).some(o=>o.value===oldPerson)?oldPerson:'';
   sale.replaceChildren(opt('','Selecciona una venta'));
   for(const s of j.sales)sale.append(opt(s.id,s.product+' · '+money(s.sale_cent)+' · '+date(s.occurred)+(s.reference?' · '+s.reference:'')));
   if(prefill){sale.value=prefill;if(!sale.value)msg.textContent='La venta seleccionada ya está vinculada, anulada o no existe.';prefill=''}else if(Array.from(sale.options).some(o=>o.value===oldSale))sale.value=oldSale;
   history.replaceChildren();
   if(!j.history.length)history.append(el('p','Sin registros de gestión para este mes.'));
   for(const x of j.history){
    const row=el('div',undefined,'tn-rank-log'),external=x.kind==='external',orders=x.kind==='orders',voided=!!x.voided_at||(external&&x.sale_voided_at!=null);
    row.append(el('strong',x.alias+' · '+(orders?x.requested_count+' pedidos':external?(x.sale_cent==null?'Venta externa':money(x.sale_cent)):money(x.delta_cent))),
      el('p',(orders?'Corrección de pedidos ('+(x.delta_orders>0?'+':'')+x.delta_orders+')':external?'Venta externa: '+(x.product||'no disponible'):'Ajuste manual')+' · '+(voided?'Anulado / no computa':'Activo')),
      el('p',x.reason+' · '+date(x.created_at)));
    if(x.void_reason)row.append(el('p','Motivo de anulación: '+x.void_reason));
    if(!x.voided_at){const remove=button('Anular '+(external?'vínculo':'ajuste'));remove.onclick=()=>{const why=prompt('Motivo de anulación (no elimina la venta original):');if(why===null)return;if(why.trim().length<3||why.trim().length>200){msg.textContent='Indica un motivo de 3 a 200 caracteres.';return}write({action:orders?'void-orders':'void',id:x.id,reason:why.trim()},'Registro anulado.');};row.append(remove)}
    history.append(row);
   }
   if(msg.textContent==='Cargando opciones…')msg.textContent=j.sales.length?'Selecciona el comprador y la operación.':'No hay ventas externas pendientes de vincular para este mes. Puedes registrar una o hacer un ajuste manual.';
  }catch(e){if(seqNo===seq)msg.textContent=e.message}
  finally{if(seqNo===seq)syncMode()}
 }
 async function write(body,success){
  if(writing||!allowed())return;writing=true;for(const b of box.querySelectorAll('button'))b.disabled=true;msg.textContent='Guardando…';
  try{const result=await api('/api/auth/ranking-management',body);attempt=null;if(body.action==='guest'){selectedGuest=result;search.value='';guest.value=''}else{reason.value='';amount.value='';orderCount.value='';sale.value='';if(result.month&&result.month!==month.value)month.value=result.month}
   await load();window.dispatchEvent(new Event('tn:ranking-refresh'));msg.textContent=success;
  }catch(e){msg.textContent=e.message}
  finally{writing=false;for(const b of box.querySelectorAll('button'))b.disabled=false;syncMode()}
 }
 searchForm.onsubmit=e=>{e.preventDefault();load()};
 guestForm.onsubmit=e=>{e.preventDefault();const alias=guest.value.trim();write({action:'guest',id:crypto.randomUUID(),alias},'Cliente externo agregado. Selecciona una venta o ajuste para que aparezca en el ranking.')};
 form.onsubmit=e=>{
  e.preventDefault();if(!person.value||activeMonth!==month.value)return;
  const common={action:mode.value,participant:person.value,month:month.value,reason:reason.value.trim()};
  if(mode.value==='external'){if(!sale.value)return;common.saleId=sale.value}else if(mode.value==='orders'){if(!/^\d+$/.test(orderCount.value)){msg.textContent='Indica una cantidad total válida.';return}common.orderCount=Number(orderCount.value)}else{const val=amount.value;if(!/^\d+(\.\d{1,2})?$/.test(val)){msg.textContent='Indica un importe válido con máximo dos decimales.';return}common.deltaCent=Number(sign.value)*Math.round(Number(val)*100)}
  const key=JSON.stringify(common);if(!attempt||attempt.key!==key)attempt={key,id:crypto.randomUUID()};
  if(!confirm('¿Guardar esta operación únicamente en el ranking mensual?'))return;
  write({...common,id:attempt.id},'Operación guardada. Ranking actualizado.');
 };
 box.ontoggle=()=>{if(box.open)load()};month.addEventListener('change',()=>{activeMonth='';load()});
 window.addEventListener('tn:ranking-edit-orders',event=>{if(!allowed())return;selectedBuyer=event.detail;search.value='';box.open=true;box.scrollIntoView({behavior:'smooth',block:'start'});load()});
 window.addEventListener('tn:ranking-loaded',()=>{if(requestedSale&&prefill&&!box.open){box.open=true}else if(box.open&&activeMonth!==month.value)load()});
 window.addEventListener('tn:ranking-clear',()=>{seq++;activeMonth='';box.open=false;person.replaceChildren();sale.replaceChildren();history.replaceChildren();selectedBuyer=null;msg.textContent=''});
 if(requestedSale){box.open=true;if(allowed())load()}
})();
