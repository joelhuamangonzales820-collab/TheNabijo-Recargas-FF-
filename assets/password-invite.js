(()=>{'use strict';
 let started=false;
 const profile=document.getElementById('tn-profile-security');
 async function init(){
  if(started)return;started=true;
  try{
   const r=await fetch('/api/auth/password-status',{cache:'no-store',credentials:'same-origin'}),j=await r.json();
   // Fresh Google sign-ins receive only a restricted setup cookie.
   // Also catch existing, already-signed-in Google customers on home/profile.
   if(r.ok&&j.authenticated&&j.required)location.replace('/acceso.html?mode=setup');
  }catch{}
 }
 if(profile||window.TNCustomerAuthenticated)init();
 else window.addEventListener('tn-customer-authenticated',init,{once:true});
})();
