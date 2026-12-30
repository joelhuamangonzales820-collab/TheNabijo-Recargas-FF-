import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {applyFramePolicy,storefrontFrameAllowed} from '../functions/_lib/store-frame.js';
const origin='https://store.example',games=['super-sus','blood-strike','roblox','mobile-legends'];
const request=(path,headers={},method='GET')=>new Request(origin+path,{headers,method});
const embed={'Sec-Fetch-Dest':'iframe','Sec-Fetch-Site':'same-origin'};
const policy=(path,headers={},method='GET',status=200)=>applyFramePolicy(request(path,headers,method),new Response('html',{status}));
test('only explicit same-origin public game documents may be framed; other paths remain DENY',()=>{
 for(const game of games){
  for(const ext of ['','.html']){
   const r=policy('/'+game+ext+'?tn_embed=1',embed);
   assert.equal(r.headers.get('X-Frame-Options'),'SAMEORIGIN');assert.match(r.headers.get('Content-Security-Policy'),/frame-ancestors 'self'/);
  }
  assert.equal(policy('/'+game+'?tn_embed=1',{'Sec-Fetch-Dest':'iframe','Sec-Fetch-Site':'cross-site'}).headers.get('X-Frame-Options'),'DENY');
  assert.equal(policy('/'+game+'?tn_embed=1').headers.get('X-Frame-Options'),'DENY');
  assert.equal(policy('/'+game,embed).headers.get('X-Frame-Options'),'DENY');
  assert.equal(policy('/'+game+'?tn_embed=1&extra=1',embed).headers.get('X-Frame-Options'),'DENY');
  assert.equal(policy('/'+game+'?tn_embed=1',embed,'GET',503).headers.get('X-Frame-Options'),'DENY');
 }
 for(const path of ['/','/index.html','/perfil','/acceso','/billetera','/mis-pedidos','/admin','/api/yape/orders','/api/auth/login']){
  assert.equal(policy(path+'?tn_embed=1',embed).headers.get('X-Frame-Options'),'DENY');
 }
});
test('frame policy does not remove existing CSP, and non-GET navigations cannot embed',()=>{
 const r=applyFramePolicy(request('/roblox?tn_embed=1',embed),new Response('html',{headers:{'Content-Security-Policy':"script-src 'self'"}}));
 assert.match(r.headers.get('Content-Security-Policy'),/script-src 'self'/);assert.match(r.headers.get('Content-Security-Policy'),/frame-ancestors 'self'/);
 assert.equal(storefrontFrameAllowed(request('/roblox?tn_embed=1',embed,'POST'),new Response('html')),false);
});
const source=readFileSync(new URL('../assets/store-shell.js',import.meta.url),'utf8');
function element(tag='DIV'){
 const attrs=new Map(),classes=new Set();
 const e={tagName:tag.toUpperCase(),children:[],dataset:{},inert:false,events:{},hidden:false,style:{},classList:{add:x=>classes.add(x),remove:x=>classes.delete(x),contains:x=>classes.has(x)},setAttribute:(k,v)=>attrs.set(k,v),removeAttribute:k=>attrs.delete(k),hasAttribute:k=>attrs.has(k),append(...nodes){for(const child of nodes){child.parent=e;e.children.push(child)}},replaceChildren(...nodes){e.children=[];e.append(...nodes)},remove(){if(e.parent)e.parent.children=e.parent.children.filter(c=>c!==e);e.removed=true},addEventListener(k,fn){e.events[k]=fn}};
 if(tag==='iframe'){e.contentDocument={documentElement:element('html'),querySelector:()=>null};e.contentWindow={dispatchEvent:()=>{e.refreshed=true}}}
 return e;
}
function harness(){
 const events={},winEvents={},root=element('html'),body=element('body'),main=element('main');body.append(main);
 const loc={origin,href:origin+'/',pathname:'/',search:'',hash:'',replace(path){this.replaced=path},assign(path){this.assigned=path}};
 const doc={documentElement:root,body,hidden:false,readyState:'complete',createElement:element,querySelector:()=>null,getElementById:id=>id==='tn-ff-panel'?main:null,addEventListener:(k,fn)=>events[k]=fn};
 const win={scrollY:250,scrollTo(o){this.scrollY=o.top},addEventListener:(k,fn)=>winEvents[k]=fn};win.parent=win;win.top=win;
 function setLocation(path){const u=new URL(path,origin);Object.assign(loc,{href:u.href,pathname:u.pathname,search:u.search,hash:u.hash})}
 const entries=[{path:'/',state:null}];let idx=0;
 const history={get length(){return entries.length},get state(){return entries[idx].state},pushState(state,_,path){entries.splice(idx+1);entries.push({state,path});idx++;setLocation(path)},replaceState(state,_,path){entries[idx]={state,path};setLocation(path)},back(){if(idx>0){idx--;setLocation(entries[idx].path);winEvents.popstate()}},forward(){if(idx<entries.length-1){idx++;setLocation(entries[idx].path);winEvents.popstate()}}};
 let time=1000;
 const ctx={window:win,document:doc,location:loc,history,navigator:{connection:{saveData:true}},URL,Date:{now:()=>time},setTimeout:()=>1,clearTimeout:()=>{},Event:class{},PopStateEvent:class{}};
 vm.runInNewContext(source,ctx);
 const host=body.children.find(e=>e.id==='tn-game-shell-host');
 function click(game){let prevented=false;events.click({button:0,target:{closest:()=>({href:origin+'/'+game+'.html',dataset:{}})},preventDefault(){prevented=true},stopImmediatePropagation(){}});assert.equal(prevented,true)}
 function frame(game){return host.children.find(e=>e.tagName==='IFRAME'&&e.src.startsWith('/'+game+'?'))}
 function activate(game){click(game);const f=frame(game);assert.ok(f);win.TNGameShell.frameReady(f.contentWindow,game);assert.ok(f.classList.contains('is-active'));assert.equal(loc.pathname,'/'+game);return f}
 return {win,loc,main,root,host,history,activate,frame,advance:n=>time+=n};
}
test('every enabled game retains its browsing screen and returns to the same home document via history',()=>{
 const h=harness();
 for(const game of games){
  const f=h.activate(game);
  assert.equal(h.main.inert,true);
  h.win.TNGameShell.returnHome(f.contentWindow,game);
  assert.equal(h.loc.pathname,'/');assert.equal(h.main.inert,false);assert.equal(h.win.scrollY,250);
  assert.equal(h.activate(game),f);
  h.history.back();assert.equal(h.loc.pathname,'/');assert.equal(h.frame(game),f);
  h.history.forward();assert.equal(h.loc.pathname,'/'+game);assert.equal(h.frame(game),f);
  h.history.back();
 }
});
test('private dialog screens are discarded and stale public screens refresh in place',()=>{
 const h=harness();const first=h.activate('super-sus');
 h.win.TNGameShell.privateTouched(first.contentWindow,'super-sus');
 h.win.TNGameShell.returnHome(first.contentWindow,'super-sus');
 assert.equal(first.removed,true);
 const second=h.activate('super-sus');assert.notEqual(first,second);
 h.win.TNGameShell.returnHome(second.contentWindow,'super-sus');h.advance(46000);
 assert.equal(h.activate('super-sus'),second);assert.equal(second.refreshed,true);
});
test('blocked child load falls back to the regular game URL without affecting private routes',()=>{
 const h=harness();const f=h.activate('roblox');
 // Create a fresh, unacknowledged screen by discarding the old one.
 h.win.TNGameShell.privateTouched(f.contentWindow,'roblox');h.win.TNGameShell.returnHome(f.contentWindow,'roblox');
 // Activate via browser forward; the new frame has not sent its handshake.
 h.history.forward();
 const next=h.frame('roblox');assert.notEqual(next,f);
 next.events.load();
 assert.equal(h.loc.replaced,'/roblox');
});
test('only store documents include shell scripts and live checkout redirects to the top window',()=>{
 for(const name of ['index',...games])assert.match(readFileSync(new URL('../'+name+'.html',import.meta.url),'utf8'),/\/assets\/store-shell\.js/);
 for(const name of ['perfil','billetera','mis-pedidos','acceso'])assert.doesNotMatch(readFileSync(new URL('../'+name+'.html',import.meta.url),'utf8'),/\/assets\/store-shell\.js/);
 assert.match(readFileSync(new URL('../assets/yape-checkout.js',import.meta.url),'utf8'),/TNGameFrame\?\.navigateTop/);
});
