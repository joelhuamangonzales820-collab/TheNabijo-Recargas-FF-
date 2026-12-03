(()=>{'use strict';
const $=id=>document.getElementById(id),btn=$('drawer-delete-account'),dialog=$('delete-account-dialog'),input=$('delete-confirmation'),form=$('delete-account-form'),submit=$('confirm-delete-account'),cancel=$('cancel-delete-account'),status=$('delete-account-status'),drawer=$('nav-drawer');if(!btn||!dialog||!input||!form||!submit||!cancel||!status)return;
let busy=false;
function refresh(){submit.disabled=busy||input.value!=='ELIMINAR';cancel.disabled=busy;input.disabled=busy}
btn.onclick=()=>{if(btn.disabled||btn.hidden||busy)return;drawer?.close();input.value='';status.textContent='';refresh();dialog.showModal();input.focus()};
input.oninput=refresh;cancel.onclick=()=>{if(!busy)dialog.close()};
dialog.addEventListener('cancel',e=>{if(busy)e.preventDefault()});
form.onsubmit=async e=>{e.preventDefault();if(busy||btn.disabled||input.value!=='ELIMINAR')return;busy=true;refresh();status.textContent='Procesando solicitud…';try{const r=await fetch('/api/auth/delete-account',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({confirmation:input.value}),cache:'no-store'}),j=await r.json();if(!r.ok||j.ok!==true)throw Error(j.error||'No se pudo eliminar la cuenta.');status.textContent='Cuenta eliminada.';location.replace('/')}catch(e){status.textContent=e.message;busy=false;refresh()}};
})();