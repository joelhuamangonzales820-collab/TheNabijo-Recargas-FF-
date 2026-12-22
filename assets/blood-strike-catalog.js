(() => {
 'use strict';
 const status=document.querySelector('#catalog-status'),grid=document.querySelector('#products'),retry=document.querySelector('#retry'),tabs=[...document.querySelectorAll('[data-kind]')];
 let products=[],kind='recharge',loaded=false,complete=false;
 const labels={recharge:'Recarga directa',passes:'Tarjetas y pases',other:'Otros productos'};
 const node=(tag,text,cls)=>{const n=document.createElement(tag);n.textContent=text;if(cls)n.className=cls;return n};
 function render(){
  grid.replaceChildren();
  if(!loaded)return;
  const visible=products.filter(p=>kind==='all'||p.kind===kind);
  status.textContent=visible.length?visible.length+' productos en el catálogo'+(complete?'.':' (consulta parcial).'):'No hay productos confirmados en esta sección por ahora.';
  for(const p of visible){
   const card=document.createElement('article');card.className='product';
   card.append(node('small',labels[p.kind]||'Producto'),node('h3',p.name),node('span','Próximamente','state'));
   grid.append(card);
  }
 }
 for(const tab of tabs)tab.addEventListener('click',()=>{kind=tab.dataset.kind;for(const b of tabs)b.setAttribute('aria-pressed',String(b===tab));render()});
 async function load(){
  loaded=false;retry.hidden=true;grid.replaceChildren();status.textContent='Consultando catálogo Global…';
  try{
   const r=await fetch('/api/blood-strike-catalog',{cache:'no-store'}),j=await r.json();
   if(!r.ok||j.game!=='blood-strike'||j.region!=='GLOBAL'||!Array.isArray(j.products)||j.checkoutEnabled!==false)throw Error('catalog');
   products=j.products.filter(p=>typeof p.name==='string'&&p.name.length<=160&&Object.hasOwn(labels,p.kind)&&p.checkoutEnabled===false);
   complete=j.complete===true;loaded=true;render();
   if(!complete)retry.hidden=false;
  }catch{status.textContent='Todavía no se pudo confirmar el catálogo Global. Inténtalo más tarde.';retry.hidden=false}
 }
 retry.addEventListener('click',load);load();
})();