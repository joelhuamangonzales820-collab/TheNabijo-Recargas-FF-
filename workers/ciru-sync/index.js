// Independent Cloudflare cron; no browser or Yape payment credential. Only previously paid queued orders can be recovered by the authenticated endpoint.
export default {
 async scheduled(_event,env,ctx){
  ctx.waitUntil((async()=>{
   if(typeof env.CIRU_SYNC_SECRET!=='string'||env.CIRU_SYNC_SECRET.length<32)throw Error('CIRU_SYNC_SECRET is required');
   const r=await fetch('https://thenabijo.pages.dev/api/ciru-sync',{method:'POST',headers:{'X-Ciru-Sync-Secret':env.CIRU_SYNC_SECRET},redirect:'manual',signal:AbortSignal.timeout(110000)});
   if(!r.ok)throw Error('Delivery reconciliation returned HTTP '+r.status);
   const j=await r.json();if(j.ok!==true)throw Error('Delivery reconciliation not confirmed');
   console.log('Delivery reconciliation completed', {checked:j.checked||0,delivered:j.delivered||0,recoveryAttempted:j.recoveryAttempted||0,skipped:j.skipped===true});
  })());
 },
 fetch(){return new Response('Not found',{status:404})}
};
