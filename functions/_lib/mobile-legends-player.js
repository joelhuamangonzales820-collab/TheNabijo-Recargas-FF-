// Verification only. Never reserve, charge, disclose the provider's credentials, or create orders.
export const MOBILE_CATALOG_PATH='/api/v1/catalog?family=mobile-legends&region=GLOBAL&limit=200';
export const MOBILE_SEARCH_PATH='/api/v1/catalog?q=Mobile%20Legends&limit=200';
export const MOBILE_55_PATH='/api/v1/catalog?family=mobile-legends&region=GLOBAL&q=55&limit=200';
// Exact Global direct recharge confirmed in the owner's live HEXZ catalogue.
export const MOBILE_55_SKU='HX-Z5Z4WJEK';
export const MOBILE_55_ID='42f49a83-380f-4892-86d1-182514fd95f7';
const pinned55=p=>p?.product_id===MOBILE_55_ID&&p?.sku===MOBILE_55_SKU;
const normal=v=>typeof v==='string'?v.toLowerCase().replace(/[^a-z0-9]/g,''):'';
const families=new Set(['mobilelegends','mobilelegendsbangbang','mlbb']);
const idFields=new Set(['player_id','user_id','playerId','userId','userid','playerid','id']);
const zoneFields=new Set(['zone_id','server_id','zoneId','serverId','zoneid','serverid','zone','server','zona']);
const safeKey=v=>typeof v==='string'&&/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(v);
const keyOf=f=>typeof f==='string'?f:f?.key??f?.name;
export const validMobileId=v=>typeof v==='string'&&/^\d{4,20}$/.test(v);
export const validMobileZone=v=>typeof v==='string'&&/^\d{1,10}$/.test(v);
const productId=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
function schemaAccepts(field,value){
 if(!field||!['text','number','integer','tel','string'].includes(field.type))return false;
 // HEXZ's actual Global SKU declares zona as a text field, but the
 // store still requires a numeric zone and preserves its leading zeros.
 if(field.format!=null&&!['digits','numeric','number','integer'].includes(field.format)&&!(zoneFields.has(keyOf(field))&&field.type==='text'&&field.format==='text'&&validMobileZone(value)))return false;
 const length=v=>Number.isSafeInteger(v)?v:typeof v==='string'&&/^\d{1,6}$/.test(v)?Number(v):null;
 const min=length(field.min_length),max=length(field.max_length);
 if(min!==null&&value.length<min)return false;
 if(max!==null&&value.length>max)return false;
 return true;
}
// Read the actual Global recharge catalog, not hardcoded/guessed SKUs or payload keys.
// Validation is account-level only: we do not claim a specific retail product is deliverable.
function mobileVerificationOffers(items,id,zone){
 if(!Array.isArray(items)||!validMobileId(id)||!validMobileZone(zone))return [];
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
  // Prefer the current 55-diamond (50 + 5 bonus) package for read-only verification.
  const priority=pinned55(p)?3:exactAmount(p,55)?2:exactAmount(p,5)?1:0;
  candidates.push({productId:p.product_id,target:{[idKey]:id,[zoneKey]:zone},inStock:p.in_stock===true,priority});
 }
 // The provider can reuse any compatible direct recharge for account lookup; stock preference is not a sale.
 candidates.sort((a,b)=>b.priority-a.priority||Number(b.inStock)-Number(a.inStock)||a.productId.localeCompare(b.productId));
 const seen=new Set();
 return candidates.filter(p=>{if(seen.has(p.productId))return false;seen.add(p.productId);return true}).map(p=>({productId:p.productId,target:p.target}));
}
export function selectMobileVerificationOffer(items,id,zone){
 return mobileVerificationOffers(items,id,zone)[0]??null;
}
// Accept documented rows plus common catalog envelopes, with strict offer filtering below.
function catalogPage(data){
 const sources=[data,data?.data,data?.catalog,data?.data?.catalog];
 for(const source of sources){
  if(!source||typeof source!=='object')continue;
  const items=Array.isArray(source)?source:Array.isArray(source.items)?source.items:Array.isArray(source.products)?source.products:null;
  if(!items)continue;
  const next=source.pagination?.next_cursor??source.pagination?.nextCursor??source.next_cursor??source.nextCursor??data?.pagination?.next_cursor??data?.next_cursor??null;
  if(next!==null&&next!==''&&(typeof next!=='string'||next.length>1024))return {items,next:null,incomplete:true};
  return {items,next:next||null,incomplete:false};
 }
 return null;
}
function exactAmount(p,amount){
 const title=String(p?.name||'').trim().replace(/^(?:Mobile\s*Legends(?:\s*[:–-]?\s*Bang\s*Bang)?|MLBB)\s*[:–—·/ -]*\s*/i,'').replace(/^(?:\(Global\)|\[Global\]|Global\s*[:–—·/ -]+)\s*[:–—·/ -]*\s*/i,'').replace(/\s*(?:\(Global\)|\[Global\]|[-–—·/]\s*Global)$/i,'').trim();
 if(amount===5)return /^5\s*(?:diamantes|diamonds)?$/i.test(title);
 if(amount!==55)return false;
 // Accept an explicit 55 total or 50 + 5. Never substitute an unbonused 50.
 return /^(?:55\s*(?:diamantes|diamonds)?|50\s*(?:diamantes|diamonds)?\s*\+\s*5\s*(?:diamantes|diamonds)?\s*(?:bonus|bono|\(bonus\)|\(bono\))?)$/i.test(title);
}

