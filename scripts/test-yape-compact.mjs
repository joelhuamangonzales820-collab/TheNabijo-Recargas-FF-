import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const progressScript=readFileSync(new URL('../assets/order-progress.js',import.meta.url),'utf8');
const script=readFileSync(new URL('../assets/yape-checkout.js',import.meta.url),'utf8');

// Exercise the actual shared checkout in a lightweight DOM with a fake order.
// No account, funds, payment API or real transfer are involved.
class Element{
 constructor(tag){this.tagName=tag.toUpperCase();this.children=[];this.attrs={};this.dataset={};this.style={};this.className='';this.hidden=false;this.disabled=false;this.open=false;this._text='';this.isConnected=true;
  this.classList={add:(...tokens)=>{this.className=[...new Set([...this.className.split(/\s+/).filter(Boolean),...tokens])].join(' ')},remove:(...tokens)=>{this.className=this.className.split(/\s+/).filter(t=>!tokens.includes(t)).join(' ')},contains:t=>this.className.split(/\s+/).includes(t)};
 }
 set textContent(v){this._text=String(v);this.children=[]}
 get textContent(){return this._text+this.children.map(n=>n.textContent).join('')}
 append(...nodes){this.children.push(...nodes);for(const n of nodes)n.parentNode=this}
 replaceChildren(...nodes){this.children=[];this._text='';this.append(...nodes)}
 setAttribute(k,v){this.attrs[k]=String(v)}
 getAttribute(k){return this.attrs[k]}
 addEventListener(){}
 showModal(){this.open=true}
 close(){this.open=false}
 focus(){}
 select(){}
 scrollIntoView(){}
}
const walk=el=>[el,...el.children.flatMap(walk)];
const by=(root,p)=>walk(root).find(p);
const byClass=(root,c)=>by(root,n=>n.classList.contains(c));
const byText=(root,t)=>by(root,n=>n.tagName==='BUTTON'&&n.textContent===t);
const configs=[
 ['#pagar','#pedido','#jugador','#precio','free-fire'],
 ['#rb-payment','#rb-verify','#rb-username','#rb-review-total','roblox'],
 ['#sus-payment','#verificar-id','#sus-player','#sus-order-price','super-sus'],
 ['#blood-payment','#blood-verify','#blood-id','#blood-order-price','blood-strike'],
 ['#ml-payment','#ml-verify','#ml-id','#ml-price','mobile-legends']
];
async function make(config,{cents=1000,baseCent=cents,discountCent=0,campaign=null,clipboardFails=false,bank=false}={}){
 const [payId,dialogId,playerId,priceId,game]=config;
 const pay=new Element('button'), dialog=new Element('dialog'), player=new Element('input'), price=new Element('strong'), section=new Element('section'), body=new Element('body'),head=new Element('head'),susProduct=new Element('input'),zone=new Element('input');zone.value='0012';
 dialog.open=true;dialog.dataset={productId:'2',quantity:'1',unitCents:String(baseCent),amount:'100'};player.value='123456';if(game==='mobile-legends')Object.assign(dialog.dataset,{productId:'940002',verifiedId:player.value,verifiedZone:zone.value,verifiedName:'Jugador de prueba'});susProduct.value='128 Goldstar';section.id='yape';
 const selected=new Map([[payId,pay],[dialogId,dialog],[playerId,player],[priceId,price],['#yape',section],['#sus-product',susProduct],['#ml-zone',zone]]);
 const document={querySelector:s=>selected.get(s)||null,createElement:t=>new Element(t),head,body};
 let copied=null,called=[],session=null;
 const order={...(game==='mobile-legends'?{game,playerId:player.value,zoneId:zone.value,playerName:'Jugador de prueba'}:{}),orderId:'00000000-0000-4000-8000-000000000001',product:'341 diamantes',cents,baseCent,discountCent,campaign,quantity:1,expires:Date.now()+900000,receiver:{name:'Joel Hua*',number:'999999999'},status:'awaiting'};
 const context={document,window:{},sessionStorage:{getItem:()=>session,setItem:(_,v)=>{session=v},removeItem:()=>{session=null}},navigator:{clipboard:{writeText:async x=>{if(clipboardFails)throw Error('copy');copied=x}}},confirm:()=>true,fetch:async(url,opts)=>{
  if(url.includes('wallet_balance'))return {ok:true,json:async()=>({balanceCent:0})};
  const req=JSON.parse(opts.body);called.push(req);
  if(req.action==='start')return {ok:true,json:async()=>({...order})};
  if(req.action==='cancel_own')return {ok:true,json:async()=>({status:'cancelled',message:'Pedido cancelado'})};
  if(req.action==='submit_bank')return {ok:true,json:async()=>({status:'review',message:'Transferencia registrada'})};
  if(req.action==='submit')return {ok:true,json:async()=>({status:'delivered'})};
  throw Error('Unexpected request: '+req.action);
 },setInterval:()=>1,clearInterval:()=>{},setTimeout:()=>1,URLSearchParams,console};
 vm.runInNewContext(progressScript,context);
 vm.runInNewContext(script,context);
 if(game==='mobile-legends')assert.equal(pay.textContent,'REALIZAR PAGO');
 await pay.onclick();
 if(game==='mobile-legends'){assert.ok(by(section,n=>n.getAttribute('aria-label')==='Pagar con Yape'));assert.ok(by(section,n=>n.getAttribute('aria-label')==='Pagar con Binance USDT'));assert.ok(byClass(section,'yp-wallet-card'));}
 const modal=body.children.find(x=>x.id==='yape-payment-dialog');
 const pick=()=>{by(section,n=>n.getAttribute('aria-label')==='Pagar con Yape').onclick();byText(section,'CONTINUAR AL PAGO').onclick()};
 const methods=byClass(section,'yp-choice-grid');assert.equal(methods.children.length,4);assert.equal(methods.children[0].getAttribute('aria-label'),'Pagar con Yape');assert.equal(methods.children[1].getAttribute('aria-label'),'Otros bancos a Yape');assert.equal(byClass(methods.children[1],'yp-bank-mosaic').src,'/assets/other-banks-yape.webp');assert.equal(methods.children[2].getAttribute('aria-label'),'Pagar con Binance USDT');assert.ok(methods.children[3].textContent.includes('MI BILLETERA'));
 if(bank){methods.children[1].onclick();byText(section,'CONTINUAR AL PAGO').onclick()}else pick();
 return {modal,section,called,copyValue:()=>copied,session:()=>session,order,pick,game,progress:context.window.TNOrderProgress};
}
test('compact Yape payment card has QR left, exact amount, number, copy and recipient right, and both actions together for all games',async()=>{
 for(const config of configs){
  const {modal,section,called,copyValue,order}=await make(config);
  assert.ok(modal.classList.contains('yp-yape-compact'));
  const transfer=byClass(section,'yp-yape-transfer');
  assert.equal(transfer.children.length,3);
  const [amountBox,qrCol,details]=transfer.children;
  assert.ok(qrCol.classList.contains('yp-yape-qr-col'));
  assert.equal(byClass(qrCol,'yp-qr').src,'/assets/yape-qr.png');
  assert.equal(byClass(amountBox,'yp-yape-amount').textContent,'S/ 10.00');
  assert.equal(byClass(details,'yp-number').value,order.receiver.number);
  assert.equal(byClass(details,'yp-yape-recipient').textContent,'Joel Hua*');
  await byClass(details,'yp-copy').onclick();
  assert.equal(copyValue(),order.receiver.number);
  assert.equal(byClass(details,'yp-copy').textContent,'✓');
  const actions=byClass(section,'yp-yape-actions');
  assert.ok(byText(actions,'YA PAGUÉ'));assert.ok(byText(actions,'CANCELAR PEDIDO'));
  assert.equal(called.length,1);assert.equal(called[0].action,'start');if(config[4]==='mobile-legends'){assert.equal(called[0].game,'mobile-legends');assert.equal(called[0].zoneId,'0012');assert.equal(called[0].expectedName,'Jugador de prueba');assert.equal(called[0].productId,940002);}
 }
});
test('exact discounted amount, copy fallback, method switching and code verification stay intact',async()=>{
 const {modal,section,called,session,pick}=await make(configs[0],{cents:1515,baseCent:1650,discountCent:135,campaign:'Oferta',clipboardFails:true});
 assert.equal(byClass(section,'yp-yape-amount').textContent,'S/ 15.15');
 assert.match(byClass(section,'yp-yape-amount-head').textContent,/Ahorro S\/ 1.35/);
 await byClass(section,'yp-copy').onclick();
 assert.match(byClass(section,'yp-feedback').textContent,/Selecciona y copia/);
 byText(section,'CAMBIAR MÉTODO DE PAGO').onclick();
 assert.ok(!modal.classList.contains('yp-yape-compact'));
 pick();byText(section,'YA PAGUÉ').onclick();
 assert.ok(!modal.classList.contains('yp-yape-compact'));
 assert.ok(JSON.parse(session()).paidDeclared);
 const form=byClass(section,'yp-verify-card');assert.ok(form);
 const code=by(form,n=>n.id==='yapeCode');code.value='123';
 await form.onsubmit({preventDefault(){}});
 assert.equal(called[1].action,'submit');assert.equal(called[1].code,'123');
});
test('cancel action in the same card still calls the original confirmed cancellation flow',async()=>{
 const {modal,section,called}=await make(configs[0]);
 await byText(byClass(section,'yp-yape-actions'),'CANCELAR PEDIDO').onclick();
 assert.equal(called[1].action,'cancel_own');assert.equal(called[1].confirmed,true);
 assert.ok(!modal.classList.contains('yp-yape-compact'));assert.ok(byText(section,'VOLVER A LA TIENDA'));
});
test('adaptive two-column card and side-by-side payment actions are present and all pages request the new shared asset',()=>{
 assert.match(script,/\.yp-yape-transfer\{display:grid;grid-template-columns:minmax\(0,0\.9fr\) minmax\(0,1\.15fr\)/);
 assert.match(script,/\.yp-yape-qr-col \.yp-qr\{display:block;width:min\(100%,144px\)/);
 assert.match(script,/\.yp-yape-actions\{display:grid;grid-template-columns:minmax\(0,1\.25fr\) minmax\(0,1fr\)/);
 for(const page of ['index.html','roblox.html','super-sus.html','blood-strike.html','mobile-legends.html']){
  const html=readFileSync(new URL('../'+page,import.meta.url),'utf8'); assert.ok(html.includes('yape-checkout.js?v='+(page==='index.html'?'20270102-rd-manual':'20261230-shell'))); const progress='order-progress.js?v='+(page==='index.html'?'20270102-rd-manual':'20261226-progress'); assert.ok(html.indexOf(progress)>=0&&html.indexOf(progress)<html.indexOf('yape-checkout.js'));
 }
});


test('five stages reflect verified status and never turn delivery green before server confirmation',async()=>{
 const {progress}=await make(configs[0]);
 for(const [status,provider,remote,done,active] of [
 ['awaiting',null,null,0,0],['review',null,null,1,1],['paid',null,null,3,3],['paid','submitted','processing',4,4],['paid','completed','delivered',4,4],['delivered',null,null,5,-1],['paid','needs_review',null,3,-1],['cancelled',null,null,1,-1]]){
  const state=progress.describe(status,provider,remote);
  assert.equal(state.done,done);assert.equal(state.active,active);
  const panel=progress.create(status,provider,remote);
  const steps=walk(panel).filter(n=>n.classList.contains('tn-prog-step'));
  assert.equal(steps.length,5);assert.equal(steps.filter(n=>n.dataset.step==='done').length,done);
  assert.equal(steps.filter(n=>n.dataset.step==='active').length,active===-1?0:1);
  assert.equal(steps[4].dataset.step==='done',status==='delivered');
 }
});

test('bank checkout preserves price and only submits an unverified claim in every game',async()=>{
 for(const config of configs){const {section,called,session}=await make(config,{bank:true,cents:1520});assert.match(section.textContent,/S\/ 15.20/);assert.match(section.textContent,/revisión manual/);byText(section,'YA PAGUÉ').onclick();assert.ok(JSON.parse(session()).bankDeclared);const form=byClass(section,'yp-verify-card');by(form,n=>n.id==='yp-bank-origin').value='Plin';by(form,n=>n.id==='yp-bank-sender').value='Pagador Ejemplo';by(form,n=>n.id==='yp-bank-reference').value='ABC123456';await form.onsubmit({preventDefault(){}});assert.equal(called[1].action,'submit_bank');assert.equal(called[1].expectedCents,1520);assert.equal(called[1].reference,'ABC123456');assert.match(section.textContent,/Transferencia registrada/);}
});
