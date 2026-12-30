import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const script=readFileSync(new URL('../assets/store-fast.js',import.meta.url),'utf8');
function fixture(storage=new Map()){
 let time=100000,requests=[],failed=false;
 const docEvents={},winEvents={};
 const location={origin:'https://store.example',href:'https://store.example/'};
 const document={referrer:'',readyState:'loading',visibilityState:'visible',documentElement:{dataset:{gameView:'home'}},getElementById:()=>({}),querySelector:()=>null,addEventListener:(type,fn)=>docEvents[type]=fn};
 const history={length:2,state:null,pushState(state,_,path){this.state=state;location.href=new URL(path,location.origin).href},back(){location.href=location.origin+'/';this.state=null;winEvents.popstate()}};
 const window={scrollY:0,scrollTo(){},addEventListener:(type,fn)=>winEvents[type]=fn};
 const ctx={window,document,history,location,navigator:{connection:{saveData:true}},URL,Response,Date:{now:()=>time},sessionStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},fetch:async(path,opts)=>{requests.push([path,opts]);return Response.json(failed?{error:'Unavailable'}:{products:[{name:'Producto',cents:300}]},{status:failed?503:200})}};
 vm.runInNewContext(script,ctx);
 return {api:window.TNFastCatalog,requests,storage,advance:n=>time+=n,fail:()=>failed=true,document,location,docEvents,history};
}
test('public catalog is warmed once, reused across page loads and never stores auth or payment data',async()=>{
 const a=fixture();
 const url='/api/game-catalog?game=super-sus';
 await Promise.all([a.api.prefetch(url),a.api.prefetch(url)]);
 assert.equal(a.requests.length,1);
 const b=fixture(a.storage);
 assert.equal((await (await b.api.fetch(url)).json()).products[0].cents,300);
 assert.equal(b.requests.length,0);
 await b.api.prefetch('/api/auth/me');
 await b.api.prefetch('/api/yape/orders');
 assert.equal(b.requests.length,0);
 assert.equal(a.storage.size,1);
});
test('expired or failed catalogs are not reused',async()=>{
 const a=fixture();
 await a.api.prefetch('/api/catalog');
 a.advance(45001);a.fail();
 const r=await a.api.fetch('/api/catalog');
 assert.equal(r.status,503);assert.equal(a.storage.size,0);
});
test('Free Fire and store switch in the same document, and return by history',async()=>{
 const a=fixture();await a.api.fetch('/api/catalog');
 function click(href,back=false){let prevented=false;a.docEvents.click({button:0,target:{closest:()=>({href:new URL(href,a.location.origin).href,matches:()=>back})},preventDefault(){prevented=true}});return prevented}
 assert.ok(click('/?juego=free-fire'));
 assert.equal(a.document.documentElement.dataset.gameView,'free-fire');
 assert.ok(click('/',true));
 assert.equal(a.document.documentElement.dataset.gameView,'home');
});
test('fast assets are limited to the storefront, not the account or payment pages',()=>{
 for(const name of ['index','super-sus','blood-strike','roblox','mobile-legends']){
  const html=readFileSync(new URL('../'+name+'.html',import.meta.url),'utf8');
  assert.match(html,/data-tn-app/);assert.match(html,/assets\/store-fast\.js/);assert.match(html,/assets\/app-premium\.css/);
 }
 for(const name of ['perfil','billetera','mis-pedidos','acceso']){
  assert.doesNotMatch(readFileSync(new URL('../'+name+'.html',import.meta.url),'utf8'),/assets\/store-fast\.js/);
 }
});
