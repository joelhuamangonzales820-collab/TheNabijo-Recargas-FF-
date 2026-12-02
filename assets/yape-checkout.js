(()=>{
const pay=document.querySelector('#pagar'),section=document.querySelector('#yape'),dialog=document.querySelector('#pedido');
const player=document.querySelector('#jugador'),price=document.querySelector('#precio');
if(!pay||!section||!dialog||!player||!price)return;
const storage='thenabijo-yape-pending';
let epoch=0,busy=false,complete=false;
function stored(){try{return JSON.parse(sessionStorage.getItem(storage)||'null')}catch{return null}}
function remember(o){try{sessionStorage.setItem(storage,JSON.stringify(o))}catch{}}
function forget(){try{sessionStorage.removeItem(storage)}catch{}}
function node(tag,text,cls){const el=document.createElement(tag);if(text!==undefined)el.textContent=text;if(cls)el.className=cls;return el}
const style=node('style');
style.textContent=`
#yape-payment-dialog{position:fixed;inset:0;margin:auto;width:min(94vw,430px);max-height:90dvh;padding:20px;border:1px solid #3e5277;border-radius:24px;background:linear-gradient(155deg,#142845,#091525);color:#f5f7ff;overflow:auto;overscroll-behavior:contain;box-shadow:0 25px 90px #000a}
#yape-payment-dialog::backdrop{background:#030919ad;backdrop-filter:blur(10px)}
#yape-payment-dialog .yp-top{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:14px}
#yape-payment-dialog .yp-brand{display:flex;align-items:center;gap:10px}
#yape-payment-dialog .yp-logo{background:#74269b;color:white;font-weight:900;font-size:20px;letter-spacing:-1px;border-radius:12px;padding:9px 12px}
#yape-payment-dialog .yp-title{font-size:19px;margin:0;color:#fff}
#yape-payment-dialog .yp-close{width:36px;height:36px;padding:0;border-radius:50%;background:#ffffff16;color:white;font-size:20px;flex:none}
#yape-payment-dialog #yape{background:none;padding:0;margin:0;border-radius:0}
#yape-payment-dialog p{font-size:13px;line-height:1.5;margin:8px 0;color:#c6d2e5;overflow-wrap:anywhere}
#yape-payment-dialog .yp-summary{background:#09172b;border:1px solid #344967;border-radius:14px;padding:12px;text-align:center;margin:10px 0}
#yape-payment-dialog .yp-summary strong{color:#ffd044;font-size:30px;margin:4px 0;font-variant-numeric:tabular-nums}
#yape-payment-dialog .yp-summary p{margin:4px 0}
#yape-payment-dialog .yp-card{background:#10223b;border:1px solid #344967;border-radius:16px;padding:12px;margin:12px 0}
#yape-payment-dialog .yp-qr{display:block;width:min(100%,210px);height:auto;margin:10px auto;border:8px solid white;border-radius:12px;background:white}
#yape-payment-dialog .yp-center{text-align:center}
#yape-payment-dialog .yp-label{display:block;font-size:13px;font-weight:700;color:#e6ecf8;margin:6px 0}
#yape-payment-dialog .yp-number-row{display:flex;align-items:center;gap:8px}
#yape-payment-dialog input{width:100%;min-width:0;margin:0;background:#071426;border:1px solid #486080;border-radius:10px;color:white;padding:11px;font-size:16px}
#yape-payment-dialog .yp-number{flex:1;text-align:center;font-weight:800}
#yape-payment-dialog .yp-copy{width:auto;flex:none;background:#75299a;color:#fff;font-size:12px;padding:12px}
#yape-payment-dialog .yp-code{text-align:center;letter-spacing:10px;font-size:25px;font-weight:800;margin:7px 0 12px}
#yape-payment-dialog .yp-code::placeholder{letter-spacing:6px;color:#8192ad}
#yape-payment-dialog .yp-primary{background:#ffd044;color:#101827;border-radius:12px}
#yape-payment-dialog .yp-wallet{background:transparent;color:#e0e9fa;border:1px solid #61789b;margin-top:8px;border-radius:12px}
#yape-payment-dialog .yp-meta{font-size:11px;color:#aebcd0}
#yape-payment-dialog .yp-feedback:empty{display:none}
#yape-payment-dialog a{color:#ffd044}
@media(prefers-reduced-motion:reduce){#yape-payment-dialog[open],#yape-payment-dialog::backdrop{animation:none!important}}
`;
document.head.append(style);
const modal=node('dialog');modal.id='yape-payment-dialog';modal.setAttribute('aria-labelledby','yp-title');
const top=node('div',undefined,'yp-top'),brand=node('div',undefined,'yp-brand'),logo=node('span','yape','yp-logo'),title=node('h2','Realizar pago','yp-title'),close=node('button','✕','yp-close');
title.id='yp-title';close.type='button';close.setAttribute('aria-label','Cerrar ventana de pago');brand.append(logo,title);top.append(brand,close);modal.append(top,section);document.body.append(modal);
pay.textContent='REALIZAR PAGO';
function setBusy(value){busy=value;close.disabled=value}
function show(text){section.hidden=false;section.replaceChildren(node('p',text));if(!modal.open)modal.showModal()}
function dismiss(){if(busy)return;modal.close();if(complete){if(dialog.open)dialog.close()}else if(dialog.open){pay.disabled=false}}
close.onclick=dismiss;modal.addEventListener('cancel',e=>{e.preventDefault();dismiss()});
function reset(){epoch++;complete=false;setBusy(false);pay.disabled=true;if(modal.open)modal.close();section.hidden=true;section.replaceChildren()}
window.resetYapeCheckout=reset;
async function call(data){
  const r=await fetch('/api/yape/orders',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
  const j=await r.json();if(!r.ok)throw Error(j.error||'No se pudo completar la solicitud');return j;
}
function finish(message,o){complete=true;show(message);const link=node('a','Consultar Mis pedidos');link.href='/mis-pedidos.html';section.append(node('p','Pedido: '+o.orderId,'yp-meta'),link)}
function walletOption(o){
  const button=node('button','PAGAR CON SALDO DE MI BILLETERA','yp-wallet'),msg=node('p','','yp-feedback');
  button.type='button';msg.setAttribute('role','status');section.append(button,msg);
  button.onclick=async()=>{
    if(busy||button.disabled)return;
    if(!confirm('¿Usar S/ '+(o.cents/100).toFixed(2)+' de tu billetera para esta compra? No lo hagas si ya pagaste por Yape.'))return;
    button.disabled=true;setBusy(true);const my=epoch;
    try{
      const j=await call({action:'wallet_buy',orderId:o.orderId,expectedCents:o.cents});
      forget();if(my!==epoch)return;finish('Compra pagada con saldo. Entrega pendiente. Saldo restante: S/ '+(j.balanceCent/100).toFixed(2),o);
    }catch(e){if(my===epoch){msg.textContent=e.message;button.disabled=false}}
    finally{if(my===epoch)setBusy(false)}
  };
}
function render(o){
  show('Escanea el QR o copia el número. Transfiere únicamente el importe exacto.');
  const summary=node('div',undefined,'yp-summary');
  summary.append(node('p',o.product||document.querySelector('#producto')?.textContent||'Tu pedido'),node('p','Total a pagar'),node('strong','S/ '+(o.cents/100).toFixed(2)));
  section.append(summary);
  const card=node('div',undefined,'yp-card'),qr=node('img',undefined,'yp-qr');
  qr.src='/assets/yape-qr.png';qr.alt='Código QR de Yape del destinatario';qr.width=245;qr.height=233;
  card.append(node('p','Escanea desde tu aplicación Yape','yp-center'),qr,node('p','Destinatario: '+o.receiver.name,'yp-center'));
  const row=node('div',undefined,'yp-number-row'),number=node('input',undefined,'yp-number'),copy=node('button','COPIAR','yp-copy'),feedback=node('p','','yp-feedback');
  number.value=o.receiver.number;number.readOnly=true;number.setAttribute('aria-label','Número de Yape');copy.type='button';feedback.setAttribute('role','status');
  copy.onclick=async()=>{try{await navigator.clipboard.writeText(o.receiver.number);feedback.textContent='¡Número copiado!';copy.textContent='COPIADO ✓'}catch{number.focus();number.select();feedback.textContent='Selecciona y copia el número manualmente.'}};
  row.append(number,copy);card.append(node('span','Número de Yape','yp-label'),row,feedback,node('p','Comprueba el nombre del destinatario antes de transferir.'));
  section.append(card);
  const form=node('form',undefined,'yp-card'),label=node('label','Código de seguridad de la operación (3 dígitos)','yp-label'),input=node('input',undefined,'yp-code'),submit=node('button','ENVIAR PAGO A REVISIÓN','yp-primary'),status=node('p','','yp-feedback');
  label.htmlFor='yapeCode';input.id='yapeCode';input.inputMode='numeric';input.pattern='[0-9]{3}';input.maxLength=3;input.required=true;input.autocomplete='off';input.placeholder='000';
  submit.type='submit';status.setAttribute('role','status');
  form.append(label,node('p','Ingresa el código que aparece en el comprobante después de pagar. No es tu clave de acceso a Yape.'),input,submit,status);section.append(form);
  section.append(node('p','La confirmación requiere revisión del administrador.'),node('p','Vence: '+new Date(o.expires).toLocaleString('es-PE'),'yp-meta'),node('p','Pedido: '+o.orderId,'yp-meta'));
  walletOption(o);
  form.onsubmit=async e=>{
    e.preventDefault();if(busy||submit.disabled)return;submit.disabled=true;setBusy(true);const my=epoch;
    try{const result=await call({action:'submit',orderId:o.orderId,code:input.value.trim()});forget();if(my!==epoch)return;finish(result.message,o)}
    catch(e){if(my===epoch){status.textContent=e.message;submit.disabled=false}}
    finally{if(my===epoch)setBusy(false)}
  };
}
pay.onclick=async()=>{
  if(busy||pay.disabled)return;
  const productId=Number(dialog.dataset.productId),playerId=player.value.trim(),my=epoch;
  if(!Number.isSafeInteger(productId)||!productId)return;
  complete=false;pay.disabled=true;
  const prior=stored();
  if(prior&&prior.expires>Date.now()){
    if(prior.productId!==productId||prior.playerId!==playerId){show('Tienes un pedido reciente. Vuelve a seleccionar su producto e ID o contacta a soporte si ya pagaste.');return}
    price.textContent='S/ '+(prior.cents/100).toFixed(2);render(prior);return;
  }
  setBusy(true);show('Preparando pedido…');
  try{
    const o=await call({action:'start',productId,playerId,mailboxEmpty:document.querySelector('#mailbox-empty')?.checked===true});
    o.productId=productId;o.playerId=playerId;remember(o);
    if(my!==epoch||!dialog.open)return;
    price.textContent='S/ '+(o.cents/100).toFixed(2);render(o);
  }catch(e){if(my===epoch){show(e.message)}}
  finally{if(my===epoch)setBusy(false)}
};
})();