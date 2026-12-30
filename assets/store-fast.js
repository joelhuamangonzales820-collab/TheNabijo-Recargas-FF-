/* Public storefront navigation and short-lived catalog snapshots.
   Never intercept authentication, player lookup, quotes, or payments. */
(()=>{
 'use strict';
 if(window.parent&&window.parent!==window){try{if(new URL(location.href).searchParams.get('tn_embed')==='1'&&window.parent.TNFastCatalog){window.TNFastCatalog=window.parent.TNFastCatalog;return}}catch{}}
 const endpoints=new Set(['/api/catalog','/api/game-catalog?game=super-sus','/api/game-catalog?game=roblox','/api/blood-strike-catalog']);
 const ttl=45_000, prefix='tn:public-catalog:v1:', pending=new Map(), memory=new Map();
 const now=()=>Date.now();
 function normalize(path){
  try{const u=new URL(path,location.origin),key=u.pathname+u.search;return u.origin===location.origin&&endpoints.has(key)?key:null}catch{return null}
 }
 function valid(d){return d&&Array.isArray(d.products)&&d.products.length>0&&!d.error}
 function remove(key){memory.delete(key);try{sessionStorage.removeItem(prefix+key)}catch{}}
 function read(key){
  let row=memory.get(key);
  if(!row)try{row=JSON.parse(sessionStorage.getItem(prefix+key)||'null')}catch{}
  if(!row||!Number.isFinite(row.at)||now()<row.at||now()-row.at>=ttl||!valid(row.data)){remove(key);return null}
  return row;
 }
 function save(key,data){const row={at:now(),data};memory.set(key,row);try{sessionStorage.setItem(prefix+key,JSON.stringify(row))}catch{}}
 function network(key){
  if(pending.has(key))return pending.get(key);
  const task=fetch(key,{cache:'no-store',credentials:'same-origin'}).then(async r=>{
   const data=await r.json();
   if(r.ok&&valid(data))save(key,data);else remove(key);
   return {data,status:r.status};
  }).catch(e=>{remove(key);throw e}).finally(()=>pending.delete(key));
  pending.set(key,task);return task;
 }
 function response(row){return new Response(JSON.stringify(row.data),{status:row.status||200,headers:{'Content-Type':'application/json'}})}
 let ffRenderedAt=0;
 function get(path,opts={}){
  const key=normalize(path);
  if(!key)return fetch(path,opts);
  const row=opts.force?null:read(key);
  if(row){
   // The snapshot is for browsing only. Live account and order verification
   // remain mandatory, and a refreshed catalog is used on the next visit.
   if(now()-row.at>8000)network(key).catch(()=>{});
   if(key==='/api/catalog')ffRenderedAt=row.at;
   return Promise.resolve(response(row));
  }
  return network(key).then(row=>{if(key==='/api/catalog'&&valid(row.data)&&row.status===200)ffRenderedAt=now();return response(row)});
 }
 function prefetch(path){const key=normalize(path);if(!key||read(key))return Promise.resolve();return network(key).catch(()=>{})}
 window.TNFastCatalog={fetch:get,prefetch,hasFresh:path=>!!read(normalize(path))};
 const aliases=new Map([['super-sus','/api/game-catalog?game=super-sus'],['roblox','/api/game-catalog?game=roblox'],['blood-strike','/api/blood-strike-catalog']]);
 function route(u){return u.pathname.replace(/^\//,'').replace(/\.html$/,'')}
 function index(u){return ['', 'index'].includes(route(u))}
 function selector(u){return index(u)&&!u.search&&(!u.hash||u.hash==='#opiniones')}
 function ff(u){return index(u)&&u.searchParams.get('juego')==='free-fire'&&[...u.searchParams.keys()].length===1&&(!u.hash||u.hash==='#tienda')}
 function catalogFor(u){return ff(u)?'/api/catalog':aliases.get(route(u))}
 const connection=navigator.connection;
 const canSpeculate=!connection?.saveData&&!/^(slow-2g|2g)$/.test(connection?.effectiveType||'');
 const originalURL=new URL(location.href);
 const referrer=(()=>{try{return new URL(document.referrer)}catch{return null}})();
 let sameDocumentEntry=false,homeScroll=0,ffScroll=0;
 function showView(view,scroll){
  const drawer=document.querySelector('#nav-drawer');if(drawer?.open)drawer.close();
  document.documentElement.dataset.gameView=view;
  window.scrollTo({top:scroll,behavior:'instant'});
 }
 function navigate(e){
  if(e.defaultPrevented||e.button!==0||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;
  const a=e.target.closest?.('a[href]');if(!a||a.download||a.target&&a.target!=='_self')return;
  const u=new URL(a.href,location.href);if(u.origin!==location.origin)return;
  const here=new URL(location.href);
  // Free Fire is already rendered in the home document. Avoid loading
  // another document, including all scripts/images, on each switch.
  if(selector(here)&&ff(u)&&document.getElementById('tn-ff-panel')&&(!ffRenderedAt||now()-ffRenderedAt<ttl)){
   e.preventDefault();homeScroll=window.scrollY;
   history.pushState({tnSameDocument:true},'',u.pathname+u.search+u.hash);
   sameDocumentEntry=true;showView('free-fire',ffScroll);return;
  }
  if(selector(u)&&a.matches('.tn-game-back,.back')&&history.length>1){
   if(sameDocumentEntry&&ff(here)){e.preventDefault();ffScroll=window.scrollY;history.back();return}
   if(!index(here)&&referrer?.origin===location.origin&&selector(referrer)){
    e.preventDefault();history.back();return;
   }
  }
 }
 document.addEventListener('click',navigate);
 window.addEventListener('popstate',()=>{
  const u=new URL(location.href);
  if(!document.getElementById('tn-ff-panel')||(!selector(u)&&!ff(u)))return;
  sameDocumentEntry=ff(u)&&history.state?.tnSameDocument===true;
  showView(ff(u)?'free-fire':'home',ff(u)?ffScroll:homeScroll);
 });
 // Warm the likely next catalogs without delaying initial paint.
 function interest(e){
  if(!canSpeculate)return;
  const a=e.target.closest?.('a[href]');if(!a)return;
  const u=new URL(a.href,location.href);if(u.origin!==location.origin)return;
  const key=catalogFor(u);if(key)prefetch(key);
 }
 for(const name of ['pointerover','pointerdown','focusin'])document.addEventListener(name,interest,{passive:true});
 function warm(){
  if(!canSpeculate||!selector(originalURL))return;
  const queue=['/api/catalog','/api/game-catalog?game=super-sus','/api/blood-strike-catalog','/api/game-catalog?game=roblox'];
  const next=()=>{if(!queue.length||document.visibilityState==='hidden')return;prefetch(queue.shift()).finally(()=>{if('requestIdleCallback'in window)requestIdleCallback(next,{timeout:2500});else setTimeout(next,600)})};
  if('requestIdleCallback'in window)requestIdleCallback(next,{timeout:1600});else setTimeout(next,700);
 }
 // Start the requested public catalog before the deferred page scripts.
 const currentKey=catalogFor(originalURL);
 if(currentKey)prefetch(currentKey);
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',warm,{once:true});else warm();
})();
