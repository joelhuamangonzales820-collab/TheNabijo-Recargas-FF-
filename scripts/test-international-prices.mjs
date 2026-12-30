import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {COUNTRIES,EXCHANGE_MARGIN,validCountry,filterRates,ensureCountryPreferences} from '../functions/_lib/international-prices.js';
import {DatabaseSync} from 'node:sqlite';
const now=Date.now(),date=new Date(now).toISOString().slice(0,10);
const rate=(quote,rate,extra={})=>({base:'PEN',quote,rate,date,...extra});
test('country allowlist, 3% reference-only margin, and valid recent foreign quotes',()=>{
 assert.equal(EXCHANGE_MARGIN,.03);assert.equal(COUNTRIES.length,21);
 assert.equal(validCountry('PE'),true);assert.equal(validCountry('MX'),true);assert.equal(validCountry('IT'),true);assert.equal(COUNTRIES.find(c=>c.code==='IT').currency,'EUR');assert.equal(validCountry('xx'),false);assert.equal(validCountry({code:'MX'}),false);
 assert.deepEqual(filterRates([rate('MXN',5),rate('USD',.28),rate('BOB',0),rate('EUR',1,{date:'2020-01-01'}),rate('DOP',17,{base:'USD'}),rate('BAD',1),rate('COP',1200),rate('CLP',250,{date:'2999-01-01'})],now),{MXN:{rate:5,date},USD:{rate:.28,date},COP:{rate:1200,date}});
});
test('country table can be added to existing accounts, saved independently and erased with the account',async()=>{
 const db=new DatabaseSync(':memory:');db.exec('PRAGMA foreign_keys=ON; CREATE TABLE customer_accounts(user_id TEXT PRIMARY KEY); INSERT INTO customer_accounts VALUES (\'a\'),(\'b\');');
 await ensureCountryPreferences(db);
 const write=db.prepare('INSERT INTO customer_countries(user_id,country,updated_at) SELECT user_id,?,? FROM customer_accounts WHERE user_id=? ON CONFLICT(user_id) DO UPDATE SET country=excluded.country,updated_at=excluded.updated_at');
 assert.equal(write.run('BO',1,'a').changes,1);assert.equal(write.run('MX',2,'a').changes,1);assert.equal(write.run('CO',3,'unknown').changes,0);
 assert.equal(db.prepare('SELECT country FROM customer_countries WHERE user_id=?').get('a').country,'MX');assert.equal(db.prepare('SELECT country FROM customer_countries WHERE user_id=?').get('b'),undefined);
 db.exec("DELETE FROM customer_accounts WHERE user_id='a'");assert.equal(db.prepare('SELECT count(*) n FROM customer_countries').get().n,0);
});
const html=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('country UI included once on home, profile and each game; payment files untouched by new entrypoints',()=>{
 for(const p of ['index.html','perfil.html','blood-strike.html','super-sus.html','roblox.html','mobile-legends.html']){
  const s=html(p);assert.equal(s.split('/assets/usdt-prices-v3.js?v='+(p==='perfil.html'?'1':'20261230-shell')).length,2,p);assert.equal(s.split('/assets/usdt-prices-v2.css?v=1').length,2,p);
 }
 assert.match(html('functions/api/auth/[action].js'),/action==='country'/);
 assert.match(html('functions/_lib/account-closure.js'),/'customer_countries','customer_accounts'/);
});
function setup({country='MX',authenticated=true,fail=false}={}){
 const hooks={},prices=[];
 function el(){
  let text='',children=[];
  return {dataset:{},value:'',className:'',events:{},setAttribute(){},addEventListener(n,f){this.events[n]=f},querySelector(q){return children.find(c=>q.endsWith('.'+c.className))||null},append(...items){for(const x of items){children.push(x);x.remove=()=>{children=children.filter(c=>c!==x)}}},prepend(...items){children.unshift(...items)},get children(){return children},get textContent(){return text},set textContent(v){text=v;children=[]}};
 }
 const events=[];const main=el(),window={dispatchEvent:e=>events.push(e.type)},writes=[],memory={};
 let count=0;
 const document={querySelectorAll(q){return q==='[data-usdt-cents]'?prices:[]},getElementById(){return null},querySelector(q){return q==='main'?main:null},createElement:el,addEventListener(n,f){hooks[n]=f}};
 const fetch=async(url,opt)=>{
  if(url==='/api/binance-rate')return {ok:true,json:async()=>({rate:3.48,multiplier:1.02})};
  if(url==='/api/auth/country'){
   if(opt?.method==='POST'){const {country}=JSON.parse(opt.body);writes.push(country);return {ok:true,json:async()=>({authenticated:true,country})}}
   return {ok:true,json:async()=>({authenticated,country})};
  }
  if(url==='/api/international-rates'){count++;return {ok:!fail,json:async()=>({base:'PEN',margin:.03,rates:{MXN:{rate:5,date},COP:{rate:1000,date},USD:{rate:.28,date},EUR:{rate:.25,date}}})}}
  throw Error('unexpected fetch '+url);
 };
 vm.runInNewContext(html('assets/usdt-prices-v3.js'),{window,document,fetch,Event,sessionStorage:{getItem:k=>memory[k],setItem:(k,v)=>memory[k]=v},setInterval(){}});
 const price=el();prices.push(price);window.TNPrice.set(price,1000,'S/ 10.00');hooks.DOMContentLoaded();
 return {main,price,window,writes,memory,events,selection:main.children[0].children[0].children[1],count:()=>count};
}
const tick=()=>new Promise(r=>setImmediate(r));
test('authenticated country persists, estimates update, soles and USDT remain unchanged',async()=>{
 const {price,window,selection,writes,count}=setup();
 await tick();assert.equal(selection.value,'MX');assert.equal(price.textContent,'S/ 10.00');assert.equal(price.dataset.usdtCents,'1000');
 assert.match(price.querySelector('.tn-local-price').textContent,/MXN.*51[.,]50/);assert.equal(price.querySelector('.tn-usdt-price').textContent,'≈ 2.94 USDT');
 selection.value='CO';await selection.events.change();await tick();
 assert.deepEqual(writes,['CO']);assert.match(price.querySelector('.tn-local-price').textContent,/COP/);assert.equal(count(),1);
 window.TNPrice.set(price,2000,'S/ 20.00',true);assert.match(price.querySelector('.tn-local-price').textContent,/C\/U/);assert.equal(price.dataset.usdtCents,'2000');
 selection.value='PE';await selection.events.change();assert.equal(price.querySelector('.tn-local-price'),null);assert.match(price.querySelector('.tn-usdt-price').textContent,/USDT/);
 window.TNPrice.set(price,null,'No disponible');assert.equal(price.children.length,0);
});
test('guest preview never writes account; unavailable rates leave PEN and USDT intact',async()=>{
 const {price,selection,writes,events}=setup({authenticated:false,fail:true});await tick();
 selection.value='MX';await selection.events.change();await tick();
 assert.deepEqual(writes,[]);assert.deepEqual(events,['tn-country-changed']);assert.equal(price.querySelector('.tn-local-price'),null);assert.equal(price.textContent,'S/ 10.00');assert.match(price.querySelector('.tn-usdt-price').textContent,/USDT/);
});

test('Italy is saved and displays an estimated EUR amount without changing PEN',async()=>{
 const {price,selection,writes}=setup({country:'PE'});await tick();
 selection.value='IT';await selection.events.change();await tick();
 assert.deepEqual(writes,['IT']);assert.match(price.querySelector('.tn-local-price').textContent,/2,58.*EUR|EUR.*2,58/);assert.equal(price.textContent,'S/ 10.00');
});
