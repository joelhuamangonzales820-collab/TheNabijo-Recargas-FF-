(()=>{
 'use strict';
 const dialog=document.querySelector('#ml-verify'),form=document.querySelector('#ml-form'),id=document.querySelector('#ml-id'),zone=document.querySelector('#ml-zone'),submit=document.querySelector('#ml-submit'),msg=document.querySelector('#ml-result'),result=document.querySelector('#ml-account'),name=document.querySelector('#ml-account-name'),accountIds=document.querySelector('#ml-account-ids'),product=document.querySelector('#ml-product'),price=document.querySelector('#ml-price'),art=document.querySelector('#ml-selected-art');
 const orderPreview=document.querySelector('#ml-order-preview'),orderSummary=document.querySelector('#ml-order-summary'),paymentInfo=document.querySelector('#ml-payment-info'),pay=document.querySelector('#ml-payment'),notice=document.querySelector('#ml-pilot-status');
 const formatValid=()=> /^\d{4,20}$/.test(id.value)&&/^\d{1,10}$/.test(zone.value);
 msg.dataset.build='5';
 let generation=0,active=null,ownerPilot=false,selectedCard=null;
 const pilotCard=()=>selectedCard?.dataset.kind==='diamonds'&&selectedCard.dataset.amount==='5'&&Number(selectedCard.dataset.priceCents)===50;
 function updatePayment(){const active=ownerPilot&&pilotCard()&&msg.dataset.state==='valid'&&!!dialog.dataset.verifiedName;pay.hidden=!active;pay.disabled=!active;paymentInfo.textContent=active?'Prueba privada · confirma la cuenta y elige Yape, Binance USDT o tu saldo.':'Recargas en preparación. Todavía no realices pagos para este paquete.';}
 fetch('/api/auth/me',{cache:'no-store',credentials:'same-origin'}).then(async r=>{if(!r.ok)return;const account=await r.json();ownerPilot=account.authenticated===true&&account.owner===true;if(ownerPilot){notice.textContent='Prueba privada del propietario: 5 diamantes por S/ 0.50. Verifica el ID y la zona. Los demás paquetes siguen en preparación.';const b=document.querySelector('.product[data-kind="diamonds"][data-amount="5"] .buy');if(b)b.textContent='COMPRAR · PRUEBA';updatePayment()}}).catch(()=>{});
 function reset(message='Ingresa ambos números tal como aparecen en tu perfil.'){
  generation++;active?.abort();active=null;window.resetYapeCheckout?.();delete dialog.dataset.verifiedId;delete dialog.dataset.verifiedZone;delete dialog.dataset.verifiedName;delete msg.dataset.http;delete msg.dataset.apiVersion;delete msg.dataset.responseState;delete msg.dataset.reason;result.hidden=true;orderPreview.hidden=true;pay.hidden=true;pay.disabled=true;orderSummary.textContent='';name.textContent='';accountIds.textContent='';msg.dataset.state='idle';msg.textContent=message;submit.disabled=!formatValid();submit.textContent='Verificar cuenta';
 }
 document.querySelectorAll('.product .buy').forEach(btn=>btn.addEventListener('click',()=>{
  const card=btn.closest('.product');
  if(!card||dialog.open)return;
  selectedCard=card;dialog.dataset.productId=pilotCard()?'940001':'';dialog.dataset.unitCents=card.dataset.priceCents;dialog.dataset.quantity='1';
  product.textContent=card.querySelector('h3').textContent;
  const cents=Number(card.dataset.priceCents);
  price.textContent='S/ '+(cents/100).toFixed(2);
  window.TNPrice?.set(price,cents);
  art.src=card.querySelector('.product-art').getAttribute('src');
  form.reset();reset();dialog.showModal();id.focus();
 }));
 document.querySelector('#ml-close').addEventListener('click',()=>dialog.close());
 dialog.addEventListener('close',()=>{form.reset();reset();selectedCard=null});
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
    msg.dataset.state='valid';msg.textContent='Cuenta confirmada. Revisa que el nombre y los números sean correctos.';dialog.dataset.verifiedId=playerId;dialog.dataset.verifiedZone=zoneId;dialog.dataset.verifiedName=data.name.trim();orderSummary.textContent=product.textContent+' · '+price.textContent+' · '+name.textContent+' · ID '+playerId+' · Zona '+zoneId;orderPreview.hidden=false;updatePayment();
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
