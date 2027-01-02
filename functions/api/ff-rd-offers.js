// Read-only personalized promotion lookup. Never creates orders, changes prices, or purchases a plan.
const BASE='https://cirustore-api.cirustore-api.workers.dev/v1/ofertas';
const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
// Owner-confirmed retail prices, in PEN cents. Supplier eligibility and discount remain authoritative.
const RD_PRICES=Object.freeze({110:250,341:800,572:1300,1166:2400,2398:4400,6160:10000});
const cleanOffers=values=>{
 const found=new Map();
 if(!Array.isArray(values))return [];
 for(const value of values){
  if(value?.descuento!==50||!Number.isSafeInteger(value.diamantes)||!Object.hasOwn(RD_PRICES,value.diamantes))continue;
  if(!found.has(value.diamantes))found.set(value.diamantes,{diamantes:value.diamantes,descuento:50,precioCent:RD_PRICES[value.diamantes],nombre:typeof value.nombre==='string'?value.nombre.slice(0,100):value.diamantes+' Diamantes'});
 }
 return [...found.values()].sort((a,b)=>a.diamantes-b.diamantes).slice(0,30);
};
export async function onRequestPost({request,env}){
 if(request.headers.get('Origin')!==new URL(request.url).origin)return reply({ok:false,error:'Acceso restringido.'},403);
 if(!env.DB||!env.CIRU_API_KEY)return reply({ok:false,error:'Promociones temporalmente no disponibles.'},503);
 let controller,timer;
 try{
  const {playerId}=await request.json();
  if(typeof playerId!=='string'||!/^\d{5,20}$/.test(playerId))return reply({ok:false,error:'ID inválido.'},400);
  const db=env.DB,now=Date.now();
  await db.prepare('CREATE TABLE IF NOT EXISTS player_cache (id TEXT PRIMARY KEY, data TEXT NOT NULL, expires INTEGER NOT NULL)').run();
  const record=await db.prepare('SELECT data FROM player_cache WHERE id=? AND expires>?').bind(playerId,now).first();
  if(!record)return reply({ok:false,error:'Verifica tu cuenta de Free Fire primero.'},409);
  const player=JSON.parse(record.data);
  if(player.valido!==true||typeof player.nickname!=='string'||!player.nickname.trim())return reply({ok:false,error:'Verifica tu cuenta primero.'},409);
  await db.batch([
   db.prepare('CREATE TABLE IF NOT EXISTS ff_rd_offer_cache (id TEXT PRIMARY KEY, data TEXT NOT NULL, expires INTEGER NOT NULL)'),
   db.prepare('CREATE TABLE IF NOT EXISTS ff_rd_offer_limits (scope TEXT NOT NULL, bucket INTEGER NOT NULL, hits INTEGER NOT NULL, PRIMARY KEY(scope,bucket))')
  ]);
  const cached=await db.prepare('SELECT data FROM ff_rd_offer_cache WHERE id=? AND expires>?').bind(playerId,now).first();
  if(cached)return reply({ok:true,playerId,ofertas:cleanOffers(JSON.parse(cached.data))});
  // Rate-limit uncached calls. The provider has a separately purchased plan whose limits are authoritative.
  const minute=Math.floor(now/60000),peruDay=Math.floor((now-5*60*60000)/86400000);
  const ip=request.headers.get('CF-Connecting-IP')||'unknown';
  const capValue=Number(env.FF_RD_DAILY_LIMIT??1000),cap=Number.isSafeInteger(capValue)&&capValue>=1&&capValue<=30000?capValue:1000;
  const increment='INSERT INTO ff_rd_offer_limits(scope,bucket,hits) VALUES(?,?,1) ON CONFLICT(scope,bucket) DO UPDATE SET hits=hits+1 WHERE hits<? RETURNING hits';
  if(!await db.prepare(increment).bind('ip:'+ip,minute,4).first())return reply({ok:false,error:'Espera un minuto antes de consultar otra promoción.'},429);
  if(!await db.prepare(increment).bind('daily',peruDay,cap).first())return reply({ok:false,error:'Consultas agotadas hoy.'},429);
  controller=new AbortController();timer=setTimeout(()=>controller.abort(),12000);
  const response=await fetch(BASE,{method:'POST',headers:{'Content-Type':'application/json','X-API-Key':env.CIRU_API_KEY},body:JSON.stringify({playerId}),signal:controller.signal,redirect:'manual'});
  if(response.status===403||response.status===401)return reply({ok:false,error:'Promociones temporalmente no disponibles.'},503);
  if(response.status===429)return reply({ok:false,error:'Límite de consultas alcanzado. Intenta más tarde.'},429);
  if(!response.ok)return reply({ok:false,error:'No se pudo consultar las promociones.'},502);
  const data=await response.json();
  if(data?.ok!==true||String(data.playerId)!==playerId||typeof data.hayOfertas!=='boolean'||!Array.isArray(data.ofertas))return reply({ok:false,error:'No se pudieron confirmar las promociones.'},502);
  const ofertas=data.hayOfertas?cleanOffers(data.ofertas):[];
  await db.batch([
   db.prepare('INSERT INTO ff_rd_offer_cache(id,data,expires) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data,expires=excluded.expires').bind(playerId,JSON.stringify(ofertas),now+120000),
   db.prepare('DELETE FROM ff_rd_offer_cache WHERE expires<=?').bind(now),
   db.prepare("DELETE FROM ff_rd_offer_limits WHERE (scope!='daily' AND bucket<?) OR (scope='daily' AND bucket<?)").bind(minute-10,peruDay-2)
  ]);
  return reply({ok:true,playerId,ofertas});
 }catch{return reply({ok:false,error:'No se pudieron consultar las promociones.'},503)}
 finally{if(timer)clearTimeout(timer)}
}
