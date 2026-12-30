(()=>{
 'use strict';
 let fx=null;
 let regional=null,regionalPending=null,regionalFetched=0,regionalCountry='PE',savedCountry=null,accountState='loading',selection=null,regionalNote=null,saveStatus=null;
 const countries=[["PE","Perú","PEN","🇵🇪"],["MX","México","MXN","🇲🇽"],["CO","Colombia","COP","🇨🇴"],["BO","Bolivia","BOB","🇧🇴"],["CL","Chile","CLP","🇨🇱"],["AR","Argentina","ARS","🇦🇷"],["EC","Ecuador","USD","🇪🇨"],["US","Estados Unidos","USD","🇺🇸"],["DO","República Dominicana","DOP","🇩🇴"],["ES","España","EUR","🇪🇸"],["IT","Italia","EUR","🇮🇹"],["BR","Brasil","BRL","🇧🇷"],["UY","Uruguay","UYU","🇺🇾"],["PY","Paraguay","PYG","🇵🇾"],["CR","Costa Rica","CRC","🇨🇷"],["GT","Guatemala","GTQ","🇬🇹"],["HN","Honduras","HNL","🇭🇳"],["SV","El Salvador","USD","🇸🇻"],["PA","Panamá","USD","🇵🇦"],["NI","Nicaragua","NIO","🇳🇮"],["VE","Venezuela","VES","🇻🇪"]];
 const countryByCode=code=>countries.find(c=>c[0]===code);
 const valid=c=>Number.isSafeInteger(c)&&c>0;
 const format=(c,rate)=>valid(c)&&rate&&Number.isFinite(rate.rate)&&rate.rate>=1&&rate.rate<=10&&rate.multiplier===1.02?(Math.ceil(c*rate.multiplier/rate.rate)/100).toFixed(2):null;
 function redraw(el){
  const cents=Number(el.dataset.usdtCents),amount=format(cents,fx);
  let label=el.querySelector(':scope > .tn-usdt-price');
  redrawRegional(el);
  if(!amount){label?.remove();return}
  if(!label){label=document.createElement('span');label.className='tn-usdt-price';el.append(label)}
  label.textContent='≈ '+amount+' USDT'+(el.dataset.usdtUnit==='1'?' C/U':'');
  label.title='Referencia para Binance con 2% de margen por cambio. El importe exacto se confirma al pagar.';
 }
 function set(el,cents,text,unit=false){
  if(!el)return;
  if(text!==undefined)el.textContent=text;
  if(valid(cents)){el.dataset.usdtCents=String(cents);el.dataset.usdtUnit=unit?'1':'0';redraw(el)}
  else{delete el.dataset.usdtCents;delete el.dataset.usdtUnit;el.querySelector(':scope > .tn-usdt-price')?.remove();el.querySelector(':scope > .tn-local-price')?.remove()}
 }
 window.TNPrice={set,reloadCountry:()=>loadCountry()};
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
 function regionalAmount(cents,code,data){
  const entry=countryByCode(code);
  if(!valid(cents)||!entry||entry[2]==='PEN'||data?.base!=='PEN'||!Number.isFinite(data.margin)||data.margin<0||data.margin>0.1)return null;
  const quote=data.rates?.[entry[2]];
  const day=Date.parse(quote?.date+'T00:00:00Z'),now=Date.now();
  if(!Number.isFinite(quote?.rate)||quote.rate<=0||!Number.isFinite(day)||day>now+86400000||now-day>7*86400000)return null;
  const digits=['CLP','PYG','COP'].includes(entry[2])?0:2,scale=10**digits;
  const minor=Math.ceil(cents/100*quote.rate*(1+data.margin)*scale);
  if(!Number.isSafeInteger(minor))return null;
  return new Intl.NumberFormat(code==='IT'?'it-IT':'es-'+code,{style:'currency',currency:entry[2],currencyDisplay:'code',minimumFractionDigits:digits,maximumFractionDigits:digits}).format(minor/scale);
 }
 function redrawRegional(el){
  const amount=regionalAmount(Number(el.dataset.usdtCents),regionalCountry,regional);
  let label=el.querySelector(':scope > .tn-local-price');
  if(!amount){label?.remove();return}
  if(!label){label=document.createElement('span');label.className='tn-local-price';el.append(label)}
  label.textContent='≈ '+amount+(el.dataset.usdtUnit==='1'?' C/U':'')+' (est.)';
  label.title='Estimación en moneda local. Incluye margen cambiario; no es un cobro con tarjeta.';
 }
 function renderRegional(){
  document.querySelectorAll('[data-usdt-cents]').forEach(redrawRegional);
  if(!regionalNote)return;
  const c=countryByCode(regionalCountry);
  if(!c||c[2]==='PEN'){regionalNote.textContent='Los precios en Perú se mantienen en soles.';return}
  const has=regionalAmount(100,regionalCountry,regional);
  regionalNote.textContent=has?'Estimación en '+c[2]+' con '+Math.round(regional.margin*100)+'% de margen cambiario · Cotización '+regional.rates[c[2]].date+'. El pago real sigue en soles o USDT. Tarjetas aún no disponibles.':regionalPending?'Consultando cotización en '+c[2]+'…':'Cotización '+c[2]+' no disponible. Se mantienen los precios en soles y USDT.';
 }
 async function refreshRegional(force=false){
  if(regionalCountry==='PE')return;
  if(regionalPending)return regionalPending;
  if(!force&&regional&&Date.now()-regionalFetched<300000){renderRegional();return}
  regionalPending=(async()=>{
   renderRegional();
   try{
    const r=await fetch('/api/international-rates',{cache:'no-store'}),data=await r.json();
    if(!r.ok||data.base!=='PEN'||!data.rates||!Number.isFinite(data.margin))throw Error('FX unavailable');
    regional=data;regionalFetched=Date.now();
   }catch{regional=null}
  })();
  renderRegional();
  try{await regionalPending}finally{regionalPending=null;renderRegional()}
 }
 function previewCountry(){
  try{return countryByCode(sessionStorage.getItem('tn-country-preview'))?.[0]||'PE'}catch{return 'PE'}
 }
 function setCountry(code){
  regionalCountry=countryByCode(code)?.[0]||'PE';
  renderRegional();refreshRegional();
 }
 async function chooseCountry(){
  const code=selection.value;
  if(!countryByCode(code))return;
  if(accountState==='authenticated'){
   selection.disabled=true;saveStatus.textContent='Guardando país…';
   try{
    const r=await fetch('/api/auth/country',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({country:code}),cache:'no-store'});
    const j=await r.json();
    if(!r.ok||j.country!==code)throw Error(j.error||'No se pudo guardar');
    savedCountry=code;setCountry(code);saveStatus.textContent='País guardado en tu cuenta.';window.dispatchEvent(new Event('tn-country-changed'));
   }catch{selection.value=savedCountry||'';saveStatus.textContent='No se pudo guardar. Inténtalo nuevamente.'}
   finally{selection.disabled=false}
  }else{
   try{sessionStorage.setItem('tn-country-preview',code)}catch{}
   setCountry(code);saveStatus.textContent='Vista temporal. Inicia sesión para guardar tu país.';window.dispatchEvent(new Event('tn-country-changed'));
  }
 }
 async function initCountry(){
  const profile=document.getElementById('profile');
  const main=profile||document.querySelector('main');
  if(!main)return;
  const box=document.createElement('section');box.className='tn-country-box';
  const label=document.createElement('label');label.htmlFor='tn-country-select';label.textContent=profile?'🌐 Mi país y moneda':'🌐 País y moneda';
  selection=document.createElement('select');selection.id='tn-country-select';selection.disabled=true;selection.setAttribute('aria-label','País y moneda de referencia');
  const placeholder=document.createElement('option');placeholder.value='';placeholder.textContent='Selecciona tu país';placeholder.disabled=true;selection.append(placeholder);
  for(const [code,name,curr,flag] of countries){const option=document.createElement('option');option.value=code;option.textContent=flag+' '+name+' · '+curr;selection.append(option)}
  selection.value='';
  const controls=document.createElement('div');controls.className='tn-country-controls';controls.append(label,selection);
  regionalNote=document.createElement('p');regionalNote.className='tn-country-note';
  saveStatus=document.createElement('p');saveStatus.className='tn-country-status';saveStatus.setAttribute('role','status');saveStatus.setAttribute('aria-live','polite');
  box.append(controls,regionalNote,saveStatus);
  const anchor=profile?.querySelector('#sex-box');
  if(anchor)anchor.before(box);else main.prepend(box);
  selection.addEventListener('change',chooseCountry);
  await loadCountry();
 }
 async function loadCountry(){
  if(!selection||selection.disabled&&accountState!=='loading')return;
  selection.disabled=true;
  try{
   const r=await fetch('/api/auth/country',{cache:'no-store'}),j=await r.json();
   if(!r.ok||typeof j.authenticated!=='boolean')throw Error('unavailable');
   accountState=j.authenticated?'authenticated':'guest';
   savedCountry=countryByCode(j.country)?.[0]||null;
   selection.value=accountState==='authenticated'?(savedCountry||''):previewCountry();
   setCountry(selection.value||'PE');
   saveStatus.textContent=accountState==='authenticated'&&!savedCountry?'Elige tu país para guardar tus precios preferidos.':'';
  }catch{
   accountState='unavailable';selection.value=previewCountry();setCountry(selection.value);
   saveStatus.textContent='No se pudo comprobar la cuenta. La selección será temporal.';
  }finally{selection.disabled=false}
 }
 document.addEventListener('DOMContentLoaded',()=>{redrawAll();initCountry()},{once:true});
 setInterval(()=>refreshRegional(true),300000);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)refreshRegional()});
 if(!window.location?.pathname?.endsWith('/perfil.html')){
  refresh();setInterval(refresh,300000);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh()});
 }
})();

