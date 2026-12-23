(()=>{'use strict';
const el=(tag,value,cls)=>{const n=document.createElement(tag);if(value!==undefined)n.textContent=value;if(cls)n.className=cls;return n};
const btn=(value,cls)=>{const b=el('button',value,cls);b.type='button';return b};
const link=(value,url)=>{const a=el('a',value);a.href=url;return a};
let dialog,chat,question,answer,status,sendBtn,resetBtn,quickBtn,history=[],busy=false;
const game=location.pathname.includes('blood-strike')?'Blood Strike':location.pathname.includes('super-sus')?'Super Sus':location.pathname.includes('roblox')?'Roblox':new URLSearchParams(location.search).get('juego')==='free-fire'?'Free Fire':'Inicio';
function bubble(who,value){const row=el('div',undefined,'tn-ai-message '+(who==='Tú'?'tn-ai-user':'tn-ai-bot'));row.append(el('small',who),el('p',value));chat.append(row);while(chat.children.length>12)chat.firstChild.remove();chat.scrollTop=chat.scrollHeight}
function welcome(){chat.replaceChildren();bubble('Nabijo IA','¡Hola! 👋 Soy el asistente de TheNabijo Store. Te puedo orientar paso a paso para comprar, elegir un paquete, pagar o consultar un pedido. ¿En qué te ayudo?');history=[];answer.hidden=true;status.textContent='';question.value=''}
function localHelp(value){
 const q=String(value||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
 answer.replaceChildren(el('strong','Ayuda rápida · sin IA'));
 const p=message=>answer.append(el('p',message));
 if(/pedido|entrega|no lleg|reclamo|comprobante/.test(q)){p('Si ya pagaste, no vuelvas a pagar. Inicia sesión y revisa Mis pedidos para ver el estado o contacta con soporte privado.');answer.append(link('Mis pedidos','/mis-pedidos.html'),link('Soporte privado','/soporte.html'))}
 else if(/yape|binance|pago|codigo|saldo|billetera|pagar/.test(q)){p('Elige un paquete, verifica tu cuenta y selecciona un medio de pago que aparezca habilitado en la compra. Paga solo el importe exacto indicado. Nunca compartas códigos de seguridad en el chat.');answer.append(link('Mi billetera','/billetera.html'),link('Soporte','/soporte.html'))}
 else if(/precio|diamante|goldstar|robux|stock|cuanto|pase|fragmento|maxeo/.test(q)){p('Los precios y la disponibilidad se muestran en el catálogo de cada juego. Si figura sin disponibilidad, no realices ningún pago.');answer.append(link('Free Fire','/?juego=free-fire'),link('Super Sus','/super-sus.html'),link('Roblox','/roblox.html'),link('Blood Strike','/blood-strike.html'))}
 else{p('1. Crea una cuenta gratis con Google.\n2. Selecciona el juego y paquete deseado.\n3. Verifica que coincidan los datos de la cuenta receptora.\n4. Elige el método habilitado y sigue las instrucciones del pedido.\n5. Consulta el seguimiento en Mis pedidos.');answer.append(link('Ver juegos','/'),link('Mis pedidos','/mis-pedidos.html'))}
 answer.hidden=false;
}
async function send(value=question.value){
 value=String(value).trim();if(!value||busy)return;
 busy=true;sendBtn.disabled=resetBtn.disabled=quickBtn.disabled=question.disabled=true;question.value='';answer.hidden=true;bubble('Tú',value);status.textContent='Nabijo IA está pensando…';
 const requestQuestion='[Página: '+game+'] '+value;
 try{
  const r=await fetch('/api/auth/nabijo-ai',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({question:requestQuestion,history}),signal:AbortSignal.timeout(20000)}),j=await r.json();
  if(r.ok&&typeof j.answer==='string'){bubble('Nabijo IA',j.answer);history=[...history,{role:'user',content:requestQuestion},{role:'assistant',content:j.answer}].slice(-4);status.textContent='';return}
  if(r.status===401){status.textContent='Para conversar con la IA, inicia sesión con Google. Mientras tanto, te mostramos ayuda rápida.';localHelp(value);answer.prepend(link('Iniciar sesión con Google','/api/auth/login'));return}
  if(r.status===400){status.textContent=j.code==='sensitive'?'Reformula tu consulta sin datos personales ni códigos.':'Intenta con una pregunta breve.';return}
  status.textContent=r.status===429?'Límite de consultas alcanzado.':'IA no disponible temporalmente.';localHelp(value);
 }catch{status.textContent='No se pudo conectar con la IA.';localHelp(value)}
 finally{busy=false;sendBtn.disabled=resetBtn.disabled=quickBtn.disabled=question.disabled=false}
}
function mount(){
 if(dialog)return;
 dialog=el('dialog',undefined,'tn-ai-dialog');dialog.setAttribute('aria-labelledby','tn-ai-title');
 const head=el('div',undefined,'tn-ai-head'),title=el('h2','✨ Nabijo IA');title.id='tn-ai-title';const close=btn('×');close.setAttribute('aria-label','Cerrar asistente');close.onclick=()=>dialog.close();head.append(title,close);
 const privacy=el('small','Asistente virtual. No compartas códigos, contraseñas, correos, IDs completos ni datos de pago.','tn-ai-privacy');
 chat=el('div',undefined,'tn-ai-chat');chat.setAttribute('role','log');chat.setAttribute('aria-live','polite');
 status=el('p',undefined,'tn-ai-status');status.setAttribute('role','status');
 const examples=el('div',undefined,'tn-ai-examples');
 for(const label of ['¿Cómo compro?','¿Cómo puedo pagar?','¿Cómo veo mi pedido?']){const b=btn(label);b.onclick=()=>send(label);examples.append(b)}
 const composer=el('form',undefined,'tn-ai-composer');question=el('input');question.maxLength=460;question.placeholder='Escribe tu pregunta…';question.setAttribute('aria-label','Pregunta a Nabijo IA');sendBtn=btn(undefined,'tn-ai-send');sendBtn.type='submit';sendBtn.setAttribute('aria-label','Enviar mensaje');sendBtn.title='Enviar mensaje';const sendIcon=document.createElementNS('http://www.w3.org/2000/svg','svg');sendIcon.setAttribute('viewBox','0 0 24 24');sendIcon.setAttribute('width','23');sendIcon.setAttribute('height','23');sendIcon.setAttribute('aria-hidden','true');sendIcon.setAttribute('focusable','false');const sendPath=document.createElementNS('http://www.w3.org/2000/svg','path');sendPath.setAttribute('d','M3 3.8 21 12 3 20.2 6.1 13.2 15 12 6.1 10.8 3 3.8Z');sendPath.setAttribute('fill','currentColor');sendIcon.append(sendPath);sendBtn.append(sendIcon);composer.append(question,sendBtn);composer.onsubmit=e=>{e.preventDefault();void send()};
 resetBtn=btn('Nueva conversación');quickBtn=btn('Ayuda rápida');resetBtn.onclick=welcome;quickBtn.onclick=()=>{status.textContent='Guía de compra sin usar créditos de OpenAI.';localHelp(question.value)};const controls=el('div',undefined,'tn-ai-controls');controls.append(resetBtn,quickBtn);
 answer=el('div',undefined,'tn-ai-fallback');answer.hidden=true;
 const shortcuts=el('div',undefined,'tn-ai-links');shortcuts.append(link('Mis pedidos','/mis-pedidos.html'),link('Mi billetera','/billetera.html'),link('Soporte privado','/soporte.html'));
 dialog.append(head,privacy,chat,status,examples,composer,controls,answer,shortcuts);document.body.append(dialog);welcome();
}
function openAI(){mount();if(!dialog.open)dialog.showModal()}
window.TNNabijoAI={open:openAI};

/* The assistant follows the storefront viewport, not the scroll position. */
function mountFloating(){
 if(document.getElementById('tn-ai-float'))return;
 const launch=btn(undefined,'tn-ai-float');launch.id='tn-ai-float';
 launch.setAttribute('aria-label','Abrir Nabijo IA');launch.setAttribute('aria-haspopup','dialog');
 launch.title='Nabijo IA · arrastra para mover';
 const robot=el('img');robot.src='/assets/nabijo-ai-robot.webp';robot.alt='';robot.width=68;robot.height=68;robot.draggable=false;
 launch.append(robot,el('span','Nabijo IA','tn-ai-float-name'));document.body.append(launch);
 const key='tn.nabijo-ai.position.v1',clamp=(n,min,max)=>Math.min(Math.max(n,min),max);
 let position=null,drag=null,suppressClick=false;
 try{const stored=JSON.parse(localStorage.getItem(key)||'null');if(stored&&Number.isFinite(stored.x)&&Number.isFinite(stored.y))position={x:clamp(stored.x,0,1),y:clamp(stored.y,0,1)}}catch{}
 function bounds(){
  const w=document.documentElement.clientWidth||window.innerWidth,h=window.innerHeight;
  const r=launch.getBoundingClientRect(),pad=8;
  return {left:pad,top:pad,right:Math.max(pad,w-r.width-pad),bottom:Math.max(pad,h-r.height-pad)};
 }
 function place(x,y,save=false){
  const b=bounds(),left=clamp(x,b.left,b.right),top=clamp(y,b.top,b.bottom);
  launch.style.left=left+'px';launch.style.top=top+'px';launch.style.right='auto';launch.style.bottom='auto';
  position={x:b.right===b.left?0:(left-b.left)/(b.right-b.left),y:b.bottom===b.top?0:(top-b.top)/(b.bottom-b.top)};
  if(save)try{localStorage.setItem(key,JSON.stringify(position))}catch{}
 }
 function restore(){
  if(drag)return;
  if(position){const b=bounds();place(b.left+position.x*(b.right-b.left),b.top+position.y*(b.bottom-b.top))}
 }
 restore();window.addEventListener('resize',restore,{passive:true});
 if(window.visualViewport)window.visualViewport.addEventListener('resize',restore,{passive:true});
 launch.addEventListener('pointerdown',e=>{
  if(!e.isPrimary||e.button!==0||drag)return;
  suppressClick=false;const r=launch.getBoundingClientRect();
  drag={id:e.pointerId,x:e.clientX,y:e.clientY,left:r.left,top:r.top,moved:false};
  try{launch.setPointerCapture(e.pointerId)}catch{}
 });
 launch.addEventListener('pointermove',e=>{
  if(!drag||e.pointerId!==drag.id)return;
  const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
  if(!drag.moved&&Math.hypot(dx,dy)<7)return;
  drag.moved=true;launch.classList.add('tn-ai-dragging');e.preventDefault();
  place(drag.left+dx,drag.top+dy);
 });
 function finishDrag(e){
  if(!drag||e.pointerId!==drag.id)return;
  if(drag.moved){const r=launch.getBoundingClientRect();place(r.left,r.top,true);suppressClick=true}
  drag=null;launch.classList.remove('tn-ai-dragging');
  try{if(launch.hasPointerCapture(e.pointerId))launch.releasePointerCapture(e.pointerId)}catch{}
 }
 launch.addEventListener('pointerup',finishDrag);launch.addEventListener('pointercancel',finishDrag);launch.addEventListener('lostpointercapture',finishDrag);
 launch.addEventListener('click',e=>{if(suppressClick&&e.detail!==0){suppressClick=false;e.preventDefault();return}openAI()});
}
function setup(){mountFloating();for(const button of document.querySelectorAll('[data-nabijo-ai]')){button.setAttribute('aria-haspopup','dialog');button.addEventListener('click',e=>{e.preventDefault();openAI()})}
 if(new URLSearchParams(location.search).get('asistente')==='1')openAI()
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',setup,{once:true});else setup();
})();