// A purchase must resolve a unique exact Global product. Record only
// a safe classification on failure, never raw provider responses or credentials.
export function inspectMobilePurchaseOffer(rows,id,zone,amount=55){
 if(!Array.isArray(rows)||!validMobileId(id)||!validMobileZone(zone))return {error:'OFFER'};
 let exact;
 if(amount===55){
  const pinned=rows.filter(p=>p?.product_id===MOBILE_55_ID||p?.sku===MOBILE_55_SKU);
  if(pinned.length>1)return {error:'AMBIGUOUS'};
  if(pinned.length!==1||!pinned55(pinned[0])||!exactAmount(pinned[0],55))return {error:'OFFER'};
  exact=pinned;
 }else exact=rows.filter(p=>exactAmount(p,amount));
 const eligible=mobileVerificationOffers(exact,id,zone);
 if(!eligible.length)return {error:'OFFER'};
 if(eligible.length!==1)return {error:'AMBIGUOUS'};
 const {productId:pid,target}=eligible[0];
 const matching=exact.filter(p=>p?.product_id===pid);
 if(matching.length!==1)return {error:'AMBIGUOUS'};
 const p=matching[0];
 if(p.in_stock!==true)return {error:'STOCK'};
 if(p.currency!=='USD')return {error:'PRICE'};
 const quantity=v=>Number.isSafeInteger(v)?v:typeof v==='string'&&/^\d{1,9}$/.test(v)?Number(v):null;
 const min=quantity(p.min_quantity),max=quantity(p.max_quantity);
 if(min!==1||max===null||max<1)return {error:'QUANTITY'};
 return {offer:{pid,target,price:p.price,playerKey:Object.keys(target).find(k=>idFields.has(k)),zoneKey:Object.keys(target).find(k=>zoneFields.has(k))}};
}
export function selectMobilePurchaseOffer(rows,id,zone,amount=55){
 return inspectMobilePurchaseOffer(rows,id,zone,amount).offer??null;
}
export async function readMobilePurchaseCheck(lookup,id,zone,amount=55){
 let reason='CATALOG';
 for(const base of amount===55?[MOBILE_55_PATH]:[MOBILE_CATALOG_PATH,MOBILE_SEARCH_PATH]){
  let cursor=null;const used=new Set(),rows=[];
  for(let page=0;page<3;page++){
   const response=await lookup(base+(cursor?'&cursor='+encodeURIComponent(cursor):''));
   if(!response?.ok)break;
   const parsed=catalogPage(response.data);
   if(!parsed||parsed.incomplete)break;
   rows.push(...parsed.items);
   if(!parsed.next){
    const check=inspectMobilePurchaseOffer(rows,id,zone,amount);
    if(check.offer)return check;
    // A definitive conflict, stock or quantity failure must not be hidden
    // by attempting to substitute a different product through search.
    if(check.error!=='OFFER')return check;
    reason='OFFER';
    break;
   }
   if(used.has(parsed.next))break;
   used.add(parsed.next);cursor=parsed.next;
  }
 }
 return {error:reason};
}
export async function readMobilePurchaseOffer(lookup,id,zone,amount=55){
 return (await readMobilePurchaseCheck(lookup,id,zone,amount)).offer??null;
}
export function mobileValidationResult(data,pid){
 const fallback={status:'unverified',reason:'unexpected_response'};
 // HEXZ validators may omit success/product_id; the authenticated request itself binds the product.
 // Reject explicit failures or a conflicting echoed product, never accept a simulated name.
 if(!data||data.success===false||(data.product_id!=null&&data.product_id!==pid))return fallback;
 if(data.status==='valid'){
  const raw=data.player?.name??data.player?.nickname;
  const name=typeof raw==='string'?raw.trim().slice(0,120):'';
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
 // Look at compatible rows even when more pages exist. Verification is read-only;
 // a confirmed Global offer on a partial page is safe to use for account lookup.
 let offers=[],complete=false,received=false,shapeFound=false,rows=[];
 let requests=0;
 for(const base of [MOBILE_55_PATH,MOBILE_CATALOG_PATH,MOBILE_SEARCH_PATH]){
  let cursor=null;const used=new Set();
  for(let page=0;page<3&&requests<4;page++){
   requests++;
   const path=base+(cursor?'&cursor='+encodeURIComponent(cursor):'');
   const catalog=await lookup(path);
   if(!catalog.ok)break;
   received=true;
   const parsed=catalogPage(catalog.data);
   if(!parsed)break;
   shapeFound=true;
   rows.push(...parsed.items);
   offers=mobileVerificationOffers(rows,id,zone);
   const current=offers.find(offer=>rows.some(p=>p?.product_id===offer.productId&&exactAmount(p,55)));
   if(current){offers=[current,...offers.filter(p=>p.productId!==current.productId)];break;}
   if(!parsed.next){if(!parsed.incomplete)complete=true;break;}
   if(used.has(parsed.next))break;
   used.add(parsed.next);cursor=parsed.next;
  }
  if(offers.some(offer=>rows.some(p=>p?.product_id===offer.productId&&exactAmount(p,55))))break;
  if(offers.length&&complete)break;
 }
 if(!offers.length){
  if(complete)return {http:200,body:{status:'unverified',reason:'no_compatible_offer'}};
  return {http:503,body:{error:'No se pudo completar el catálogo de verificación.',reason:shapeFound?'catalog_pagination':received?'catalog_shape':'catalog_connection'}};
 }
 let outcome={status:'unverified',reason:'could_not_check'};
 // At most two lookups; retry a different compatible offer only for unsupported or nameless responses.
 for(const offer of offers.slice(0,2)){
  const result=await lookup('/api/v1/player/validate',{product_id:offer.productId,target_payload:offer.target});
  if(!result.ok){
   // The provider may reject one verification product although another Global one supports it.
   if([400,404,422].includes(result.http)){outcome={status:'unverified',reason:'lookup_rejected'};continue}
   return {http:result.http===429?429:503,body:{error:'El servicio no pudo responder a la consulta. Intenta nuevamente.',reason:'lookup_connection'}};
  }
  outcome=mobileValidationResult(result.data,offer.productId);
  if(outcome.status!=='unverified'||!['not_supported','name_unavailable','unexpected_response'].includes(outcome.reason))break;
 }
 return {http:200,body:outcome};
}


// Owner-only diagnostic: collect the actual supplier catalogue without validating
// a player, creating an order, reserving credit, or exposing authentication data.
export async function readMobileCatalogReport(lookup){
 const paths=[['Búsqueda 55 Global',MOBILE_55_PATH]];
 const clean=(v,n=150)=>typeof v==='string'?v.replace(/[\x00-\x1f\x7f]/g,' ').trim().slice(0,n):typeof v==='number'&&Number.isFinite(v)?String(v):null;
 const results=await Promise.all(paths.map(async([label,base])=>{
  const rows=[],seen=new Set();let cursor=null,complete=false,status='Sin respuesta';
  for(let page=0;page<3;page++){
   const r=await lookup(base+(cursor?'&cursor='+encodeURIComponent(cursor):''));
   if(!r?.ok){status='Error de catálogo'+(Number.isInteger(r?.http)?' HTTP '+r.http:'');break}
   const parsed=catalogPage(r.data);
   if(!parsed||parsed.incomplete){status='Formato de catálogo incompleto';break}
   rows.push(...parsed.items);
   if(!parsed.next){complete=true;status='Completo';break}
   if(seen.has(parsed.next)){status='Cursor repetido';break}
   seen.add(parsed.next);cursor=parsed.next;status='Más páginas disponibles';
  }
  return {label,complete,status,rows};
 }));
 const entries=new Map();
 for(const source of results)for(const p of source.rows){
  if(!p||typeof p!=='object')continue;
  const family=clean(p.family_id,100),familyName=clean(p.family_name,100),name=clean(p.name),displayName=clean(p.display_name),title=clean(p.title),region=clean(p.region,60),section=clean(p.section,60);
  // Include incomplete metadata from the two explicit family queries, too.
  const isMobile=families.has(normal(family))||families.has(normal(familyName))||/mobile\s*legends|\bmlbb\b/i.test([name,displayName,title].filter(Boolean).join(' '));
  if(!isMobile&&source.label==='Búsqueda Mobile Legends')continue;
  if(!isMobile&&family&&familyName)continue;
  const pid=clean(p.product_id,128),sku=clean(p.sku,100);
  if(normal(region)!=='global'||normal(section)!=='recharge'||!exactAmount(p,55))continue;
  const fields=Array.isArray(p.target_fields)?p.target_fields.slice(0,8).map(f=>clean(keyOf(f),64)).filter(Boolean):[];
  const schema=Array.isArray(p.target_schema)?p.target_schema.slice(0,8).map(f=>({key:clean(keyOf(f),64),type:clean(f?.type,40),format:clean(f?.format,40),minLength:clean(f?.min_length,12),maxLength:clean(f?.max_length,12)})):[];
  const amountInfo={};
  for(const key of ['amount','denomination','base_amount','bonus_amount','total_amount','diamonds','units','quantity']){const val=clean(p[key],40);if(val!==null)amountInfo[key]=val;}
  const candidate=exactAmount(p,55),compatible=mobileVerificationOffers([p],'1234567890','1234').length===1;
  const product={name,displayName,title,sku,productId:pid,family,familyName,region,section,stock:p.in_stock===true?'Disponible':p.in_stock===false?'Sin stock':'No informado',currency:clean(p.currency,10),price:clean(p.price,30),minQuantity:clean(p.min_quantity,16),maxQuantity:clean(p.max_quantity,16),requiresTarget:p.requires_target===true,fields,schema,amountInfo,candidate,compatible,sources:[source.label]};
  const k=JSON.stringify([pid,sku,name,displayName,title,region,section,fields,schema]);
  if(entries.has(k)){entries.get(k).sources.push(source.label);continue}
  entries.set(k,product);
 }
 const near55=p=>/\b(?:55|56|50)\b/.test([p.name,p.displayName,p.title].join(' '));
 const products=[...entries.values()].sort((a,b)=>Number(b.candidate)-Number(a.candidate)||Number(near55(b))-Number(near55(a))||Number(normal(b.region)==='global')-Number(normal(a.region)==='global')||(a.name||'').localeCompare(b.name||''));
 return {sources:results.map(({label,complete,status,rows})=>({label,complete,status,count:rows.length})),total:products.length,products:products.slice(0,250)};
}
