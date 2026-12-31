import {publicMonthlyRanking} from '../_lib/public-ranking.js';

export async function onRequest({request,env}){
 const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
 if(request.method!=='GET')return json({error:'Método no permitido.'},405);
 if(!env.DB||!env.ADMIN_EMAIL)return json({error:'Ranking temporalmente no disponible.'},503);
 try{return json(await publicMonthlyRanking(env.DB,env.ADMIN_EMAIL,new URL(request.url).searchParams.get('month')))}
 catch(e){if(e.status===400)return json({error:e.message},400);console.error('Public monthly ranking unavailable',e?.name);return json({error:'No se pudo consultar el ranking. Intenta de nuevo.'},503)}
}
