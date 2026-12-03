(()=>{'use strict';
const account=document.getElementById('cuentaGoogle'),slot=document.getElementById('admin-notifications-slot');if(!account)return;
const make=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n};
const icons={orders:'<rect x="5" y="5" width="14" height="16" rx="2"/><path d="M9 5V3h6v2M9 10h6M9 14h6M9 18h4"/>',admin:'<rect x="3" y="3" width="18" height="18" rx="4"/><path d="M7 15v2m5-6v6m5-10v10M7 7h3"/>',logout:'<path d="M10 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h5M9 12h12m-4-4 4 4-4 4"/>'};
function icon(name){const n=document.createElementNS('http://www.w3.org/2000/svg','svg');n.setAttribute('viewBox','0 0 24 24');n.setAttribute('fill','none');n.setAttribute('stroke','currentColor');n.setAttribute('stroke-width','1.8');n.setAttribute('stroke-linecap','round');n.setAttribute('stroke-linejoin','round');n.setAttribute('aria-hidden','true');n.innerHTML=icons[name];return n}
const ranks=['Bronce','Plata','Oro','Diamante','Leyenda'],colors=['#db9a68','#d3dbe9','#f5ca65','#5bdeff','#d0a4ff'];
let badge,identity,seq=0;
const header=account.closest('header');
function setRankTheme(rank){if(header){if(rank!==null)header.dataset.profileRank=rank;else delete header.dataset.profileRank;if(rank==='admin')header.dataset.ownerTheme='gold';else delete header.dataset.ownerTheme;}if(rank!==null)document.body.dataset.vipSurface=rank;else delete document.body.dataset.vipSurface;
const drawer=document.getElementById('drawer-account');if(drawer){drawer.querySelector('.tn-surface-emblem')?.remove();if(rank!==null){const label=rank==='admin'?'ADMIN':ranks[Number(rank)],alias=drawer.textContent;const text=make('span',null,alias);const emblem=make('span','tn-surface-emblem');emblem.append(window.TNVipEmblem.create(rank,'surface'),make('span',null,label));drawer.replaceChildren(text,emblem)}}
const subtitle=identity?.querySelector('.tn-head-subtitle');if(subtitle)subtitle.textContent=rank==='admin'?'Propietario oficial':rank!==null?'Miembro del Club VIP':'Mi cuenta';}

const money=c=>'S/ '+(c/100).toLocaleString('es-PE',{minimumFractionDigits:2,maximumFractionDigits:2});
const pct=b=>String(b/100)+'%';
const benefits=[
 ['Insignia 3D de miembro y diseño Bronce','Acceso a promociones generales cuando estén disponibles'],
 ['Insignia 3D, marco y diseño plateado','Promociones exclusivas cuando se habiliten'],
 ['Insignia 3D, marco dorado animado y diseño Oro','Atención prioritaria y acceso anticipado a campañas cuando se habiliten'],
 ['Insignia 3D, marco cristalino y diseño azul eléctrico','Cupones exclusivos y acceso anticipado cuando se habiliten'],
 ['Insignia 3D, marco y aura violeta legendaria','Atención VIP y promociones especiales cuando se habiliten']
];
let vipDialog=null,vipBody=null,vipSeq=0;
function renderVip(j){
 if(!Array.isArray(j.tiers)||j.tiers.length!==5||!Number.isSafeInteger(j.rank)||j.rank<0||j.rank>4||!Number.isSafeInteger(j.spentCent)||!j.tiers.every(t=>Number.isSafeInteger(t.minCent)&&Number.isSafeInteger(t.bps)))throw Error('Datos VIP no disponibles.');
 const owner=j.canManage===true,rank=j.rank,spent=j.spentCent,tiers=j.tiers;
 const hero=make('div','tn-vip-hero');hero.style.setProperty('--tier',owner?'#ffe08a':colors[rank]);const intro=make('div','tn-vip-intro');intro.append(make('small',null,'TU RANGO ACTUAL'),make('h3',null,owner?'ADMIN · Rango supremo':tiers[rank].name),make('p',null,owner?'Exclusivo del propietario. No requiere compras.':'Compras entregadas acumuladas: '+money(spent)));hero.append(window.TNVipEmblem.create(owner?'admin':rank,'modal-hero'),intro);
 const metrics=make('div','tn-vip-metrics');for(const [label,value] of [['Cashback acumulado',money(j.cashbackCent||0)],['Cashback actual',owner?'Sin beneficio adicional':j.enabled?pct(tiers[rank].bps):'Desactivado']]){const item=make('div');item.append(make('small',null,label),make('strong',null,value));metrics.append(item)}
 const notice=make('p','tn-vip-notice',j.enabled?'El cashback se aplica a compras elegibles entregadas, con costo confirmado y margen suficiente.':'El cashback todavía no está activo. Los porcentajes indicados son los configurados para cuando se habilite.');
 const list=make('div','tn-vip-list');for(const [i,t] of tiers.entries()){
 const achieved=spent>=t.minCent,remaining=Math.max(0,t.minCent-spent),card=make('article','tn-vip-tier');card.style.setProperty('--tier',colors[i]);
 const head=make('div','tn-vip-tier-head'),copy=make('div');copy.append(make('h3',null,t.name),make('small',null,'Desde '+money(t.minCent)));head.append(window.TNVipEmblem.create(i,'modal-tier'),copy,make('span','tn-vip-state',owner?'Cliente':i===rank?'Actual':achieved?'Alcanzado':'Bloqueado'));card.append(head);
 if(!owner){const bar=make('progress');bar.max=Math.max(1,t.minCent);bar.value=t.minCent===0?1:Math.min(spent,t.minCent);bar.setAttribute('aria-label','Progreso hacia '+t.name);card.append(bar,make('p','tn-vip-remaining',achieved?'Requisito alcanzado':'Te faltan '+money(remaining)+' para '+t.name))}
 const ul=make('ul');for(const value of [...benefits[i],t.bps>0?'Cashback configurado: '+pct(t.bps):'Sin cashback'])ul.append(make('li',null,value));card.append(ul);list.append(card);
 }
 const next=owner?null:tiers[rank+1];const target=make('p','tn-vip-target',owner?'ADMIN está por encima de todos los rangos de clientes.':next?'Tu siguiente meta: '+next.name+' · faltan '+money(Math.max(0,next.minCent-spent)):'¡Ya alcanzaste el rango máximo de clientes!');
 const foot=make('p','tn-vip-note','Solo cuentan compras entregadas. Las recargas de billetera no aumentan tu rango. Los requisitos y beneficios pueden cambiar según la configuración de la tienda.');
 vipBody.replaceChildren(hero,metrics,target,notice,make('h3','tn-vip-section-title','Todos los rangos y beneficios'),list,foot);
}
async function openVip(){
 if(!vipDialog){vipDialog=make('dialog','tn-vip-dialog');vipDialog.id='tn-vip-ranks';vipDialog.setAttribute('aria-labelledby','tn-vip-dialog-title');const heading=make('div','tn-vip-dialog-heading'),title=make('h2',null,'TheNabijo VIP Club');title.id='tn-vip-dialog-title';const close=make('button','tn-vip-close','×');close.type='button';close.setAttribute('aria-label','Cerrar información VIP');close.onclick=()=>vipDialog.close();heading.append(title,close);vipBody=make('div','tn-vip-dialog-body');vipBody.setAttribute('aria-live','polite');vipDialog.append(heading,vipBody);document.body.append(vipDialog);vipDialog.addEventListener('close',()=>{vipSeq++;badge?.setAttribute('aria-expanded','false');if(badge?.isConnected&&!badge.hidden)badge.focus()});vipDialog.addEventListener('click',e=>{if(e.target===vipDialog){const r=vipDialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)vipDialog.close()}})}
 if(vipDialog.open)return;
 vipBody.replaceChildren(make('p',null,'Consultando tu rango y beneficios…'));vipDialog.showModal();badge.setAttribute('aria-expanded','true');vipDialog.scrollTop=0;
 const current=++vipSeq;try{const r=await fetch('/api/yape/orders?view=vip',{cache:'no-store'});if(!r.ok)throw Error();const j=await r.json();if(current===vipSeq&&vipDialog.open)renderVip(j)}catch{if(current===vipSeq&&vipDialog.open){const retry=make('button','tn-vip-retry','Volver a intentar');retry.type='button';retry.onclick=()=>{vipDialog.close();openVip()};vipBody.replaceChildren(make('p',null,'No se pudo consultar tu progreso. Intenta nuevamente.'),retry)}}
}

