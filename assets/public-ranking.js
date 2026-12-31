(()=>{
 const $=id=>document.getElementById(id),launch=$('tn-ranking-open'),dialog=$('tn-public-ranking-dialog');
 if(!launch||!dialog||launch.dataset.ready==='1')return;
 launch.dataset.ready='1';
 const homeMonth=$('tn-ranking-home-month'),viewMonth=$('tn-rank-view-month'),status=$('tn-rank-status'),list=$('tn-rank-list'),currentBtn=$('tn-rank-current'),historyBtn=$('tn-rank-history-toggle'),months=$('tn-rank-months');
 const names=['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
 const valid=m=>typeof m==='string'&&/^20\d{2}-(0[1-9]|1[0-2])$/.test(m),localMonth=()=>new Date(Date.now()-18000000).toISOString().slice(0,7);
 const label=m=>valid(m)?names[Number(m.slice(5))-1]+' '+m.slice(0,4):'Mes actual';
 const node=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n};
 const money=n=>'S/ '+new Intl.NumberFormat('es-PE',{minimumFractionDigits:2,maximumFractionDigits:2}).format(n/100);
 const count=n=>new Intl.NumberFormat('es-PE',{maximumFractionDigits:0}).format(n);
 // Owner requested a clearly marked December estimate for Randi MC only.
 // Historical reference: the December base price of the 6,160-diamond package, S/128.
 const diamondEstimate=(u,month)=>month==='2026-12'&&String(u.alias||'').trim().toLowerCase()==='randi mc'&&Number(u.spentCent)>0?Math.round(Number(u.spentCent)*6160/12800):null;
 function medalFor(place){
  const outer=node('span',undefined,'tn-rank-place');outer.setAttribute('role','img');outer.setAttribute('aria-label','Puesto '+place);
  if(place>3){outer.classList.add('is-number');outer.textContent=String(place);return outer}
  const medal=node('span',undefined,'tn-rank-medal '+['is-gold','is-silver','is-bronze'][place-1]),face=node('span',undefined,'tn-rank-medal-face');
  medal.setAttribute('aria-hidden','true');face.append(node('span',String(place),'tn-rank-medal-number'));medal.append(face);outer.append(medal);return outer;
 }

 // Existing store art, plus the currency symbol beside every quantity. No new image assets.
 const gameArt=Object.freeze({
  'Free Fire':{theme:'diamond',art:'/assets/admin-game-free-fire.webp',symbol:'💎'},
  'Mobile Legends':{theme:'diamond',art:'/assets/mobile-legends-cover.webp',symbol:'💎'},
  'Super Sus':{theme:'goldstar',art:'/assets/admin-game-super-sus.webp',symbol:'⭐'},
  'Roblox':{theme:'robux',art:'/assets/roblox-icon.svg',currency:'/currency-robux.jpg'},
  'Blood Strike':{theme:'gold',art:'/assets/blood-strike-icon.webp',currency:'/assets/blood-strike-gold-105.webp'}
 });
 const styleFor=game=>Object.hasOwn(gameArt,game)?gameArt[game]:{theme:'other',symbol:'✦'};
 function unitIcon(game){
  const art=styleFor(game),icon=node(art.currency?'img':'span',art.currency?undefined:art.symbol,'tn-rank-unit-symbol');
  icon.setAttribute('aria-hidden','true');
  if(art.currency){icon.src=art.currency;icon.alt='';icon.width=24;icon.height=24;icon.decoding='async';icon.onerror=()=>{icon.replaceWith(node('span','✦','tn-rank-unit-symbol'))}}
  return icon;
 }
 function amountView(game,amount,estimated=false,preview=false){
  const wrap=node(preview?'span':'strong',undefined,preview?'tn-rank-preview-amount':'tn-rank-unit-amount');
  wrap.dataset.currency=styleFor(game).theme;
  if(estimated&&preview)wrap.append(node('span','≈','tn-rank-approx'));
  wrap.append(node('span',count(amount)),unitIcon(game));
  return wrap;
 }
 function currencyCard(game,unit,amount,estimated=false){
  const art=styleFor(game),item=node('div',undefined,'tn-rank-currency'+(estimated?' tn-rank-estimate':''));
  item.dataset.currency=art.theme;
  const tile=node('span',undefined,'tn-rank-game-tile');tile.setAttribute('aria-hidden','true');
  if(art.art){const image=node('img');image.src=art.art;image.alt='';image.width=36;image.height=36;image.decoding='async';image.onerror=()=>{image.replaceWith(unitIcon(game))};tile.append(image)}else tile.append(unitIcon(game));
  const gameInfo=node('span',undefined,'tn-rank-game-info');
  gameInfo.append(node('span',game,'tn-rank-game-name'),node('small',estimated?'Diamantes estimados':unit,'tn-rank-unit-label'));
  item.append(tile,gameInfo,amountView(game,amount,estimated));
  if(estimated)item.append(node('small','Estimado al precio de 6,160 💎 por S/128. No confirmado.','tn-rank-estimate-note'));
  return item;
 }
 let current=localMonth(),selected=current,available=[current],seq=0,controller;
 const updateHome=()=>{const actual=localMonth();if(!dialog.open&&actual!==current)current=actual;homeMonth.textContent='Mes '+label(current)};
 updateHome();window.addEventListener('focus',updateHome);document.addEventListener('visibilitychange',updateHome);
 function enableHistory(open){months.hidden=!open;historyBtn.setAttribute('aria-expanded',String(open))}
 function monthButtons(){
  months.replaceChildren();currentBtn.setAttribute('aria-pressed',String(selected===current));
  for(const m of available){const b=node('button',label(m));b.type='button';b.setAttribute('aria-pressed',String(m===selected));b.onclick=()=>{enableHistory(false);load(m)};months.append(b)}
 }
 function render(rows){
  list.replaceChildren();
  if(!rows.length){list.append(node('li','Aún no hay compras registradas para este mes.','tn-rank-empty'));return}
  for(const [i,u] of rows.slice(0,5).entries()){
   const place=i+1,entry=node('li',undefined,'tn-rank-entry');entry.dataset.position=String(place);
   const row=node('div',undefined,'tn-rank-row'),medal=medalFor(place);
   const who=node('div',undefined,'tn-rank-alias');who.append(node('span',String(u.alias||'Comprador anónimo')),node('small',count(u.orders||0)+(u.orders===1?' pedido':' pedidos'),'tn-rank-sub'));
   const spend=node('div',undefined,'tn-rank-spend');spend.append(node('strong',money(Number(u.spentCent)||0)),node('small','Gastado'));
   row.append(medal,who,spend);
   const recharges=Array.isArray(u.recharges)?u.recharges:[];
   const estimate=diamondEstimate(u,selected);
   const button=node('button',undefined,'tn-rank-detail-button');button.type='button';button.setAttribute('aria-expanded','false');button.setAttribute('aria-controls','tn-rank-details-'+place);
   const actionLabel=node('span','Ver recargas','tn-rank-action-label');button.append(actionLabel);
   // A quick view at a glance, without combining incompatible in-game currencies.
   const single=recharges.length===1?recharges[0]:null;
   if(estimate!==null)button.append(amountView('Free Fire',estimate,true,true));
   else if(single)button.append(amountView(String(single.game),Number(single.amount)||0,false,true));
   else if(recharges.length>1)button.append(node('span',count(recharges.length)+' juegos','tn-rank-preview-games'));
   const details=node('div',undefined,'tn-rank-detail');details.id='tn-rank-details-'+place;details.hidden=true;
   for(const r of recharges)details.append(currencyCard(String(r.game),String(r.unit),Number(r.amount)||0));
   if(estimate!==null)details.append(currencyCard('Free Fire','Diamantes',estimate,true));
   else if(!details.children.length)details.append(node('p','No hay cantidades identificadas en los productos de este mes.'));
   else if(!recharges.some(r=>r.game==='Free Fire'))details.append(node('p','Sin diamantes de Free Fire identificados.'));
   button.onclick=()=>{const open=details.hidden;details.hidden=!open;button.setAttribute('aria-expanded',String(open));actionLabel.textContent=open?'Ocultar recargas':'Ver recargas'};
   row.append(button);entry.append(row,details);list.append(entry);
  }
 }
 async function load(m){
  const token=++seq;controller?.abort();controller=new AbortController();
  selected=valid(m)?m:current;dialog.scrollTop=0;viewMonth.textContent='Mes '+label(selected);monthButtons();list.replaceChildren();status.textContent='Cargando ranking…';
  try{
   const response=await fetch('/api/monthly-ranking'+(valid(m)?'?month='+encodeURIComponent(m):''),{signal:controller.signal,cache:'no-store'});
   const data=await response.json();
   if(!response.ok)throw Error(data.error||'No se pudo consultar el ranking.');
   if(token!==seq||!dialog.open)return;
   current=valid(data.currentMonth)?data.currentMonth:localMonth();selected=valid(data.month)?data.month:current;
   available=[...new Set([current,selected,...(Array.isArray(data.months)?data.months.filter(valid):[])])].sort().reverse();
   updateHome();homeMonth.textContent='Mes '+label(current);viewMonth.textContent='Mes '+label(selected);monthButtons();
   render(Array.isArray(data.ranking)?data.ranking:[]);status.textContent=data.ranking?.length?'Top '+Math.min(data.ranking.length,5)+' del mes':'';
  }catch(error){
   if(token!==seq||error.name==='AbortError')return;
   status.textContent=error.message||'No se pudo cargar el ranking.';
   const retry=node('button','Reintentar');retry.type='button';retry.onclick=()=>load(m);const item=node('li',undefined,'tn-rank-empty');item.append(retry);list.append(item);
  }
 }
 launch.onclick=()=>{if(dialog.open)return;current=localMonth();selected=current;enableHistory(false);dialog.showModal();load()};
 currentBtn.onclick=()=>{enableHistory(false);load()};
 historyBtn.onclick=()=>enableHistory(months.hidden);
 $('tn-rank-close').onclick=()=>dialog.close();
 dialog.addEventListener('click',event=>{if(event.target===dialog){const r=dialog.getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)dialog.close()}});
 dialog.addEventListener('close',()=>{seq++;controller?.abort();enableHistory(false);updateHome();if(launch.isConnected&&document.documentElement.dataset.gameView==='home')launch.focus({preventScroll:true})});
 new MutationObserver(()=>{if(dialog.open&&document.documentElement.dataset.gameView!=='home')dialog.close()}).observe(document.documentElement,{attributes:true,attributeFilter:['data-game-view']});
})();
