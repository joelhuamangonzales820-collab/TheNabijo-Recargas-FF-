(() => {
 'use strict';
 const $=id=>document.getElementById(id),dialog=$('tn-quick-wallet'),open=$('tn-quick-wallet-open');
 if(!dialog||!open)return;
 const close=$('tn-qw-close'),search=$('tn-qw-search'),query=$('tn-qw-query'),results=$('tn-qw-results'),more=$('tn-qw-more'),status=$('tn-qw-status'),credit=$('tn-qw-credit'),amount=$('tn-qw-amount'),reason=$('tn-qw-reason'),submit=$('tn-qw-submit'),reset=$('tn-qw-reset'),result=$('tn-qw-result');
 const cardSearch=$('tn-qw-card-search'),first=$('tn-qw-first'),last=$('tn-qw-last'),cardVerify=$('tn-qw-card-verify');
 const money=c=>'S/ '+(c/100).toFixed(2),validBlocks=(a,b)=>/^\d{4}$/.test(a)&&/^\d{4}$/.test(b);
 const cardLabel=u=>validBlocks(u.cardFirst||'',u.cardLast||'')?'Tarjeta: '+u.cardFirst+' •••• '+u.cardLast:'';
 let selected=null,mode=1,attempt=null,saving=false,loading=false,term='',offset=null,seen=new Set(),cardTerm=null;
 function msg(el,value,type=''){el.textContent=value;el.toggleAttribute('data-error',type==='error');el.toggleAttribute('data-success',type==='success')}
 function cents(){const v=amount.value.trim();return /^\d{1,5}(?:\.\d{1,2})?$/.test(v)?Math.round(Number(v)*100):0}
 function preview(){
  const value=cents(),next=selected?selected.balanceCent+mode*value:null,after=$('tn-qw-after');
  after.textContent=selected&&value>0&&value<=1000000?(next<0?'Saldo insuficiente':money(next)):'—';
  after.toggleAttribute('data-error',next!==null&&next<0);
 }
 function lock(){
  const blocked=saving||!!attempt;
  for(const el of [query,search.querySelector('button'),first,last,cardVerify,more,amount,reason,reset].filter(Boolean))el.disabled=blocked||loading;
  for(const el of results.querySelectorAll('button'))el.disabled=blocked||loading||el.dataset.unavailable==='true';
  close.disabled=saving;submit.disabled=saving||!selected||loading;
  submit.textContent=saving?'Guardando…':attempt?'Reintentar mismo ajuste':mode===1?'Confirmar y agregar saldo':'Confirmar y quitar saldo';
  submit.dataset.kind=mode===1?'credit':'debit';
 }
 function clearSelection(){if(attempt||saving)return;selected=null;mode=1;credit.hidden=true;credit.reset();preview();msg(result,'');for(const button of results.querySelectorAll('button'))button.setAttribute('aria-pressed','false');lock()}
 function select(u,button,sign){
  if(attempt||saving||loading||sign===-1&&u.balanceCent<=0)return;
  selected=u;mode=sign;
  for(const b of results.querySelectorAll('button'))b.setAttribute('aria-pressed',String(b===button));
  $('tn-qw-name').textContent=u.alias||u.name||'Cliente';
  $('tn-qw-id').textContent=(u.name&&u.alias&&u.name!==u.alias?u.name+' · ':'')+(cardLabel(u)||'ID: '+u.user_id);
  $('tn-qw-current').textContent=money(u.balanceCent);
  credit.reset();credit.hidden=false;
  $('tn-qw-amount-label').textContent=mode===1?'Importe a agregar (S/)':'Importe a quitar (S/)';
  amount.max=String(mode===1?10000:Math.min(10000,u.balanceCent/100));
  reason.placeholder=mode===1?'Ej. Recarga externa por Yape':'Ej. Corrección de saldo';
  msg(result,'');preview();lock();amount.focus();
 }
 function render(u){
  if(!u||typeof u.user_id!=='string'||!u.user_id||!Number.isSafeInteger(u.balanceCent)||u.balanceCent<0||seen.has(u.user_id))return;
  seen.add(u.user_id);
  const card=document.createElement('article');card.className='tn-qw-customer';
  const head=document.createElement('div');head.className='tn-qw-customer-head';
  const details=document.createElement('span'),name=document.createElement('strong'),label=document.createElement('small'),bal=document.createElement('b');
  name.textContent=u.alias||u.name||'Sin alias';label.textContent=(u.name&&u.name!==name.textContent?u.name+' · ':'')+(cardLabel(u)||'ID: '+u.user_id);bal.textContent=money(u.balanceCent);
  details.append(name,label);head.append(details,bal);
  const actions=document.createElement('div');actions.className='tn-qw-customer-actions';
  for(const [sign,text,kind] of [[1,'+ Agregar saldo','credit'],[-1,'− Quitar saldo','debit']]){
   const button=document.createElement('button');button.type='button';button.textContent=text;button.dataset.kind=kind;button.setAttribute('aria-pressed','false');
   button.setAttribute('aria-label',text+' de '+(u.alias||u.name||u.user_id));
   if(sign===-1&&u.balanceCent===0){button.dataset.unavailable='true';button.disabled=true;button.title='El cliente no tiene saldo para retirar'}
   button.onclick=()=>select(u,button,sign);actions.append(button);
  }
  card.append(head,actions);results.append(card);
 }
 async function lookup(append=false,byCard=false){
  if(loading||saving||attempt||append&&offset===null)return;
  if(!append){
   if(byCard){const a=first.value.trim(),b=last.value.trim();if(!validBlocks(a,b)){msg(status,'Ingresa los primeros y últimos 4 dígitos.','error');return}cardTerm={cardFirst:a,cardLast:b};term=''}
   else{term=query.value.trim();if(!term){msg(status,'Escribe un alias, nombre o ID de cuenta.','error');return}cardTerm=null}
   clearSelection();results.replaceChildren();seen=new Set();offset=null
  }
  loading=true;more.hidden=true;lock();msg(status,'Buscando clientes…');
  try{
   const params=cardTerm?{view:'admin_wallet_card',...cardTerm}:{view:'admin_wallet',q:term,offset:String(append?offset:0)};
   const r=await fetch('/api/yape/orders?'+new URLSearchParams(params),{cache:'no-store'});
   const j=await r.json();if(!r.ok||!Array.isArray(j.customers))throw Error(j.error||'No se pudieron consultar los clientes.');
   for(const u of j.customers)render(u);offset=Number.isSafeInteger(j.next)&&j.next>=0?j.next:null;more.hidden=offset===null;
   msg(status,results.children.length?(cardTerm?'✓ Tarjeta verificada. Confirma el cliente y elige la acción.':(results.children.length===1?'1 cliente encontrado.':results.children.length+' clientes encontrados.')+' Elige la acción.'):(cardTerm?'No existe una tarjeta activa con esos dos bloques.':'No se encontraron clientes.'),cardTerm&&results.children.length?'success':'');
  }catch(e){msg(status,e.message||'No se pudieron consultar los clientes.','error');more.hidden=true}
  finally{loading=false;lock()}
 }
 open.addEventListener('click',()=>{if(!dialog.open)dialog.showModal();if(attempt){msg(result,'Hay un ajuste pendiente de confirmar. Reintenta el mismo ajuste; no realices otro.','error');submit.focus()}else (first||query).focus()});
 close.addEventListener('click',()=>{if(!saving)dialog.close()});
 dialog.addEventListener('cancel',e=>{if(saving)e.preventDefault()});
 dialog.addEventListener('close',()=>open.focus());
 search.addEventListener('submit',e=>{e.preventDefault();lookup()});
 cardSearch?.addEventListener('submit',e=>{e.preventDefault();lookup(false,true)});
 function invalidateCard(){if(!cardTerm||saving||attempt||loading)return;cardTerm=null;clearSelection();results.replaceChildren();seen=new Set();offset=null;more.hidden=true;msg(status,'Verifica nuevamente los bloques de la tarjeta.')}
 for(const field of [first,last].filter(Boolean)){
  field.addEventListener('input',()=>{field.value=field.value.replace(/\D/g,'').slice(0,4);invalidateCard()});
  field.addEventListener('paste',e=>{const digits=(e.clipboardData?.getData('text')||'').replace(/[\s-]/g,'');if(/^\d{12}$|^\d{8}$/.test(digits)){e.preventDefault();first.value=digits.slice(0,4);last.value=digits.slice(-4);invalidateCard();cardVerify.focus()}})
 }
 more.addEventListener('click',()=>lookup(true));reset.addEventListener('click',()=>{clearSelection();query.focus()});amount.addEventListener('input',preview);
 credit.addEventListener('submit',async e=>{
  e.preventDefault();if(saving||!selected||loading)return;
  if(!attempt){
   const value=cents(),deltaCents=mode*value,why=reason.value.trim();
   if(!Number.isSafeInteger(deltaCents)||value<=0||value>1000000||why.length<5||why.length>300){msg(result,'Ingresa un importe válido y un motivo de 5 a 300 caracteres.','error');return}
   if(selected.balanceCent+deltaCents<0){msg(result,'Saldo insuficiente. No se permiten saldos negativos.','error');return}
   if(!confirm('¿'+(mode===1?'Agregar ':'Quitar ')+money(value)+(mode===1?' a ':' de ')+(selected.alias||selected.name||selected.user_id)+(cardLabel(selected)?' ('+cardLabel(selected)+')':'')+'? Saldo actual: '+money(selected.balanceCent)+'. Nuevo saldo: '+money(selected.balanceCent+deltaCents)+'.'))return;
   attempt={action:'wallet_adjust',userId:selected.user_id,requestId:crypto.randomUUID(),expectedCents:selected.balanceCent,deltaCents,reason:why,confirmed:true,...(validBlocks(selected.cardFirst||'',selected.cardLast||'')?{cardFirst:selected.cardFirst,cardLast:selected.cardLast}:{})};
  }
  const payload=attempt;saving=true;lock();msg(result,'Registrando ajuste…');
  try{
   const r=await fetch('/api/yape/orders',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});const j=await r.json();
   if(r.ok&&j.ok===true&&Number.isSafeInteger(j.balanceCent)){
    const name=selected.alias||selected.name||selected.user_id;attempt=null;selected=null;credit.reset();credit.hidden=true;results.replaceChildren();seen=new Set();more.hidden=true;offset=null;
    msg(status,(payload.deltaCents>0?'Saldo agregado a ':'Saldo quitado de ')+name+': '+(payload.deltaCents>0?'+':'−')+money(Math.abs(payload.deltaCents))+'. Saldo actualizado: '+money(j.balanceCent)+'.','success');query.focus();
   }else if(r.status>=400&&r.status<500&&typeof j.error==='string'){
    attempt=null;selected=null;credit.reset();credit.hidden=true;msg(result,'');results.replaceChildren();seen=new Set();more.hidden=true;offset=null;msg(status,j.error+' Busca al cliente nuevamente y revisa su saldo.','error');
   }else throw Error('No se pudo confirmar el resultado.');
  }catch{msg(result,'Resultado sin confirmar. Reintenta el mismo ajuste; conserva la referencia para evitar duplicados. Si cierras el panel, comprueba el historial antes de hacer otro ajuste.','error')}
  finally{saving=false;lock()}
 });
 lock();
})();