(()=>{'use strict';
const el=(tag,value,cls)=>{const n=document.createElement(tag);if(value!==undefined)n.textContent=value;if(cls)n.className=cls;return n};
const btn=(value,cls)=>{const b=el('button',value,cls);b.type='button';return b};
const link=(value,url)=>{const a=el('a',value);a.href=url;return a};
let dialog,chat,question,answer,status,sendBtn,resetBtn,quickBtn,history=[],busy=false,petControls;
const game=location.pathname.includes('blood-strike')?'Blood Strike':location.pathname.includes('super-sus')?'Super Sus':location.pathname.includes('roblox')?'Roblox':new URLSearchParams(location.search).get('juego')==='free-fire'?'Free Fire':'Inicio';
function bubble(who,value){const row=el('div',undefined,'tn-ai-message '+(who==='Tú'?'tn-ai-user':'tn-ai-bot'));row.append(el('small',who),el('p',value));chat.append(row);while(chat.children.length>12)chat.firstChild.remove();chat.scrollTop=chat.scrollHeight}
function welcome(){chat.replaceChildren();bubble('Nabijo IA','¡Hola! 👋 Soy Nabijo IA, tu asistente de TheNabijoStore. ¡Gracias por visitarnos! Si no sabes cómo recargar, puedo guiarte paso a paso, ayudarte a elegir un paquete o explicarte cómo consultar tus pedidos. ¿En qué te ayudo hoy?');history=[];answer.hidden=true;status.textContent='';question.value=''}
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
 resetBtn=btn('Nueva conversación');quickBtn=btn('Ayuda rápida');resetBtn.onclick=welcome;quickBtn.onclick=()=>{status.textContent='Guía de compra sin usar créditos de OpenAI.';localHelp(question.value)};const controls=el('div',undefined,'tn-ai-controls');controls.append(resetBtn,quickBtn);if(petControls)controls.append(petControls.makeToggle());
 answer=el('div',undefined,'tn-ai-fallback');answer.hidden=true;
 const shortcuts=el('div',undefined,'tn-ai-links');shortcuts.append(link('Mis pedidos','/mis-pedidos.html'),link('Mi billetera','/billetera.html'),link('Soporte privado','/soporte.html'));
 dialog.append(head,privacy,chat,status,examples,composer,controls,answer,shortcuts);document.body.append(dialog);welcome();
}
let robotAudio;function robotSound(){try{const C=window.AudioContext||window.webkitAudioContext;if(!C)return;robotAudio ||= new C();const c=robotAudio;void c.resume().catch(()=>{});const t=c.currentTime;[520,850,390,670].forEach((hz,i)=>{const o=c.createOscillator(),g=c.createGain(),s=t+i*.085;o.type='triangle';o.frequency.setValueAtTime(hz,s);o.frequency.exponentialRampToValueAtTime(hz*.65,s+.07);g.gain.setValueAtTime(.001,s);g.gain.exponentialRampToValueAtTime(.075,s+.012);g.gain.exponentialRampToValueAtTime(.001,s+.075);o.connect(g);g.connect(c.destination);o.start(s);o.stop(s+.08)})}catch{}}
function openAI(){petControls?.interrupt();mount();if(!dialog.open)dialog.showModal()}
window.TNNabijoAI={open:openAI};

/* Free-roaming robot with a recurring action loop and manual drag/tap controls. */
function mountFloating(){
 if(document.getElementById('tn-ai-float'))return;
 const launch=btn(undefined,'tn-ai-float');launch.id='tn-ai-float';
 launch.setAttribute('aria-label','Abrir Nabijo IA');launch.setAttribute('aria-haspopup','dialog');launch.title='Nabijo IA · arrastra para mover';
 const robot=el('img');robot.src='/assets/nabijo-ai-robot.webp';robot.alt='';robot.width=68;robot.height=68;robot.draggable=false;
 launch.append(robot,el('span','Nabijo IA','tn-ai-float-name'));document.body.append(launch);
 const bubble=el('div',undefined,'tn-ai-pet-bubble');bubble.id='tn-ai-pet-bubble';bubble.hidden=true;
 bubble.setAttribute('aria-live','off');document.body.append(bubble);
 const key='tn.nabijo-ai.position.v1',playKey='tn.nabijo-ai.play.v1',clamp=(n,min,max)=>Math.min(Math.max(n,min),max);
 const random=(min,max)=>min+Math.random()*(max-min),reduced=matchMedia('(prefers-reduced-motion: reduce)');
 const greeting='¡Hola! 👋 Soy Nabijo IA. ¡Gracias por visitar TheNabijoStore! Estoy aquí para ayudarte.';
 const tips=[
  '¿No sabes cómo recargar? Tócame y te guío paso a paso. 🎮',
  'Gracias por elegir TheNabijoStore. ¡Estoy aquí para ayudarte! 💛',
  'Antes de pagar, verifica que los datos de tu cuenta sean correctos. ✅',
  '¿Ya compraste? Revisa el estado de tu recarga en Mis pedidos. 📦',
  'Puedes revisar tus movimientos y saldo en Mi billetera. 👛',
  'Recuerda pagar solo el importe exacto que aparece en tu pedido. 💳',
  'Nunca compartas códigos de seguridad ni contraseñas en el chat. 🔒',
  '¿Dudas sobre un paquete? Pregúntame antes de comprar. 💎',
  'Consulta el precio y la disponibilidad en el catálogo de cada juego. 🛒',
  '¿Ya pagaste y tienes dudas? No repitas el pago; revisa Mis pedidos. 📋',
  'En tu perfil puedes consultar tu rango y los beneficios disponibles. ⭐',
  '¿Necesitas atención personalizada? Visita el centro de soporte. 💬'
 ];
 const TIP_INTERVAL=35000,BUBBLE_DURATION=8000;
 let position=null,drag=null,suppressClick=false,mode='auto',step=0,tipIndex=0,toggle=null,greeted=false;
 let roaming=false,moveUntil=0,bubbleUntil=0,nextActionAt=Date.now()+1300,nextTipAt=0,manualUntil=0,lastInteraction=0;
 const firstTip=Math.floor(Math.random()*tips.length);
 try{const stored=JSON.parse(localStorage.getItem(key)||'null');if(stored&&Number.isFinite(stored.x)&&Number.isFinite(stored.y))position={x:clamp(stored.x,0,1),y:clamp(stored.y,0,1)};const pref=localStorage.getItem(playKey);if(pref==='paused'||pref==='active')mode=pref}catch{}
 const motionClasses=['tn-ai-roaming','tn-ai-hopping','tn-ai-rolling','tn-ai-rolling-left','tn-ai-wandering'];
 function allowed(){return mode!=='paused'&&(!reduced.matches||mode==='active')}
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
 function hideBubble(){bubble.hidden=true;bubbleUntil=0}
 function showBubble(message){
  hideBubble();bubble.textContent=message;bubble.hidden=false;
  const r=launch.getBoundingClientRect(),br=bubble.getBoundingClientRect(),w=document.documentElement.clientWidth||window.innerWidth,h=window.innerHeight;
  const top=r.top>=br.height+14?r.top-br.height-8:r.bottom+8;
  bubble.style.left=clamp(r.left+r.width/2-br.width/2,8,Math.max(8,w-br.width-8))+'px';
  bubble.style.top=clamp(top,8,Math.max(8,h-br.height-8))+'px';
  bubbleUntil=Date.now()+BUBBLE_DURATION;
 }
 function clearMotion(){launch.classList.remove(...motionClasses)}
 function interrupt(){
  lastInteraction=Date.now();nextActionAt=lastInteraction+1700;
  if(roaming){const r=launch.getBoundingClientRect();roaming=false;clearMotion();place(r.left,r.top)}
  else clearMotion();
  hideBubble();
 }
 function restore(){
  if(drag)return;
  // Use the current normalized position across orientation and viewport-size changes.
  const saved=position;interrupt();
  if(saved){const b=bounds();place(b.left+saved.x*(b.right-b.left),b.top+saved.y*(b.bottom-b.top))}
 }
 function canPlay(now){
  const focused=document.activeElement;
  return allowed()&&!document.hidden&&!drag&&now>=manualUntil&&now-lastInteraction>=850&&!document.querySelector('dialog[open]')&&!focused?.matches('input,textarea,select,[contenteditable="true"],#tn-ai-float:focus-visible');
 }
 function destination(r,b,action){
  const minY=Math.min(b.top+34,b.bottom),halfX=(b.left+b.right)/2,halfY=(minY+b.bottom)/2;
  const sx=r.left>halfX?-1:1,sy=r.top>halfY?-1:1;
  let x,y;
  if(action===0){x=r.left+sx*random(72,135);y=r.top+sy*random(50,115)}
  else if(action===1){x=r.left+sx*Math.max(105,(b.right-b.left)*random(.45,.72));y=r.top+sy*random(5,36)}
  else{x=r.left>halfX?random(b.left,halfX):random(halfX,b.right);y=r.top>halfY?random(minY,halfY):random(halfY,b.bottom)}
  return {x:clamp(x,b.left,b.right),y:clamp(y,minY,b.bottom)};
 }
 function startMotion(now){
  hideBubble();const r=launch.getBoundingClientRect(),b=bounds(),action=step%3,target=destination(r,b,action);
  place(r.left,r.top);launch.getBoundingClientRect();
  const cls=action===0?'tn-ai-hopping':action===1?(target.x<r.left?'tn-ai-rolling-left':'tn-ai-rolling'):'tn-ai-wandering';
  roaming=true;moveUntil=now+1900;step++;
  launch.classList.add('tn-ai-roaming',cls);place(target.x,target.y);
 }
 function finishMotion(now){
  roaming=false;clearMotion();
  nextActionAt=now+2800;
 }
 function tick(){
  const now=Date.now();
  // A single persistent heartbeat prevents interrupted moves from cancelling all future activity.
  if(!canPlay(now)){
   if(roaming||!bubble.hidden)interrupt();
   return;
  }
  if(roaming){if(now>=moveUntil)finishMotion(now);return}
  if(!bubble.hidden){if(now<bubbleUntil)return;hideBubble()}
  // Welcome first; occasional helpful tips never interrupt a move, checkout or chat.
  if(!greeted&&now>=nextActionAt){greeted=true;showBubble(greeting);nextTipAt=now+TIP_INTERVAL;nextActionAt=bubbleUntil+1100;return}
  if(greeted&&now>=nextTipAt){showBubble(tips[(firstTip+tipIndex++)%tips.length]);nextTipAt=now+TIP_INTERVAL;nextActionAt=bubbleUntil+1100;return}
  if(now>=nextActionAt)startMotion(now);
 }
 function refreshToggle(){
  launch.classList.toggle('tn-ai-motion-optin',mode==='active');
  if(!toggle)return;
  toggle.textContent=allowed()?'Pausar mascota':'Activar mascota';
  toggle.setAttribute('aria-pressed',String(!allowed()));
  if(reduced.matches&&mode==='auto')toggle.title='Activa la mascota si quieres animaciones pese a la preferencia de tu dispositivo';else toggle.removeAttribute('title');
 }
 petControls={interrupt,makeToggle(){
  toggle=btn('Pausar mascota');toggle.className='tn-ai-pet-toggle';
  toggle.onclick=()=>{
   mode=allowed()?'paused':'active';try{localStorage.setItem(playKey,mode)}catch{}
   interrupt();refreshToggle();
  };refreshToggle();return toggle;
 }};
 restore();refreshToggle();window.addEventListener('resize',restore,{passive:true});
 if(window.visualViewport)window.visualViewport.addEventListener('resize',restore,{passive:true});
 // Scrolling by itself does not stop the free-roaming robot. Actual input, dialogs and drags take priority.
 document.addEventListener('pointerdown',interrupt,{capture:true,passive:true});
 document.addEventListener('keydown',interrupt,{capture:true});
 document.addEventListener('focusin',interrupt);
 document.addEventListener('visibilitychange',interrupt);
 window.addEventListener('pageshow',()=>{nextActionAt=Date.now()+900});
 if(reduced.addEventListener)reduced.addEventListener('change',()=>{interrupt();refreshToggle()});
 launch.addEventListener('pointerdown',e=>{
  if(!e.isPrimary||e.button!==0||drag)return;
  interrupt();suppressClick=false;const r=launch.getBoundingClientRect();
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
  if(drag.moved){const r=launch.getBoundingClientRect();place(r.left,r.top,true);suppressClick=true;manualUntil=Date.now()+5000}
  drag=null;launch.classList.remove('tn-ai-dragging');lastInteraction=Date.now();nextActionAt=lastInteraction+1700;
  try{if(launch.hasPointerCapture(e.pointerId))launch.releasePointerCapture(e.pointerId)}catch{}
 }
 launch.addEventListener('pointerup',finishDrag);launch.addEventListener('pointercancel',finishDrag);launch.addEventListener('lostpointercapture',finishDrag);
 launch.addEventListener('click',e=>{if(suppressClick&&e.detail!==0){suppressClick=false;e.preventDefault();return}robotSound();openAI()});
 nextActionAt=Date.now()+1300;
 setInterval(tick,350);
}
function setup(){mountFloating();for(const button of document.querySelectorAll('[data-nabijo-ai]')){button.setAttribute('aria-haspopup','dialog');button.addEventListener('click',e=>{e.preventDefault();openAI()})}
 if(new URLSearchParams(location.search).get('asistente')==='1')openAI()
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',setup,{once:true});else setup();
})();
