import {credential,read} from './hexz.js';
// Read only. Never expose wholesale pricing, stock counts, supplier identifiers or keys.
export async function onRequestGet({request,env}){
 const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':status===200?'public,max-age=60':'no-store','X-Content-Type-Options':'nosniff'}});
 const url=new URL(request.url);
 if(url.searchParams.get('game')!=='super-sus')return reply({error:'Juego no disponible'},404);
 const key=credential(env.HEXZ_API_KEY);
 if(key?.mode!=='live')return reply({error:'Catálogo temporalmente no disponible'},503);
 const cache=typeof caches!=='undefined'?caches.default:null;
 const cacheKey=new Request(url.origin+'/api/game-catalog?game=super-sus');
 try{
 const cached=await cache?.match(cacheKey);if(cached)return cached;
 const result=await read(key,'/api/v1/catalog?q=Super%20Sus&limit=200');
 if(!result.ok||!Array.isArray(result.data?.items))return reply({error:'Catálogo temporalmente no disponible'},503);
 const products=result.data.items.filter(p=>typeof p.name==='string'&&/\bsuper\s*sus\b/i.test(p.name)&&p.name.length<=180&&typeof p.region==='string'&&p.region.length<=60).map(p=>({name:p.name,region:p.region,available:p.in_stock===true}));
 const unique=[...new Map(products.map(p=>[p.name+'|'+p.region,p])).values()];
 const response=reply({game:'super-sus',products:unique,complete:!result.data.pagination?.next_cursor,checkoutEnabled:false});
 try{await cache?.put(cacheKey,response.clone())}catch{}
 return response;
 }catch{return reply({error:'Catálogo temporalmente no disponible'},503)}
}
