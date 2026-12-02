(()=> {
 let loading;
 function loadScript(){
  if(window.turnstile)return Promise.resolve(window.turnstile);
  if(!loading)loading=new Promise((resolve,reject)=>{
   const script=document.createElement('script');script.src='https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';script.async=true;
   const timer=setTimeout(()=>{script.remove();reject(Error('No se pudo cargar la verificación antibots. Intenta de nuevo.'))},15000);
   script.onload=()=>{clearTimeout(timer);window.turnstile?resolve(window.turnstile):reject(Error('Verificación antibots no disponible.'))};
   script.onerror=()=>{clearTimeout(timer);script.remove();reject(Error('No se pudo cargar la verificación antibots.'))};document.head.append(script);
  }).catch(e=>{loading=null;throw e});
  return loading;
 }
 window.storeBotToken=async(action)=>{
  const r=await fetch('/api/yape/orders?view=bot_config',{cache:'no-store'}),config=await r.json();
  if(!r.ok)throw Error(config.error||'No se pudo comprobar la seguridad.');
  if(!config.enabled)return null;
  if(!config.sitekey)throw Error('Verificación antibots temporalmente no disponible.');
  const ts=await loadScript();
  return new Promise((resolve,reject)=>{
   const dialog=document.createElement('dialog');dialog.style.cssText='position:fixed;inset:0;margin:auto;width:min(90vw,420px);padding:20px;border:1px solid #40587c;border-radius:18px;background:#102541;color:white;text-align:center;box-sizing:border-box';
   const title=document.createElement('h3');title.textContent='Verificación de seguridad';
   const detail=document.createElement('p');detail.textContent='Confirma que eres una persona antes de abrir el pedido.';
   const slot=document.createElement('div');slot.style.minHeight='70px';
   const cancel=document.createElement('button');cancel.type='button';cancel.textContent='Cancelar';cancel.style.cssText='padding:10px;margin-top:12px';
   dialog.append(title,detail,slot,cancel);document.body.append(dialog);
   let id,finished=false,timer;
   function finish(error,token){if(finished)return;finished=true;clearTimeout(timer);if(id!=null)try{ts.remove(id)}catch{};dialog.close();dialog.remove();if(error)reject(error);else resolve(token)}
   cancel.onclick=()=>finish(Error('Verificación cancelada. No se creó ningún pedido.'));
   dialog.addEventListener('cancel',e=>{e.preventDefault();cancel.click()});
   try{dialog.showModal();timer=setTimeout(()=>finish(Error('La verificación tardó demasiado. Intenta nuevamente.')),120000);id=ts.render(slot,{sitekey:config.sitekey,action,theme:'dark',size:'flexible',callback:token=>finish(null,token),'error-callback':()=>finish(Error('Verificación antibots fallida. Intenta de nuevo.')),'expired-callback':()=>finish(Error('La verificación venció. Intenta nuevamente.'))});}catch(e){finish(e)}
  });
 };
})();