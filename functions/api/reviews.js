export async function onRequestGet({request,env}){
 const reply=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
 if(!env.DB)return reply({error:'Valoraciones no disponibles'},503);
 try{
  const exists=await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('order_ratings','yape_orders','review_publication')").all();
  if(!exists.results.some(r=>r.name==='order_ratings')||!exists.results.some(r=>r.name==='yape_orders'))return reply({average:null,total:0,reviews:[],next:null});
  const q=new URL(request.url).searchParams,offset=Number(q.get('offset')||'0');
  if(!Number.isSafeInteger(offset)||offset<0||offset>1000000)return reply({error:'Paginación inválida'},400);
  const result=await env.DB.batch([
   env.DB.prepare("SELECT AVG(r.stars) AS average, COUNT(*) AS total FROM order_ratings r JOIN yape_orders o ON o.id=r.order_id WHERE o.status='delivered'"),
   exists.results.some(r=>r.name==='review_publication')?env.DB.prepare("SELECT r.stars,r.comment,r.rated_at FROM order_ratings r JOIN yape_orders o ON o.id=r.order_id JOIN review_publication p ON p.order_id=r.order_id WHERE o.status='delivered' AND p.visible=1 AND r.comment<>'' ORDER BY r.rated_at DESC,r.order_id DESC LIMIT 13 OFFSET ?").bind(offset):env.DB.prepare('SELECT 1 WHERE 0')
  ]);
  const summary=result[0].results[0],rows=result[1].results;
  return reply({average:summary.average,total:summary.total,reviews:rows.slice(0,12),next:rows.length>12?offset+12:null});
 }catch(e){console.error('Public ratings unavailable',e?.name);return reply({error:'Valoraciones no disponibles'},503)}
}
