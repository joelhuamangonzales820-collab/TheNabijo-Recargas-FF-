// Owner-approved Super Sus retail prices, in integer PEN cents. No provider credentials.
const entries=[
 ["128 Goldstar","128 Goldstar",280,"goldstar"],
 ["395 Goldstar","395 Goldstar",830,"goldstar"],
 ["670 Goldstar","670 Goldstar",1390,"goldstar"],
 ["1360 Goldstar","1,360 Goldstar",2800,"goldstar"],
 ["2760 Goldstar","2,760 Goldstar",5790,"goldstar"],
 ["7000 Goldstar","7,000 Goldstar",14000,"goldstar"],
 ["Weekly Card","Tarjeta semanal",350,"membership"],
 ["Monthly Card","Tarjeta mensual",3500,"membership"],
 ["1+1 Gift Pack","Paquete regalo 1+1",1100,"membership"],
 ["SuperPass","SuperPass",1800,"membership"],
 ["SuperPassBundle","SuperPass Bundle",3300,"membership"],
 ["SuperVIP","SuperVIP",3900,"membership"]
];
const normalize=s=>String(s||'').trim().replace(/\s+/g,' ').toLowerCase();
// Keep the retired slot reserved: existing orders and other product IDs must never shift.
const RETIRED_ID=900009;
export function superSusRetail(items,{includeRetired=false}={}){
 const rows=Array.isArray(items)?items:[];
 return entries.map(([suffix,name,cents,category],index)=>{
  const matches=rows.filter(p=>normalize(p?.name)===normalize('Super Sus '+suffix)&&p.region==='GLOBAL');
  return {id:900001+index,name,region:'GLOBAL',cents,category,available:matches.length===1&&matches[0].in_stock===true,confirmed:matches.length===1};
 }).filter(p=>includeRetired||p.id!==RETIRED_ID);
}

 // Match only the configured retail package and its exact Global Super Sus offer.
 export function superSusVerificationProduct(items,retailName){
  const entry=entries.find(e=>e[1]===retailName);if(!entry||!Array.isArray(items))return null;
  const candidates=items.filter(p=>normalize(p?.name)===normalize('Super Sus '+entry[0])&&p.region==='GLOBAL'&&(p.family_id==='super-sus'||normalize(p.family_name)==='super sus'));
  if(candidates.length!==1)return null;
  const p=candidates[0];
  if(p.requires_target!==true||!Array.isArray(p.target_fields)||p.target_fields.length!==1||p.target_fields[0]!=='player_id'||typeof p.product_id!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(p.product_id))return null;
  return p.product_id;
 }
 export function superSusValidationResult(data){
  const reason=typeof data?.reason==='string'?data.reason:'';
  if(data?.status==='valid'){
   const name=typeof data.player?.name==='string'?data.player.name.trim().slice(0,120):'';
   // Do not label a nameless or simulated response as a verified account.
   if(!name||name.toLowerCase()==='sandbox player')return {status:'unverified',reason:'name_unavailable'};
   return {status:'valid',name};
  }
  if(data?.status==='invalid'&&['invalid_format','player_not_found','wrong_region'].includes(reason))return {status:'invalid',reason};
  if(data?.status==='unverified'&&['not_supported','could_not_check','busy_try_again','checking'].includes(reason)){
   const retry=Number(data.retry_after);
   return {status:'unverified',reason,retryAfter:Number.isFinite(retry)&&retry>0?Math.min(120,Math.ceil(retry)):5};
  }
  return {status:'unverified',reason:'could_not_check'};
 }
