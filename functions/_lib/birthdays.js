import {getProfile} from './customer-profile.js';
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
const limaDay=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Lima',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).filter(x=>x.type!=='literal').reduce((o,x)=>(o[x.type]=x.value,o),{});
const iso=p=>p.year+'-'+p.month+'-'+p.day;
const leap=y=>y%4===0&&(y%100!==0||y%400===0);
function validDate(d,today){
 if(typeof d!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(d)||d<'1900-01-01'||d>today)return false;
 const x=new Date(d+'T00:00:00Z');return Number.isFinite(x.getTime())&&x.toISOString().slice(0,10)===d;
}
function isBirthday(d,p){return d&&(d.slice(5)===p.month+'-'+p.day||(d.slice(5)==='02-29'&&!leap(Number(p.year))&&p.month==='03'&&p.day==='01'))}
export async function ensureBirthdays(db){
 await db.batch([
 db.prepare("CREATE TABLE IF NOT EXISTS birthday_profiles (user_id TEXT PRIMARY KEY, birth_date TEXT NOT NULL, recorded_at INTEGER NOT NULL)"),
 db.prepare("CREATE TABLE IF NOT EXISTS birthday_claims (user_id TEXT NOT NULL, year INTEGER NOT NULL, birth_date TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('pending','approved','rejected','delivered')), prize TEXT, requested_at INTEGER NOT NULL, reviewed_at INTEGER, delivered_at INTEGER, PRIMARY KEY(user_id,year))")
 ]);
}
async function body(r){const raw=await r.text();if(raw.length>2048)throw Error('Solicitud demasiado larga');return JSON.parse(raw)}
export async function birthdayRoute(r,db,u,admin){
 if(!db)return json({error:'Base de datos no disponible'},503);
 if(!['GET','POST'].includes(r.method))return json({error:'Método no permitido'},405);
 await ensureBirthdays(db);
 const p=limaDay(),today=iso(p),year=Number(p.year);
 if(admin){
  if(r.method==='GET'){
   const q=new URL(r.url).searchParams,offset=Number(q.get('offset')||0);
   if(!Number.isSafeInteger(offset)||offset<0||offset>1000000)return json({error:'Paginación inválida'},400);
   const rows=await db.prepare("SELECT c.user_id,c.year,c.birth_date,c.status,c.prize,c.requested_at,a.alias,a.name FROM birthday_claims c LEFT JOIN customer_accounts a ON a.user_id=c.user_id ORDER BY CASE c.status WHEN 'pending' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END,c.requested_at DESC,c.user_id LIMIT 51 OFFSET ?").bind(offset).all();
   return json({claims:rows.results.slice(0,50),next:rows.results.length>50?offset+50:null});
  }
  let b;try{b=await body(r)}catch{return json({error:'Solicitud inválida'},400)}
  if(typeof b.userId!=='string'||!b.userId||b.userId.length>200||!Number.isInteger(b.year)||b.year<1900||b.year>year)return json({error:'Solicitud inválida'},400);
  let result;
  if(b.action==='approve'){
   const prize=typeof b.prize==='string'?b.prize.trim():'';
   if(b.verified!==true||!prize||prize.length>200)return json({error:'Verifica la fecha real y escribe el premio'},400);
   result=await db.prepare("UPDATE birthday_claims SET status='approved',prize=?,reviewed_at=? WHERE user_id=? AND year=? AND status='pending'").bind(prize,Date.now(),b.userId,b.year).run();
  }else if(b.action==='reject'){
   result=await db.prepare("UPDATE birthday_claims SET status='rejected',reviewed_at=? WHERE user_id=? AND year=? AND status='pending'").bind(Date.now(),b.userId,b.year).run();
  }else if(b.action==='deliver'){
   result=await db.prepare("UPDATE birthday_claims SET status='delivered',delivered_at=? WHERE user_id=? AND year=? AND status='approved'").bind(Date.now(),b.userId,b.year).run();
  }else return json({error:'Acción inválida'},400);
  return result.meta.changes===1?json({ok:true}):json({error:'La solicitud ya cambió de estado'},409);
 }
 if(!await getProfile(db,u.sub))return json({error:'Crea tu alias antes de registrar tu cumpleaños'},403);
 const stored=await db.prepare('SELECT birth_date FROM birthday_profiles WHERE user_id=?').bind(u.sub).first();
 const claim=await db.prepare('SELECT year,status,prize FROM birthday_claims WHERE user_id=? AND year=?').bind(u.sub,year).first();
 if(r.method==='GET')return json({birthDate:stored?.birth_date||null,today,year,eligible:!!isBirthday(stored?.birth_date,p)&&!claim,claim});
 let b;try{b=await body(r)}catch{return json({error:'Solicitud inválida'},400)}
 if(b.action==='register'){
  if(b.confirmed!==true||!validDate(b.birthDate,today))return json({error:'Ingresa y confirma tu fecha de nacimiento real'},400);
  const saved=await db.prepare('INSERT OR IGNORE INTO birthday_profiles(user_id,birth_date,recorded_at) VALUES(?,?,?)').bind(u.sub,b.birthDate,Date.now()).run();
  return saved.meta.changes===1?json({ok:true}):json({error:'Ya registraste tu fecha. Contacta al administrador si necesitas corregirla.'},409);
 }
 if(b.action==='claim'){
  if(!isBirthday(stored?.birth_date,p))return json({error:'Solo puedes solicitar el premio el día de tu cumpleaños (hora de Perú)'},403);
  const saved=await db.prepare("INSERT OR IGNORE INTO birthday_claims(user_id,year,birth_date,status,requested_at) VALUES(?,?,?,'pending',?)").bind(u.sub,year,stored.birth_date,Date.now()).run();
  return saved.meta.changes===1?json({ok:true}):json({error:'Ya solicitaste tu premio este año'},409);
 }
 return json({error:'Acción inválida'},400);
}
