(()=>{'use strict';
const root=document.getElementById('tn-vip');if(!root)return;
const money=c=>'S/ '+(c/100).toLocaleString('es-PE',{minimumFractionDigits:2,maximumFractionDigits:2});
const percent=b=>(b/100).toFixed(2).replace(/\.?0+$/,'')+'%';
const colors=['#db9a68','#d3dbe9','#f5ca65','#5bdeff','#d0a4ff'];

function insignia(rank,size='hero'){return window.TNVipEmblem.create(rank,size)}

const perks=['Insignia de miembro','Marco plateado · promociones exclusivas','Marco dorado · atención prioritaria','Aura azul · cupones y acceso anticipado','Aura legendaria · atención VIP y promociones especiales'];
function el(tag,txt,cls){const n=document.createElement(tag);if(txt!==undefined)n.textContent=txt;if(cls)n.className=cls;return n}

function applyProfileTheme(rank,color,label){
 const profile=document.getElementById('profile'),wrap=profile?.querySelector('.avatar-wrap'),img=document.getElementById('avatar'),placeholder=document.getElementById('avatar-placeholder');
 if(!profile||!wrap||!img||!placeholder)return;
 document.body.dataset.profileRank=rank;
 document.body.style.setProperty('--profile-accent',color);
 profile.dataset.profileRank=rank;
 let shell=document.getElementById('vip-avatar-shell');
 if(!shell){
  shell=el('div',undefined,'vip-avatar-shell');shell.id='vip-avatar-shell';
  wrap.insertBefore(shell,placeholder);shell.append(placeholder,img);
  const ring=el('div',undefined,'vip-frame-ornaments');ring.setAttribute('aria-hidden','true');
  for(let k=0;k<4;k++)ring.append(el('i'));
  shell.append(ring);
 }
 shell.dataset.vipRank=rank;
 let emblem=shell.querySelector('.vip-frame-emblem');
 if(!emblem){emblem=el('div',undefined,'vip-frame-emblem');shell.append(emblem)}
 emblem.replaceChildren(insignia(rank,'mini'));
 let banner=profile.querySelector('.vip-profile-banner');
 if(!banner){banner=el('div',undefined,'vip-profile-banner');profile.prepend(banner)}
 const copy=el('div');copy.append(el('span','THENABIJO STORE · VIP PROFILE','vip-banner-kicker'),el('strong',rank==='admin'?'RANGO SUPREMO':label.toUpperCase(),'vip-banner-title'),el('span',rank==='admin'?'PROPIETARIO OFICIAL':rank==='queen'?'SU MAJESTAD · VIP EXCLUSIVO':'MIEMBRO DEL CLUB VIP','vip-banner-subtitle'));
 banner.replaceChildren(copy,insignia(rank,'row'));
 let tag=wrap.querySelector('.vip-customer-rank-tag');
 if(rank==='admin'){tag?.remove()}else{
  if(!tag){tag=el('span',undefined,'vip-customer-rank-tag');wrap.querySelector('#name')?.after(tag)}
  tag.replaceChildren(insignia(rank,'mini'),el('span',label));
 }
}

async function request(body){const r=await fetch('/api/yape/orders?view=vip',body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),cache:'no-store'}:{cache:'no-store'});const j=await r.json();if(!r.ok)throw Error(j.error||'No se pudo cargar VIP');return j}
function render(j){
 const owner=j.canManage===true,queen=!owner&&j.specialRank==='queen',t=j.tiers[j.rank],next=owner?null:j.tiers[j.rank+1],old=root.dataset.rank,displayRank=owner?'admin':queen?'queen':String(j.rank),color=owner?'#ffe08a':queen?'#e6a0ff':colors[j.rank];root.dataset.rank=displayRank;root.style.setProperty('--vip-color',color);
 applyProfileTheme(displayRank,color,owner?'ADMIN':queen?'Reina':t.name);
 const hero=el('div',undefined,'vip-emblem-hero');hero.append(insignia(displayRank),el('h2',owner?'ADMIN':queen?'Reina':t.name,'vip-title'));root.replaceChildren(el('small','THE NABIJO · VIP CLUB','vip-eyebrow'),hero);
 const avatar=document.querySelector('.avatar-wrap');if(avatar){avatar.style.setProperty('--vip-color',color);avatar.classList.add('vip-avatar');avatar.dataset.vipRank=displayRank;const name=avatar.querySelector('#name');if(name){let badge=avatar.querySelector('.vip-owner-badge');if(owner&&!badge){badge=el('span',undefined,'vip-owner-badge');badge.append(insignia('admin','mini'),el('span','ADMIN · PROPIETARIO'));name.after(badge)}else if(!owner&&badge)badge.remove()}}
 const stats=el('div',undefined,'vip-stats');for(const [k,v] of [['Compras entregadas',money(j.spentCent)],['Cashback acumulado',money(j.cashbackCent)],['Cashback por compra elegible',percent(t.bps)]]){const a=el('div');a.append(el('small',k),el('strong',v));stats.append(a)}root.append(stats);
 if(owner){root.append(el('p','RANGO SUPREMO · PROPIETARIO','vip-owner-label'),el('p','Por encima de Leyenda. Exclusivo de la cuenta propietaria, sin requisito de compras. No otorga cashback adicional.'));}else if(queen){const pioneer=el('div',undefined,'tn-royal-pioneer');const copy=el('div');copy.append(el('strong','PIONERA REAL'),el('small','Colaboradora fundadora · Gracias por ayudar a construir y probar la tienda.'));pioneer.append(insignia('pioneer','row'),copy);root.append(pioneer);root.append(el('p','REINA · EDICIÓN ÚNICA','vip-queen-label'),el('p','Tu corona, tu propio color y un lugar exclusivo en TheNabijo Store. No necesitas compras para lucirla. Tu cashback conserva el rango de compras habitual: '+t.name+'.'));}else{const p=el('progress');p.max=next?next.minCent-t.minCent:1;p.value=next?Math.max(0,Math.min(p.max,j.spentCent-t.minCent)):1;p.setAttribute('aria-label','Progreso al siguiente rango');root.append(p,el('p',next?'Te faltan '+money(Math.max(0,next.minCent-j.spentCent))+' para '+next.name+'.':'¡Alcanzaste el rango máximo!'),el('p',perks[j.rank]));}
 if(!owner&&old!==undefined&&Number(old)<j.rank)root.append(el('p','🎉 ¡Felicidades! Subiste de rango.','vip-celebrate'));
 root.append(el('small',j.enabled?'Solo compras entregadas con costo confirmado y margen suficiente. Se aplica el rango previo al pedido, en céntimos enteros.':'Cashback aún no activo. Tu progreso sí se contabiliza.'));
 const list=el('details');list.append(el('summary','Ver todos los rangos y beneficios'));for(const [i,r] of j.tiers.entries()){const a=el('div',undefined,'vip-emblem-row'),info=el('div');info.append(el('strong',r.name+' · '+money(r.minCent)+' · '+percent(r.bps)),el('small',perks[i]));a.style.setProperty('--tier-color',colors[i]);a.append(insignia(i,'row'),info);list.append(a)}const adminRow=el('div',undefined,'vip-emblem-row vip-emblem-admin-row');adminRow.append(insignia('admin','row'),el('strong','ADMIN · rango reservado al propietario'));list.append(adminRow);root.append(list);
 if(j.canManage){
  const f=el('form'),title=el('h3','Administrar VIP'),check=document.createElement('input');check.type='checkbox';check.checked=j.enabled;const l=el('label','Activar cashback ');l.append(check);f.append(title,l);
  const fields=j.tiers.slice(1).map(r=>{const row=el('div',undefined,'vip-admin-row'),a=el('input'),b=el('input');a.type=b.type='number';a.min='1';a.max='1000000';a.step='0.01';a.value=(r.minCent/100).toFixed(2);b.min='0';b.max='1';b.step='0.01';b.value=(r.bps/100).toFixed(2);a.required=b.required=true;a.setAttribute('aria-label',r.name+' gasto mínimo en soles');b.setAttribute('aria-label',r.name+' cashback en porcentaje');row.append(el('strong',r.name),a,b);f.append(row);return [a,b]});
  const save=el('button','Guardar configuración VIP'),status=el('p','', 'vip-status');save.type='submit';status.setAttribute('role','status');f.append(el('small','Columnas: gasto mínimo (S/) y cashback (%). Máximo 1%. Cambiar requisitos puede cambiar el rango.'),save,status);root.append(f);
  f.onsubmit=async e=>{e.preventDefault();if(save.disabled)return;save.disabled=true;try{const updated=await request({action:'vip_settings',enabled:check.checked,tiers:fields.map(([a,b])=>({minCent:Math.round(Number(a.value)*100),bps:Math.round(Number(b.value)*100)}))});render(updated);root.append(el('p','Configuración guardada.','vip-status'))}catch(e){status.textContent=e.message}finally{save.disabled=false}}
 }
}
async function load(){try{render(await request());root.hidden=false}catch(e){if(!document.getElementById('profile')?.hidden){root.hidden=false;root.replaceChildren(el('p','VIP no disponible: '+e.message))}}}
const profile=document.getElementById('profile');if(profile){if(!profile.hidden)load();else{const observer=new MutationObserver(()=>{if(!profile.hidden){observer.disconnect();load()}});observer.observe(profile,{attributes:true,attributeFilter:['hidden']})}}
window.addEventListener('pageshow',e=>{if(e.persisted&&!profile?.hidden)load()});
})();