import {credential,read} from './hexz.js';
import {BLOOD_CATALOG_PATH,bloodPublicCatalog} from '../_lib/blood-strike-catalog.js';
import {bloodMode} from '../_lib/blood-strike-delivery.js';
export async function onRequestGet({request,env}){
 const reply=(body,status=200)=>Response.json({...body,salesEnabled:body.complete===true&&status===200&&bloodMode(env,false,930001)},{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
 const key=credential(env.HEXZ_API_KEY);
 if(key?.mode!=='live')return reply(bloodPublicCatalog(null),503);
 const cache=typeof caches!=='undefined'?caches.default:null;
 const cacheKey=new Request(new URL('/api/blood-strike-catalog?v=4',request.url).href);
 try{
  const cached=await cache?.match(cacheKey);
  if(cached)return reply(await cached.json());
 }catch{}
 try{
  const result=await read(key,BLOOD_CATALOG_PATH);
  const data=bloodPublicCatalog(result);
  if(!result.ok||!Array.isArray(result.data?.items))return reply(data,503);
  if(data.complete&&data.products.length)try{
   await cache?.put(cacheKey,Response.json(data,{headers:{'Cache-Control':'public,max-age=60'}}));
  }catch{}
  return reply(data);
 }catch{return reply(bloodPublicCatalog(null),503)}
}
