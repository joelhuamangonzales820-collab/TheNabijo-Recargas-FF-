// Historical owner proof is retained for already paid orders; new sales require supplier validation.
export const PILOT_USERNAME='Nathanael_2203';
export const isPilotUsername=u=>typeof u==='string'&&u.toLowerCase()===PILOT_USERNAME.toLowerCase();
export async function robloxPilotProof(db){
 try{
  const p=await db.prepare("SELECT product_id,account_id,remote_id FROM roblox_owner_pilot WHERE id='roblox-owner-pilot-100-v1' AND state='completed'").first();
  return p&&Number.isSafeInteger(p.account_id)&&p.account_id>0&&typeof p.remote_id==='string'&&p.remote_id&&typeof p.product_id==='string'&&p.product_id?p:null;
 }catch{return null}
}
export const robloxPilotEnabled=(env,owner,id)=>Number.isSafeInteger(id)&&id>=910001&&id<=910006&&env.ROBLOX_CHECKOUT_ENABLED!=='false'&&env.YAPE_CHECKOUT_ENABLED==='true'&&env.YAPE_AUTO_ENABLED!=='false'&&typeof env.YAPE_WEBHOOK_SECRET==='string'&&env.YAPE_WEBHOOK_SECRET.length>=32;
