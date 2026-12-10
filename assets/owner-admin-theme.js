(()=>{'use strict';if(!document.body.classList.contains('tn-owner-admin'))return;
const emblem=document.querySelector('.owner-emblem');if(emblem&&window.TNVipEmblem)emblem.replaceChildren(window.TNVipEmblem.create('admin','dashboard'));
const icons={home:'M3 12 12 3l9 9M5 10v11h14V10M9 21v-7h6v7',users:'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8',ticket:'M3 8V5h18v3a4 4 0 0 0 0 8v3H3v-3a4 4 0 0 0 0-8ZM14 5v3m0 4v1m0 4v2',gift:'M3 8h18v4H3zM5 12v9h14v-9M12 8v13M12 8C5 8 5 2 9 3c2 0 3 5 3 5Zm0 0c7 0 7-6 3-5-2 0-3 5-3 5Z',shield:'M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Zm-4-11 3 3 5-5',link:'M10 13a4 4 0 0 0 6 0l4-4a4 4 0 0 0-6-6l-2 2M14 11a4 4 0 0 0-6 0l-4 4a4 4 0 0 0 6 6l2-2',orders:'M6 4h12v17H6zM9 2h6v4H9zM9 10h6m-6 4h6m-6 4h4',wallet:'M20 8V5H4a2 2 0 0 0-2 2v12h20V8H4M22 12h-6v4h6',chart:'M3 3v18h18M7 16l4-5 4 2 6-7',settings:'M4 5h16M4 12h16M4 19h16M8 3v4m8 3v4m-6 3v4'};
Object.assign(icons,{headset:'M3 14v-2a9 9 0 0 1 18 0v2M3 14v4a2 2 0 0 0 2 2h2v-8H5a2 2 0 0 0-2 2ZM21 14v4a2 2 0 0 1-2 2h-2v-8h2a2 2 0 0 1 2 2ZM17 20c0 2-3 2-5 2',database:'M3 5c0-2 4-3 9-3s9 1 9 3-4 3-9 3-9-1-9-3Zm0 0v7c0 2 4 3 9 3s9-1 9-3V5M3 12v7c0 2 4 3 9 3s9-1 9-3v-7',activity:'M2 12h5l3-8 4 16 3-8h5',coins:'M4 6c0-2 3-3 7-3s7 1 7 3-3 3-7 3-7-1-7-3Zm0 0v5c0 2 3 3 7 3s7-1 7-3V6M4 11v5c0 2 3 3 7 3m7-4a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z',bolt:'M13 2 4 14h7l-1 8 10-12h-7l1-8Z',lock:'M5 10h14v12H5zM8 10V6a4 4 0 0 1 8 0v4M12 15v3'});
const map={'/':'home','/administradores.html':'shield','/promociones':'ticket','/campanas.html':'gift','/clientes.html':'users','/cumpleanos.html':'gift','/cirustore':'link','/sixolabs':'bolt','/hexz':'link','/yape-review.html?pending=1':'orders','/yape-review.html':'orders','/soporte.html?admin=1':'headset','/respaldos':'database','/operaciones':'activity','/gastos':'coins','/seguridad':'shield','/seguridad-yape.html':'lock','/historial-clientes.html':'wallet','/ganancias.html':'chart','/estadisticas':'chart','/marketing':'ticket','/auditoria':'shield','ciru-balance-btn':'wallet','ciru-price-btn':'settings'};
const ns='http://www.w3.org/2000/svg',create=(tag,attrs)=>{const n=document.createElementNS(ns,tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);return n};
let sequence=0;
for(const el of document.querySelectorAll('.admin-nav>a,.admin-nav>button')){
 if(el.querySelector('.tn-admin-nav-icon'))continue;
 const key=el.getAttribute('href')||el.id,d=icons[map[key]]||icons.settings;
 const title=el.textContent.trim().replace(/^[🎧🗄️📡💰🛡️🔒\s]+/u,'').trim();
 const icon=document.createElement('span');icon.className='tn-admin-nav-icon';icon.setAttribute('aria-hidden','true');
 const label=document.createElement('span');label.className='tn-admin-nav-label';label.textContent=title;
 const id='tn-gold-icon-'+(++sequence),home=key==='/';
 const svg=create('svg',{viewBox:'0 0 24 24',fill:'none','stroke-width':'1.9','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true',focusable:'false'});
 const defs=create('defs',{}),gradient=create('linearGradient',{id,x1:'0%',y1:'0%',x2:'80%',y2:'100%'});
 for(const [offset,color] of (home?[['0%','#694511'],['50%','#24160a'],['100%','#805b24']]:[['0%','#fff3c7'],['40%','#fbdc8b'],['75%','#b8842f'],['100%','#e9c36d']]))gradient.append(create('stop',{offset,'stop-color':color}));
 defs.append(gradient);svg.append(defs,create('path',{d,stroke:'url(#'+id+')'}));icon.append(svg);
 el.replaceChildren(icon,label);
}

const nav=document.querySelector('.admin-nav');
if(nav){
 const links=[...nav.querySelectorAll(':scope>a,:scope>button')];
 const groups=[
 ['Operaciones y tienda',['/','/operaciones','/yape-review.html?pending=1','/yape-review.html','/soporte.html?admin=1','/cirustore','/sixolabs','/hexz']],
 ['Finanzas e inventario',['/ganancias.html','/estadisticas','/planificacion','/gastos','/historial-clientes.html','ciru-balance-btn','ciru-price-btn']],
 ['Clientes y marketing',['/clientes.html','/cumpleanos.html','/promociones','/campanas.html','/marketing']],
 ['Seguridad y configuración',['/seguridad','/seguridad-yape.html','/administradores.html','/auditoria','/historial-admin','/respaldos','/laboratorio','#feature-admin']]
 ];
 const used=new Set(),blocks=[];
 const search=document.createElement('input');search.type='search';search.placeholder='Buscar una herramienta administrativa…';search.setAttribute('aria-label','Buscar herramienta administrativa');search.className='tn-admin-search';nav.before(search);
 function add(title,items){if(!items.length)return;const heading=document.createElement('h2');heading.className='tn-admin-group-title';heading.textContent=title;nav.append(heading);for(const item of items){nav.append(item);used.add(item)}blocks.push({heading,items})}
 for(const [title,keys] of groups)add(title,links.filter(el=>keys.includes(el.getAttribute('href')||el.id)));
 add('Otras herramientas',links.filter(el=>!used.has(el)));
 const empty=document.createElement('p');empty.textContent='No se encontraron herramientas.';empty.hidden=true;empty.className='tn-admin-group-title';nav.append(empty);
 const norm=v=>v.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
 search.addEventListener('input',()=>{const q=norm(search.value.trim());let found=0;for(const {heading,items} of blocks){let n=0;for(const el of items){el.hidden=!!q&&!norm(el.textContent+' '+heading.textContent).includes(q);if(!el.hidden)n++}heading.hidden=n===0;found+=n}empty.hidden=found!==0});
}
})();
