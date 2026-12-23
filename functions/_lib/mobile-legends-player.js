// Verification only. Never reserve, charge, disclose the provider's credentials, or create orders.
export const MOBILE_CATALOG_PATH='/api/v1/catalog?q=Mobile%20Legends&limit=200';
const normal=v=>typeof v==='string'?v.toLowerCase().replace(/[^a-z0-9]/g,''):'';
const families=new Set(['mobilelegends','mobilelegendsbangbang','mlbb']);
const idFields=new Set(['player_id','user_id','playerId','userId','userid','playerid','id']);
const zoneFields=new Set(['zone_id','server_id','zoneId','serverId','zoneid','serverid','zone','server']);
const safeKey=v=>typeof v==='string'&&/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(v);
const keyOf=f=>typeof f==='string'?f:f?.key??f?.name;
export const validMobileId=v=>typeof v==='string'&&/^\d{4,20}$/.test(v);
export const validMobileZone=v=>typeof v==='string'&&/^\d{1,10}$/.test(v);
const productId=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
function schemaAccepts(field,value){
 if(!field||!['text','number','integer','tel','string'].includes(field.type))return false;
 if(field.format!=null&&!['digits','numeric','number','integer'].includes(field.format))return false;
 if(Number.isInteger(field.min_length)&&value.length<field.min_length)return false;
 if(Number.isInteger(field.max_length)&&value.length>field.max_length)return false;
 return true;
}
// Read the actual Global recharge catalog, not hardcoded/guessed SKUs or payload keys.
// Validation is account-level only: we do not claim a specific retail product is deliverable.
export function selectMobileVerificationOffer(items,id,zone){
 if(!Array.isArray(items)||!validMobileId(id)||!validMobileZone(zone))return null;
 const candidates=[];
 for(const p of items){
  if(!p||normal(p.region)!=='global'||
   !(families.has(normal(p.family_id))||families.has(normal(p.family_name)))||
   normal(p.section)!=='recharge'||p.requires_target!==true||!productId(p.product_id))continue;
  const fields=p.target_fields;
  if(!Array.isArray(fields)||fields.length!==2)continue;
  const keys=fields.map(keyOf);
  if(!keys.every(safeKey)||new Set(keys).size!==2)continue;
  const idKey=keys.find(k=>idFields.has(k)),zoneKey=keys.find(k=>zoneFields.has(k));
  if(!idKey||!zoneKey)continue;
  if(p.target_schema!=null){
   if(!Array.isArray(p.target_schema)||p.target_schema.length!==2)continue;
   if(!schemaAccepts(p.target_schema.find(f=>keyOf(f)===idKey),id)||!schemaAccepts(p.target_schema.find(f=>keyOf(f)===zoneKey),zone))continue;
  }
  candidates.push({productId:p.product_id,target:{[idKey]:id,[zoneKey]:zone},inStock:p.in_stock===true});
 }
 // The provider can reuse any compatible direct recharge for account lookup; stock preference is not a sale.
 candidates.sort((a,b)=>Number(b.inStock)-Number(a.inStock)||a.productId.localeCompare(b.productId));
 const offer=candidates[0];
 return offer?{productId:offer.productId,target:offer.target}:null;
}
export function mobileValidationResult(data,pid){
 const fallback={status:'unverified',reason:'could_not_check'};
 if(data?.success!==true||data.product_id!==pid)return fallback;
 if(data.status==='valid'){
  const name=typeof data.player?.name==='string'?data.player.name.trim().slice(0,120):'';
  if(!name||/^sandbox player$/i.test(name))return {status:'unverified',reason:'name_unavailable'};
  return {status:'valid',name};
 }
 if(data.status==='invalid'&&['invalid_format','player_not_found','wrong_region'].includes(data.reason))return {status:'invalid',reason:data.reason};
 if(data.status==='unverified'&&['not_supported','could_not_check','busy_try_again','checking'].includes(data.reason)){
  const delay=Number(data.retry_after);
  return {status:'unverified',reason:data.reason,retryAfter:Number.isFinite(delay)&&delay>0?Math.min(120,Math.ceil(delay)):5};
 }
 return fallback;
}
export async function verifyMobilePlayer(lookup,id,zone){
 const catalog=await lookup(MOBILE_CATALOG_PATH);
 if(!catalog.ok||!Array.isArray(catalog.data?.items)||catalog.data.pagination?.next_cursor)return {http:503,body:{error:'No se pudo consultar el catálogo de verificación.'}};
 const offer=selectMobileVerificationOffer(catalog.data.items,id,zone);
 if(!offer)return {http:200,body:{status:'unverified',reason:'no_compatible_offer'}};
 const result=await lookup('/api/v1/player/validate',{product_id:offer.productId,target_payload:offer.target});
 if(!result.ok)return {http:result.http===429?429:503,body:{error:'El servicio no pudo responder a la consulta. Intenta nuevamente.'}};
 return {http:200,body:mobileValidationResult(result.data,offer.productId)};
}
