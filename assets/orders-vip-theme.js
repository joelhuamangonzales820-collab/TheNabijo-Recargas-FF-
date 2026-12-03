(()=>{'use strict';
document.body.classList.add('tn-vip-orders');
const title=document.querySelector('.tn-customer-main h1');if(!title)return;
const names=['Bronce','Plata','Oro','Diamante','Leyenda'];let seq=0,tag;
function clear(){delete document.body.dataset.vipSurface;tag?.remove();tag=null}
async function refresh(){const current=++seq;try{const r=await fetch('/api/yape/orders?view=vip',{cache:'no-store'});if(!r.ok)throw Error();const j=await r.json();if(current!==seq)return;const rank=j.canManage===true?'admin':j.specialRank==='queen'?'queen':String(j.rank),name=rank==='admin'?'ADMIN':rank==='queen'?'Reina':names[j.rank];if(!name)throw Error();document.body.dataset.vipSurface=rank;if(!tag){tag=document.createElement('div');tag.className='tn-orders-rank tn-surface-emblem';title.after(tag)}const label=document.createElement('span');label.textContent=name;tag.replaceChildren(window.TNVipEmblem.create(rank,'surface'),label)}catch{if(current===seq)clear()}}
refresh();window.addEventListener('pageshow',e=>{if(e.persisted){clear();refresh()}});document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh()});
})();