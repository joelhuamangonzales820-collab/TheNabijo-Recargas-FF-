(()=>{
const pay=document.querySelector('#pagar'),section=document.querySelector('#yape'),dialog=document.querySelector('#pedido');
const player=document.querySelector('#jugador'),price=document.querySelector('#precio');
const storage='thenabijo-yape-pending';
let active=null,epoch=0,busy=false;
function stored(){try{return JSON.parse(sessionStorage.getItem(storage)||'null')}catch{return null}}
function remember(o){try{sessionStorage.setItem(storage,JSON.stringify(o))}catch{}}
function forget(){try{sessionStorage.removeItem(storage)}catch{}}
function node(tag,text){const el=document.createElement(tag);if(text!==undefined)el.textContent=text;return el}
function show(text){section.hidden=false;section.replaceChildren(node('h2','Yape'),node('p',text))}
function reset(){epoch++;active=null;busy=false;pay.disabled=true;section.hidden=true;section.replaceChildren()}
window.resetYapeCheckout=reset;
async function call(data){
  const r=await fetch('/api/yape/orders',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
  const j=await r.json();if(!r.ok)throw Error(j.error||'No se pudo completar la solicitud');return j;
}
function walletOption(o){
  const box=node('div'),button=node('button','PAGAR CON SALDO DE MI BILLETERA'),msg=node('p','');
  button.type='button';button.style.marginTop='14px';msg.setAttribute('role','status');box.append(button,msg);section.append(box);
  const key='thenabijo-wallet-buy:'+o.orderId;
  let requestId;try{requestId=sessionStorage.getItem(key)||crypto.randomUUID();sessionStorage.setItem(key,requestId)}catch{requestId=crypto.randomUUID()}
  button.onclick=async()=>{
    if(button.disabled)return;
    if(!confirm('¿Usar S/ '+(o.cents/100).toFixed(2)+' de tu billetera para esta compra? No lo hagas si ya pagaste por Yape.'))return;
    button.disabled=true;const my=epoch;
    try{
      const j=await call({action:'wallet_buy',requestId,productId:o.productId,playerId:o.playerId,expectedCents:o.cents});
      forget();if(my!==epoch)return;show('Compra pagada con saldo. Entrega pendiente. Saldo restante: S/ '+(j.balanceCent/100).toFixed(2));const link=node('a','Consultar Mis pedidos');link.href='/mis-pedidos.html';section.append(link);active=null;
    }catch(e){msg.textContent=e.message;button.disabled=false}
  };
}
function render(o){
  active=o;show('Realiza únicamente el importe exacto. La confirmación requiere revisión del administrador.');
  section.append(node('strong','S/ '+(o.cents/100).toFixed(2)),node('p','Destinatario: '+o.receiver.name));
  const qr=node('img');qr.src='/assets/yape-qr.png';qr.alt='Código QR de Yape del destinatario';qr.width=245;qr.height=233;qr.style.cssText='display:block;width:min(100%,245px);height:auto;margin:12px auto;border:8px solid white;border-radius:14px;background:white';
  section.append(node('p','Escanea el QR desde Yape o paga al número:'),qr);
  const row=node('div'),number=node('input'),copy=node('button','COPIAR NÚMERO'),feedback=node('p','');
  row.style.cssText='display:flex;gap:8px;align-items:center;flex-wrap:wrap';
  number.value=o.receiver.number;number.readOnly=true;number.setAttribute('aria-label','Número de Yape');number.style.cssText='flex:1;min-width:130px;margin:0;text-align:center;font-weight:800';
  copy.type='button';copy.style.cssText='width:auto;flex:1;min-width:130px';feedback.setAttribute('role','status');
  copy.onclick=async()=>{try{await navigator.clipboard.writeText(o.receiver.number);feedback.textContent='¡Número copiado!';copy.textContent='COPIADO ✓'}catch{number.focus();number.select();feedback.textContent='Selecciona y copia el número manualmente.'}};
  row.append(number,copy);section.append(row,feedback,node('p','Comprueba el nombre del destinatario antes de pagar.'),node('p','Pedido: '+o.orderId),node('p','Vence: '+new Date(o.expires).toLocaleString('es-PE')));
  const form=node('form'),label=node('label','Código de seguridad de Yape (3 dígitos)'),input=node('input'),submit=node('button','ENVIAR A REVISIÓN'),status=node('p','');
  label.htmlFor='yapeCode';input.id='yapeCode';input.inputMode='numeric';input.pattern='[0-9]{3}';input.maxLength=3;input.required=true;input.autocomplete='off';
  status.setAttribute('role','status');form.append(label,input,submit,status);section.append(form);
  walletOption(o);
  form.onsubmit=async e=>{
    e.preventDefault();if(submit.disabled)return;submit.disabled=true;const my=epoch;
    try{const result=await call({action:'submit',orderId:o.orderId,code:input.value.trim()});forget();if(my!==epoch)return;show(result.message);const history=node('a','Consultar Mis pedidos');history.href='/mis-pedidos.html';history.style.color='white';section.append(node('p','Pedido: '+o.orderId),history);active=null}
    catch(e){if(my===epoch){status.textContent=e.message;submit.disabled=false}}
  };
}
pay.onclick=async()=>{
  if(busy||pay.disabled)return;
  const productId=Number(dialog.dataset.productId),playerId=player.value.trim(),my=epoch;
  if(!Number.isSafeInteger(productId)||!productId)return;
  const prior=stored();
  if(prior&&prior.expires>Date.now()){
    if(prior.productId!==productId||prior.playerId!==playerId){show('Tienes un pedido reciente. Vuelve a seleccionar su producto e ID o contacta a soporte si ya pagaste.');return}
    render(prior);pay.disabled=true;return;
  }
  busy=true;pay.disabled=true;show('Preparando pedido…');
  try{
    const o=await call({action:'start',productId,playerId});
    o.productId=productId;o.playerId=playerId;remember(o);
    if(my!==epoch||!dialog.open)return;
    price.textContent='S/ '+(o.cents/100).toFixed(2);render(o);
  }catch(e){if(my===epoch){show(e.message);pay.disabled=false}}
  finally{if(my===epoch)busy=false}
};
})();
