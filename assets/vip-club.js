(()=>{'use strict';
const root=document.getElementById('tn-vip');if(!root)return;
const money=c=>'S/ '+(c/100).toLocaleString('es-PE',{minimumFractionDigits:2,maximumFractionDigits:2});
const percent=b=>(b/100).toFixed(2).replace(/\.?0+$/,'')+'%';
const colors=['#db9a68','#d3dbe9','#f5ca65','#5bdeff','#d0a4ff'];

// Original vector insignias: faceted metallic relief, scalable at any size.
const palettes=[['#ffe2bb','#d18a54','#74351c','#35170e'],['#ffffff','#bdcde1','#66768e','#283449'],['#fff5b5','#eebc48','#a9650b','#50300a'],['#e4fcff','#55d9ff','#176bba','#13295c'],['#f9e3ff','#b979f7','#6632a2','#2a154c'],['#fffbd5','#ffd35b','#b76e0d','#4d2806']];
let badgeSerial=0;
function insignia(rank,size='hero'){
 const i=rank==='admin'?5:Number(rank),[hi,mid,low,deep]=palettes[i]||palettes[0],id='tn-emblem-'+(++badgeSerial),g=id+'g',h=id+'h',d=id+'d';
 const wrap=el('span',undefined,'vip-insignia vip-insignia--'+size);
 wrap.dataset.emblem=String(rank);wrap.setAttribute('aria-hidden','true');wrap.style.setProperty('--emblem-light',mid);
 const shield='M80 20 132 43 126 110 80 145 34 110 28 43Z';
 const rim='M80 30 122 49 117 105 80 133 43 105 38 49Z';
 const wings=i>=2?'<g fill="url(#'+g+')" stroke="'+deep+'" stroke-width="2" stroke-linejoin="round"><path d="M39 58 5 36 17 71 5 64 23 91 11 89 41 115 54 93Z"/><path d="M121 58 155 36 143 71 155 64 137 91 149 89 119 115 106 93Z"/></g>':'';
 const rays=i>=4?'<g fill="url(#'+g+')" stroke="'+low+'" stroke-width="1.5"><path d="M80 1 87 15 80 25 73 15Z"/><path d="M18 15 31 20 33 33 20 29Z"/><path d="M142 15 127 20 127 33 140 29Z"/><path d="M80 137 87 150 80 159 73 150Z"/></g>':'';
 const gem='<g stroke="'+deep+'" stroke-width="1.5" stroke-linejoin="round"><path fill="url(#'+g+')" d="M80 47 109 66 105 91 80 119 55 91 51 66Z"/><path fill="'+hi+'" d="M80 47 65 69 51 66Z"/><path fill="'+mid+'" d="M80 47 95 69 109 66Z"/><path fill="'+hi+'" d="M65 69 95 69 80 119Z"/><path fill="'+low+'" d="M51 66 65 69 80 119 55 91Z"/><path fill="'+deep+'" d="M109 66 95 69 80 119 105 91Z"/><path fill="#ffffff" opacity=".55" d="M65 69 80 47 95 69Z"/></g>';
 const crown='<g stroke="'+deep+'" stroke-width="2" stroke-linejoin="round"><path fill="url(#'+g+')" d="M43 59 57 71 65 43 80 65 95 43 103 71 117 59 107 101 53 101Z"/><path fill="url(#'+h+')" d="M53 101 107 101 103 112 57 112Z"/><path fill="'+hi+'" opacity=".75" d="M43 59 57 71 65 43 69 74 80 65 91 74 95 43 103 71 117 59 107 82 53 82Z"/><path fill="'+deep+'" d="M80 77 89 89 80 100 71 89Z"/><path fill="'+hi+'" d="M80 80 86 89 80 95 74 89Z"/><g fill="'+hi+'"><circle cx="43" cy="57" r="4"/><circle cx="65" cy="41" r="4"/><circle cx="95" cy="41" r="4"/><circle cx="117" cy="57" r="4"/></g></g>';
 const swordStar='<g stroke="'+deep+'" stroke-width="2" stroke-linejoin="round"><path fill="url(#'+g+')" d="M80 45 89 68 114 70 95 87 100 111 80 98 60 111 65 87 46 70 71 68Z"/><path fill="'+hi+'" d="M80 45 80 83 71 68Z"/><path fill="'+low+'" d="M114 70 80 83 95 87Z"/><path fill="'+mid+'" d="M80 83 100 111 80 98Z"/><path fill="'+hi+'" opacity=".55" d="M46 70 80 83 65 87Z"/><path fill="'+deep+'" opacity=".6" d="M80 83 60 111 80 98Z"/></g>';
 const crest=i===3?gem:i>=4||i===2?crown:swordStar;
 const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160" focusable="false" aria-hidden="true"><defs><linearGradient id="'+g+'" x1="0" y1="0" x2="1" y2="1"><stop stop-color="'+hi+'"/><stop offset=".28" stop-color="'+mid+'"/><stop offset=".52" stop-color="'+low+'"/><stop offset=".73" stop-color="'+hi+'"/><stop offset="1" stop-color="'+deep+'"/></linearGradient><linearGradient id="'+h+'" x1="0" y1="0" x2="0" y2="1"><stop stop-color="'+hi+'"/><stop offset=".46" stop-color="'+low+'"/><stop offset=".55" stop-color="'+mid+'"/><stop offset="1" stop-color="'+deep+'"/></linearGradient><radialGradient id="'+d+'" cx=".45" cy=".25" r=".85"><stop stop-color="'+low+'"/><stop offset="1" stop-color="'+deep+'"/></radialGradient></defs>'+rays+wings+'<path d="'+shield+'" transform="translate(0 5)" fill="'+deep+'" stroke="'+deep+'" stroke-width="5" stroke-linejoin="round"/><path d="'+shield+'" fill="url(#'+g+')" stroke="'+deep+'" stroke-width="2" stroke-linejoin="round"/><path d="'+rim+'" fill="url(#'+d+')" stroke="'+hi+'" stroke-opacity=".8" stroke-width="1.6" stroke-linejoin="round"/><path d="M80 24 31 45 36 83" fill="none" stroke="'+hi+'" stroke-width="2.5" stroke-linecap="round"/><path d="M126 79 123 109 80 140" fill="none" stroke="'+deep+'" stroke-width="3" stroke-linecap="round"/>'+crest+'<path d="M80 122 87 128 80 134 73 128Z" fill="'+hi+'" opacity=".85"/><g class="vip-emblem-spark" fill="#fff"><path d="M123 28 125 36 133 38 125 40 123 48 121 40 113 38 121 36Z"/><path d="M33 99 34 104 39 105 34 106 33 111 32 106 27 105 32 104Z" opacity=".7"/></g></svg>';
 wrap.append(document.importNode(new DOMParser().parseFromString(svg,'image/svg+xml').documentElement,true));
 return wrap;
}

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
 const copy=el('div');copy.append(el('span','THENABIJO STORE · VIP PROFILE','vip-banner-kicker'),el('strong',rank==='admin'?'RANGO SUPREMO':label.toUpperCase(),'vip-banner-title'),el('span',rank==='admin'?'PROPIETARIO OFICIAL':'MIEMBRO DEL CLUB VIP','vip-banner-subtitle'));
 banner.replaceChildren(copy,insignia(rank,'row'));
 let tag=wrap.querySelector('.vip-customer-rank-tag');
 if(rank==='admin'){tag?.remove()}else{
  if(!tag){tag=el('span',undefined,'vip-customer-rank-tag');wrap.querySelector('#name')?.after(tag)}
  tag.replaceChildren(insignia(rank,'mini'),el('span',label));
 }
}

async function request(body){const r=await fetch('/api/yape/orders?view=vip',body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),cache:'no-store'}:{cache:'no-store'});const j=await r.json();if(!r.ok)throw Error(j.error||'No se pudo cargar VIP');return j}
function render(j){
 const owner=j.canManage===true,t=j.tiers[j.rank],next=owner?null:j.tiers[j.rank+1],old=root.dataset.rank,displayRank=owner?'admin':String(j.rank),color=owner?'#ffe08a':colors[j.rank];root.dataset.rank=displayRank;root.style.setProperty('--vip-color',color);
 applyProfileTheme(displayRank,color,owner?'ADMIN':t.name);
 const hero=el('div',undefined,'vip-emblem-hero');hero.append(insignia(displayRank),el('h2',owner?'ADMIN':t.name,'vip-title'));root.replaceChildren(el('small','THE NABIJO · VIP CLUB','vip-eyebrow'),hero);
 const avatar=document.querySelector('.avatar-wrap');if(avatar){avatar.style.setProperty('--vip-color',color);avatar.classList.add('vip-avatar');avatar.dataset.vipRank=displayRank;const name=avatar.querySelector('#name');if(name){let badge=avatar.querySelector('.vip-owner-badge');if(owner&&!badge){badge=el('span',undefined,'vip-owner-badge');badge.append(insignia('admin','mini'),el('span','ADMIN · PROPIETARIO'));name.after(badge)}else if(!owner&&badge)badge.remove()}}
 const stats=el('div',undefined,'vip-stats');for(const [k,v] of [['Compras entregadas',money(j.spentCent)],['Cashback acumulado',money(j.cashbackCent)],['Cashback por compra elegible',percent(t.bps)]]){const a=el('div');a.append(el('small',k),el('strong',v));stats.append(a)}root.append(stats);
 if(owner){root.append(el('p','RANGO SUPREMO · PROPIETARIO','vip-owner-label'),el('p','Por encima de Leyenda. Exclusivo de la cuenta propietaria, sin requisito de compras. No otorga cashback adicional.'));}else{const p=el('progress');p.max=next?next.minCent-t.minCent:1;p.value=next?Math.max(0,Math.min(p.max,j.spentCent-t.minCent)):1;p.setAttribute('aria-label','Progreso al siguiente rango');root.append(p,el('p',next?'Te faltan '+money(Math.max(0,next.minCent-j.spentCent))+' para '+next.name+'.':'¡Alcanzaste el rango máximo!'),el('p',perks[j.rank]));}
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