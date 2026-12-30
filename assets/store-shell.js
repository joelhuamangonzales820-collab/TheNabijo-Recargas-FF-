/* TheNabijoStore: persistent public game screens. Only the store shell is
   retained; account, verification and payment operations remain live. */
(()=>{
 'use strict';
 const names={'super-sus':'Super Sus','blood-strike':'Blood Strike','roblox':'Roblox','mobile-legends':'Mobile Legends'};
 const ttl=45_000;
 const route=url=>url.pathname.replace(/^\//,'').replace(/\.html$/,'');
 const gameFor=url=>url.origin===location.origin&&Object.hasOwn(names,route(url))&&!url.search&&!url.hash?route(url):null;
 const homeFor=url=>url.origin===location.origin&&['','index'].includes(route(url))&&!url.search&&(!url.hash||url.hash==='#opiniones');
 const ffFor=url=>url.origin===location.origin&&['','index'].includes(route(url))&&url.searchParams.get('juego')==='free-fire'&&[...url.searchParams.keys()].length===1&&(!url.hash||url.hash==='#tienda');
 const here=new URL(location.href);
 const modified=e=>e.defaultPrevented||e.button!==0||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey;
 const linkFor=e=>e.target.closest?.('a[href]');
 const normalLink=a=>a&&!a.download&&(!a.target||a.target==='_self');
 // Game document, embedded only by its same-origin store. Direct links to this
 // document still work as before. Route private pages to the top-level window.
 if(window.parent!==window&&here.searchParams.get('tn_embed')==='1'){
  try{
   const game=route(here),shell=window.parent.TNGameShell;
   if(!shell||!Object.hasOwn(names,game)||!shell.owns(window,game))return;
   document.documentElement.setAttribute('data-tn-game-frame','');
   window.TNGameFrame={navigateTop:path=>window.top.location.assign(path)};
   document.addEventListener('click',e=>{
    if(modified(e))return;
    const a=linkFor(e);if(!normalLink(a))return;
    const u=new URL(a.href,location.href);
    if(!['http:','https:'].includes(u.protocol))return;
    if(u.origin===here.origin&&u.pathname===here.pathname&&u.search===here.search){
     e.preventDefault();e.stopImmediatePropagation();
     try{const target=document.getElementById(decodeURIComponent(u.hash.slice(1)));if(target)target.scrollIntoView({block:'start',behavior:'auto'});else if(!u.hash)window.scrollTo({top:0,behavior:'auto'})}catch{}return
    }
    if(homeFor(u)){e.preventDefault();e.stopImmediatePropagation();shell.returnHome(window,game);return}
    if(ffFor(u)){e.preventDefault();e.stopImmediatePropagation();shell.returnFreeFire(window,game,u.pathname+u.search+u.hash);return}
    const next=gameFor(u);
    if(next){e.preventDefault();e.stopImmediatePropagation();shell.switchGame(window,game,next);return}
    e.preventDefault();e.stopImmediatePropagation();window.top.location.assign(u.href);
   },true);
   // Never retain a frame that has held a player/account/payment dialog.
   const watch=new MutationObserver(rows=>{
    if(rows.some(row=>row.target.tagName==='DIALOG'))shell.privateTouched(window,game);
   });
   function ready(){
    if(document.querySelector('dialog[open]'))shell.privateTouched(window,game);
    watch.observe(document.body,{subtree:true,attributes:true,attributeFilter:['open']});
    shell.frameReady(window,game);
   }
   window.addEventListener('tn-country-changed',()=>shell.countryChanged(window,game));
   window.addEventListener('tn-game-activate',()=>{
    // Live price and stock checks still run before any order is made.
    if(typeof window.TNGameRefresh==='function')window.TNGameRefresh();
   });
   if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',ready,{once:true});else ready();
  }catch{}
  return;
 }
 // The main index is the host. Standalone game documents do not create shells.
 if(!homeFor(here)&&!ffFor(here))return;
 const frames=new Map(),failed=new Set();
 let host,loading,active=null,priorURL='/',savedScroll=0,savedInert=[],countryDirty=false,scheduled=false,readyToWarm=false,pendingWarm=null;
 const conn=navigator.connection;
 const speculative=!conn?.saveData&&!/^(slow-2g|2g)$/.test(conn?.effectiveType||'');
 const maxFrames=(navigator.deviceMemory&&navigator.deviceMemory<4)?2:4;
 const order=['super-sus','blood-strike','roblox','mobile-legends'];
 const owned=(source,game)=>frames.get(game)?.frame.contentWindow===source;
 function createHost(){
  if(host)return;
  host=document.createElement('div');host.id='tn-game-shell-host';host.setAttribute('aria-hidden','true');host.inert=true;
  loading=document.createElement('div');loading.className='tn-game-shell-loading';loading.setAttribute('role','status');
  host.append(loading);document.body.append(host);
 }
 function drop(game){
  const r=frames.get(game);if(!r)return;
  clearTimeout(r.timer);r.frame.remove();frames.delete(game);if(pendingWarm===game)pendingWarm=null;
 }
 function trim(){
  while(frames.size>=maxFrames){
   const candidate=[...frames.entries()].filter(([k])=>k!==active).sort((a,b)=>a[1].used-b[1].used)[0];
   if(!candidate)break;drop(candidate[0]);
  }
 }
 function fallback(game){
  if(active!==game)return;
  // Direct URL is fully functional when framing is blocked or unavailable.
  location.replace('/'+game);
 }
 function make(game){
  if(frames.has(game))return frames.get(game);
  if(!host)createHost();
  trim();
  const frame=document.createElement('iframe');frame.className='tn-game-shell-frame';frame.title=names[game];
  frame.tabIndex=-1;frame.inert=true;frame.setAttribute('aria-hidden','true');frame.loading='eager';
  const rec={frame,ready:false,private:false,used:Date.now(),shown:false,created:Date.now(),timer:null};
  frames.set(game,rec);
  frame.addEventListener('load',()=>{
   if(!frames.has(game)||frames.get(game)!==rec)return;
   if(!rec.ready){
    // The same-origin child handshakes after DOMContentLoaded. A blocked or
    // failed response must never leave the customer stuck in a blank screen.
    failed.add(game);drop(game);fallback(game);scheduleWarm();
   }
  });
  frame.src='/'+game+'?tn_embed=1';
  host.append(frame);
  rec.timer=setTimeout(()=>{if(!rec.ready&&frames.get(game)===rec){failed.add(game);drop(game);fallback(game);scheduleWarm()}},15000);
  return rec;
 }
 function setInactive(rec){
  rec.frame.classList.remove('is-active');try{rec.frame.contentDocument?.documentElement.removeAttribute('data-tn-frame-active')}catch{}rec.frame.setAttribute('aria-hidden','true');rec.frame.inert=true;rec.frame.tabIndex=-1;
 }
 function updateVisible(game,rec){
  if(active!==game)return;
  const isReady=rec?.ready===true;
  loading.hidden=isReady;
  if(!isReady){
   loading.replaceChildren();
   const spin=document.createElement('span');spin.className='tn-game-shell-spinner';spin.setAttribute('aria-hidden','true');
   const title=document.createElement('strong');title.textContent=names[game];
   const label=document.createElement('span');label.textContent='Preparando catálogo…';
   const back=document.createElement('button');back.type='button';back.textContent='Volver a la tienda';back.onclick=returnToHome;
   const direct=document.createElement('a');direct.href='/'+game;direct.dataset.tnDirect='1';direct.textContent='Abrir página del juego';direct.onclick=e=>{e.preventDefault();fallback(game)};
   loading.append(spin,title,label,back,direct);
   return;
  }
  rec.frame.classList.add('is-active');try{rec.frame.contentDocument?.documentElement.setAttribute('data-tn-frame-active','')}catch{}rec.frame.removeAttribute('aria-hidden');rec.frame.inert=false;rec.frame.tabIndex=0;
  if(Date.now()-rec.created>=ttl){
   rec.created=Date.now();
   try{rec.frame.contentWindow.dispatchEvent(new Event('tn-game-activate'))}catch{}
  }
  rec.shown=true;rec.used=Date.now();
 }
 function protectHome(){
  savedInert=[];
  for(const child of document.body.children){
   if(child===host||child.tagName==='SCRIPT'||child.tagName==='STYLE'||child.tagName==='LINK')continue;
   savedInert.push([child,child.inert]);child.inert=true;
  }
  document.documentElement.setAttribute('data-tn-shell-active','');
  host.inert=false;host.removeAttribute('aria-hidden');host.classList.add('is-active');
 }
 function hideActive(){
  if(!active)return;
  const game=active,rec=frames.get(game);
  if(rec){
   try{if(rec.frame.contentDocument?.querySelector('dialog[open]'))rec.private=true}catch{rec.private=true}
   setInactive(rec);
   if(rec.private)drop(game);
  }
  active=null;
  host.classList.remove('is-active');host.setAttribute('aria-hidden','true');host.inert=true;
  document.documentElement.removeAttribute('data-tn-shell-active');
  for(const [child,was] of savedInert)child.inert=was;
  savedInert=[];
  if(countryDirty){countryDirty=false;window.TNPrice?.reloadCountry?.()}
  scheduleWarm();
 }
 function showGame(game,push=true){
  const wasActive=!!active;
  if(failed.has(game)){location.assign('/'+game);return}
  if(!active){
   priorURL=location.pathname+location.search+location.hash;
   savedScroll=window.scrollY;
  }else hideActive();
  const drawer=document.querySelector('#nav-drawer');if(drawer?.open)drawer.close();
  createHost();
  // Set active before creating the frame so eviction never removes it.
  active=game;
  if(push){const state={tnShellGame:game,tnReturn:priorURL};if(wasActive)history.replaceState(state,'','/'+game);else history.pushState(state,'','/'+game)}
  else priorURL=history.state?.tnReturn||'/';
  protectHome();
  const rec=frames.get(game)||make(game);
  updateVisible(game,rec);
 }
 function restoreHome(forceHome=false){
  hideActive();
  if(forceHome)document.documentElement.dataset.gameView='home';
  window.scrollTo({top:savedScroll,behavior:'instant'});
 }
 function returnToHome(){
  if(!active)return;
  const before=new URL(priorURL,location.origin);
  if(homeFor(before)&&history.length>1){history.back();return}
  history.replaceState({tnShellHome:true},'','/');restoreHome(true);
 }
 function returnToFF(url){
  if(!active)return;
  history.replaceState({tnSameDocument:true},'',url);restoreHome(false);
  document.documentElement.dataset.gameView='free-fire';window.dispatchEvent(new PopStateEvent('popstate',{state:history.state}));window.scrollTo({top:0,behavior:'instant'});
 }
 function scheduleWarm(){
  if(!readyToWarm||!speculative||scheduled||pendingWarm||document.hidden||active)return;
  if(frames.size>=maxFrames)return;
  const next=order.find(g=>!frames.has(g)&&!failed.has(g));if(!next)return;
  scheduled=true;
  const run=()=>{scheduled=false;if(active||document.hidden||pendingWarm||frames.has(next)||frames.size>=maxFrames)return;pendingWarm=next;make(next)};
  if('requestIdleCallback'in window)requestIdleCallback(run,{timeout:1500});else setTimeout(run,450);
 }
 function clearInactive(){
  for(const game of [...frames.keys()])if(game!==active)drop(game);
  scheduleWarm();
 }
 window.TNGameShell={
  owns:owned,
  frameReady(source,game){
   if(!owned(source,game))return;const rec=frames.get(game);rec.ready=true;clearTimeout(rec.timer);
   if(pendingWarm===game)pendingWarm=null;
   updateVisible(game,rec);scheduleWarm();
  },
  privateTouched(source,game){if(owned(source,game))frames.get(game).private=true},
  returnHome(source,game){if(owned(source,game)&&active===game)returnToHome()},
  returnFreeFire(source,game,path){if(owned(source,game)&&active===game&&ffFor(new URL(path,location.origin)))returnToFF(path)},
  switchGame(source,game,next){if(owned(source,game)&&active===game&&Object.hasOwn(names,next))showGame(next)},
  countryChanged(source,game){if(owned(source,game)){countryDirty=true;clearInactive()}}
 };
 document.addEventListener('click',e=>{
  if(modified(e))return;
  const a=linkFor(e);if(!normalLink(a)||a.dataset.tnDirect)return;
  const game=gameFor(new URL(a.href,location.href));if(!game)return;
  if(failed.has(game))return;
  e.preventDefault();e.stopImmediatePropagation();showGame(game);
 },true);
 function interest(e){
  if(!speculative||active)return;
  const a=linkFor(e);if(!normalLink(a))return;
  const game=gameFor(new URL(a.href,location.href));
  if(game&&!frames.has(game)&&!failed.has(game))make(game);
 }
 document.addEventListener('pointerover',interest,{passive:true});
 document.addEventListener('pointerdown',interest,{passive:true});
 document.addEventListener('focusin',interest,{passive:true});
 window.addEventListener('popstate',()=>{
  const game=gameFor(new URL(location.href));
  if(game&&history.state?.tnShellGame===game){showGame(game,false);return}
  if(active)restoreHome(homeFor(new URL(location.href)));
 });
 window.addEventListener('tn-country-changed',()=>{clearInactive();if(active)try{frames.get(active)?.frame.contentWindow.TNPrice?.reloadCountry?.()}catch{}});
 window.addEventListener('pagehide',()=>{
  hideActive();for(const game of [...frames.keys()])drop(game);
 });
 window.addEventListener('pageshow',e=>{
  if(!e.persisted)return;
  const game=gameFor(new URL(location.href));
  if(game&&history.state?.tnShellGame===game)showGame(game,false);
  else scheduleWarm();
 });
 function init(){
  if(!document.getElementById('tn-ff-panel'))return;
  createHost();readyToWarm=true;scheduleWarm();
 }
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();
