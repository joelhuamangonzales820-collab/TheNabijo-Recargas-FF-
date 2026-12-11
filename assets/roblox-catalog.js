(()=>{
 const status=document.querySelector('#status'),grid=document.querySelector('#products'),retry=document.querySelector('#retry');
 const dialog=document.querySelector('#rb-verify'),form=document.querySelector('#rb-verify-form'),username=document.querySelector('#rb-username'),eligible=document.querySelector('#rb-eligible'),message=document.querySelector('#rb-verify-result'),submit=document.querySelector('#rb-verify-submit');
 const profile=document.querySelector('#rb-profile'),avatar=document.querySelector('#rb-avatar'),display=document.querySelector('#rb-display'),handle=document.querySelector('#rb-handle'),profileLabel=document.querySelector('#rb-profile-label'),profileLink=document.querySelector('#rb-profile-link');
 const payment=document.querySelector('#rb-payment'),next=document.querySelector('#rb-continue'),review=document.querySelector('#rb-review'),edit=document.querySelector('#rb-review-back'),verifyStep=document.querySelector('#rb-verify-step'),title=document.querySelector('#rb-verify-title');
 let selected=null,revision=0,confirmed=null;
 const reasons={ROBLOX_OPTIONAL_VALIDATION_DISABLED:'La identidad se confirmó, pero falta habilitar la modalidad de verificación oficial en la configuración de producción.',OC_KEY_MISSING:'Falta la clave oficial de Roblox en producción.',OC_HTTP_401:'Roblox rechazó la autenticación de la clave.',OC_HTTP_403:'Roblox no autorizó la consulta; comprueba los permisos de la clave.',OC_NETWORK:'No se pudo conectar con la API oficial de Roblox.',OC_TIMEOUT:'La API oficial no respondió a tiempo.',OC_PROFILE_MISMATCH:'Los datos de la API oficial no coinciden con la cuenta.',ROBLOX_OPEN_CLOUD_KEY_REQUIRED:'Hexz no admite verificación previa y falta configurar la conexión oficial de Roblox. No realices pagos.',ROBLOX_IDENTITY_UNCONFIRMED:'La conexión oficial de Roblox no confirmó el nombre de usuario y su ID. No realices pagos.',PROFILE_UNCONFIRMED:'Roblox no devolvió una identidad completa y Hexz no pudo confirmarla.',HEXZ_VALIDATION_UNSUPPORTED:'Hexz informa que este producto no admite verificación previa. Las compras quedan bloqueadas por seguridad.',HEXZ_OFFER_UNAVAILABLE:'Hexz no confirmó el paquete, su stock, saldo o costo.',HEXZ_RECIPIENT_INVALID:'Hexz rechazó la cuenta receptora para este paquete.',HEXZ_VALIDATION_UNCONFIRMED:'Hexz no confirmó la recarga para esta cuenta.',CHECKOUT_PAUSED:'Las compras de Roblox están pausadas en el servidor.',CHECK_UNAVAILABLE:'No se pudo completar la comprobación. Intenta nuevamente.'};
 function resetReview(){payment.disabled=true;review.hidden=true;verifyStep.hidden=false;title.textContent='Verificar cuenta Roblox';}
 function reviewOrder(){
  if(!selected||!confirmed||confirmed.revision!==revision||!eligible.checked||username.value.trim().toLowerCase()!==confirmed.username.toLowerCase())return;
  document.querySelector('#rb-review-package').textContent=selected.amount.toLocaleString('en-US')+' Robux';
  document.querySelector('#rb-review-user').textContent=confirmed.name+' (@'+confirmed.username+')';
  document.querySelector('#rb-review-total').textContent='S/ '+(selected.cents/100).toFixed(2);
  dialog.dataset.productId=String(910001+[100,400,800,1500,2500,4500].indexOf(selected.amount));dialog.dataset.amount=String(selected.amount);dialog.dataset.quantity='1';dialog.dataset.unitCents=String(selected.cents);payment.disabled=!confirmed.pilot;document.querySelector('.rb-review-notice').textContent=confirmed.pilot?(confirmed.supplierValidation==='not_supported'?'Cuenta confirmada por Roblox. Hexz no verifica este producto antes del envío; revisa el usuario y los requisitos. Si la entrega falla, contacta a soporte.':'Cuenta y recarga verificadas. Solo paga cuando el sistema genere el pedido.'):'Recarga no confirmada por el proveedor.';verifyStep.hidden=true;review.hidden=false;title.textContent='Resumen de compra';edit.focus();
 }
 next.addEventListener('click',reviewOrder);
 edit.addEventListener('click',()=>{resetReview();next.focus()});
 function clearProfile(){window.resetYapeCheckout?.();confirmed=null;next.disabled=true;next.setAttribute('aria-describedby','rb-continue-hint');document.querySelector('#rb-continue-hint').textContent='Verifica la cuenta para continuar.';resetReview();profile.hidden=true;avatar.removeAttribute('src');display.textContent='';handle.textContent='';profileLabel.textContent='';profileLink.hidden=true;profileLink.removeAttribute('href');profile.classList.remove('located')}
 function openVerify(p){revision++;selected=p;form.reset();clearProfile();submit.disabled=false;message.textContent='Introduce tu nombre de usuario exacto de Roblox, no el nombre visible.';document.querySelector('#rb-verify-product').textContent=p.amount.toLocaleString('en-US')+' Robux · S/ '+(p.cents/100).toFixed(2);dialog.showModal();username.focus()}
 document.querySelector('#rb-verify-close').onclick=()=>dialog.close();
 dialog.addEventListener('close',()=>{revision++;selected=null;clearProfile()});
 form.addEventListener('submit',async e=>{
  e.preventDefault();if(!selected||!eligible.checked)return;
  const current=++revision,p=selected,user=username.value.trim();submit.disabled=true;clearProfile();message.textContent='Verificando…';
  try{const r=await fetch('/api/roblox-player',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:user,amount:p.amount,eligible:true})});const j=await r.json();if(current!==revision||!dialog.open)return;
   if(r.ok&&(j.status==='valid'||(j.status==='pilot'&&j.checkoutEnabled===true))&&typeof j.name==='string'&&j.name.trim()&&typeof j.username==='string'&&j.username.toLowerCase()===user.toLowerCase()){
    confirmed={revision:current,username:j.username,name:j.name,pilot:j.checkoutEnabled===true,supplierValidation:j.supplierValidation};next.disabled=!j.checkoutEnabled;document.querySelector('#rb-continue-hint').textContent=j.checkoutEnabled?'Revisa tu pedido antes de elegir el método de pago.':'El proveedor todavía no confirma que esta recarga esté disponible.';
    profileLabel.textContent=j.status==='pilot'?'✓ CUENTA DE PRUEBA CON ENTREGA COMPROBADA':'✓ IDENTIDAD DE CUENTA CONFIRMADA';display.textContent=j.name;handle.textContent='Usuario @'+j.username;avatar.src=j.avatar||'/assets/roblox-icon.svg';profile.hidden=false;message.textContent=j.status==='pilot'?'Prueba privada del propietario: cuenta con entrega previa comprobada. Puedes continuar con Yape o billetera.':j.checkoutEnabled?(j.supplierValidation==='not_supported'?'Cuenta confirmada por Roblox; Hexz no ofrece comprobación previa de entrega. Revisa los datos antes de pagar.':'Cuenta verificada. Puedes continuar con Yape o billetera.'):((reasons[j.verificationReason]||'Identidad confirmada; falta confirmar disponibilidad de recarga.')+(j.verificationReason?' ('+j.verificationReason+')':''));
   }else if(r.ok&&j.status==='located'&&Number.isSafeInteger(j.id)&&j.id>0&&typeof j.username==='string'&&j.username.toLowerCase()===user.toLowerCase()){
    document.querySelector('#rb-continue-hint').textContent='La cuenta todavía no está confirmada. Vuelve a verificar antes de continuar.';profile.classList.add('located');profileLabel.textContent='PERFIL LOCALIZADO · PENDIENTE DE VERIFICACIÓN';display.textContent='@'+j.username;handle.textContent='Nombre visible no confirmado';avatar.src=j.avatar||'/assets/roblox-icon.svg';profileLink.href='https://www.roblox.com/users/'+j.id+'/profile';profileLink.hidden=false;profile.hidden=false;message.textContent=(reasons[j.verificationReason]||'Encontramos el perfil, pero aún no se confirma la cuenta.')+' No se realizará ningún cobro. '+(j.verificationReason?'('+j.verificationReason+')':'');
   }else{message.textContent=j.message||j.error||'No se pudo verificar.';}
  }catch{if(current===revision)message.textContent='No se pudo conectar. Intenta nuevamente.'}finally{if(current===revision)submit.disabled=false}
 });
 for(const el of [username,eligible])el.addEventListener('input',()=>{revision++;clearProfile();submit.disabled=false;message.textContent='Verifica nuevamente los datos.'});
 avatar.addEventListener('error',()=>{if(!avatar.src.endsWith('/assets/roblox-icon.svg'))avatar.src='/assets/roblox-icon.svg'});
 const node=(tag,t)=>{const e=document.createElement(tag);if(t!==undefined)e.textContent=t;return e};
 async function load(){
  grid.replaceChildren();retry.hidden=true;status.textContent='Consultando catálogo…';
  try{
   const r=await fetch('/api/game-catalog?game=roblox',{cache:'no-store'}),j=await r.json();
   if(!r.ok||!Array.isArray(j.products))throw Error();
   const rows=j.products.filter(p=>p.region==='GLOBAL'&&Number.isSafeInteger(p.amount)&&p.amount>0).sort((a,b)=>a.amount-b.amount);
   status.textContent=rows.length?rows.length+' paquetes de Robux'+(j.complete?'':' · catálogo parcial')+' · Compra sujeta a verificación y disponibilidad.':'Por ahora no hay paquetes confirmados. No realices pagos.';
   retry.hidden=j.complete&&rows.length>0;
   for(const p of rows){
    const card=node('article'),img=node('img'),b=node('button',Number.isSafeInteger(p.cents)&&p.cents>0&&p.checkoutEnabled?'COMPRAR':'NO DISPONIBLE');
    const artAmounts=new Set([100,400,800,1500,2500,4500]);img.src=artAmounts.has(p.amount)?'/assets/robux-'+p.amount+'.webp':'/assets/roblox-icon.svg';img.alt=p.amount.toLocaleString('en-US')+' Robux';img.loading='lazy';img.decoding='async';img.width=128;img.height=128;img.addEventListener('error',()=>{img.src='/assets/roblox-icon.svg'},{once:true});b.disabled=!Number.isSafeInteger(p.cents)||p.cents<=0||p.checkoutEnabled!==true;if(!b.disabled)b.onclick=()=>openVerify(p);
    card.append(img,node('h3',p.amount.toLocaleString('en-US')+' Robux'),node('p',p.confirmed===false?'Disponibilidad pendiente':p.available?'Disponible en catálogo':'Disponibilidad pendiente'),node('strong',Number.isSafeInteger(p.cents)&&p.cents>0?'S/ '+(p.cents/100).toFixed(2):'Precio por confirmar'),b);grid.append(card);
   }
  }catch{status.textContent='Catálogo temporalmente no disponible. No realices pagos.';retry.hidden=false}
 }
 retry.onclick=load;load();
})();