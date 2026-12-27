// Observations from the authenticated phone bridge are diagnostic only.
export function parseBankNotification(message){
 if(typeof message!=='string'||message.length>4000)return null;
 const text=message.normalize('NFC').trim().replace(/\s+/g,' ').replace(/^Confirmaci[oó]n de Pago\s*[:·-]?\s*/i,'').replace(/^Yape!\s*/i,'');
 // Never route a normal Yape security-code payment into the bank observations.
 if(/c[oó]d(?:igo)?\.?\s+de\s+seguridad/i.test(text))return null;
 const m=text.match(/^([\p{L}\p{M} .'’*\-]{3,120})\s+te envi[oó] un pago por S\/\s*(\d{1,7})(?:[.,](\d{1,2}))?\s*\.?$/iu);
 if(!m)return null;
 const sender=m[1].trim(),cents=Number(m[2])*100+Number((m[3]||'').padEnd(2,'0'));
 if(!Number.isSafeInteger(cents)||cents<=0)return null;
 return {sender,cents};
}
export function extractBankNotification(raw,contentType){
 if(contentType.toLowerCase().includes('application/json')){
  try{return parseBankNotification(JSON.parse(raw)?.message)}catch{return null}
 }
 return parseBankNotification(raw);
}
export async function bankObservationSchema(db){
 await db.batch([
  db.prepare("CREATE TABLE IF NOT EXISTS bank_notification_observations(id TEXT PRIMARY KEY,sender TEXT NOT NULL,cents INTEGER NOT NULL CHECK(cents>0),first_seen INTEGER NOT NULL,last_seen INTEGER NOT NULL,seen_count INTEGER NOT NULL CHECK(seen_count>0))"),
  db.prepare("CREATE INDEX IF NOT EXISTS bank_notification_observations_recent ON bank_notification_observations(last_seen)")
 ]);
}
export async function recordBankObservation(db,observation,hash,now=Date.now()){
 await bankObservationSchema(db);
 const key=Array.from(await hash(observation.sender.toUpperCase()+'|'+observation.cents),x=>x.toString(16).padStart(2,'0')).join('');
 // Identical notifications may be retries OR distinct equal-amount transfers.
 // Aggregate, never treat the count or receipt time as a unique bank transaction.
 await db.batch([
  db.prepare("INSERT INTO bank_notification_observations(id,sender,cents,first_seen,last_seen,seen_count) VALUES(?,?,?,?,?,1) ON CONFLICT(id) DO UPDATE SET last_seen=MAX(last_seen,excluded.last_seen),seen_count=seen_count+1").bind(key,observation.sender,observation.cents,now,now),
  db.prepare("DELETE FROM bank_notification_observations WHERE id IN (SELECT id FROM bank_notification_observations WHERE last_seen<? LIMIT 100)").bind(now-7*86400000)
 ]);
 return {ok:true,mode:'bank_observation',amountCent:observation.cents,verified:false};
}
