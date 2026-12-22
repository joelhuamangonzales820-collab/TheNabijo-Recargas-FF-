// Blood Strike: Global only. This module does not support payments or order creation.
export const BLOOD_CATALOG_PATH='/api/v1/catalog?q=Blood%20Strike&region=GLOBAL&limit=200';
const normal=v=>typeof v==='string'?v.trim().toLowerCase().replace(/[^a-z0-9]/g,''):'';
export function isBloodGlobal(p){
 return !!p&&p.region==='GLOBAL'&&
  (normal(p.family_id)==='bloodstrike'||normal(p.family_name)==='bloodstrike')&&
  typeof p.name==='string'&&p.name.trim().length>0&&p.name.length<=160;
}
export function bloodCategory(section){
 const s=normal(section);
 return s==='recharge'?'recharge':/^(card|cards|giftcard|giftcards|voucher|vouchers|pass|passes|membership|memberships|subscription|subscriptions|cardpass|cardsandpasses)$/.test(s)?'passes':'other';
}
// Keep Gold top-ups only; cards and passes remain separate from recharge amounts.
export function isBloodStoreProduct(p){
 if(!isBloodGlobal(p)||/\bBC\b/i.test(p.name))return false;
 return bloodCategory(p.section)!=='recharge'||/\b\d[\d,.]*(?:\s*\+\s*\d[\d,.]*)?\s+Gold\b/i.test(p.name);
}
export function bloodPublicCatalog(result){
 const empty={game:'blood-strike',region:'GLOBAL',products:[],complete:false,checkoutEnabled:false};
 if(!result?.ok||!Array.isArray(result.data?.items))return empty;
 const seen=new Set(),products=[];
 for(const p of result.data.items){
  if(!isBloodStoreProduct(p))continue;
  const name=p.name.trim(),kind=bloodCategory(p.section),key=kind+'|'+name.toLowerCase();
  if(seen.has(key))continue;
  seen.add(key);
  products.push({name,kind,checkoutEnabled:false});
 }
 return {...empty,products,complete:!result.data.pagination?.next_cursor};
}
export function bloodOwnerCatalog(result){
 if(!result?.ok||!Array.isArray(result.data?.items))return result;
 return {...result,data:{...result.data,items:result.data.items.filter(isBloodStoreProduct)}};
}
