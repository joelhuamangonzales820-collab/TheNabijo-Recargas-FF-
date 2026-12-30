(()=>{'use strict';
 const $=id=>document.getElementById(id),panel=$('tn-profile-security');if(!panel)return;
 let configuration,nonce='',busy=false;
 const status=(message,error=false)=>{$('tn-security-status').textContent=message;$('tn-security-status').dataset.error=String(error)};
 async function api(action,body){const r=await fetch('/api/auth/'+action,{method:body?'POST':'GET',headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify(body):undefined,cache:'no-store',credentials:'same-origin'});const j=await r.json().catch(()=>({}));if(!r.ok)throw Error(j.error||'No se pudo completar.');return j}
 async function perform(fn){if(busy)return;busy=true;const buttons=[...panel.querySelectorAll('button')];const prior=buttons.map(b=>b.disabled);buttons.forEach(b=>b.disabled=true);try{await fn()}catch(e){status(e.message,true)}finally{busy=false;buttons.forEach((b,i)=>b.disabled=prior[i]);$('tn-toggle-mfa').disabled=!configuration?.configured}}
 function show(){panel.hidden=false;$('tn-security-email').textContent=configuration.email||'';const link=$('tn-profile-password');link.textContent=configuration.configured?'Cambiar contraseña':'Crear contraseña';link.href=configuration.configured?'#tn-change-password':'/acceso.html?mode=setup';$('tn-mfa-badge').textContent=configuration.twoStep?'Dos pasos activo':'Dos pasos desactivado';$('tn-mfa-badge').dataset.active=String(configuration.twoStep);$('tn-toggle-mfa').textContent=configuration.twoStep?'Desactivar':'Activar';$('tn-toggle-mfa').disabled=!configuration.configured}
 function resetMfa(){nonce='';$('tn-mfa-form').reset();$('tn-mfa-form').hidden=true;$('tn-mfa-enrollment').hidden=true;$('tn-mfa-secret').textContent='';$('tn-mfa-code-row').hidden=true;$('tn-mfa-code').required=false}
 $('tn-profile-password').onclick=e=>{if(!configuration?.configured)return;e.preventDefault();resetMfa();$('tn-change-password').hidden=false;$('tn-current-password').focus();status('')};
 $('tn-cancel-password').onclick=()=>{$('tn-change-password').reset();$('tn-change-password').hidden=true;status('')};
 $('tn-change-password').onsubmit=e=>{e.preventDefault();perform(async()=>{if($('tn-new-password').value!==$('tn-repeat-password').value)throw Error('Las contraseñas no coinciden.');await api('password-change',{currentPassword:$('tn-current-password').value,password:$('tn-new-password').value});$('tn-change-password').reset();$('tn-change-password').hidden=true;status('Contraseña actualizada. Las sesiones con la contraseña anterior han quedado invalidadas.')})};
 $('tn-toggle-mfa').onclick=()=>{resetMfa();$('tn-change-password').reset();$('tn-change-password').hidden=true;$('tn-mfa-form').hidden=false;$('tn-mfa-submit').textContent=configuration.twoStep?'Desactivar verificación':'Continuar';$('tn-mfa-code-row').hidden=!configuration.twoStep;$('tn-mfa-code').required=configuration.twoStep;$('tn-mfa-password').focus();status('')};
 $('tn-cancel-mfa').onclick=()=>{resetMfa();status('')};
 $('tn-mfa-form').onsubmit=e=>{e.preventDefault();perform(async()=>{
  const currentPassword=$('tn-mfa-password').value,code=$('tn-mfa-code').value;
  if(configuration.twoStep){await api('mfa-disable',{currentPassword,code});configuration.twoStep=false;resetMfa();show();status('Verificación en dos pasos desactivada.');return}
  if(!nonce){const j=await api('mfa-begin',{currentPassword});nonce=j.nonce;$('tn-mfa-secret').textContent=j.secret;$('tn-mfa-enrollment').hidden=false;$('tn-mfa-code-row').hidden=false;$('tn-mfa-code').required=true;$('tn-mfa-submit').textContent='Activar verificación';$('tn-mfa-code').focus();status('');return}
  const j=await api('mfa-enable',{currentPassword,nonce,code});configuration.twoStep=true;resetMfa();show();$('tn-recovery-list').textContent=j.recoveryCodes.join('\n');$('tn-recovery-codes').hidden=false;status('Verificación en dos pasos activada. Guarda los códigos de recuperación antes de salir.');
 })};
 $('tn-copy-mfa').onclick=()=>navigator.clipboard.writeText($('tn-mfa-secret').textContent).then(()=>status('Clave copiada.')).catch(()=>status('Selecciona y copia la clave manualmente.',true));
 $('tn-copy-recovery').onclick=()=>navigator.clipboard.writeText($('tn-recovery-list').textContent).then(()=>status('Códigos copiados. Guárdalos de manera privada.')).catch(()=>status('Copia los códigos manualmente.',true));
 $('tn-hide-recovery').onclick=()=>{$('tn-recovery-list').textContent='';$('tn-recovery-codes').hidden=true;status('Verificación en dos pasos activa.')};
 api('password-status').then(j=>{if(j.authenticated&&j.enabled){configuration=j;show()}}).catch(()=>{});
})();
