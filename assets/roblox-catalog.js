(()=>{
 const status=document.querySelector('#status'),grid=document.querySelector('#products'),retry=document.querySelector('#retry');
 const dialog=document.querySelector('#rb-verify'),form=document.querySelector('#rb-verify-form'),username=document.querySelector('#rb-username'),eligible=document.querySelector('#rb-eligible'),message=document.querySelector('#rb-verify-result'),submit=document.querySelector('#rb-verify-submit');
 let selected=null,revision=0;
 function openVerify(p){revision++;selected=p;form.reset();submit.disabled=false;message.textContent='Introduce tu nombre de usuario exacto de Roblox, no el nombre visible.';document.querySelector('#rb-verify-product').textContent=p.amount.toLocaleString('en-US')+' Robux · S/ '+(p.cents/100).toFixed(2);dialog.showModal();username.focus()}
 document.querySelector('#rb-verify-close').onclick=()=>dialog.close();
 dialog.addEventListener('close',()=>{revision++;selected=null});
 form.addEventListener('submit',async e=>{
  e.preventDefault();if(!selected||!eligible.checked)return;
  const current=++revision,p=selected,user=username.value.trim();submit.disabled=true;message.textContent='Verificando con Hexz…';
  try{const r=await fetch('/api/roblox-player',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:user,amount:p.amount,eligible:true})});const j=await r.json();if(current!==revision||!dialog.open)return;
   message.textContent=r.ok&&j.status==='valid'?'Cuenta confirmada por Hexz: '+j.name+' (@'+j.username+'). Compras aún desactivadas; no se realizará ningún cobro.':j.message||j.error||'No se pudo verificar.';
  }catch{if(current===revision)message.textContent='No se pudo conectar. Intenta nuevamente.'}finally{if(current===revision)submit.disabled=false}
 });
 for(const el of [username,eligible])el.addEventListener('input',()=>{revision++;submit.disabled=false;message.textContent='Verifica nuevamente los datos.'});
 const node=(tag,t)=>{const e=document.createElement(tag);if(t!==undefined)e.textContent=t;return e};
 async function load(){
  grid.replaceChildren();retry.hidden=true;status.textContent='Consultando catálogo…';
  try{
   const r=await fetch('/api/game-catalog?game=roblox',{cache:'no-store'}),j=await r.json();
   if(!r.ok||!Array.isArray(j.products))throw Error();
   const rows=j.products.filter(p=>p.region==='GLOBAL'&&Number.isSafeInteger(p.amount)&&p.amount>0).sort((a,b)=>a.amount-b.amount);
   status.textContent=rows.length?rows.length+' paquetes de Robux'+(j.complete?'':' · catálogo parcial')+' · Compras próximamente.':'Por ahora no hay paquetes confirmados. No realices pagos.';
   retry.hidden=j.complete&&rows.length>0;
   for(const p of rows){
    const card=node('article'),img=node('img'),b=node('button',Number.isSafeInteger(p.cents)&&p.cents>0?'VERIFICAR CUENTA':'PRÓXIMAMENTE');
    const artAmounts=new Set([100,400,800,1500,2500,4500]);img.src=artAmounts.has(p.amount)?'/assets/robux-'+p.amount+'.webp':'/assets/roblox-icon.svg';img.alt=p.amount.toLocaleString('en-US')+' Robux';img.loading='lazy';img.decoding='async';img.width=128;img.height=128;img.addEventListener('error',()=>{img.src='/assets/roblox-icon.svg'},{once:true});b.disabled=!Number.isSafeInteger(p.cents)||p.cents<=0;if(!b.disabled)b.onclick=()=>openVerify(p);
    card.append(img,node('h3',p.amount.toLocaleString('en-US')+' Robux'),node('p',p.confirmed===false?'Pendiente de confirmar con Hexz':p.available?'Disponible en catálogo':'Disponibilidad pendiente'),node('strong',Number.isSafeInteger(p.cents)&&p.cents>0?'S/ '+(p.cents/100).toFixed(2):'Precio por confirmar'),b);grid.append(card);
   }
  }catch{status.textContent='Catálogo temporalmente no disponible. No realices pagos.';retry.hidden=false}
 }
 retry.onclick=load;load();
})();