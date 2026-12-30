import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {binanceMinor,validRate,BINANCE_MULTIPLIER} from '../functions/_lib/binance-rate.js';
test('USDT reference keeps existing 2% margin and rounds up, exactly like checkout',()=>{
 assert.equal(BINANCE_MULTIPLIER,1.02);
 for(const rate of [3.35,3.48,3.5123,3.8,4])for(const cents of [15,55,180,320,700,1515,3000,12700,14150])assert.equal(binanceMinor(cents,rate),Math.ceil(cents*1.02/rate));
 assert.equal(binanceMinor(180,3.48),53);
 assert.equal(binanceMinor(700,3.48),206);
 assert.throws(()=>binanceMinor(0,3.48));assert.throws(()=>binanceMinor(180,0));
});
test('rejects stale rates and wrong currency',()=>{
 const date='2026-12-22',now=Date.parse(date+'T10:00:00Z');
 const x={base:'USD',quote:'PEN',date,rate:3.48};assert.ok(validRate(x,now));
 assert.ok(!validRate({...x,date:'2026-12-01'},now));
 assert.ok(!validRate({...x,quote:'EUR'},now));
 assert.ok(!validRate({...x,rate:0},now));
});
test('every game uses the shared estimate; price display does not change integer cents or payment formula',()=>{
 for(const f of ['index.html','roblox.html','super-sus.html','blood-strike.html']){
  const html=readFileSync(new URL('../'+f,import.meta.url),'utf8');
  assert.ok(html.includes('/assets/usdt-prices-v3.js?v=20261230-shell'));assert.ok(html.includes('data-usdt-note'));
 }
 const checkoutUI=readFileSync(new URL('../assets/yape-checkout.js',import.meta.url),'utf8');
 assert.ok(checkoutUI.includes('TNPrice.set(totalPrice,o.cents)'));
 assert.ok(checkoutUI.includes('TNPrice.set(estimate,o.cents)'));
 assert.ok(checkoutUI.includes('renderBinancePreview(o)'));
 const checkout=readFileSync(new URL('../functions/api/binance.js',import.meta.url),'utf8');
 assert.ok(checkout.includes('binanceMinor(order.cents,fx.rate)'));
 const code=readFileSync(new URL('../assets/usdt-prices-v3.js',import.meta.url),'utf8');
 const nodes=[];
 function element(){let text='',children=[];return {dataset:{},querySelector(q){return children.find(c=>q.endsWith('.'+c.className))||null},append(x){children.push(x);x.remove=()=>{children=children.filter(c=>c!==x)}},get child(){return children[0]||null},get textContent(){return text},set textContent(v){text=v;children=[]}}}
 const window={},document={querySelectorAll(q){return q==='[data-usdt-cents]'?nodes:[]},createElement:element,addEventListener(){},hidden:false};
 vm.runInNewContext(code,{window,document,fetch:async()=>({ok:true,json:async()=>({rate:3.48,multiplier:1.02})}),setInterval(){}});
 const price=element();nodes.push(price);window.TNPrice.set(price,180,'S/ 1.80');
 return new Promise(resolve=>setImmediate(resolve)).then(()=>{
  assert.equal(price.textContent,'S/ 1.80');assert.equal(price.child.textContent,'≈ 0.53 USDT');
  window.TNPrice.set(price,3000,'S/ 30.00');assert.equal(price.child.textContent,'≈ '+(binanceMinor(3000,3.48)/100).toFixed(2)+' USDT');
  window.TNPrice.set(price,null,'No disponible');assert.equal(price.child,null);
 });
});


import {onRequest as binanceRequest} from '../functions/api/binance.js';
test('Binance public readiness exposes only availability and fails closed when disabled, stale or paused',async()=>{
 const request=new Request('https://thenabijo.pages.dev/api/binance?view=availability');
 const db=(stale=false,paused=false)=>({batch:async()=>[],prepare(sql){return {async run(){return {}},async first(){if(sql.includes('reported_at'))return {reported_at:Date.now()-(stale?100000:1000)};if(sql.includes('store_sales_pause'))return {paused:paused?1:0};return {paused:0,enabled:0}}}}});
 for(const [config,expected] of [[{BINANCE_PUBLIC_ENABLED:'false',DB:db()},false],[{BINANCE_PUBLIC_ENABLED:'true',DB:db()},true],[{BINANCE_PUBLIC_ENABLED:'true',DB:db(true)},false],[{BINANCE_PUBLIC_ENABLED:'true',DB:db(false,true)},false],[{BINANCE_PUBLIC_ENABLED:'true'},false]]){
  const r=await binanceRequest({request,env:config});assert.deepEqual(await r.json(),{available:expected});
 }
});
