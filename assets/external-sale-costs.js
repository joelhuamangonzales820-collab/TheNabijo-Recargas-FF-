// No prices or private data in this public script. References are supplied only by the owner page.
export function referenceTotal(cost,baseQuantity,quantity){
 if(!Number.isSafeInteger(cost)||cost<1||cost>100000000||!Number.isSafeInteger(baseQuantity)||baseQuantity<1||baseQuantity>100000||!Number.isSafeInteger(quantity)||quantity<1||quantity>100000)return null;
 const total=Math.round(cost*quantity/baseQuantity);
 return Number.isSafeInteger(total)&&total>0&&total<=100000000?total:null;
}
export function inputCents(value){
 const v=String(value??'').trim().replace(',','.');
 if(!/^\d{1,7}(?:\.\d{1,2})?$/.test(v))return null;
 const [whole,frac='']=v.split('.');
 const total=Number(whole)*100+Number(frac.padEnd(2,'0'));
 return total<=100000000?total:null;
}
const amount=c=>(c/100).toFixed(2);
if(typeof document!=='undefined'){
 const form=document.querySelector('#external-sale-form');
 if(form){
  const game=form.elements.game,choice=form.elements.catalog_choice,product=form.elements.product,qty=form.elements.quantity,sale=form.elements.sale,cost=form.elements.cost,mode=form.elements.cost_mode,confirm=form.elements.confirmed;
  const sourceHelp=document.querySelector('#external-cost-help'),preview=document.querySelector('#external-margin-preview'),qtyLabel=document.querySelector('#external-quantity-label');
  const selected=()=>choice.selectedOptions[0]?.value?choice.selectedOptions[0]:null;
  const add=(value,label)=>mode.add(new Option(label,value));
  function references(useDefault=false){
   const o=selected(),d=o?.dataset||{},kind=d.unit==='yes'?'unidad':'paquete',old=mode.value;
   qtyLabel.textContent=o?(d.unit==='yes'?'Cantidad de unidades':'Cantidad de paquetes'):'Cantidad de paquetes o unidades';
   mode.replaceChildren();
   add('manual','Ingresar costo manualmente');
   if(Number(d.history)>0)add('history','Último costo real · S/ '+amount(Number(d.history))+' / '+(Number(d.base)>1?d.base+' unidades':'1 '+kind)+' · '+d.date);
   if(Number(d.configured)>0)add('configured','Costo configurado · S/ '+amount(Number(d.configured))+' / '+kind);
   mode.value=useDefault?(Number(d.history)>0?'history':Number(d.configured)>0?'configured':'manual'):[...mode.options].some(x=>x.value===old)?old:'manual';
   calculate();
  }
  function profit(){
   const s=inputCents(sale.value),c=inputCents(cost.value);
   preview.textContent=s!==null&&s>0&&c!==null?'Margen estimado: '+(s<c?'−S/ ':'S/ ')+amount(Math.abs(s-c)):'Margen estimado: completa venta y costo.';
   preview.classList.toggle('negative',s!==null&&c!==null&&s<c);
   preview.classList.toggle('positive',s!==null&&c!==null&&s>=c);
  }
  function calculate(){
   const d=selected()?.dataset||{},m=mode.value;
   if(m!=='manual'){
    const total=referenceTotal(Number(m==='history'?d.history:d.configured),m==='history'?Number(d.base):1,Number(qty.value));
    cost.value=total===null?'':amount(total);
    sourceHelp.textContent=total===null?'Cantidad inválida o importe fuera de rango.':(m==='history'?'Estimación basada en una entrega anterior, del '+d.date+'.':'Referencia del costo configurado en el catálogo.')+' Comprueba el costo real y las comisiones antes de guardar.';
   }else sourceHelp.textContent=selected()&&!(Number(d.history)>0||Number(d.configured)>0)?'No hay un costo registrado para este producto. Ingresa el costo real manualmente.':'Ingresa el costo total real, incluidas las comisiones directas.';
   profit();
  }
  function filter(){
   for(const o of choice.options){o.hidden=!!o.value&&o.dataset.game!==game.value;o.disabled=o.hidden;}
   if(selected()?.disabled)choice.value='';
  }
  filter();
  references();
  game.addEventListener('change',()=>{if(selected()){product.value='';cost.value='';}choice.value='';filter();references();confirm.checked=false;});
  choice.addEventListener('change',()=>{const o=selected();product.value=o?.dataset.product||'';cost.value='';references(true);confirm.checked=false;});
  mode.addEventListener('change',()=>{calculate();confirm.checked=false;});
  qty.addEventListener('input',()=>{calculate();confirm.checked=false;});
  sale.addEventListener('input',()=>{profit();confirm.checked=false;});
  cost.addEventListener('input',()=>{mode.value='manual';calculate();confirm.checked=false;});
  product.addEventListener('input',()=>{if(selected()&&product.value!==selected().dataset.product){choice.value='';mode.value='manual';references();}confirm.checked=false;});
  document.querySelector('#external-catalog-field').hidden=false;
  document.querySelector('#external-mode-field').hidden=false;
 }
}
