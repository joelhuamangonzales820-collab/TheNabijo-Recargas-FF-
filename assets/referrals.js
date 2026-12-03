(()=>{'use strict';
const $=id=>document.getElementById(id),node=(t,v)=>{const n=document.createElement(t);if(v!==undefined)n.textContent=v;return n},money=c=>'S/ '+(Number(c||0)/100).toFixed(2);
const status=$('status'),ref=new URL(location.href).searchParams.get('ref'),valid=typeof ref==='string'&&/^[a-f0-9]{24}$/.test(ref);
const inviteError=new URL(location.href).searchParams.get('inviteError');let ownAlias='';
if(valid)$('invite-code').value=ref;
async function request(path='',body){const r=await fetch('/api/auth/referrals'+path,{cache:'no-store',...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});const j=await r.json();if(!r.ok)throw Error(j.error||'No se pudo cargar referidos');return j}
async function load(){
 try{const r=await fetch('/api/auth/me',{cache:'no-store'});if(!r.ok)throw Error('No se pudo verificar la cuenta');const me=await r.json();
 if(!me.authenticated){
 if(valid){status.textContent=inviteError==='alias'?'El alias no coincide con el propietario del enlace. Verifica el alias con tu amigo e inténtalo nuevamente.':'¡Te han invitado! Escribe el alias de quien te invitó.';$('invite-form').hidden=false;if(inviteError==='alias')$('inviter-alias').focus();}
 else{status.textContent=ref!==null||inviteError==='invalid'?'Este enlace de invitación no es válido. Pide a tu amigo que lo comparta nuevamente.':'Inicia sesión para obtener tu enlace personal.';$('login').hidden=false;}
 return
 }
 if(!me.alias){status.textContent='Completa tu perfil para continuar.';$('setup').hidden=false;return}
 const j=await request();ownAlias=j.alias||me.alias;$('own-alias').textContent='Tu alias para invitar: '+ownAlias;if(j.invitedBy){$('invited-by').textContent='Te invitó: '+j.invitedBy;$('invited-by').hidden=false;}$('link').value=location.origin+'/referidos.html?ref='+j.code;$('registered').textContent=j.registered;$('pending').textContent=j.pending;$('paid').textContent=j.paid;$('earned').textContent=money(j.earnedCent);$('account').hidden=false;status.textContent=valid?'Las invitaciones solo se asignan al crear una cuenta nueva.':'Tu enlace está listo para compartir.';
 if(j.owner){$('admin').hidden=false;await adminLoad(0)}
 }catch(e){status.textContent=e.message}
}
$('copy').onclick=async()=>{try{await navigator.clipboard.writeText($('link').value);status.textContent='¡Enlace copiado!'}catch{$('link').focus();$('link').select();status.textContent='Selecciona y copia el enlace.'}};
$('share').onclick=()=>{if($('link').value)window.open('https://wa.me/?text='+encodeURIComponent('Te invito a TheNabijo Store 💎\nMi alias: '+ownAlias+'\nRegístrate con este enlace y escribe mi alias: '+$('link').value),'_blank','noopener,noreferrer')};
let next=null,busy=false;
async function adminLoad(offset){if(busy)return;busy=true;$('more').disabled=true;$('admin-status').textContent='Cargando…';try{const j=await request('?view=admin&offset='+offset);if(!offset)$('rows').replaceChildren();for(const x of j.rows){
 const card=node('div');card.className='panel';card.append(node('strong',x.referrer+' → '+x.invitee),node('p',new Date(x.joined_at).toLocaleString('es-PE',{timeZone:'America/Lima'})));
 if(x.amount_cent!=null)card.append(node('p','✓ Premio abonado: '+money(x.amount_cent)));
 else if(!x.order_id)card.append(node('p','Pendiente de compra elegible'));
 else{card.append(node('p','Compra verificada: '+money(x.cents)+' · Pedido '+x.order_id));card.append(node('p',x.margin==null?'Pendiente de confirmar el costo del proveedor.':x.margin<50?'Ganancia insuficiente para el premio de S/ 0.50.':'Premio de S/ 0.50 pendiente de sincronización automática.'))}
 $('rows').append(card)}next=j.next;$('more').hidden=next===null;$('admin-status').textContent=j.rows.length?'':'Todavía no hay invitados.'}catch(e){$('admin-status').textContent=e.message}finally{busy=false;$('more').disabled=false}}
$('more').onclick=()=>{if(next!==null)adminLoad(next)};load();
})();