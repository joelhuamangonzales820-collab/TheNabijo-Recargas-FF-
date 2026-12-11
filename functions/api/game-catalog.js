import {robloxAgeGroup,robuxAmount} from '../_lib/roblox-age.js';
import {robloxPilotEnabled} from '../_lib/roblox-pilot-proof.js';
import {selectRobloxOffer} from './roblox-player.js';
import {superSusRetail} from '../_lib/super-sus-retail.js';
import {susStockState,applySusStock} from '../_lib/super-sus-stock.js';
import {susMode} from '../_lib/super-sus-delivery.js';
import {credential,read} from './hexz.js';
// Cache only supplier availability, never the current manual pause flags.
export async function onRequestGet({request,env}){
 const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
 const url=new URL(request.url);
 if(url.searchParams.get('game')==='roblox'){
 const key=credential(env.HEXZ_API_KEY);
 const retail=new Map([[100,360],[400,1350],[800,2620],[1500,4830],[2500,8050],[4500,14150]]);
 const preview=[...retail].map(([amount,cents])=>({name:amount.toLocaleString('en-US')+' Robux',amount,region:'GLOBAL',available:false,confirmed:false,cents}));
 const empty={game:'roblox',products:preview,complete:false,checkoutEnabled:false};
 if(key?.mode!=='live')return reply(empty);
 try{
 const result=await read(key,'/api/v1/catalog?q=Roblox&region=GLOBAL&limit=200');
 const items=result.ok&&Array.isArray(result.data?.items)?result.data.items:[];
 const byAmount=new Map();
 for(const p of items){
 if(!p||typeof p.name!=='string'||p.name.length>160||!p.name.trim())continue;
 if(String(p.family_id||'').toLowerCase()!=='roblox'&&String(p.family_name||'').trim().toLowerCase()!=='roblox')continue;
 if(p.region!=='GLOBAL'||typeof p.section!=='string'||p.section.length>60)continue;
 if(robloxAgeGroup(p.name,p.section)!=='18plus')continue;
 const amount=robuxAmount(p.name);if(amount===null||!retail.has(amount)||p.section!=='recharge')continue;
 const prior=byAmount.get(amount);
 // Duplicate supplier offers are display-only; no automatic selection for payment.
 byAmount.set(amount,{name:amount.toLocaleString('en-US')+' Robux',amount,region:'GLOBAL',available:!!selectRobloxOffer(items,amount)&&p.in_stock===true&&p.product_id===selectRobloxOffer(items,amount).id||prior?.available===true,confirmed:true,cents:retail.get(amount)??null});
 }
 // Owner-requested denominations remain visible as unconfirmed if Hexz does not return an eligible match.
 for(const p of preview)if(!byAmount.has(p.amount))byAmount.set(p.amount,p);
 const products=[...byAmount.values()].sort((a,b)=>a.amount-b.amount).map(p=>({...p,checkoutEnabled:p.available&&robloxPilotEnabled(env,false,910001+[100,400,800,1500,2500,4500].indexOf(p.amount))}));
 return reply({...empty,products,checkoutEnabled:products.some(p=>p.checkoutEnabled),complete:result.ok&&Array.isArray(result.data?.items)&&!result.data.pagination?.next_cursor});
 }catch{return reply(empty)}
 }
 if(url.searchParams.get('game')!=='super-sus')return reply({error:'Juego no disponible'},404);
 try{
 const key=credential(env.HEXZ_API_KEY);
 let data={game:'super-sus',products:superSusRetail([]),complete:false,checkoutEnabled:false};
 if(key?.mode==='live'){
  const cache=typeof caches!=='undefined'?caches.default:null;
  const cacheKey=new Request(url.origin+'/api/game-catalog?game=super-sus&retail=v5');
  try{
   const cached=await cache?.match(cacheKey);
   if(cached)data=await cached.json();
   else{
    const result=await read(key,'/api/v1/catalog?q=Super%20Sus&limit=200');
    data.products=superSusRetail(result.ok&&Array.isArray(result.data?.items)?result.data.items:[]);
    data.complete=result.ok&&Array.isArray(result.data?.items)&&!result.data.pagination?.next_cursor;
    if(data.complete)try{await cache?.put(cacheKey,Response.json(data,{headers:{'Cache-Control':'public,max-age=60'}}))}catch{}
   }
  }catch{}
 }
 const paused=await susStockState(env.DB);
 const products=await Promise.all(applySusStock(data.products,paused).map(async p=>({...p,checkoutEnabled:await susMode(env,false,p.id)})));
 return reply({...data,checkoutEnabled:products.some(p=>p.checkoutEnabled&&p.available&&!p.stockPaused),products});
 }catch{return reply({error:'No se pudo verificar mantenimiento de Super Sus.'},503)}
}
