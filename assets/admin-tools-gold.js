(()=>{'use strict';
const page=location.pathname.replace(/^\//,'').replace(/\.html$/,'');
const allowed=new Set(['administradores','promociones','campanas','clientes','cumpleanos','cirustore','yape-review','seguridad-yape','historial-clientes','ganancias']);
if(!allowed.has(page))return;
let version=0,tag=null;
function clear(){delete document.body.dataset.adminToolTheme;delete document.body.dataset.adminToolPage;tag?.remove();tag=null}
async function apply(){const seq=++version;try{const r=await fetch('/api/auth/me',{cache:'no-store',credentials:'same-origin'});if(!r.ok)throw Error();const j=await r.json();if(seq!==version)return;if(j.authenticated!==true||j.owner!==true){clear();return}document.body.dataset.adminToolTheme='gold';document.body.dataset.adminToolPage=page;if(!tag){const title=document.querySelector('h1');if(title){tag=document.createElement('span');tag.className='tn-admin-tool-label';const label=document.createElement('span');label.textContent='ADMIN · PROPIETARIO OFICIAL';if(window.TNVipEmblem)tag.append(window.TNVipEmblem.create('admin','tool'));tag.append(label);title.before(tag)}}}catch{if(seq===version)clear()}}
apply();window.addEventListener('pageshow',e=>{if(e.persisted){clear();apply()}});document.addEventListener('visibilitychange',()=>{if(!document.hidden)apply()});
})();