async function loadRank(){const version=++seq;if(!badge)return;try{const r=await fetch('/api/yape/orders?view=vip',{cache:'no-store'});if(!r.ok)throw Error();const j=await r.json();if(version!==seq)return;const owner=j.canManage===true,rank=owner?'ADMIN':ranks[j.rank],color=owner?'#ffe08a':colors[j.rank];if(!rank)throw Error();const key=owner?'admin':String(j.rank);badge.replaceChildren(window.TNVipEmblem.create(key,'header'),make('span',null,rank));badge.dataset.rank=key;badge.style.setProperty('--header-rank',color);identity.style.setProperty('--header-rank',color);badge.hidden=false;identity.dataset.rank=badge.dataset.rank;setRankTheme(key)}catch{if(version===seq){badge.hidden=true;delete identity.dataset.rank;identity.style.removeProperty('--header-rank');setRankTheme(null)}}}
function arrange(){if(account.dataset.compact==='1')return;const avatar=account.querySelector('a[href="/perfil.html"]'),name=[...account.children].find(n=>n.tagName==='SPAN'),orders=account.querySelector('a[href="/mis-pedidos.html"]'),admin=account.querySelector('a[href="/admin"]'),form=account.querySelector('form[action="/api/auth/logout"]'),setup=account.querySelector('a[href^="/perfil.html?"]');if(!avatar||!name||!orders||!form)return;
account.dataset.compact='1';
identity=make('div','tn-head-identity');const profile=make('div','tn-head-profile'),namebox=make('div','tn-head-namebox'),nameLine=make('div','tn-head-nameline');name.className='tn-head-alias';badge=make('button','tn-head-rank');badge.type='button';badge.hidden=true;badge.setAttribute('aria-haspopup','dialog');badge.setAttribute('aria-controls','tn-vip-ranks');badge.setAttribute('aria-expanded','false');badge.setAttribute('aria-label','Consultar rangos, progreso y beneficios VIP');badge.title='Ver rangos y beneficios VIP';badge.onclick=openVip;nameLine.append(name,badge);namebox.append(nameLine,make('small','tn-head-subtitle','Mi cuenta'));if(setup){setup.className='tn-head-setup';namebox.append(setup)}avatar.classList.add('tn-head-avatar');profile.append(avatar,namebox);identity.append(profile);
const tools=make('div','tn-head-tools');if(slot)tools.append(slot);form.classList.add('tn-head-logout');const exit=form.querySelector('button');if(exit){exit.replaceChildren(icon('logout'));exit.setAttribute('aria-label','Cerrar sesión');exit.title='Cerrar sesión';exit.type='submit'}tools.append(form);identity.append(tools);
const actions=make('nav','tn-head-actions');actions.setAttribute('aria-label','Accesos de cuenta');orders.classList.add('tn-head-orders');orders.replaceChildren(icon('orders'),make('span',null,'Mis pedidos'));actions.append(orders);
if(admin){admin.classList.add('tn-head-admin');const words=make('span','tn-head-admin-copy');words.append(make('small',null,'GESTIÓN DE TIENDA'),make('span',null,'Panel administrativo'));admin.replaceChildren(icon('admin'),words,make('span','tn-head-arrow','›'));actions.append(admin);actions.classList.add('has-admin')}
account.replaceChildren(identity,actions);loadRank();observer.disconnect()
}
const observer=new MutationObserver(arrange);observer.observe(account,{childList:true});arrange();window.addEventListener('pageshow',e=>{if(e.persisted&&badge){setRankTheme(null);badge.hidden=true;loadRank()}});document.addEventListener('visibilitychange',()=>{if(!document.hidden&&badge)loadRank()});
})();