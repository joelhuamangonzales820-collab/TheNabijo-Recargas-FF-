(()=>{'use strict';
 let started=false;
 const profile=document.getElementById('tn-profile-security'),dialog=document.getElementById('tn-password-invite');
 async function init(){
  if(started)return;started=true;
  try{
   const r=await fetch('/api/auth/password-status',{cache:'no-store'}),j=await r.json();
   if(!r.ok||!j.authenticated||!j.enabled)return;
   if(profile){
    profile.hidden=false;
    const link=document.getElementById('tn-profile-password');
    link.textContent=j.configured?'Cambiar contraseña':'Crear contraseña';
    link.href=j.configured?'/acceso.html?mode=reset':'/acceso.html?mode=setup';
   }
   if(dialog&&!j.configured&&sessionStorage.getItem('tn-password-prompt')!=='dismissed'){
    const later=()=>{sessionStorage.setItem('tn-password-prompt','dismissed');if(dialog.open)dialog.close()};
    document.getElementById('tn-password-later').onclick=later;
    dialog.addEventListener('cancel',later,{once:true});
    if(!document.querySelector('dialog[open]'))dialog.showModal();
   }
  }catch{}
 }
 if(profile)init();
 else if(window.TNCustomerAuthenticated)init();
 else window.addEventListener('tn-customer-authenticated',init,{once:true});
})();
