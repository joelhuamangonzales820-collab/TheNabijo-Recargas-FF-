import {superSusRetail} from '../_lib/super-sus-retail.js';
import {credential,read} from './hexz.js';
// Read only. Never expose wholesale pricing, stock counts, supplier identifiers or keys.
export async function onRequestGet({request,env}){
 const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':status===200?'public,max-age=60':'no-store','X-Content-Type-Options':'nosniff'}});
 const url=new URL(request.url);
 if(url.searchParams.get('game')!=='super-sus')return reply({error:'Juego no disponible'},404);
 const key=credential(env.HEXZ_API_KEY);
 if(key?.mode!=='live')return reply({game:'super-sus',products:superSusRetail([]),complete:false,checkoutEnabled:false});
 const cache=typeof caches!=='undefined'?caches.default:null;
 const cacheKey=new Request(url.origin+'/api/game-catalog?game=super-sus&retail=v2');
 try{
 const cached=await cache?.match(cacheKey);if(cached)return cached;
 const result=await read(key,'/api/v1/catalog?q=Super%20Sus&limit=200');
 const items=result.ok&&Array.isArray(result.data?.items)?result.data.items:[];
 const response=reply({game:'super-sus',products:superSusRetail(items),complete:result.ok&&Array.isArray(result.data?.items)&&!result.data.pagination?.next_cursor,checkoutEnabled:false});
 try{await cache?.put(cacheKey,response.clone())}catch{}
 return response;
 }catch{return reply({game:'super-sus',products:superSusRetail([]),complete:false,checkoutEnabled:false})}
}
