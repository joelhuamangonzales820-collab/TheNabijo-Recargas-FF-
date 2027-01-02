(()=>{
'use strict';
const $=id=>document.getElementById(id),form=$('ff-gate-form'),input=$('ff-gate-id'),status=$('ff-gate-status'),button=form?.querySelector('button'),panel=$('tn-ff-panel'),catalog=$('ff-verified-catalog'),rdSection=$('ff-rd-offers'),card=$('ff-gate-player'),grid=$('ff-rd-grid'),rdStatus=$('ff-rd-status');
if(!form||!input||!panel||!catalog||!rdSection||!card||!grid||!rdStatus)return;
let generation=0,controller=null,verifiedId='',verifiedProfile=null;
const imgPaths={110:'producto-1.webp',341:'producto-2.webp',572:'producto-3.webp',1166:'producto-4.webp',2398:'producto-5.webp',6160:'producto-6.webp'};
const avatar=$('ff-gate-player-avatar'),banner=$('ff-gate-player-banner'),meta=$('ff-gate-player-meta');
function message(text,state=''){status.textContent=text;status.dataset.state=state}
function syncProducts(){for(const b of (catalog.querySelectorAll?.('[data-ff-select-product]')||[])){if(!b.disabled)b.textContent=verifiedId&&input.value.trim()===verifiedId?'SELECCIONAR':'VERIFICAR ID'}}
function clearPhoto(img){img.onload=img.onerror=null;img.hidden=true;img.removeAttribute('src');if(img===banner)img.parentElement?.style?.removeProperty('--ff-banner-art')}
function reset(){
 generation++;controller?.abort();controller=null;verifiedId='';verifiedProfile=null;
 panel.setAttribute('data-ff-locked','');rdSection.hidden=true;card.hidden=true;grid.replaceChildren();rdStatus.textContent='Consultando tus promociones…';
 clearPhoto(avatar);clearPhoto(banner);meta.replaceChildren();meta.hidden=true;
 button.disabled=false;button.textContent='VERIFICAR ID';syncProducts();message('');
}
function setPhoto(img,values,token){
 clearPhoto(img);
 const candidates=[...new Set(values.filter(v=>typeof v==='string'))].filter(v=>{
  if(/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/i.test(v)&&v.length<160100)return true;
  try{const u=new URL(v);return u.protocol==='https:'&&!u.username&&!u.password}catch{return false}
 }).slice(0,4);
 let i=0;function next(){if(token!==generation)return;if(i>=candidates.length){clearPhoto(img);return}img.onload=()=>{if(token===generation){if(img===banner)img.parentElement?.style?.setProperty('--ff-banner-art','url('+JSON.stringify(img.currentSrc||img.src)+')');img.hidden=false}};img.onerror=next;img.src=candidates[i++]}
 next();
}
function showAccount(j,id,token){
 $('ff-gate-player-name').textContent=j.nickname;$('ff-gate-player-id').textContent='ID: '+id;
 for(const [label,kind] of [[j.nivel!=null&&j.nivel!==''?'Nivel '+j.nivel:'','level'],[j.region?'Región '+j.region:'','region'],[typeof j.clan==='string'&&j.clan.trim()?'Clan '+j.clan:'','clan'],[Number.isSafeInteger(j.likes)&&j.likes>=0?'♥ '+j.likes.toLocaleString('es-PE')+' likes':'','likes']]){
  if(!label)continue;const chip=document.createElement('span');chip.className='ff-player-stat ff-player-'+kind;chip.textContent=label;meta.append(chip);
 }
 meta.hidden=!meta.childElementCount;card.hidden=false;
 setPhoto(avatar,[...(Array.isArray(j.avatarUrls)?j.avatarUrls:[]),j.foto,j.avatarUrl],token);
 setPhoto(banner,[...(Array.isArray(j.bannerUrls)?j.bannerUrls:[]),j.banner,j.bannerUrl],token);
}
function renderOffers(offers){
 grid.replaceChildren();
 if(!offers.length){rdSection.hidden=true;return}
 rdSection.hidden=false;
 rdStatus.textContent='Tu cuenta tiene '+offers.length+' '+(offers.length===1?'promoción disponible':'promociones disponibles')+'. Entrega manual después de confirmar el pago.';
 for(const offer of offers){
  const item=document.createElement('article'),badge=document.createElement('span'),img=document.createElement('img'),amount=document.createElement('strong'),price=document.createElement('strong'),limit=document.createElement('small'),buy=document.createElement('button');
  badge.className='ff-rd-badge';badge.textContent='−50%';img.src='/assets/'+(imgPaths[offer.diamantes]||imgPaths[110]);img.alt='Diamantes';img.loading='lazy';img.decoding='async';
  amount.textContent=offer.diamantes.toLocaleString('es-PE')+' 💎';price.className='ff-rd-price';price.textContent='S/ '+(offer.precioCent/100).toFixed(2);window.TNPrice?.set(price,offer.precioCent,price.textContent);buy.type='button';buy.className='ff-rd-buy';buy.textContent='SELECCIONAR';buy.onclick=()=>{if(window.TNFFAccount.ensure()&&typeof window.TNFFBuyPromotion==='function')window.TNFFBuyPromotion(offer,img)};limit.className='ff-rd-limit';limit.textContent='1 vez por ID';item.append(badge,img,amount,price,limit,buy);grid.append(item);
 }
}
function offerFailure(code){
 rdSection.hidden=true;
 const detail=({
  RD_PROVIDER_403:'El servicio de promociones no tiene acceso habilitado (RD 403).',
  RD_PROVIDER_401:'El servicio de promociones no está autorizado (RD 401).',
  RD_PROVIDER_LIMIT:'Se alcanzó el límite de consultas del proveedor.',
  RD_DAILY_LIMIT:'Se agotaron las consultas de promociones de hoy.',
  RD_LOCAL_RATE:'Espera un minuto para volver a consultar las promociones.',
  RD_VERIFY:'Vuelve a verificar tu ID para consultar promociones.',
  RD_CONFIG:'El servicio de promociones no está configurado.',
  RD_STORAGE:'Error temporal al consultar promociones (RD almacenamiento).',
  RD_ORIGIN:'Error de acceso al verificador de promociones.',
  RD_PROVIDER_ROUTE:'El servicio de promociones no está disponible (RD ruta).',
  RD_PROVIDER_HTTP:'El proveedor no pudo consultar promociones (RD servicio).',
  RD_PROVIDER_PAYLOAD:'El proveedor devolvió una respuesta no válida (RD respuesta).',
  RD_TIMEOUT:'El servicio de promociones tardó demasiado en responder.',
  RD_CONNECTION:'No se pudo conectar con el servicio de promociones.'
 })[code]||'No pudimos consultar las promociones ahora.';
 message('Cuenta verificada. '+detail+' Puedes elegir una recarga normal.','warning');
}
async function fetchOfferData(id,signal){
 try{const r=await fetch('/api/ff-rd-offers',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({playerId:id}),signal});const j=await r.json();return {...j,ok:r.ok&&j.ok===true}}
 catch{return {ok:false,code:'RD_CONNECTION'}}
}
async function requestOffers(id,token,signal,prefetched){
 try{
  let j=await prefetched;
  if(token!==generation||verifiedId!==id)return;
  // On a cold ID the first request is safely rejected by the server, without querying Ciru.
  // On a recently verified ID the profile and offers are fetched in parallel.
  if(j.code==='RD_VERIFY')j=await fetchOfferData(id,signal);
  if(token!==generation||verifiedId!==id)return;
  if(j.ok!==true||j.playerId!==id||!Array.isArray(j.ofertas)){offerFailure(j.code);return}
  const clean=j.ofertas.filter(o=>Number.isSafeInteger(o.productId)&&o.productId>=950001&&o.productId<=950006&&Number.isSafeInteger(o.diamantes)&&Object.hasOwn(imgPaths,o.diamantes)&&o.descuento===50&&Number.isSafeInteger(o.precioCent)&&o.precioCent>0);renderOffers(clean);message('Cuenta verificada. Ya puedes elegir tus productos.','success');
 }catch{if(token===generation&&verifiedId===id){offerFailure('RD_CONNECTION')}}
}
input.addEventListener('input',reset);
form.addEventListener('submit',async e=>{
 e.preventDefault();const id=input.value.trim();if(!/^\d{5,20}$/.test(id))return;
 reset();const token=generation;const active=new AbortController();controller=active;button.disabled=true;button.textContent='VERIFICANDO…';message('Comprobando tu cuenta de Free Fire…');
 const prefetched=fetchOfferData(id,active.signal);
 try{
  const r=await fetch('/api/player',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({playerId:id}),signal:active.signal});const j=await r.json();
  if(token!==generation||input.value.trim()!==id)return;
  if(!r.ok||j.valido!==true||typeof j.nickname!=='string'||!j.nickname.trim()){message(r.ok?'ID no encontrado o nombre no confirmado. Revisa tu ID.':(j.error||'No se pudo verificar tu ID.'),'error');return}
  verifiedId=id;verifiedProfile=j;showAccount(j,id,token);message('Cuenta verificada. Consultando promociones…','success');button.textContent='ID VERIFICADO ✓';syncProducts();
  panel.removeAttribute('data-ff-locked');
  void requestOffers(id,token,active.signal,prefetched);
 }catch{if(token===generation)message('No se pudo conectar con el verificador. Intenta nuevamente.','error')}
 finally{if(token===generation){button.disabled=false;if(verifiedId!==id){button.textContent='VERIFICAR ID';active.abort()}}}
});
window.TNFFAccount=Object.freeze({
 get id(){return verifiedId&&input.value.trim()===verifiedId?verifiedId:''},
 get profile(){return verifiedId&&input.value.trim()===verifiedId?verifiedProfile:null},
 syncProducts,
 ensure(){
  if(document.documentElement.dataset.gameView==='home'){location.href='/?juego=free-fire#tienda';return false}
  // Product-specific validation in checkout refreshes the provider cache before payment.
  if(verifiedId&&input.value.trim()===verifiedId)return true;
  $('ff-account-gate').scrollIntoView({behavior:'smooth',block:'center'});input.focus({preventScroll:true});message('Primero verifica tu ID de Free Fire.','error');return false;
 },
 selectId(id){if(!/^\d{5,20}$/.test(String(id)))return;input.value=String(id);reset();$('ff-account-gate').scrollIntoView({behavior:'smooth',block:'center'});form.requestSubmit()}
});
})();