(()=>{'use strict';
const dialog=document.getElementById('pedido'),pay=document.getElementById('pagar'),main=document.querySelector('main'),price=document.getElementById('precio'),player=document.getElementById('jugador'),playerCard=document.getElementById('ff-player-card');if(!dialog||!pay||!main||!price||!player)return;
const n=(tag,t)=>{const x=document.createElement(tag);if(t!==undefined)x.textContent=t;return x},box=n('section'),label=n('label','Cupón de descuento (opcional)'),code=n('input'),verify=n('button','VERIFICAR CUPÓN'),note=n('p'),status=n('p'),summary=n('section'),flash=n('p'),strip=n('section');
let data={flash:[],coupons:false,couponProducts:[]},lastContext='',preview=null,previewSeq=0,checking=false;
const fmt=c=>'S/ '+(c/100).toFixed(2);
const context=()=>({productId:Number(dialog.dataset.productId),quantity:Number(dialog.dataset.quantity||1),baseCent:Number(dialog.dataset.unitCents)*Number(dialog.dataset.quantity||1),playerId:player.value.trim()});
const key=()=>JSON.stringify(context());
const normalized=()=>code.value.trim().toUpperCase();
const eligible=()=>data.coupons&&data.couponProducts.some(x=>Number(x.product_id)===context().productId&&x.ends>Date.now());
function setPrice(c){if(!Number.isSafeInteger(c)||c<=0)return;if(window.TNPrice)window.TNPrice.set(price,c,fmt(c));else price.textContent=fmt(c)}
function message(text,state=''){status.textContent=text;status.dataset.state=state}
function pending(){try{const o=JSON.parse(sessionStorage.getItem('thenabijo-yape-pending')||'null');return o&&o.expires>Date.now()?o:null}catch{return null}}
function currentPreview(){return !!preview&&preview.key===key()&&preview.code===normalized()&&preview.expires>Date.now()}
function resetPreview(clear=false,restore=true){
 const old=preview;preview=null;previewSeq++;checking=false;summary.hidden=true;summary.replaceChildren();verify.textContent='VERIFICAR CUPÓN';
 if(restore&&old&&dialog.open&&old.productId===context().productId&&old.baseCent===context().baseCent&&!pending())setPrice(old.baseCent);
 if(clear)code.value='';message('');
}
function row(labelText,value,kind){const r=n('div'),v=n(kind==='total'?'strong':'span',value);if(kind==='old')v.className='tn-coupon-old';r.append(n('span',labelText),v);return r}
function showPreview(q){
 summary.replaceChildren(row('Precio normal',fmt(q.baseCent),'old'),row('Ahorras','− '+fmt(q.discountCent)),row('Total con cupón',fmt(q.cents),'total'));summary.hidden=false;
 setPrice(q.cents);verify.textContent='CUPÓN VERIFICADO ✓';message('Cupón válido para tu cuenta. El descuento se confirmará al crear el pedido.','success');
}
box.id='tn-campaign-checkout';box.hidden=true;code.id='tn-coupon-code';code.maxLength=24;code.autocomplete='off';code.placeholder='Ingresa tu cupón';code.spellcheck=false;code.setAttribute('autocapitalize','characters');label.htmlFor=code.id;label.append(code);
verify.id='tn-coupon-verify';verify.type='button';verify.disabled=true;note.textContent='Verifica tu cupón para conocer el total antes de pagar.';status.id='tn-coupon-status';status.setAttribute('role','status');status.setAttribute('aria-live','polite');summary.id='tn-coupon-summary';summary.hidden=true;box.append(flash,label,verify,note,status,summary);pay.before(box);
strip.id='tn-flash-campaigns';strip.hidden=true;const anchor=document.querySelector('#tienda');if(anchor)anchor.before(strip);else main.prepend(strip);
function remaining(ms){const sec=Math.max(0,Math.floor(ms/1000)),h=Math.floor(sec/3600),m=Math.floor(sec%3600/60),s=sec%60;return [h,m,s].map(x=>String(x).padStart(2,'0')).join(':')}
function render(){
 const now=Date.now(),active=data.flash.filter(x=>x.ends>now),product=String(dialog.dataset.productId||''),offer=active.find(x=>String(x.product_id)===product),ctx=key();
 if(ctx!==lastContext){resetPreview(true);lastContext=ctx}
 const previous=strip.querySelectorAll('[data-offer]');if(previous.length!==active.length||[...previous].some((x,i)=>x.dataset.offer!==active[i]?.id)){strip.replaceChildren(n('h2','⚡ Ofertas relámpago'));for(const x of active){const item=n('article'),title=n('strong',x.title),desc=n('p',x.limitedStock?'Pase Booyah · S/ 3.50 cada uno':(x.product_name||'Producto seleccionado')+' · '+(x.bps/100)+'% de descuento'),clock=n('span');item.dataset.offer=x.id;clock.className='tn-flash-clock';item.append(title,desc,clock);strip.append(item)}}for(const [i,item] of [...strip.querySelectorAll('[data-offer]')].entries())item.querySelector('.tn-flash-clock').textContent=active[i].limitedStock?'⚡ '+active[i].remaining+' unidades disponibles':'Termina en '+remaining(active[i].ends-now);strip.hidden=!active.length;
 const available=eligible(),keep=dialog.open&&!!normalized();
 if(preview&&(!currentPreview()||!available)&&!pending()){resetPreview(false);message('La promoción ya no está disponible. Retira el código para continuar sin descuento.','error')}
 const visible=available||keep;label.hidden=!visible;verify.hidden=!visible;note.hidden=!visible;status.hidden=!visible;verify.disabled=checking||!available||!normalized();box.hidden=!offer&&!visible;flash.hidden=!offer;flash.textContent=offer?(offer.limitedStock?'⚡ S/ 3.50 · '+offer.remaining+' unidades disponibles.':'⚡ '+offer.title+' · '+offer.bps/100+'% · '+remaining(offer.ends-now)+' restantes. Sujeto a disponibilidad.') :'';
}
code.addEventListener('input',()=>{resetPreview(false);render()});
player.addEventListener('input',()=>{resetPreview(true);lastContext=key();render()});
verify.addEventListener('click',async()=>{
 if(checking||!eligible()||!normalized())return;
 if(playerCard?.hidden){message('Verifica primero tu ID de Free Fire.','error');return}
 const coupon=normalized(),ctx=context(),identity=key();resetPreview(false);
 const ticket=++previewSeq;checking=true;verify.textContent='VERIFICANDO…';message('Consultando cupón…');render();
 try{
  const r=await fetch('/api/yape/orders',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'coupon_preview',productId:ctx.productId,quantity:ctx.quantity,expectedBaseCents:ctx.baseCent,coupon})});
  const j=await r.json();
  if(ticket!==previewSeq||!dialog.open||identity!==key()||coupon!==normalized())return;
  if(!r.ok||j.ok!==true)throw Error(j.error||'No se pudo verificar el cupón.');
  if(j.productId!==ctx.productId||j.baseCent!==ctx.baseCent||!Number.isSafeInteger(j.discountCent)||j.discountCent<=0||!Number.isSafeInteger(j.cents)||j.cents<=0||j.cents!==j.baseCent-j.discountCent||!Number.isSafeInteger(j.expires)||j.expires<=Date.now())throw Error('No se pudo confirmar el descuento. Verifica nuevamente.');
  preview={...j,key:identity,code:coupon};showPreview(preview);
 }catch(e){if(ticket===previewSeq){message(e.message||'No se pudo verificar el cupón. Intenta nuevamente.','error');verify.textContent='VERIFICAR CUPÓN'}}
 finally{if(ticket===previewSeq){checking=false;render()}}
});
code.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();if(!verify.disabled)verify.click()}});
// Existing pending orders must remain resumable. For a new order with a typed code,
// ask the user to verify instead of silently continuing without their discount.
// The start endpoint still independently revalidates and reserves the coupon atomically.
pay.addEventListener('click',e=>{
 if(pay.disabled||!normalized()||pending())return;
 if(!currentPreview()||!eligible()){e.preventDefault();e.stopImmediatePropagation();message(eligible()?'Verifica tu cupón antes de realizar el pago.':'Cupón no disponible. Retira el código para continuar sin descuento.','error');if(!verify.disabled)verify.focus();else code.focus()}
},true);
let seq=0;async function refresh(){const version=++seq;try{const r=await fetch('/api/campaigns',{cache:'no-store'});if(!r.ok)throw Error();const j=await r.json();if(version!==seq)return;data={flash:Array.isArray(j.flash)?j.flash:[],coupons:j.coupons===true,couponProducts:Array.isArray(j.couponProducts)?j.couponProducts:[]};render()}catch{if(version===seq){data={flash:[],coupons:false,couponProducts:[]};render()}}}
let lastRequest=0,inFlight=false;async function refreshIfDue(force=false){if(inFlight||(!force&&Date.now()-lastRequest<60000)||(force&&Date.now()-lastRequest<2000))return;inFlight=true;lastRequest=Date.now();try{await refresh()}finally{inFlight=false}}
new MutationObserver(()=>{if(!dialog.open)resetPreview(true,false);render();if(dialog.open)void refreshIfDue(true)}).observe(dialog,{attributes:true,attributeFilter:['open','data-product-id','data-quantity','data-unit-cents']});void refreshIfDue(true);setInterval(()=>{if(!document.hidden)render()},1000);setInterval(()=>{if(!document.hidden)void refreshIfDue()},60000);document.addEventListener('visibilitychange',()=>{if(!document.hidden){render();void refreshIfDue()}});
})();