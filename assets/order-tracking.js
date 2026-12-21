(()=>{'use strict';
const form=document.querySelector('#track-form'),input=document.querySelector('#track-id'),status=document.querySelector('#track-status'),result=document.querySelector('#track-result'),more=document.querySelector('#track-more');if(!form)return;
const profile=document.querySelector('#track-player'),playerName=document.querySelector('#track-player-name'),playerIdText=document.querySelector('#track-player-id'),playerSource=document.querySelector('#track-player-source');let profileVersion=0;
const labels={awaiting:'Esperando pago',review:'Pago en revisión',paid:'En proceso de envío',delivered:'Enviado',expired:'Pedido vencido',cancelled:'Cancelado'};
const formatter=new Intl.DateTimeFormat('es-PE',{timeZone:'America/Lima',dateStyle:'short',timeStyle:'medium'});
function el(tag,value,cls){const e=document.createElement(tag);if(value!==undefined)e.textContent=value;if(cls)e.className=cls;return e}
async function fetchJSON(params){const r=await fetch('/api/yape/orders?'+new URLSearchParams(params),{cache:'no-store'}),j=await r.json();if(!r.ok)throw Object.assign(Error(j.error||'No se pudo consultar'),{httpStatus:r.status});return j}
function render(o,delivery){
 const card=el('article'),tag=el('span',labels[o.status]||'Consultar soporte','tag '+o.status);
 card.append(el('h2',o.product_name),tag,el('p','Nombre registrado: '+(o.nickname||'No disponible'),'tracking-nickname'),el('p','ID de jugador: '+o.player_id),el('p','Fecha y hora del pedido: '+formatter.format(o.created)+' (Perú)'),el('p','Importe: S/ '+(o.cents/100).toFixed(2)),el('p','Referencia del pedido: '+o.id));
 const steps=el('ol',undefined,'tracking-steps'),progress={awaiting:1,review:2,paid:3,delivered:4,expired:1,cancelled:1}[o.status]||1;
 ['Pedido creado','Verificación del pago','Pago confirmado / envío en proceso','Entrega confirmada'].forEach((x,i)=>steps.append(el('li',x,i<progress?'reached':'')));card.append(steps);
 if(['expired','cancelled'].includes(o.status))card.append(el('p','Si ya pagaste, contacta a soporte. No repitas el pago.'));
 if(delivery&&['failed','cancelled','needs_review'].includes(delivery.providerState))card.append(el('p','La entrega necesita revisión. Contacta a soporte; no repitas el pago.'));
 const b=el('button','Actualizar seguimiento'),msg=el('p');b.type='button';msg.setAttribute('role','status');b.onclick=async()=>{if(b.disabled)return;b.disabled=true;msg.textContent='Consultando estado…';try{const fresh=(await fetchJSON({view:'track',orderId:o.id})).order;let d=null;if(fresh.status==='paid'){d=await fetchJSON({view:'delivery_status',orderId:o.id});if(d.status)fresh.status=d.status}card.replaceWith(render(fresh,d))}catch(e){msg.textContent=e.message;b.disabled=false}};card.append(b,msg);return card;
}
const loginLink=document.querySelector('#track-login');let busy=false,next=null,active='';
const avatarBox=profile.querySelector('.tracking-player-icon'),avatarFallback=avatarBox.querySelector('svg');let avatarRequest=null;
let avatarImageTimer=null;
const avatarNote=el('small',undefined,'tracking-avatar-note');avatarNote.hidden=true;playerSource.after(avatarNote);
function resetAvatar(){avatarRequest?.abort();avatarRequest=null;clearTimeout(avatarImageTimer);avatarImageTimer=null;avatarBox.querySelector('img')?.remove();avatarFallback.hidden=false;avatarBox.classList.remove('has-avatar');avatarNote.hidden=true;avatarNote.textContent=''}
function safeAvatar(value){
 if(typeof value!=='string'||value.length>160000)return null;
 if(/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/i.test(value))return value;
 if(value.length>4096)return null;
 try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password&&u.hostname.includes('.')&&!/^(?:\d+\.|localhost\.|.*\.(?:localhost|local|internal)$)/i.test(u.hostname)?u.href:null}catch{return null}
}
function showAvatar(j,version){
 if(version!==profileVersion)return;
 const urls=[...new Set([...(Array.isArray(j.avatarUrls)?j.avatarUrls.slice(0,4):[]),j.foto,j.avatarUrl].map(safeAvatar).filter(Boolean))].slice(0,4);
 if(!urls.length){avatarNote.textContent='Avatar no disponible en el verificador.';avatarNote.hidden=false;return}
 avatarNote.textContent='Cargando avatar…';avatarNote.hidden=false;
 let i=0;
 function next(){
  if(version!==profileVersion)return;
  if(i===urls.length){avatarNote.textContent='No se pudo cargar el avatar.';return}
  const img=el('img',undefined,'tracking-player-avatar');img.alt='Avatar de Free Fire';img.referrerPolicy='no-referrer';img.decoding='async';img.hidden=true;
  const discard=()=>{if(version!==profileVersion||!img.isConnected)return;clearTimeout(avatarImageTimer);avatarImageTimer=null;img.remove();next()};
  img.onload=()=>{if(version!==profileVersion||!img.isConnected)return;clearTimeout(avatarImageTimer);avatarImageTimer=null;img.hidden=false;avatarFallback.hidden=true;avatarBox.classList.add('has-avatar');avatarNote.hidden=true};
  img.onerror=discard;avatarBox.append(img);avatarImageTimer=setTimeout(discard,10000);img.src=urls[i++];
 }
 next();
}
function showPlayer(player,orders,version){if(!orders.length)return;const saved=orders.find(o=>typeof o.nickname==='string'&&o.nickname.trim())?.nickname;playerName.textContent=saved||'Nombre no disponible';playerIdText.textContent='ID: '+player;playerSource.textContent=saved?'Nombre verificado al crear el pedido. Consultando perfil actual…':'Consultando perfil actual…';profile.hidden=false;const controller=new AbortController();avatarRequest=controller;const timer=setTimeout(()=>controller.abort(),35000);fetch('/api/player',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({playerId:player}),cache:'no-store',signal:controller.signal}).then(async r=>{if(!r.ok)throw Error('No disponible');const j=await r.json();if(j.valido!==true)throw Error('No disponible');if(version!==profileVersion)return;if(typeof j.nickname==='string'&&j.nickname.trim()){playerName.textContent=j.nickname;playerSource.textContent='✓ Nombre confirmado por el verificador de ID'}else{playerSource.textContent=saved?'Nombre registrado al crear el pedido.':'Nombre actual no disponible.'}showAvatar(j,version)}).catch(()=>{if(version===profileVersion)playerSource.textContent=saved?'Nombre verificado al crear el pedido. Verificación actual no disponible.':'No se pudo verificar el perfil actual.'}).finally(()=>{clearTimeout(timer);if(avatarRequest===controller)avatarRequest=null});}
async function load(append=false){if(busy||append&&!next)return;const player=append?active:input.value.trim();if(!/^\d{5,20}$/.test(player)){status.textContent='Ingresa un ID de jugador válido de Free Fire.';return}busy=true;const button=form.querySelector('button');button.disabled=more.disabled=true;status.textContent='Buscando pedidos…';if(loginLink)loginLink.hidden=true;if(!append){active=player;next=null;profileVersion++;resetAvatar();profile.hidden=true;result.replaceChildren();more.hidden=true}try{const params={view:'track_player',playerId:player};if(append){params.before=String(next.before);params.beforeId=next.beforeId}const j=await fetchJSON(params);if(!append)showPlayer(player,j.orders,profileVersion);for(const o of j.orders)result.append(render(o,null));next=j.next;more.hidden=!next;status.textContent=result.children.length?result.children.length+' pedidos mostrados para el ID '+player:'No tienes pedidos registrados para este ID de jugador.'}catch(e){status.textContent=e.httpStatus===401?'Inicia sesión con Google para consultar tus pedidos.':e.message;if(loginLink)loginLink.hidden=e.httpStatus!==401}finally{busy=false;button.disabled=more.disabled=false}}
form.onsubmit=e=>{e.preventDefault();load()};more.onclick=()=>load(true);
const params=new URLSearchParams(location.search),initial=params.get('playerId'),legacy=params.get('orderId');if(initial&&/^\d{5,20}$/.test(initial)){input.value=initial;load()}else if(legacy&&/^[a-f0-9-]{36}$/i.test(legacy)){fetchJSON({view:'track',orderId:legacy}).then(j=>{if(!input.value){input.value=j.order.player_id;load()}}).catch(e=>{if(!input.value)status.textContent=e.message})}
})();