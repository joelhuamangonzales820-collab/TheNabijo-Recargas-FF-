(()=>{
 'use strict';
 let fx=null;
 const valid=c=>Number.isSafeInteger(c)&&c>0;
 const format=(c,rate)=>valid(c)&&rate&&Number.isFinite(rate.rate)&&rate.rate>=1&&rate.rate<=10&&rate.multiplier===1.02?(Math.ceil(c*rate.multiplier/rate.rate)/100).toFixed(2):null;
 function redraw(el){
  const cents=Number(el.dataset.usdtCents),amount=format(cents,fx);
  let label=el.querySelector(':scope > .tn-usdt-price');
  if(!amount){label?.remove();return}
  if(!label){label=document.createElement('span');label.className='tn-usdt-price';el.append(label)}
  label.textContent='≈ '+amount+' USDT'+(el.dataset.usdtUnit==='1'?' C/U':'');
  label.title='Referencia para Binance con 2% de margen por cambio. El importe exacto se confirma al pagar.';
 }
 function set(el,cents,text,unit=false){
  if(!el)return;
  if(text!==undefined)el.textContent=text;
  if(valid(cents)){el.dataset.usdtCents=String(cents);el.dataset.usdtUnit=unit?'1':'0';redraw(el)}
  else{delete el.dataset.usdtCents;delete el.dataset.usdtUnit;el.querySelector(':scope > .tn-usdt-price')?.remove()}
 }
 window.TNPrice={set};
 async function refresh(){
  try{
   const r=await fetch('/api/binance-rate',{cache:'no-store'}),data=await r.json();
   if(!r.ok||format(100,data)===null)throw Error('unavailable');
   fx=data;
  }catch{fx=null}
  redrawAll();
 }
 function redrawAll(){
  document.querySelectorAll('[data-usdt-cents]').forEach(redraw);
  document.querySelectorAll('[data-usdt-note]').forEach(n=>{n.textContent=fx?'USDT referencial para Binance (+2% por cambio). Importe exacto al pagar.':'Cotización USDT no disponible. Consulta el importe antes de pagar.'});
 }
 document.addEventListener('DOMContentLoaded',redrawAll,{once:true});
 refresh();
 setInterval(refresh,300000);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh()});
})();
