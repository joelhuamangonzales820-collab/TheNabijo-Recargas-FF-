(()=>{
 'use strict';
 const dialog=document.querySelector('#ml-verify'),form=document.querySelector('#ml-form'),id=document.querySelector('#ml-id'),zone=document.querySelector('#ml-zone'),submit=document.querySelector('#ml-submit'),msg=document.querySelector('#ml-result'),result=document.querySelector('#ml-account'),name=document.querySelector('#ml-account-name'),accountIds=document.querySelector('#ml-account-ids'),product=document.querySelector('#ml-product'),price=document.querySelector('#ml-price'),art=document.querySelector('#ml-selected-art');
 const buy=document.querySelector('#ml-buy-confirm'),checkout=document.querySelector('#ml-test-checkout'),summary=document.querySelector('#ml-test-summary'),createTest=document.querySelector('#ml-test-create'),testResult=document.querySelector('#ml-test-result'),methodButtons=[...document.querySelectorAll('[data-test-method]')];
 const formatValid=()=> /^\\d{4,20}$/.test(id.value)&&/^\\d{1,10}$/.test(zone.value);
 msg.dataset.build='6';
 let generation=0,active=null,selectedProduct='',selectedCents=0,selectedMethod='';
 function resetCheckout(){
  checkout.hidden=true;summary.textContent='';testResult.textContent='';createTest.disabled=true;selectedMethod='';
  methodButtons.forEach(b=>{b.setAttribute('aria-pressed','false');b.disabled=false});
 }
 function reset(message='Ingresa ambos números tal como aparecen en tu perfil.'){
  generation++;active?.abort();active=null;delete msg.dataset.http;delete msg.dataset.apiVersion;delete msg.dataset.responseState;delete msg.dataset.reason;
  result.hidden=true;buy.hidden=false;name.textContent='';accountIds.textContent='';msg.dataset.state='idle';msg.textContent=message;
  submit.disabled=!formatValid();submit.textContent='Verificar cuenta';resetCheckout();
 }
 document.querySelectorAll('.product .buy').forEach(btn=>btn.addEventListener('click',()=>{
  const card=btn.closest('.product');
  if(!card||dialog.open)return;
  selectedProduct=card.querySelector('h3').textContent;selectedCents=Number(card.dataset.priceCents);
  product.textContent=selectedProduct;price.textContent='S/ '+(selectedCents/100).toFixed(2);
  window.TNPrice?.set(price,selectedCents);
  art.src=card.querySelector('.product-art').getAttribute('src');
  form.reset();reset();dialog.showModal();id.focus();
 }));
 document.querySelector('#ml-close').addEventListener('click',()=>dialog.close());
 dialog.addEventListener('close',()=>{form.reset();reset()});
 form.addEventListener('input',()=>reset());
 buy.addEventListener('click',()=>{
  if(result.hidden||msg.dataset.state!=='valid')return;
  checkout.hidden=false;summary.textContent=selectedProduct+' · S/ '+(selectedCents/100).toFixed(2)+' · Cuenta: '+name.textContent;
  testResult.textContent='Elige un medio para continuar con la simulación.';checkout.scrollIntoView({block:'nearest',behavior:'smooth'});
 });
 methodButtons.forEach(button=>button.addEventListener('click',()=>{
  selectedMethod=button.dataset.testMethod;
  methodButtons.forEach(b=>b.setAttribute('aria-pressed',String(b===button)));
  createTest.disabled=!selectedMethod;
 }));
 createTest.addEventListener('click',()=>{
  if(!selectedMethod||msg.dataset.state!=='valid'||checkout.hidden)return;
  const order='TEST-ML-'+Date.now().toString(36).toUpperCase();
  testResult.dataset.state='valid';
  testResult.textContent='Pedido de prueba creado: '+order+' · '+selectedMethod+' · S/ '+(selectedCents/100).toFixed(2)+'. No se envió ningún pago ni diamante. No existe un pedido real.';
  createTest.disabled=true;methodButtons.forEach(b=>b.disabled=true);
 });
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
   msg.dataset.responseState=code(data?.status);msg.dataset.reason=code(data?.reason);
   if(response.ok&&data.status==='valid'&&typeof data.name==='string'&&data.name.trim()){
    name.textContent=data.name;accountIds.textContent='ID: '+playerId+' · Zona: '+zoneId;result.hidden=false;
    msg.dataset.state='valid';msg.textContent='Cuenta confirmada. Revisa que el nombre y los números sean correctos.';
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
     unexpected_response:'El servicio devolvió datos incompletos. No se ha confirmado la cuenta.',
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