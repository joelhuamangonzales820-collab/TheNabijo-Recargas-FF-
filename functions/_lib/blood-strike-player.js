import {isBloodStoreProduct,bloodCategory} from './blood-strike-catalog.js';
// Exact Global offers selected by the store owner. Never substitute a different SKU.
const offers=Object.freeze({
 '105':{sku:'HX-DYJHB4YS',name:'100+5gold',kind:'recharge'},
 '320':{sku:'HX-FAU7KSC7',name:'300+20gold',kind:'recharge'},
 '540':{sku:'HX-4GNG3EZ9',name:'500+40gold',kind:'recharge'},
 '1100':{sku:'HX-7GT73GRG',name:'1000+100gold',kind:'recharge'},
 '2260':{sku:'HX-8QN3AK54',name:'2000+260gold',kind:'recharge'},
 '5800':{sku:'HX-SHVGZ98B',name:'5000+800gold',kind:'recharge'},
 elite:{sku:'HX-8AEW2R4G',name:'strikepasselite',kind:'passes'},
 premium:{sku:'HX-KBEZYG2G',name:'strikepasspremium',kind:'passes'}
});
export const validBloodId=id=>typeof id==='string'&&/^\d{4,20}$/.test(id);
export const validBloodProduct=id=>typeof id==='string'&&Object.hasOwn(offers,id);
const compact=s=>s.trim().replace(/^Blood\s*Strike\s+/i,'').replace(/\s+/g,'').toLowerCase();
export function selectBloodVerificationOffer(items,product,playerId){
 if(!Array.isArray(items)||!validBloodProduct(product)||!validBloodId(playerId))return null;
 const want=offers[product];
 const matches=items.filter(p=>isBloodStoreProduct(p)&&p.sku===want.sku&&compact(p.name)===want.name&&bloodCategory(p.section)===want.kind);
 if(matches.length!==1)return null;
 const p=matches[0];
 if(p.requires_target!==true||!Array.isArray(p.target_fields)||p.target_fields.length!==1||p.target_fields[0]!=='player_id'||typeof p.product_id!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(p.product_id))return null;
 // If present, honor the provider's actual target schema as well.
 if(p.target_schema!=null){
  const schema=p.target_schema;
  if(!Array.isArray(schema)||schema.length!==1)return null;
  const field=schema[0];
  if(field?.key!=='player_id'||field.type!=='text'||(field.format!=null&&field.format!=='digits'))return null;
  if(Number.isInteger(field.min_length)&&playerId.length<field.min_length||Number.isInteger(field.max_length)&&playerId.length>field.max_length)return null;
 }
 return p.product_id;
}
export function bloodValidationResult(data,pid){
 const unverified={status:'unverified',reason:'could_not_check'};
 if(data?.success!==true||data.product_id!==pid)return unverified;
 const reason=data.reason;
 if(data.status==='valid'){
  const name=typeof data.player?.name==='string'?data.player.name.trim().slice(0,120):'';
  if(!name||name.toLowerCase()==='sandbox player')return {status:'unverified',reason:'name_unavailable'};
  return {status:'valid',name};
 }
 if(data.status==='invalid'&&['invalid_format','player_not_found','wrong_region'].includes(reason))return {status:'invalid',reason};
 if(data.status==='unverified'&&['not_supported','could_not_check','busy_try_again','checking'].includes(reason)){
  const delay=Number(data.retry_after);
  return {status:'unverified',reason,retryAfter:Number.isFinite(delay)&&delay>0?Math.min(120,Math.ceil(delay)):5};
 }
 return unverified;
}
