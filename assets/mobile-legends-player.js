(()=>{
 'use strict';
 const dialog=document.querySelector('#ml-verify'),form=document.querySelector('#ml-form'),id=document.querySelector('#ml-id'),zone=document.querySelector('#ml-zone'),submit=document.querySelector('#ml-submit'),msg=document.querySelector('#ml-result'),result=document.querySelector('#ml-account'),name=document.querySelector('#ml-account-name'),accountIds=document.querySelector('#ml-account-ids'),product=document.querySelector('#ml-product'),price=document.querySelector('#ml-price'),art=document.querySelector('#ml-selected-art');
 const orderPreview=document.querySelector('#ml-order-preview'),orderSummary=document.querySelector('#ml-order-summary'),paymentPanel=document.querySelector('#ml-payment-panel');
 const formatValid=()=> /^\d{4,20}$/.test(id.value)&&/^\d{1,10}$/.test(zone.value);
 msg.dataset.build='5';
 let generation=0,active=null;
 function reset(message='Ingresa ambos números tal como aparecen en tu perfil.'){
  generation++;active?.abort();active=null;delete msg.dataset.http;delete msg.dataset.apiVersion;delete msg.dataset.responseState;delete msg.dataset.reason;result.hidden=true;orderPreview.hidden=true;paymentPanel.hidden=true;orderSummary.textContent='';name.textContent='';accountIds.textContent='';msg.dataset.state='idle';msg.textContent=message;submit.disabled=!formatValid();submit.textContent='Verificar cuenta';
 }
 document.querySelectorAll('.product .buy').forEach(btn=>btn.addEventListener('click',()=>{
  const card=btn.closest('.product');
  if(!card||dialog.open)return;
  product.textContent=card.querySelector('h3').textContent;
  const cents=Number(card.dataset.priceCents);
  price.textContent='S/ '+(cents/100).toFixed(2);
  window.TNPrice?.set(price,cents);
  art.src=card.querySelector('.product-art').getAttribute('src');
  form.reset();reset();dialog.showModal();id.focus();
 }));
 const checkout=document.querySelector('#ml-checkout'),methodView=document.querySelector('#ml-method-view'),paymentView=document.querySelector('#ml-payment-view'),methodNext=document.querySelector('#ml-method-next'),methodHint=document.querySelector('#ml-method-hint');
 let selectedMethod='',clockTimer=null,secondsLeft=900,walletLookup=0;
 const clock=document.querySelector('#ml-checkout-clock');
 function showClock(){clock.textContent=String(Math.floor(secondsLeft/60)).padStart(2,'0')+':'+String(secondsLeft%60).padStart(2,'0')}
 function stopClock(){if(clockTimer){clearInterval(clockTimer);clockTimer=null}}
 function startClock(){stopClock();secondsLeft=900;showClock();clockTimer=setInterval(()=>{secondsLeft=Math.max(0,secondsLeft-1);showClock();if(!secondsLeft){stopClock();document.querySelector('#ml-demo-result').textContent='La demostración terminó. No se creó ninguna orden ni se recibió dinero.';methodNext.disabled=true}},1000)}
 document.querySelector('#ml-continue').addEventListener('click',()=>{if(orderPreview.hidden)return;paymentPanel.hidden=false;selectedMethod='';methodNext.disabled=true;methodHint.textContent='Elige un método para continuar.';document.querySelectorAll('.method-card').forEach(b=>b.setAttribute('aria-pressed','false'));document.querySelector('#ml-checkout-product').textContent=product.textContent;document.querySelector('#ml-checkout-price').textContent=price.textContent;const cents=Number(document.querySelector('.product[data-price-cents]')?.dataset.priceCents);const activeCard=[...document.querySelectorAll('.product')].find(card=>card.querySelector('h3')?.textContent===product.textContent);const orderCents=Number(activeCard?.dataset.priceCents);window.TNPrice?.set(document.querySelector('#ml-binance-usdt'),orderCents);window.TNPrice?.set(document.querySelector('#ml-checkout-usdt'),orderCents);document.querySelector('#ml-demo-result').textContent='';methodView.hidden=false;paymentView.hidden=true;startClock();checkout.showModal()});
 async function readWalletBalance(){
  const request=++walletLookup,balance=document.querySelector('#ml-wallet-balance'),state=document.querySelector('#ml-wallet-state');
  balance.textContent='Consultando…';state.textContent='Verificando sesión';
  try{
   const auth=await fetch('/api/auth/me',{cache:'no-store',credentials:'same-origin'});
   const account=await auth.json();
   if(request!==walletLookup)return;
   if(!auth.ok||account.authenticated!==true){balance.textContent='—';state.textContent='Inicia sesión para consultar';methodHint.textContent='Inicia sesión para consultar tu saldo.';return}
   const response=await fetch('/api/yape/orders?view=wallet',{cache:'no-store',credentials:'same-origin'});
   const data=await response.json();
   if(request!==walletLookup)return;
   if(!response.ok||!Number.isSafeInteger(data.balanceCent)||data.balanceCent<0)throw Error(data.error||'No se pudo consultar el saldo');
   balance.textContent='S/ '+(data.balanceCent/100).toFixed(2);state.textContent='Saldo disponible';
   methodHint.textContent='Saldo consultado desde tu billetera de TheNabijoStore. El pago con saldo aún no está habilitado para Mobile Legends.';
  }catch(error){if(request!==walletLookup)return;balance.textContent='—';state.textContent='No disponible';methodHint.textContent='No se pudo consultar tu saldo. Intenta actualizar o inicia sesión nuevamente.'}
 }
 document.querySelectorAll('.method-card').forEach(btn=>btn.addEventListener('click',async()=>{
  selectedMethod=btn.dataset.method;
  document.querySelectorAll('.method-card').forEach(b=>b.setAttribute('aria-pressed',String(b===btn)));
  if(selectedMethod==='Mi saldo'){methodNext.disabled=true;await readWalletBalance();return}
  methodHint.textContent='Seleccionado: '+selectedMethod+' · vista previa.';methodNext.disabled=secondsLeft===0;
 }));
 methodNext.addEventListener('click',()=>{if(!selectedMethod||secondsLeft===0)return;methodView.hidden=true;paymentView.hidden=false;document.querySelector('#ml-payment-step').textContent=selectedMethod+' · Paso 1 de 2';document.querySelector('#ml-payment-method-name').textContent=selectedMethod;document.querySelector('#ml-payment-amount').textContent=price.textContent});
 document.querySelector('#ml-method-back').addEventListener('click',()=>{paymentView.hidden=true;methodView.hidden=false;document.querySelector('#ml-demo-result').textContent=''});
 document.querySelector('#ml-demo-confirm').addEventListener('click',()=>{document.querySelector('#ml-demo-result').textContent='Simulación finalizada: no se recibió ningún pago, no se creó una orden y no se enviaron diamantes.'});
 function closeCheckout(){walletLookup++;stopClock();checkout.close();methodView.hidden=false;paymentView.hidden=true;selectedMethod='';methodNext.disabled=true;document.querySelectorAll('.method-card').forEach(b=>b.setAttribute('aria-pressed','false'))}
 function cancelOrder(){closeCheckout();if(dialog.open)dialog.close()}
 document.querySelector('#ml-cancel-method').addEventListener('click',cancelOrder);
 document.querySelector('#ml-cancel-payment').addEventListener('click',cancelOrder);
 document.querySelector('#ml-checkout-close').addEventListener('click',closeCheckout);
 checkout.addEventListener('close',stopClock);
 checkout.addEventListener('click',e=>{if(e.target===checkout)closeCheckout()});

 document.querySelector('#ml-close').addEventListener('click',()=>dialog.close());
 dialog.addEventListener('close',()=>{form.reset();reset()});
 form.addEventListener('input',()=>reset());
 form.addEventListener('submit',async e=>{
  e.preventDefault();
  if(!formatValid()||active)return;
  reset();const token=generation,playerId=id.value,zoneId=zone.value,controller=new AbortController();active=controller;
  submit.disabled=true;submit.textContent='Verificando…';msg.textContent='Consultando los datos de tu cuenta…';
  const timeout=setTimeout(()=>controller.abort(),65000);
  try{
   const response=await fetch('/api/mobile-legends-player',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({playerId,zoneId}),credentials:'same-origin',cache:'no-store',signal:controller.signal});
   const data=await response.json();
   if(token!==generation||!dialog.open)return;
   // Record only status codes, never IDs, account names or provider payloads.
   msg.dataset.http=String(response.status);
   msg.dataset.apiVersion=String(data?.apiVersion??response.headers.get('X-TN-ML-Version')??'unknown');
   const code=v=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,60}$/.test(v)?v:'unknown';
   msg.dataset.responseState=code(data?.status);
   msg.dataset.reason=code(data?.reason);
   if(response.ok&&data.status==='valid'&&typeof data.name==='string'&&data.name.trim()){
    name.textContent=data.name;accountIds.textContent='ID: '+playerId+' · Zona: '+zoneId;result.hidden=false;
    msg.dataset.state='valid';msg.textContent='Cuenta confirmada. Revisa que el nombre y los números sean correctos.';orderSummary.textContent=product.textContent+' · '+price.textContent+' · '+name.textContent+' · ID '+playerId+' · Zona '+zoneId;orderPreview.hidden=false;
   }else if(response.ok&&data.status==='invalid'){
    msg.dataset.state='invalid';msg.textContent=data.reason==='wrong_region'?'Esta cuenta no corresponde a la región disponible.':data.reason==='player_not_found'?'No se encontró la cuenta. Comprueba ambos números.':'Comprueba el formato del ID y la zona.';
   }else{
    msg.dataset.state='idle';
    const retry=Number.isFinite(data.retryAfter)?Math.max(1,Math.min(120,Math.ceil(data.retryAfter))):5;
    const messages={
     no_compatible_offer:'No hay una opción compatible en el catálogo de verificación. Intenta más tarde.',
     catalog_connection:'No se pudo consultar el catálogo de verificación. Intenta más tarde.',
     catalog_incomplete:'El catálogo de verificación está incompleto. Intenta más tarde.',
     catalog_shape:'El catálogo devolvió un formato no compatible. Intenta más tarde.',
     catalog_pagination:'No se pudo completar la lectura de las páginas del catálogo. Intenta más tarde.',
     lookup_connection:'El servicio de verificación no pudo responder a la consulta.',
     lookup_rejected:'El servicio no aceptó la consulta de verificación para las opciones disponibles.',
     configuration_unavailable:'La conexión de verificación aún no está configurada.',
     service_unavailable:'El verificador está temporalmente fuera de servicio.',
     name_unavailable:'El servicio no devolvió el nombre de usuario. No se ha confirmado tu cuenta.',
     unexpected_response:'El servicio devolvió datos incompletos. No se ha confirmado tu cuenta.',
     not_supported:'La verificación de cuenta no está disponible para las opciones consultadas.',
     could_not_check:'El servicio no pudo comprobar los datos de tu cuenta. Intenta nuevamente.',
     checking:'El servicio está comprobando tu cuenta. Vuelve a verificar en '+retry+' segundos.',
     busy_try_again:'El servicio está ocupado. Vuelve a verificar en '+retry+' segundos.'
    };
    msg.textContent=response.status===429?'Espera un minuto antes de volver a verificar.':Object.hasOwn(messages,data.reason)?messages[data.reason]:!response.ok?'No se pudo consultar la cuenta (código '+response.status+'). Intenta nuevamente.':'No se pudo confirmar la cuenta. Intenta nuevamente.';

   }
  }catch{
   if(token===generation&&dialog.open){msg.dataset.state='idle';msg.textContent='No se pudo completar la consulta. Intenta nuevamente.'}
  }finally{
   clearTimeout(timeout);
   if(token===generation){active=null;submit.disabled=!formatValid();submit.textContent='Verificar cuenta'}
  }
 });
})();
