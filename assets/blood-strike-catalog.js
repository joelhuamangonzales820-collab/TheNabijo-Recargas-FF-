(() => {
 'use strict';
 const status=document.querySelector('#catalog-status'),grid=document.querySelector('#products'),passes=document.querySelector('#passes'),passesStatus=document.querySelector('#passes-status'),retry=document.querySelector('#retry');
 // Public retail prices (PEN cents); the server independently validates the price before creating an order.
 const prices=Object.freeze({105:280,320:835,540:1390,1100:2780,2260:5550,5800:13850,elite:1200,premium:2730});
 const dlg=document.querySelector('#blood-verify'),form=document.querySelector('#blood-verify-form'),idInput=document.querySelector('#blood-id'),verify=document.querySelector('#blood-verify-button'),result=document.querySelector('#blood-result'),playerCard=document.querySelector('#blood-player'),playerName=document.querySelector('#blood-player-name'),playerId=document.querySelector('#blood-player-id');
 const payment=document.querySelector('#blood-payment');
 const productIds=Object.freeze({105:930001,320:930002,540:930003,1100:930004,2260:930005,5800:930006,elite:930007,premium:930008});
 let selected=null,trigger=null,run=0,busy=false,controller=null;
 function message(text,state='unverified'){
  result.textContent=text;result.dataset.state=state;
  if(state!=='valid'){playerCard.hidden=true;playerName.textContent='';playerId.textContent=''}
 }
 function reset(){
  run++;controller?.abort();controller=null;busy=false;payment.disabled=true;window.resetYapeCheckout?.();verify.disabled=false;verify.textContent='Verificar ID';
  message('Ingresa tu ID de jugador para comprobar la cuenta.'); 
 }
 idInput.addEventListener('input',reset);
 document.querySelector('#blood-close').addEventListener('click',()=>dlg.close());
 dlg.addEventListener('close',()=>{selected=null;reset();idInput.value='';trigger?.focus();trigger=null});
 function openVerification(p,button){
  if(dlg.open)return;
  selected=p;trigger=button;idInput.value='';reset();
  dlg.dataset.productId=String(productIds[p.total??p.type]);dlg.dataset.unitCents=String(prices[p.total??p.type]);dlg.dataset.quantity='1';
  document.querySelector('#blood-order-title').textContent=p.name;
  TNPrice.set(document.querySelector('#blood-order-price'),prices[p.total??p.type],'S/ '+(prices[p.total??p.type]/100).toFixed(2));
  dlg.showModal();idInput.focus();
 }
 const messages={invalid_format:'El formato del ID no es válido.',player_not_found:'No encontramos esa cuenta. Revisa tu ID.',wrong_region:'La cuenta no coincide con la región Global.',not_supported:'La verificación no está disponible para este paquete.',could_not_check:'No se pudo confirmar la cuenta. Vuelve a intentarlo.',busy_try_again:'El servicio está ocupado. Inténtalo más tarde.',checking:'El servicio sigue comprobando la cuenta. Vuelve a verificar en unos segundos.',name_unavailable:'No se recibió un nombre confirmado. Todavía no podemos verificar tu cuenta.',product_unavailable:'No se pudo confirmar una oferta compatible para este paquete.'};
 form.addEventListener('submit',async e=>{
  e.preventDefault();if(busy||!selected)return;
  const id=idInput.value.trim(),product=String(selected.total??selected.type);
  if(!/^\d{4,20}$/.test(id)){message('Introduce un ID numérico de 4 a 20 cifras.','invalid');return}
  payment.disabled=true;window.resetYapeCheckout?.();
  const current=++run;controller=new AbortController();const signal=controller.signal;
  busy=true;verify.disabled=true;verify.textContent='Verificando…';message('Consultando la cuenta…');
  try{
   for(let i=0;i<3;i++){
    const r=await fetch('/api/blood-strike-player',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({playerId:id,product}),signal}),j=await r.json();
    if(current!==run||!dlg.open)return;
    if(!r.ok){message(j.error||'No se pudo consultar el ID.');break}
    if(j.status==='valid'&&typeof j.name==='string'&&j.name.trim()){
     playerName.textContent=j.name;playerId.textContent='ID: '+id;playerCard.hidden=false;
     message('Cuenta verificada correctamente. Comprueba el nombre antes de continuar al pago.','valid');payment.disabled=false;break;
    }
    if(j.status==='unverified'&&j.reason==='checking'&&i<2&&Number(j.retryAfter)>0&&Number(j.retryAfter)<=10){
     message('Comprobando la cuenta…');await new Promise(resolve=>setTimeout(resolve,Number(j.retryAfter)*1000));if(current!==run||!dlg.open)return;continue;
    }
    message(messages[j.reason]||'No se pudo confirmar la cuenta.',j.status==='invalid'?'invalid':'unverified');break;
   }
  }catch{if(current===run)message('No se pudo conectar con el verificador. Intenta nuevamente.')}
  finally{if(current===run){controller=null;busy=false;verify.disabled=false;verify.textContent='Verificar ID'}}
 });
 const goldPacks=new Map([['100+5',105],['300+20',320],['500+40',540],['1000+100',1100],['2000+260',2260],['5000+800',5800]]);
 function retail(p){
  if(!p||p.checkoutEnabled!==false||typeof p.name!=='string'||p.name.length>160)return null;
  const name=p.name.trim().replace(/^Blood\s*Strike\s+/i,'');
  if(p.kind==='passes'){
   const match=name.match(/^Strike\s+Pass\s+(Elite|Premium)$/i);
   if(!match)return null;
   const type=match[1].toLowerCase();
   return {name:'Strike Pass '+(type==='elite'?'Elite':'Premium'),type,kind:'passes'};
  }
  if(p.kind!=='recharge')return null;
  const m=name.match(/^(\d+)\s*\+\s*(\d+)\s+Gold$/i);
  const total=m&&goldPacks.get(m[1]+'+'+m[2]);
  return total?{name:total+' Gold',total,kind:'recharge'}:null;
 }
 const node=(tag,text,cls)=>{const n=document.createElement(tag);n.textContent=text;if(cls)n.className=cls;return n};
 function render(products,complete,salesEnabled){
  grid.replaceChildren();passes.replaceChildren();
  const items=[],seen=new Set();
  for(const p of products){const item=retail(p);if(!item||seen.has(item.name))continue;seen.add(item.name);items.push(item)}
  const gold=items.filter(p=>p.kind==='recharge').sort((a,b)=>a.total-b.total),pass=items.filter(p=>p.kind==='passes').sort((a,b)=>a.name.localeCompare(b.name));
  status.textContent=gold.length?gold.length+' paquetes de Gold'+(complete?'.':' (consulta parcial).'):'No hay paquetes de Gold confirmados por ahora.';
  passesStatus.textContent=pass.length?pass.length+' pases'+(complete?'.':' (consulta parcial).'):'No hay pases confirmados por ahora.';
  for(const p of [...gold,...pass]){
   const card=document.createElement('article');card.className='product'+(p.type?' pass-'+p.type:'');
   if(p.kind==='recharge'){
    const art=document.createElement('img');art.className='gold-art';art.src='/assets/blood-strike-gold-'+p.total+'.webp';
    art.alt='';art.width=1254;art.height=1254;art.loading='lazy';art.decoding='async';card.append(art);
   }else if(p.type==='elite'||p.type==='premium'){
    const art=document.createElement('img');
    art.className='pass-art';art.src=p.type==='elite'?'/assets/blood-strike-pass-elite.webp':'/assets/blood-strike-pass-premium.webp';
    art.alt='';art.width=p.type==='elite'?447:1254;art.height=art.width;art.loading='lazy';art.decoding='async';
    card.append(art);
   }
   const price=prices[p.total??p.type];
   if(!Number.isSafeInteger(price)||price<=0)continue;
   const buy=node('button',salesEnabled?'Comprar':'Temporalmente no disponible','buy');buy.type='button';buy.disabled=!salesEnabled;buy.addEventListener('click',()=>{if(salesEnabled)openVerification(p,buy)});
   const priceLabel=node('span','S/ '+(price/100).toFixed(2),'price');TNPrice.set(priceLabel,price);card.append(node('small',p.kind==='recharge'?'Recarga directa':'Pase'),node('h3',p.name),priceLabel,buy);
   (p.kind==='recharge'?grid:passes).append(card);
  }
 }
 let catalogBusy=false;async function load(force=false){
  if(catalogBusy)return;catalogBusy=true;retry.hidden=true;for(const b of [...grid.querySelectorAll('button'),...passes.querySelectorAll('button')])b.disabled=true;status.textContent=force===true?'Actualizando disponibilidad…':'Consultando catálogo Global…';passesStatus.textContent='Consultando pases…';
  try{
   const r=await (window.TNFastCatalog?.fetch||fetch)('/api/blood-strike-catalog',{force:force===true,cache:'no-store'}),j=await r.json();
   if(!r.ok||j.game!=='blood-strike'||j.region!=='GLOBAL'||!Array.isArray(j.products)||j.checkoutEnabled!==false)throw Error('catalog');
   const complete=j.complete===true;render(j.products,complete,complete&&j.salesEnabled===true);
   if(!complete)retry.hidden=false;
  }catch{grid.replaceChildren();passes.replaceChildren();status.textContent='Todavía no se pudo confirmar el catálogo Global. Inténtalo más tarde.';passesStatus.textContent='Pases no confirmados.';retry.hidden=false}finally{catalogBusy=false}
 }
 window.TNGameRefresh=()=>load(true);retry.addEventListener('click',()=>load(true));load();
})();
