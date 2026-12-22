(()=>{'use strict';
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n};
function cartIcon(){const icon=el('span',undefined,'tn-cart-symbol');icon.setAttribute('aria-hidden','true');icon.append(el('i'));return icon}
const money=c=>'S/ '+(c/100).toFixed(2);
window.TNGameCart={create(game,anchor){
 const key='tn-game-cart-v1:'+game;let saved=[];try{const v=JSON.parse(sessionStorage.getItem(key)||'[]');if(Array.isArray(v))saved=[...new Set(v.filter(x=>typeof x==='string'&&x.length<=80))].slice(0,20)}catch{}
 let items=new Map();const canBuy=x=>!!x&&!x.button.disabled&&Number.isSafeInteger(x.cents)&&x.cents>0;
 const bar=el('div',undefined,'tn-game-cart-bar'),live=el('span',undefined,'tn-game-cart-status'),launch=el('button',undefined,'tn-storefront-cart-launch');live.setAttribute('role','status');launch.type='button';launch.setAttribute('aria-haspopup','dialog');bar.append(live,launch);anchor.before(bar);
 const dialog=el('dialog',undefined,'tn-game-cart-dialog'),head=el('div',undefined,'tn-game-cart-head'),title=el('h2','Mi carrito'),close=el('button','Cerrar'),list=el('div'),summary=el('p');close.type='button';close.onclick=()=>dialog.close();head.append(title,close);dialog.append(head,summary,list);dialog.setAttribute('aria-label','Mi carrito');document.body.append(dialog);
 function render(){
  launch.replaceChildren(cartIcon(),el('span','Carrito ('+saved.length+')'));list.replaceChildren();let total=0;
  for(const id of saved){const x=items.get(id),available=canBuy(x),row=el('div',undefined,'tn-game-cart-row'),info=el('div'),actions=el('div'),buy=el('button','Comprar'),remove=el('button','Quitar');const priceLabel=el('small',available?money(x.cents):'No disponible actualmente');if(available)window.TNPrice?.set(priceLabel,x.cents);info.append(el('strong',x?.name||'Producto no disponible'),priceLabel);buy.type=remove.type='button';buy.disabled=!available;buy.onclick=()=>{const current=items.get(id);if(!canBuy(current)){render();return}dialog.close();current.button.click()};remove.onclick=()=>{saved=saved.filter(v=>v!==id);persist('Producto eliminado del carrito.')};actions.append(buy,remove);row.append(info,actions);list.append(row);if(available)total+=x.cents;}
  summary.textContent=saved.length?'Total orientativo: '+money(total)+'. Cada producto se compra y paga por separado.':'Tu carrito está vacío.';
  for(const [id,x] of items){if(!x.add)continue;const added=saved.includes(id);x.add.disabled=!canBuy(x)&&!added;x.add.setAttribute('aria-pressed',String(added));x.add.title=added?'Quitar del carrito':'Añadir al carrito';x.add.setAttribute('aria-label',(added?'Quitar del carrito: ':'Añadir al carrito: ')+x.name)}
 }
 function persist(msg){try{sessionStorage.setItem(key,JSON.stringify(saved))}catch{}live.textContent=msg;render()}
 function toggle(id){if(saved.includes(id)){saved=saved.filter(v=>v!==id);persist('Producto eliminado del carrito.')}else if(!canBuy(items.get(id)))return;else if(saved.length<20){saved.push(id);persist('Producto añadido al carrito.')}else live.textContent='El carrito admite hasta 20 productos.'}
 launch.onclick=()=>{render();if(!dialog.open)dialog.showModal()};
 render();
 return {sync(rows){items=new Map();for(const x of rows){const id=String(x.id);if(!id||id==='undefined'||items.has(id))continue;items.set(id,x);if(!canBuy(x))continue;if(x.button.parentElement?.classList.contains('tn-card-actions')){const existing=x.button.parentElement.querySelector('.tn-cart-add');if(existing){x.add=existing;existing.onclick=()=>toggle(id);continue}}const add=el('button',undefined,'tn-cart-add');add.type='button';add.append(cartIcon());add.onclick=()=>toggle(id);const row=el('div',undefined,'tn-card-actions');x.button.classList.add('tn-card-buy');x.button.replaceWith(row);row.append(x.button,add);x.add=add}render()}};
}};
})();