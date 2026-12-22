// Owner-approved Free Fire LATAM membership offers. No supplier IDs are guessed.
export const FF_CARDS=Object.freeze([
 Object.freeze({key:'weekly-basic',name:'Tarjeta semanal básica',cents:180,cost:142,art:'/assets/ff-card-weekly-basic.png'}),
 Object.freeze({key:'weekly',name:'Tarjeta semanal',cents:700,cost:547,art:'/assets/ff-card-weekly.png'}),
 Object.freeze({key:'monthly',name:'Tarjeta mensual',cents:3000,cost:2328,art:'/assets/ff-card-monthly.png'})
]);
export const normalizeCardName=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim().replace(/\s+/g,' ');
export function ffCard(local){
 if(local?.category!=='cards'||local.unit||local.sku)return null;
 return FF_CARDS.find(p=>normalizeCardName(p.name)===normalizeCardName(local.name))||null;
}
