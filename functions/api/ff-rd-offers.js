// Read-only personalized promotion lookup. Never creates orders, changes prices, or purchases a plan.
import {rdByAmount,RD_CACHE_SCHEMA,RD_PURCHASED_SQL,RD_PURCHASED_INDEX} from '../_lib/ff-rd.js';
const BASE='https://cirustore-api.cirustore-api.workers.dev/v1/ofertas';
const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const error=(code,error,status)=>reply({ok:false,code,error},status);
const cleanOffers=values=>{
 const found=new Map();
 if(!Array.isArray(values))return [];
 for(const value of values){
  const amount=typeof value?.diamantes==='string'&&/^\d+$/.test(value.diamantes)?Number(value.diamantes):value?.diamantes;
  const product=rdByAmount(amount);
  if((value?.descuento!==50&&value?.descuento!=='50')||!product)continue;
  if(!found.has(amount))found.set(amount,{productId:product.id,diamantes:product.diamantes,descuento:50,precioCent:product.cents,nombre:typeof value.nombre==='string'?value.nombre.slice(0,100):value.diamantes+' Diamantes'});
 }
 return [...found.values()].sort((a,b)=>a.diamantes-b.diamantes).slice(0,30);
};
const excludePurchased=(offers,rows)=>{const consumed=new Set((rows||[]).map(row=>row.product_id));return offers.filter(o=>!consumed.has(o.productId))};
export async function onRequestPost({request,env}){
 if(request.headers.get('Origin')!==new URL(request.url).origin)return error('RD_ORIGIN','Acceso restringido.',403);
 if(!env.DB)return error('RD_STORAGE','Promociones temporalmente no disponibles.',503);
 const apiKey=env.CIRU_RD_API_KEY||env.CIRU_API_KEY;
 if(!apiKey)return error('RD_CONFIG','Promociones temporalmente no disponibles.',503);
 let controller,timer,stage='validation';
 try{
  const {playerId}=await request.json();
  if(typeof playerId!=='string'||!/^\d{5,20}$/.test(playerId))return reply({ok:false,error:'ID inválido.'},400);
  const db=env.DB,now=Date.now();stage='storage';
  // D1 performs the verified-profile, cache and consumed-promotion reads in one round trip.
  const [, , , , , verification,cachedResult,purchased]=await db.batch([
   db.prepare('CREATE TABLE IF NOT EXISTS player_cache (id TEXT PRIMARY KEY, data TEXT NOT NULL, expires INTEGER NOT NULL)'),
   db.prepare(RD_CACHE_SCHEMA),
   db.prepare('CREATE TABLE IF NOT EXISTS ff_rd_offer_limits (scope TEXT NOT NULL, bucket INTEGER NOT NULL, hits INTEGER NOT NULL, PRIMARY KEY(scope,bucket))'),
   db.prepare("CREATE TABLE IF NOT EXISTS yape_orders (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, product_id INTEGER NOT NULL, product_name TEXT NOT NULL, player_id TEXT NOT NULL, nickname TEXT NOT NULL, cents INTEGER NOT NULL, created INTEGER NOT NULL, expires INTEGER NOT NULL, code TEXT, submitted INTEGER, status TEXT NOT NULL DEFAULT 'awaiting', payment_id TEXT UNIQUE, bank_ref TEXT UNIQUE)"),
   db.prepare(RD_PURCHASED_INDEX),
   db.prepare('SELECT data FROM player_cache WHERE id=? AND expires>?').bind(playerId,now),
   db.prepare('SELECT data FROM ff_rd_offer_cache WHERE id=? AND expires>?').bind(playerId,now),
   db.prepare(RD_PURCHASED_SQL).bind(playerId)
  ]);
  const record=verification.results?.[0];
  if(!record)return error('RD_VERIFY','Verifica tu cuenta de Free Fire primero.',409);
  const player=JSON.parse(record.data);
  if(player.valido!==true||typeof player.nickname!=='string'||!player.nickname.trim())return error('RD_VERIFY','Verifica tu cuenta primero.',409);
  const cached=cachedResult.results?.[0];
  if(cached)return reply({ok:true,playerId,ofertas:excludePurchased(cleanOffers(JSON.parse(cached.data)),purchased.results)});
  // Rate-limit uncached calls. The provider has a separately purchased plan whose limits are authoritative.
  const minute=Math.floor(now/60000),peruDay=Math.floor((now-5*60*60000)/86400000);
  const ip=request.headers.get('CF-Connecting-IP')||'unknown';
  const capValue=Number(env.FF_RD_DAILY_LIMIT??1000),cap=Number.isSafeInteger(capValue)&&capValue>=1&&capValue<=30000?capValue:1000;
  const increment='INSERT INTO ff_rd_offer_limits(scope,bucket,hits) VALUES(?,?,1) ON CONFLICT(scope,bucket) DO UPDATE SET hits=hits+1 WHERE hits<? RETURNING hits';
  if(!await db.prepare(increment).bind('ip:'+ip,minute,4).first())return error('RD_LOCAL_RATE','Espera un minuto antes de consultar otra promoción.',429);
  if(!await db.prepare(increment).bind('daily',peruDay,cap).first())return error('RD_DAILY_LIMIT','Consultas agotadas hoy.',429);
  stage='provider';controller=new AbortController();timer=setTimeout(()=>controller.abort(),25000);
  const response=await fetch(BASE,{method:'POST',headers:{'Content-Type':'application/json','X-API-Key':apiKey},body:JSON.stringify({playerId}),signal:controller.signal,redirect:'manual'});
  // Distinguish permission/plan, quota and provider failures without exposing keys or provider payloads.
  if(response.status===403)return error('RD_PROVIDER_403','El proveedor no autorizó la consulta de promociones.',503);
  if(response.status===401)return error('RD_PROVIDER_401','El servicio de promociones no está autorizado.',503);
  if(response.status===429)return error('RD_PROVIDER_LIMIT','Límite de consultas alcanzado. Intenta más tarde.',429);
  if(response.status===404||response.status===405)return error('RD_PROVIDER_ROUTE','El servicio de promociones no está disponible.',502);
  if(!response.ok)return error('RD_PROVIDER_HTTP','El proveedor no pudo consultar las promociones.',502);
  stage='payload';const data=await response.json();
  if(data?.ok!==true||String(data.playerId)!==playerId||typeof data.hayOfertas!=='boolean'||(data.hayOfertas&&!Array.isArray(data.ofertas)))return error('RD_PROVIDER_PAYLOAD','La respuesta del proveedor no permitió confirmar las promociones.',502);
  const ofertas=data.hayOfertas?cleanOffers(data.ofertas):[];
  stage='storage';const [,,,latestPurchased]=await db.batch([
   db.prepare('INSERT INTO ff_rd_offer_cache(id,data,expires) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data,expires=excluded.expires').bind(playerId,JSON.stringify(ofertas),Date.now()+120000),
   db.prepare('DELETE FROM ff_rd_offer_cache WHERE expires<=?').bind(now),
   db.prepare("DELETE FROM ff_rd_offer_limits WHERE (scope!='daily' AND bucket<?) OR (scope='daily' AND bucket<?)").bind(minute-10,peruDay-2),
   db.prepare(RD_PURCHASED_SQL).bind(playerId)
  ]);
  return reply({ok:true,playerId,ofertas:excludePurchased(ofertas,latestPurchased.results)});
 }catch(e){const code=e?.name==='AbortError'?'RD_TIMEOUT':stage==='storage'?'RD_STORAGE':stage==='payload'?'RD_PROVIDER_PAYLOAD':'RD_CONNECTION';console.warn('RD offer lookup failed',code,e?.name||'Error');return error(code,'No se pudieron consultar las promociones.',503)}
 finally{if(timer)clearTimeout(timer)}
}
