(()=>{
 const status=document.querySelector('#status'),grid=document.querySelector('#products'),retry=document.querySelector('#retry'),note=document.querySelector('#age-note'),buttons=[...document.querySelectorAll('[data-age]')];
 let products=[],selected=null,loaded=false;
 const node=(tag,t)=>{const e=document.createElement(tag);if(t!==undefined)e.textContent=t;return e};
 function render(){
  grid.replaceChildren();
  for(const b of buttons)b.setAttribute('aria-pressed',String(b.dataset.age===selected));
  if(!selected){note.textContent='Elige la opción que corresponda a tu cuenta de Roblox.';return;}
  const rows=products.filter(p=>p.ageGroup===selected);
  note.textContent=selected==='u18'?'Modalidad U18: pueden aplicarse requisitos de aprobación parental.':'Modalidad 18+: pueden aplicarse requisitos de verificación de edad.';
  if(!loaded){grid.append(node('p','Consultando catálogo…'));return;}
  if(!rows.length){grid.append(node('p','No hay paquetes confirmados para esta modalidad.'));return;}
  for(const p of rows){
   const card=node('article'),img=node('img'),b=node('button','PRÓXIMAMENTE');
   img.src='/assets/roblox-icon.svg';img.alt='';img.loading='lazy';img.width=176;img.height=176;b.disabled=true;
   card.append(img,node('h3',p.name),node('p','Región: GLOBAL'),node('p',p.available?'Disponible en catálogo':'Disponibilidad pendiente'),node('strong','Precio por confirmar'),b);grid.append(card);
  }
 }
 for(const b of buttons)b.onclick=()=>{selected=b.dataset.age;render()};
 async function load(){
  loaded=false;products=[];retry.hidden=true;status.textContent='Consultando catálogo…';render();
  try{
   const r=await fetch('/api/game-catalog?game=roblox',{cache:'no-store'}),j=await r.json();
   if(!r.ok||!Array.isArray(j.products))throw Error();
   const global=j.products.filter(p=>p.region==='GLOBAL');
   products=global.filter(p=>['18plus','u18'].includes(p.ageGroup));loaded=true;
   const unknown=global.length-products.length;
   status.textContent=products.length?products.length+' paquetes GLOBAL clasificados'+(j.complete?'':' · catálogo parcial')+' · Precios y compras próximamente.':'Por ahora no hay paquetes clasificados para mostrar. No realices pagos.';
   if(unknown)status.textContent+=' '+unknown+' ofertas sin modalidad confirmada no se muestran.';
   document.querySelector('#count-adult').textContent=products.filter(p=>p.ageGroup==='18plus').length+' paquetes';
   document.querySelector('#count-minor').textContent=products.filter(p=>p.ageGroup==='u18').length+' paquetes';
   retry.hidden=j.complete&&products.length>0&&unknown===0;render();
  }catch{status.textContent='Catálogo temporalmente no disponible. No realices pagos.';retry.hidden=false;loaded=true;render();}
 }
 retry.onclick=load;load();
})();