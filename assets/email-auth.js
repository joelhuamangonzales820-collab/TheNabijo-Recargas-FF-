(()=>{'use strict';
 const $=id=>document.getElementById(id),params=new URLSearchParams(location.search),mode=['login','register','reset','setup','second-step'].includes(params.get('mode'))?params.get('mode'):'login';
 let purpose=mode,email='',ticket='',busy=false,cooldownUntil=0,timer,directSetup=false;
 const status=(message,error=false)=>{$('auth-status').textContent=message;$('auth-status').dataset.error=String(error)};
 const call=async(action,body)=>{
  const r=await fetch('/api/auth/'+action,{method:body?'POST':'GET',headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify(body):undefined,cache:'no-store',credentials:'same-origin'});
  const j=await r.json().catch(()=>({}));
  if(!r.ok)throw Error(j.error||'Servicio no disponible. Intenta más tarde.');
  return j;
 };
 const setBusy=v=>{busy=v;for(const form of document.querySelectorAll('form'))for(const b of form.querySelectorAll('button[type="submit"]'))b.disabled=v;for(const name of ['change-email','restart-flow'])$(name).disabled=v;displayCooldown()};
 function displayCooldown(){const left=Math.max(0,Math.ceil((cooldownUntil-Date.now())/1000));$('resend-code').disabled=busy||left>0;$('resend-code').textContent=left?'Reenviar ('+left+' s)':'Reenviar código';if(!left&&timer){clearInterval(timer);timer=null}}
 function startCooldown(){cooldownUntil=Date.now()+60000;clearInterval(timer);timer=setInterval(displayCooldown,500);displayCooldown()}
 function step(n){$('send-form').hidden=n!==1;$('verify-form').hidden=n!==2;$('complete-form').hidden=n!==3;if(n===1){ticket='';$('code').value='';$('new-password').value='';$('confirm-password').value='';$('email').focus()}if(n===2)$('code').focus();if(n===3)$((purpose==='register'?'alias':'new-password')).focus()}
 async function handle(fn){if(busy)return;setBusy(true);try{await fn()}catch(e){status(e.message||'La solicitud no se pudo completar.',true)}finally{setBusy(false)}}
 const header=(title,description)=>{$('auth-title').textContent=title;$('auth-description').textContent=description};
 function footer(text,label,href){const target=$('footer-link');target.replaceChildren(document.createTextNode(text+' '));const a=document.createElement('a');a.textContent=label;a.href=href;target.append(a)}
 for(const b of document.querySelectorAll('[data-password]'))b.onclick=()=>{const input=$(b.dataset.password),visible=input.type==='text';input.type=visible?'password':'text';b.textContent=visible?'Mostrar':'Ocultar';b.setAttribute('aria-label',visible?'Mostrar contraseña':'Ocultar contraseña')};
 if(mode==='second-step'){
  $('auth-tabs').hidden=true;$('google-section').hidden=true;$('second-step-form').hidden=false;
  header('Verificación en dos pasos','Confirma tu identidad antes de acceder a tu cuenta.');
  $('second-step-code').focus();
 }else if(mode==='login'){
  $('tab-login').setAttribute('aria-current','page');$('password-login').hidden=false;
  footer('¿Todavía no tienes cuenta?','Regístrate','/acceso.html?mode=register');
 }else{
  $('code-flow').hidden=false;
  if(mode==='register'){
   $('tab-register').setAttribute('aria-current','page');header('Crear cuenta','Verifica tu correo y elige tu alias y contraseña.');
   $('alias-wrap').hidden=false;$('alias').required=true;footer('¿Ya tienes cuenta?','Inicia sesión','/acceso.html?mode=login');
  }else{
   $('auth-tabs').hidden=true;$('google-section').hidden=true;
   header(mode==='setup'?'Crea tu contraseña':'Recuperar contraseña',mode==='setup'?'Para continuar con tu cuenta de Google, crea una contraseña. Conservas tu alias, saldo, rango y pedidos.':'Recibe un código en el correo que vinculaste a tu cuenta.');
   $('send-code').textContent='Enviar código';$('complete-button').textContent='Guardar contraseña';
   if(mode==='reset')footer('','Volver','/acceso.html?mode=login');
  }
  if(mode==='setup'){
   $('send-code').disabled=true;$('email').readOnly=true;$('auth-back').hidden=true;$('setup-logout').hidden=false;
   call('password-status').then(j=>{
    if(!j.authenticated){location.replace('/acceso.html?mode=login');return}
    if(j.configured){location.replace(j.directSetup?'/acceso.html?mode=login':'/perfil.html');return}
    if(!j.enabled){$('code-flow').hidden=true;status('No se pudo completar la configuración. Ingresa nuevamente con Google o contacta a soporte.',true);return}
    $('email').value=j.email;
    if(j.directSetup){
     directSetup=true;email=j.email;$('verified-email').textContent=email;
     $('restart-flow').hidden=true;
     step(3);
     status('');return;
    }
    $('send-code').disabled=false;
   }).catch(e=>status(e.message,true));
  }
 }
 $('password-login').onsubmit=e=>{e.preventDefault();handle(async()=>{
  status('Comprobando tus datos…');const j=await call('password-login',{identifier:$('identifier').value,password:$('login-password').value});$('login-password').value='';location.replace(j.twoStepRequired?'/acceso.html?mode=second-step':'/');
 })};
 $('second-step-form').onsubmit=e=>{e.preventDefault();handle(async()=>{status('Comprobando el código…');const j=await call('mfa-login',{code:$('second-step-code').value});$('second-step-code').value='';location.replace(j.passwordSetupRequired?'/acceso.html?mode=setup':'/')})};
 async function deliver(){
  status('Solicitando código…');const j=await call('email-send',{email,purpose});step(2);status(j.message);startCooldown();
 }
 $('send-form').onsubmit=e=>{e.preventDefault();handle(async()=>{email=$('email').value.trim().toLowerCase();ticket='';await deliver()})};
 $('resend-code').onclick=()=>handle(deliver);
 $('change-email').onclick=()=>{status('');step(1)};
 $('restart-flow').onclick=()=>{status('');step(1)};
 $('verify-form').onsubmit=e=>{e.preventDefault();handle(async()=>{
  status('Verificando el código…');const j=await call('email-verify',{email,purpose,code:$('code').value.trim()});ticket=j.ticket;$('code').value='';status('');step(3);
 })};
 $('complete-form').onsubmit=e=>{e.preventDefault();handle(async()=>{
  const password=$('new-password').value;
  if(password!==$('confirm-password').value){status('Las contraseñas no coinciden.',true);return}
  status('Guardando tu cuenta…');const j=directSetup?await call('google-password-setup',{password}):await call('email-complete',{email,purpose,ticket,alias:$('alias').value.trim(),password});
  ticket='';$('new-password').value='';$('confirm-password').value='';
  if(purpose==='register'){location.replace('/perfil.html');return}
  if(purpose==='setup'){location.replace(j.next==='/perfil.html?setup=1'?j.next:'/');return}
  $('complete-form').hidden=true;status('Contraseña guardada correctamente. Ya puedes iniciar sesión con tu alias o correo.');
  footer('','Ir a iniciar sesión','/acceso.html?mode=login');
 })};
})();
