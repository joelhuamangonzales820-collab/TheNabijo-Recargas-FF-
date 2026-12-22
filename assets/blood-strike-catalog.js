(() => {
 'use strict';
 const status=document.querySelector('#catalog-status'),grid=document.querySelector('#products'),retry=document.querySelector('#retry');
 const goldPacks=new Set(['100+5','300+20','500+40','1000+100','2000+260','5000+800']);
 function isRetail(p){
  if(!p||p.kind!=='recharge'||p.checkoutEnabled!==false||typeof p.name!=='string'||p.name.length>160)return false;
  const m=p.name.trim().match(/^(?:Blood\s*Strike\s+)?(\d+)\s*\+\s*(\d+)\s+Gold$/i);
  return !!m&&goldPacks.has(m[1]+'+'+m[2]);
 }
 const node=(tag,text,cls)=>{const n=document.createElement(tag);n.textContent=text;if(cls)n.className=cls;return n};
 function render(products,complete){
  grid.replaceChildren();
  status.textContent=products.length?products.length+' paquetes de Gold'+(complete?'.':' (consulta parcial).'):'No hay paquetes de Gold confirmados por ahora.';
  for(const p of products){
   const card=document.createElement('article');card.className='product';
   const amount=p.name.trim().replace(/^Blood\s*Strike\s+/i,'');
   card.append(node('small','Recarga directa'),node('h3',amount),node('span','Próximamente','state'));
   grid.append(card);
  }
 }
 async function load(){
  retry.hidden=true;grid.replaceChildren();status.textContent='Consultando catálogo Global…';
  try{
   const r=await fetch('/api/blood-strike-catalog',{cache:'no-store'}),j=await r.json();
   if(!r.ok||j.game!=='blood-strike'||j.region!=='GLOBAL'||!Array.isArray(j.products)||j.checkoutEnabled!==false)throw Error('catalog');
   const complete=j.complete===true;render(j.products.filter(isRetail),complete);
   if(!complete)retry.hidden=false;
  }catch{status.textContent='Todavía no se pudo confirmar el catálogo Global. Inténtalo más tarde.';retry.hidden=false}
 }
 retry.addEventListener('click',load);load();
})();