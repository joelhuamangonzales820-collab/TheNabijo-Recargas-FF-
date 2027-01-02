/* Shared, read-only presentation of actual order and delivery states. */
(()=>{
'use strict';
const labels=['En proceso','Revisando el pago','Pago confirmado','Enviando producto','Producto enviado'];
const failures=new Set(['failed','cancelled','needs_review','needs_attention','error','partially_completed']);
const accepted=new Set(['submitted','confirmed','processing','procesando','delivered','completed']);
function describe(status,providerState=null,remoteState=null){
 const paid=status==='paid'||status==='delivered';
 if(status==='delivered')return {key:'sent',done:5,active:-1,title:'¡Producto enviado!',message:'Tu entrega está confirmada. Revisa tu cuenta del juego.'};
 if(status==='cancelled'||status==='expired')return {key:'attention',done:1,active:-1,warning:1,title:status==='cancelled'?'Pedido cancelado':'Pedido vencido',message:'Si realizaste un pago, contacta a soporte. No vuelvas a pagar.'};
 if(failures.has(providerState)||failures.has(remoteState))return {key:'attention',done:paid?3:1,active:-1,warning:paid?3:1,title:'Revisión necesaria',message:'Tu pedido requiere revisión. Contacta a soporte; no repitas el pago.'};
 if(status==='paid'){
  if(providerState==='manual_pending')return {key:'manual',done:3,active:3,title:'Pago confirmado · Entrega manual',message:'Tu promoción ya está pagada. El administrador realizará la recarga y confirmará el envío.'};
  const submitted=accepted.has(providerState)||accepted.has(remoteState);
  return submitted?{key:'delivery',done:4,active:4,title:'Confirmando entrega',message:'El proveedor recibió el pedido. Esperamos la confirmación de entrega.'}:{key:'sending',done:3,active:3,title:'Enviando producto',message:'Pago confirmado. Estamos procesando tu recarga.'};
 }
 if(status==='review')return {key:'review',done:1,active:1,title:'Revisando el pago',message:'Estamos verificando tu pago. No vuelvas a pagar.'};
 if(status==='awaiting')return {key:'awaiting',done:0,active:0,title:'Esperando pago',message:'El pedido está registrado y espera su pago.'};
 return {key:'attention',done:0,active:-1,warning:0,title:'Estado por confirmar',message:'Consulta el estado del pedido antes de repetir un pago.'};
}
function el(tag,cls,text){const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n}
function create(status,providerState=null,remoteState=null,{compact=false}={}){
 const state=describe(status,providerState,remoteState),panel=el('section','tn-progress'+(compact?' tn-progress-compact':''));panel.dataset.state=state.key;panel.setAttribute('aria-label','Progreso del pedido');
 const heading=el('div','tn-prog-head'),badge=el('span','tn-prog-badge',state.key==='sent'?'✓':state.key==='attention'?'!':'');badge.setAttribute('aria-hidden','true');if(!['sent','attention'].includes(state.key))badge.append(el('span','tn-prog-clock'));
 const copy=el('div','tn-prog-heading');copy.append(el('h3','tn-prog-title',state.title),el('p','tn-prog-message',state.message));heading.append(badge,copy);panel.append(heading);
 const list=el('ol','tn-prog-steps');labels.forEach((label,i)=>{
  const step=el('li','tn-prog-step'),mode=i<state.done?'done':i===state.active?'active':i===state.warning?'warning':'pending';step.dataset.step=mode;if(mode==='active')step.setAttribute('aria-current','step');
  const marker=el('span','tn-prog-marker',mode==='done'?'✓':mode==='warning'?'!':mode==='pending'?'·':'');marker.setAttribute('aria-hidden','true');if(mode==='active')marker.append(el('span','tn-prog-clock'));
  const name=el('strong','tn-prog-label',state.key==='manual'&&i===3?'Entrega manual pendiente':label),result=el('span','tn-prog-result',mode==='done'?'Confirmado':mode==='active'?(status==='awaiting'?'Esperando':'En curso'):mode==='warning'?'Revisar':'Pendiente');step.append(marker,name,result);list.append(step);
 });panel.append(list);return panel;
}
function update(container,status,providerState=null,remoteState=null,options={}){
 const key=describe(status,providerState,remoteState).key,old=container.querySelector('.tn-progress');
 if(old?.dataset.state===key)return old;const panel=create(status,providerState,remoteState,options);if(old)old.replaceWith(panel);else container.append(panel);return panel;
}
const style=el('style');style.textContent=`
.tn-progress{container-type:inline-size;position:relative;isolation:isolate;overflow:hidden;box-sizing:border-box;padding:14px;margin:10px 0;border:1px solid #c7a253;border-radius:18px;background:radial-gradient(ellipse at 95% 0%,#b7863055,transparent 48%),radial-gradient(ellipse at 8% 100%,#1a598044,transparent 48%),linear-gradient(135deg,#172c46 0%,#101c31 56%,#0b1523);box-shadow:inset 0 1px 0 #ffe6a244,0 5px 0 #060e1b,0 10px 25px #0005;color:#f5f8ff;text-align:left}
.tn-progress::before{content:"";position:absolute;inset:4px;border:1px solid #f5d07922;border-radius:14px;pointer-events:none;z-index:-1}
.tn-progress::after{content:"";position:absolute;top:8px;right:12px;width:56px;height:25px;opacity:.5;pointer-events:none;z-index:-1;background:radial-gradient(circle at 9px 9px,#ffdd81 0 1px,transparent 2.4px),radial-gradient(circle at 37px 19px,#ffdc8f 0 1.5px,transparent 2.5px),radial-gradient(circle at 54px 3px,#ffeaa1 0 1px,transparent 2px)}
.tn-progress .tn-prog-head{display:flex;gap:10px;align-items:center;text-align:left;margin-bottom:12px}
.tn-progress .tn-prog-badge{display:grid;place-items:center;flex:none;width:46px;height:46px;border-radius:15px;border:1px solid #f4d184;background:linear-gradient(145deg,#5e492b,#2a2631);box-shadow:0 3px 0 #7c5727,inset 0 1px 0 #fff0ae42;color:#ffdb77;font-size:29px;font-weight:900}
.tn-progress .tn-prog-heading{min-width:0;flex:1}
.tn-progress .tn-prog-title{font:800 clamp(17px,4.5cqw,21px)/1.18 system-ui,sans-serif;color:#ffe299!important;margin:0 0 4px!important;text-shadow:0 2px 2px #0006}
.tn-progress .tn-prog-message{font:400 12px/1.35 system-ui,sans-serif;color:#d1dfef!important;margin:0!important;overflow-wrap:anywhere}
.tn-progress .tn-prog-steps{display:grid;gap:6px;list-style:none;padding:0;margin:0}
.tn-progress .tn-prog-step{min-width:0;display:grid;grid-template-columns:30px minmax(0,1fr) auto;align-items:center;gap:8px;padding:7px 9px;border:1px solid #53668270;border-radius:10px;min-height:41px;background:linear-gradient(120deg,#14253c,#101d30);box-shadow:inset 0 1px 0 #b7cbec10}
.tn-progress .tn-prog-label{font:700 clamp(11px,3.6cqw,14px)/1.2 system-ui,sans-serif;color:#e9f0fb;min-width:0;overflow-wrap:normal}
.tn-progress .tn-prog-result{font:650 9px/1.1 system-ui,sans-serif;white-space:nowrap;color:#a9b7cc}
.tn-progress .tn-prog-marker{display:grid;place-items:center;width:27px;height:27px;border-radius:50%;font:900 20px/1 system-ui,sans-serif;color:#9aabc2;background:#24364c;border:1px solid #617590}
.tn-progress .tn-prog-step[data-step=done]{border-color:#469b7580;background:linear-gradient(120deg,#153c33,#142a32)}
.tn-progress .tn-prog-step[data-step=done] .tn-prog-marker{background:linear-gradient(150deg,#80f3a9,#2caa72);border-color:#9cf3bc;box-shadow:0 2px 0 #18734b;color:#07321d}
.tn-progress .tn-prog-step[data-step=done] .tn-prog-result{color:#91f1bb}
.tn-progress .tn-prog-step[data-step=active]{border-color:#f5c861;background:linear-gradient(115deg,#544325,#213247 64%);box-shadow:inset 0 1px 0 #fff3ad36,0 0 13px #e8b94b25}
.tn-progress .tn-prog-step[data-step=active] .tn-prog-marker{background:#332b1b;border:1px solid #ffe19b;color:#ffe19b}
.tn-progress .tn-prog-step[data-step=active] .tn-prog-label,.tn-progress .tn-prog-step[data-step=active] .tn-prog-result{color:#ffe19b}
.tn-progress .tn-prog-step[data-step=warning]{border-color:#b85c6d;background:#481f2e}
.tn-progress .tn-prog-step[data-step=warning] .tn-prog-marker{border-color:#f598a4;background:#812f41;color:#fff1f2}
.tn-progress .tn-prog-step[data-step=warning] .tn-prog-result{color:#ffb6bd}
.tn-progress .tn-prog-clock{display:block;position:relative;box-sizing:border-box;width:19px;height:19px;border:2px solid currentColor;border-radius:50%;color:inherit}
.tn-progress .tn-prog-clock::before{content:"";position:absolute;inset:1px;animation:tn-prog-clock-turn 1.8s linear infinite;background:linear-gradient(currentColor,currentColor) center 2px/2px 43% no-repeat,linear-gradient(90deg,currentColor,currentColor) 50% 50%/43% 2px no-repeat;border-radius:50%}
.tn-progress .tn-prog-badge .tn-prog-clock{width:29px;height:29px;border-width:2px}
@keyframes tn-prog-clock-turn{to{transform:rotate(360deg)}}
.tn-progress[data-state=sent]{border-color:#5be19c;background:radial-gradient(ellipse at 95% 0%,#54d69333,transparent 44%),linear-gradient(145deg,#1c433a,#101e2b)}
.tn-progress[data-state=sent] .tn-prog-badge{color:#072b1e;border-color:#92efb7;background:linear-gradient(145deg,#a0f6bc,#32b77d);box-shadow:0 3px 0 #0c6944}
.tn-progress[data-state=sent] .tn-prog-title{color:#a3f4c8!important}
.tn-progress[data-state=attention]{border-color:#ba6675}
.tn-progress[data-state=attention] .tn-prog-badge{background:#762d40;color:#ffced3;border-color:#e88e9d;box-shadow:0 3px 0 #492232}
.tn-progress[data-state=attention] .tn-prog-title{color:#ffc2ce!important}
.tn-progress-compact{padding:10px}.tn-progress-compact .tn-prog-step{min-height:35px;padding:4px 7px}
.tn-progress-compact .tn-prog-head{margin-bottom:8px}
@container (max-width:285px){.tn-progress .tn-prog-step{grid-template-columns:25px minmax(0,1fr);gap:6px}.tn-progress .tn-prog-result{display:none}.tn-progress .tn-prog-marker{width:23px;height:23px}}
@media(prefers-reduced-motion:reduce){.tn-progress .tn-prog-clock::before{animation:none}}
`;document.head.append(style);
window.TNOrderProgress=Object.freeze({describe,create,update});
})();
