import {robloxPilotProof,isPilotUsername,robloxPilotEnabled,PILOT_USERNAME} from './roblox-pilot-proof.js';
import {robloxCompletionChecks,robloxReferenceOK} from './roblox-completion.js';
import {credential,read} from '../api/hexz.js';
import {hexzSettings,hexzCost} from './hexz-diamonds.js';
import {selectRobloxOffer,lookupRoblox,lookupSupplierRoblox,combineRobloxIdentity,confirmRobloxOpenCloud} from '../api/roblox-player.js';
import {settleReferralRewards} from './referrals.js';
const products=[[100,360],[400,1350],[800,2620],[1500,4830],[2500,8050],[4500,14150]].map(([amount,cents],i)=>({id:910001+i,amount,cents,name:amount.toLocaleString('en-US')+' Robux'}));
export const robloxProduct=id=>products.find(p=>p.id===id)||null;
export const isRobloxId=id=>!!robloxProduct(id);
export const robloxId=amount=>products.find(p=>p.amount===amount)?.id??null;
// All configured products can enter checkout, subject to full recipient and supplier preflight.
export const robloxPilot=robloxPilotEnabled;
const units=v=>typeof v==='string'&&/^\d{1,8}\.\d{4}$/.test(v)?Number(v.replace('.','')):null;
export function robloxQuote(items,available,p,rate){
 const offer=selectRobloxOffer(items,p.amount),remote=offer&&items.find(x=>x.product_id===offer.id);
 if(!remote||remote.currency!=='USD'||remote.in_stock!==true||remote.min_quantity!==1||remote.max_quantity!==1)return null;
 const cost=hexzCost(remote.price,rate),usd=units(remote.price);
 if(!cost||!usd||!Number.isSafeInteger(available)||available<usd||cost>Math.floor(p.cents*.90))return null;
 return {pid:offer.id,field:offer.field,rate,cost};
}
export async function robloxSchema(db){
 await db.batch([db.prepare("CREATE TABLE IF NOT EXISTS roblox_orders(order_id TEXT PRIMARY KEY REFERENCES yape_orders(id),product_id INTEGER NOT NULL,hexz_product_id TEXT NOT NULL,target_field TEXT NOT NULL,account_id INTEGER NOT NULL,username TEXT NOT NULL,rate INTEGER NOT NULL,quoted_cent INTEGER NOT NULL)"),db.prepare("CREATE TABLE IF NOT EXISTS hexz_order_cost_basis(order_id TEXT PRIMARY KEY,rate INTEGER NOT NULL,quoted_cent INTEGER NOT NULL)")]);
}
export async function robloxMarket(env,p,rate){
 const key=credential(env.HEXZ_API_KEY);if(key?.mode!=='live')return null;
 const [cat,balance]=await Promise.all([read(key,'/api/v1/catalog?q=Roblox&region=GLOBAL&limit=200'),read(key,'/api/v1/balance')]);
 if(!cat.ok||!Array.isArray(cat.data?.items)||cat.data.pagination?.next_cursor||!balance.ok||balance.data?.currency!=='USD')return null;
 const q=robloxQuote(cat.data.items,units(balance.data.available_balance),p,rate);
 return q?{...q,key}:null;
}
// Do not turn a supplier's unsupported response into a successful verification.
export function robloxValidationMatches(v,profile){
 if(!v?.ok||v.data?.status!=='valid'||!profile?.identityConfirmed)return false;
 const target=v.data.player;
 if(!target)return true; // Exact requested username is independently confirmed by Roblox.
 const handle=target.username??target.user_name;
 if(handle!=null&&(typeof handle!=='string'||handle.toLowerCase()!==profile.username.toLowerCase()))return false;
 const raw=target.user_id??target.id;
 if(raw!=null&&String(raw)!==String(profile.id))return false;
 return ![target.name,target.displayName,target.display_name].some(n=>typeof n==='string'&&n.trim().toLowerCase()==='sandbox player');
}
export async function robloxPreflight(env,p,username,rate,{profile:knownProfile=null,allowLegacy=false,diagnostic=null}={}){
 const fail=reason=>{if(diagnostic)diagnostic.reason=reason;return null;};
 if(!p||!isRobloxId(p.id)||!/^[A-Za-z0-9_]{3,20}$/.test(username)||env.ROBLOX_CHECKOUT_ENABLED==='false')return null;
 try{
  const proof=allowLegacy&&p.id===910001&&isPilotUsername(username)?await robloxPilotProof(env.DB):null;
  let profile=knownProfile;
  if(!profile){
   try{profile=await lookupRoblox(username)}catch{
    const supplier=await lookupSupplierRoblox(env,username,p.amount);
    if(supplier?.explicitUsername&&Number.isSafeInteger(supplier.id)&&supplier.id>0)profile={...supplier,identityConfirmed:true};
   }
  }
  if(!profile||!Number.isSafeInteger(profile.id)||profile.id<=0||profile.username.toLowerCase()!==username.toLowerCase())return fail('PROFILE_UNCONFIRMED');
  const proven=!!proof&&profile.id===proof.account_id;
  if(!profile.identityConfirmed&&!proven)profile=await confirmRobloxOpenCloud(env,profile,username)||profile;
  if(!profile.identityConfirmed&&!proven){
   try{profile=combineRobloxIdentity(profile,await lookupSupplierRoblox(env,username,p.amount));}catch(e){return fail(e?.message==='supplier_validation_not_supported'?(env.ROBLOX_OPEN_CLOUD_KEY?'ROBLOX_IDENTITY_UNCONFIRMED':'ROBLOX_OPEN_CLOUD_KEY_REQUIRED'):'PROFILE_UNCONFIRMED');}
   if(!profile)return fail('PROFILE_UNCONFIRMED');
  }
  const q=await robloxMarket(env,p,rate??(await hexzSettings(env.DB)).rate);
  if(!q)return fail('HEXZ_OFFER_UNAVAILABLE');
  const v=await read(q.key,'/api/v1/player/validate',{product_id:q.pid,target_payload:{[q.field]:profile.username}});
  const unsupported=v.ok&&v.data?.status==='unverified'&&v.data?.reason==='not_supported';
  const legacy=unsupported&&proven&&q.pid===proof.product_id;
  const optionalEnabled=env.ROBLOX_ALLOW_UNSUPPORTED_VALIDATION===true||(typeof env.ROBLOX_ALLOW_UNSUPPORTED_VALIDATION==='string'&&env.ROBLOX_ALLOW_UNSUPPORTED_VALIDATION.trim().toLowerCase()==='true');
  // Require explicit merchant opt-in and official Open Cloud identity; never accept an invalid supplier response.
  if(unsupported&&!legacy){
   if(!optionalEnabled)return fail('ROBLOX_OPTIONAL_VALIDATION_DISABLED');
   if(!profile.openCloudConfirmed){
    const cloudDiagnostic={};
    const confirmed=await confirmRobloxOpenCloud(env,profile,username,fetch,cloudDiagnostic);
    if(!confirmed)return fail(cloudDiagnostic.reason||'ROBLOX_IDENTITY_UNCONFIRMED');
    profile=confirmed;
   }
  }
  const independent=unsupported&&optionalEnabled&&profile.identityConfirmed===true&&profile.openCloudConfirmed===true;
  if(!robloxValidationMatches(v,profile)&&!independent&&!legacy)return fail(unsupported?'HEXZ_VALIDATION_UNSUPPORTED':v.data?.status==='invalid'?'HEXZ_RECIPIENT_INVALID':'HEXZ_VALIDATION_UNCONFIRMED');
  return {...q,username:profile.username,accountId:profile.id,name:profile.identityConfirmed&&profile.name?profile.name:profile.username,supplierValidation:unsupported?'not_supported':'valid'};
 }catch{return fail('CHECK_UNAVAILABLE')}
}
const reply=(b,status=200)=>Response.json(b,{status,headers:{'Cache-Control':'no-store'}});
export async function dispatchRoblox(env,o){
 await robloxSchema(env.DB);
 const p=robloxProduct(o.product_id),snap=await env.DB.prepare('SELECT * FROM roblox_orders WHERE order_id=? AND product_id=?').bind(o.id,o.product_id).first();
 if(!p||!snap||o.cents!==p.cents||snap.username!==o.player_id)return reply({error:'Pedido Roblox no coincide con su registro.'},409);
 const prior=await env.DB.prepare('SELECT state FROM ciru_dispatch WHERE order_id=?').bind(o.id).first();
 if(prior)return reply({ok:true,state:prior.state});
 if(env.ROBLOX_CHECKOUT_ENABLED==='false')return reply({error:'Envíos Roblox pausados. Pedido conservado.'},409);
 const q=await robloxPreflight(env,p,snap.username,snap.rate,{allowLegacy:true});
 if(!q||q.pid!==snap.hexz_product_id||q.field!==snap.target_field||q.accountId!==snap.account_id||q.cost>snap.quoted_cent)return reply({error:'Recarga pendiente de comprobación. Pedido conservado.'},409);
 const ref='hexz-'+o.id;
 const [claim]=await env.DB.batch([
  env.DB.prepare("INSERT OR IGNORE INTO ciru_dispatch(order_id,reference,provider_id,quantity,state,updated) SELECT id,?,?,1,'sending',? FROM yape_orders WHERE id=? AND status='paid' AND payment_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM ciru_emergency_pause WHERE id=1 AND paused=1) AND NOT EXISTS(SELECT 1 FROM store_maintenance WHERE id=1 AND enabled=1)").bind(ref,'hexz:'+q.pid,Date.now(),o.id),
  env.DB.prepare("INSERT OR IGNORE INTO hexz_order_cost_basis(order_id,rate,quoted_cent) SELECT order_id,?,? FROM ciru_dispatch WHERE order_id=? AND reference=? AND changes()=1").bind(snap.rate,q.cost,o.id,ref)
 ]);
 if(claim.meta.changes!==1)return reply({error:'Pedido ya reclamado o envíos suspendidos.'},409);
 try{
  const r=await read(q.key,'/api/v1/orders',{items:[{catalog_item_id:q.pid,quantity:1,target_payload:{[q.field]:snap.username}}],note:ref,on_failure:'refund'},ref);
  const remote=r.data?.order;
  if(!r.ok||typeof remote?.id!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(remote.id))throw Error('uncertain');
  await env.DB.prepare("UPDATE ciru_dispatch SET state='submitted',remote_id=?,remote_state=?,updated=? WHERE order_id=? AND reference=? AND state='sending'").bind(remote.id,String(remote.status||'confirmed').slice(0,80),Date.now(),o.id,ref).run();
  return reply({ok:true,state:'submitted',reference:ref});
 }catch{
  await env.DB.prepare("UPDATE ciru_dispatch SET state='needs_review',updated=? WHERE order_id=? AND reference=? AND state='sending'").bind(Date.now(),o.id,ref).run();
  return reply({error:'Resultado incierto. No repetir sin reconciliar.'},502);
 }
}
export function robloxDeliveryState(remote,row){
 if(!remote||remote.id!==row.remote_id||!robloxReferenceOK(remote,row.reference))return 'needs_review';
 if(remote.status==='confirmed'||remote.status==='processing')return 'submitted';
 if(remote.status!=='completed')return 'needs_review';
 const item=Array.isArray(remote.items)&&remote.items.length===1?remote.items[0]:null;
 if(!Object.values(robloxCompletionChecks(remote,row.remote_id,row.provider_id.slice(5),row.reference)).every(Boolean))return 'needs_review';
 return 'delivered';
}
export async function syncRoblox(env,row,lease){
 const key=credential(env.HEXZ_API_KEY);if(key?.mode!=='live')throw Error('Supplier unavailable');
 const r=await read(key,'/api/v1/orders/'+encodeURIComponent(row.remote_id)),remote=r.data?.order;
 if(!r.ok||!remote||remote.id!==row.remote_id)throw Error('Remote order unavailable');
 let next=robloxDeliveryState(remote,row);
 if(row.state==='needs_review'||(row.state==='delivered'&&next!=='delivered'))next='needs_review';
 const basis=await env.DB.prepare('SELECT rate,quoted_cent FROM hexz_order_cost_basis WHERE order_id=?').bind(row.order_id).first();
 const cost=remote.currency==='USD'?hexzCost(remote.total_amount,basis?.rate):null;
 if(next==='delivered'&&(!cost||cost>basis.quoted_cent))next='needs_review';
 const statements=[env.DB.prepare('UPDATE ciru_dispatch SET state=?,remote_state=?,updated=? WHERE order_id=? AND reference=? AND remote_id=? AND updated=?').bind(next,String(remote.status||'unknown'),Date.now(),row.order_id,row.reference,row.remote_id,lease)];
 if(next==='delivered'){
  statements.push(env.DB.prepare("INSERT OR IGNORE INTO order_supplier_costs(order_id,cost_cent,recorded_at) SELECT order_id,?,? FROM ciru_dispatch WHERE order_id=? AND reference=? AND state='delivered' AND changes()=1").bind(cost,Date.now(),row.order_id,row.reference));
  statements.push(env.DB.prepare("UPDATE yape_orders SET status='delivered' WHERE id=? AND status='paid' AND payment_id IS NOT NULL AND EXISTS(SELECT 1 FROM ciru_dispatch d JOIN order_supplier_costs c ON c.order_id=d.order_id WHERE d.order_id=? AND d.reference=? AND d.state='delivered')").bind(row.order_id,row.order_id,row.reference));
 }else if(row.state==='delivered'&&next==='needs_review'){
  // Late partial delivery: retain the paid order and flag it for owner refund review.
  statements.push(env.DB.prepare("UPDATE yape_orders SET status='paid' WHERE id=? AND status='delivered' AND EXISTS(SELECT 1 FROM ciru_dispatch d WHERE d.order_id=? AND d.state='needs_review')").bind(row.order_id,row.order_id));
 }
 const [updated]=await env.DB.batch(statements);
 if(next==='delivered'&&row.state!=='delivered'&&updated.meta.changes===1)await settleReferralRewards(env.DB,row.order_id);
 return {state:next,remoteState:remote.status,checked:updated.meta.changes===1};
}
