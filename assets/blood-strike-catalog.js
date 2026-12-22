(() => {
 'use strict';
 const status=document.querySelector('#catalog-status'),grid=document.querySelector('#products'),passes=document.querySelector('#passes'),passesStatus=document.querySelector('#passes-status'),retry=document.querySelector('#retry');
 // Public retail prices (PEN cents). Checkout stays disabled until a server-side purchase flow is configured.
 const prices=Object.freeze({105:280,320:860,540:1430,1100:2850,2260:5720,5800:14300,elite:1200,premium:2730});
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
 function render(products,complete){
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
   card.append(node('small',p.kind==='recharge'?'Recarga directa':'Pase'),node('h3',p.name),node('span','S/ '+(price/100).toFixed(2),'price'),node('span','Próximamente','state'));
   (p.kind==='recharge'?grid:passes).append(card);
  }
 }
 async function load(){
  retry.hidden=true;grid.replaceChildren();passes.replaceChildren();status.textContent='Consultando catálogo Global…';passesStatus.textContent='Consultando pases…';
  try{
   const r=await fetch('/api/blood-strike-catalog',{cache:'no-store'}),j=await r.json();
   if(!r.ok||j.game!=='blood-strike'||j.region!=='GLOBAL'||!Array.isArray(j.products)||j.checkoutEnabled!==false)throw Error('catalog');
   const complete=j.complete===true;render(j.products,complete);
   if(!complete)retry.hidden=false;
  }catch{status.textContent='Todavía no se pudo confirmar el catálogo Global. Inténtalo más tarde.';passesStatus.textContent='Pases no confirmados.';retry.hidden=false}
 }
 retry.addEventListener('click',load);load();
})();