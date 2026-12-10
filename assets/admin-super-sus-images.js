(async()=>{
 const manager=document.getElementById('goldstar-manager');if(!manager)return;
 const goldstarAmounts=new Set(['128','395','670','1360','2760','7000']);
 const node=(tag,value)=>{const e=document.createElement(tag);e.textContent=value;return e};
 const slots=document.getElementById('art-slots'),bulk=document.getElementById('bulk-art'),bulkBtn=document.getElementById('bulk-upload'),bulkStatus=document.getElementById('bulk-status');
 const allowed=['image/png','image/jpeg','image/webp'],widgets=new Map();
 try{const r=await fetch('/api/super-sus-images?manage=1',{cache:'no-store'}),data=await r.json();if(!r.ok||data.owner!==true){bulkStatus.textContent='No se pudo verificar el acceso de propietario.';return;}manager.hidden=false;if(!data.storage){bulkStatus.textContent='Almacenamiento no configurado. Contacta al administrador de Cloudflare.';bulk.disabled=true;bulkBtn.disabled=true;return}}catch{bulkStatus.textContent='No se pudo conectar con el gestor de imágenes.';return}
 function imageUrl(amount,refresh=false){return '/api/super-sus-images?amount='+amount+(refresh?'&v='+Date.now():'')}
 async function upload(amount,file){
  if(!file||!allowed.includes(file.type)||!file.size||file.size>2097152)throw Error('Selecciona una imagen PNG, JPG o WEBP de hasta 2 MB.');
  const r=await fetch(imageUrl(amount),{method:'POST',credentials:'same-origin',headers:{'Content-Type':file.type},body:file});
  const data=await r.json();if(!r.ok||data.ok!==true)throw Error(data.error||'No se pudo guardar.');
  const w=widgets.get(amount);w.preview.hidden=false;w.preview.src=imageUrl(amount,true);w.out.textContent='✓ Imagen guardada';w.input.value='';
 }
 for(const amount of goldstarAmounts){
  const card=document.createElement('div');card.className='art-slot';
  const label=node('strong',Number(amount).toLocaleString('en-US')+' Goldstar'),preview=document.createElement('img'),input=document.createElement('input'),button=node('button','Guardar imagen'),out=node('small','Selecciona el archivo correspondiente.');
  preview.alt='Vista previa de '+amount+' Goldstar';preview.hidden=true;preview.onload=()=>preview.hidden=false;preview.onerror=()=>preview.hidden=true;preview.src=imageUrl(amount);
  input.type='file';input.accept=allowed.join(',');input.setAttribute('aria-label','Imagen de '+amount+' Goldstar');button.type='button';out.setAttribute('role','status');
  widgets.set(amount,{input,preview,button,out});
  input.onchange=()=>{out.textContent=input.files[0]?.name||'Selecciona el archivo correspondiente.'};
  button.onclick=async()=>{if(bulkBtn.disabled)return;bulkBtn.disabled=true;bulk.disabled=true;for(const w of widgets.values()){w.button.disabled=true;w.input.disabled=true}out.textContent='Subiendo…';try{await upload(amount,input.files[0])}catch(e){out.textContent=e.message}finally{bulkBtn.disabled=false;bulk.disabled=false;for(const w of widgets.values()){w.button.disabled=false;w.input.disabled=false}}};
  card.append(label,preview,input,button,out);slots.append(card);
 }
 bulkBtn.onclick=async()=>{
  const files=[...bulk.files],selected=new Map();if(!files.length){bulkStatus.textContent='Selecciona las imágenes primero.';return}
  for(const file of files){const m=/^supersus-goldstar-(128|395|670|1360|2760|7000)\.(webp|png|jpe?g)$/i.exec(file.name);if(!m||selected.has(m[1])){bulkStatus.textContent='Archivo no reconocido o repetido: '+file.name+'. Usa los nombres originales o sube por separado.';return}selected.set(m[1],file)}
  bulkBtn.disabled=true;bulk.disabled=true;for(const w of widgets.values()){w.input.disabled=true;w.button.disabled=true}
  let done=0,errors=[];try{for(const [amount,file] of selected){bulkStatus.textContent='Subiendo '+(done+errors.length+1)+' de '+selected.size+'…';try{await upload(amount,file);done++}catch(e){errors.push(amount+': '+e.message);widgets.get(amount).out.textContent=e.message}}bulkStatus.textContent=done+' de '+selected.size+' imágenes guardadas.'+(errors.length?' Errores: '+errors.join(' · '):'');if(!errors.length)bulk.value=''}finally{bulkBtn.disabled=false;bulk.disabled=false;for(const w of widgets.values()){w.input.disabled=false;w.button.disabled=false}}
 };
 function openFromHash(){if(location.hash==='#goldstar-manager'){manager.open=true;manager.scrollIntoView({block:'start'})}}
 window.addEventListener('hashchange',openFromHash);openFromHash();
})();