(()=>{
const score=document.querySelector('#store-rating'),stars=document.querySelector('#store-stars'),count=document.querySelector('#store-rating-count'),list=document.querySelector('#public-reviews-list'),more=document.querySelector('#more-reviews'),status=document.querySelector('#review-status');
let next=null,busy=false;
function node(tag,text,cls){const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e}
async function load(append=false){
 if(busy)return;busy=true;more.disabled=true;status.textContent='Cargando opiniones…';
 try{
 const r=await fetch('/api/reviews?offset='+(append&&next!==null?next:0),{cache:'no-store'}),j=await r.json();if(!r.ok)throw Error(j.error);
 if(j.total>0&&Number.isFinite(j.average)){
  score.textContent=Number(j.average).toFixed(2)+' / 5';stars.style.setProperty('--fill',(j.average/5*100)+'%');stars.setAttribute('aria-label',Number(j.average).toFixed(2)+' de 5 estrellas');
 }else{score.textContent='Sin calificaciones';stars.style.setProperty('--fill','0%');stars.setAttribute('aria-label','Aún sin calificaciones')}
 count.textContent=j.total+' '+(j.total===1?'calificación':'calificaciones');
 if(!append)list.replaceChildren();
 for(const v of j.reviews){
  const card=node('div',undefined,'public-review'),top=node('div',undefined,'review-heading'),rating=node('span','★'.repeat(v.stars)+'☆'.repeat(5-v.stars),'review-stars');rating.setAttribute('aria-label',v.stars+' de 5 estrellas');
  const identity=node('div',undefined,'review-person'),fallback=node('span',Array.from(v.alias||'Cliente')[0].toUpperCase(),'review-avatar review-avatar-fallback');
  identity.append(fallback,node('strong',v.alias||'Cliente anónimo'));
  if(v.photo){const img=node('img',undefined,'review-avatar');img.alt='';img.loading='lazy';img.hidden=true;img.onload=()=>{img.hidden=false;fallback.hidden=true};img.onerror=()=>{img.hidden=true;fallback.hidden=false};img.src=v.photo;identity.prepend(img)}
  top.append(rating,node('small','Compra verificada'));card.append(identity,top);if(v.comment)card.append(node('p',v.comment));if(v.corrected)card.append(node('small','Calificación corregida por administración'));card.append(node('small',new Date(v.rated_at).toLocaleDateString('es-PE',{timeZone:'America/Lima'})));list.append(card);
 }
 next=j.next;more.hidden=next===null;status.textContent=list.children.length?'':'Todavía no hay opiniones públicas.';
 }catch(e){if(!append){score.textContent='Valoraciones no disponibles';count.textContent='';stars.style.setProperty('--fill','0%')}status.textContent='No se pudieron cargar las opiniones. Intenta recargar.'}
 finally{busy=false;more.disabled=false}
}
more.onclick=()=>load(true);load();
window.addEventListener('pageshow',e=>{if(e.persisted)load()});
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')load()});
})();
