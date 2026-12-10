(()=>{
 const dialog=document.getElementById('sus-editor');if(!dialog)return;
 const allowed=new Set(['image/png','image/jpeg','image/webp']),slots=new Set(['128','395','670','1360','2760','7000']);
 const title=document.getElementById('sus-title'),price=document.getElementById('sus-price'),close=document.getElementById('sus-close'),art=document.getElementById('sus-art-editor'),preview=document.getElementById('sus-preview'),file=document.getElementById('sus-file'),save=document.getElementById('sus-save'),status=document.getElementById('sus-status'),pass=document.getElementById('sus-pass-note'),bulk=document.getElementById('bulk-art'),bulkBtn=document.getElementById('bulk-upload'),bulkStatus=document.getElementById('bulk-status');
 let amount='',trigger=null,busy=false,ready=false;
 const url=(a,refresh=false)=>'/api/super-sus-images?amount='+a+(refresh?'&v='+Date.now():'');
 function controls(){save.disabled=busy||!ready;file.disabled=busy||!ready;close.disabled=busy;if(bulkBtn){bulkBtn.disabled=busy||!ready;bulk.disabled=busy||!ready}}
 function setBusy(value){busy=value;controls()}
 function showPreview(a,refresh=false){preview.hidden=true;preview.src=url(a,refresh)}
 preview.onload=()=>{preview.hidden=false};preview.onerror=()=>{preview.hidden=true};
 for(const img of document.querySelectorAll('.tn-sus-thumb')){const hide=()=>{img.hidden=true};img.addEventListener('error',hide);if(img.complete&&!img.naturalWidth)hide()}
 async function upload(a,f){
  if(!slots.has(a)||!f||!allowed.has(f.type)||!f.size||f.size>2097152)throw Error('Selecciona una imagen PNG, JPG o WEBP de hasta 2 MB.');
  const r=await fetch(url(a),{method:'POST',credentials:'same-origin',headers:{'Content-Type':f.type},body:f}),data=await r.json();
  if(!r.ok||data.ok!==true)throw Error(data.error||'No se pudo guardar.');
  for(const img of document.querySelectorAll('.tn-sus-thumb'))if(new URL(img.src,location.origin).searchParams.get('amount')===a){img.hidden=false;img.src=url(a,true)}
 }
 controls();
 for(const b of document.querySelectorAll('[data-sus-name]'))b.addEventListener('click',()=>{
  if(busy)return;trigger=b;amount=b.dataset.susAmount;title.textContent=b.dataset.susName;price.textContent='Precio de venta: '+b.dataset.susPrice;status.textContent=ready?'Selecciona la nueva imagen.':'Almacenamiento o acceso pendiente de verificar.';file.value='';art.hidden=!slots.has(amount);pass.hidden=slots.has(amount);if(slots.has(amount))showPreview(amount);dialog.showModal();close.focus();
 });
 close.onclick=()=>{if(!busy)dialog.close()};dialog.addEventListener('cancel',e=>{if(busy)e.preventDefault()});dialog.addEventListener('close',()=>{trigger?.focus();trigger=null;amount='';file.value=''});
 save.onclick=async()=>{if(busy||!ready)return;const current=amount;setBusy(true);status.textContent='Subiendo…';try{await upload(current,file.files[0]);showPreview(current,true);file.value='';status.textContent='Imagen guardada correctamente.'}catch(e){status.textContent=e.message}finally{setBusy(false)}};
 if(bulkBtn)bulkBtn.onclick=async()=>{
  if(busy||!ready)return;const selected=new Map();
  for(const f of bulk.files){const m=/^supersus-goldstar-(128|395|670|1360|2760|7000)\.(webp|png|jpe?g)$/i.exec(f.name);if(!m||selected.has(m[1])){bulkStatus.textContent='Nombre no reconocido o repetido: '+f.name;return}selected.set(m[1],f)}
  if(!selected.size){bulkStatus.textContent='Selecciona las imágenes primero.';return}setBusy(true);let count=0,errors=[];try{for(const [a,f] of selected){bulkStatus.textContent='Subiendo '+(count+errors.length+1)+' de '+selected.size+'…';try{await upload(a,f);count++}catch(e){errors.push(a+': '+e.message)}}bulkStatus.textContent=count+' de '+selected.size+' imágenes guardadas.'+(errors.length?' '+errors.join(' · '):'');if(!errors.length)bulk.value=''}finally{setBusy(false)}
 };
 (async()=>{try{const r=await fetch('/api/super-sus-images?manage=1',{cache:'no-store'}),j=await r.json();ready=r.ok&&j.owner===true&&j.storage===true}catch{}controls();if(!ready){status.textContent='No se pudo verificar el acceso o almacenamiento.';if(bulkStatus)bulkStatus.textContent=status.textContent}else if(dialog.open)status.textContent='Selecciona la nueva imagen.'})();
})();