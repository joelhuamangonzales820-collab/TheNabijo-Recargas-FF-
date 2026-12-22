// Shared reference rate for public estimates and exact Binance checkout quotes.
export const BINANCE_MULTIPLIER=1.02;
const TTL=5*60*1000;
let cached=null,pending=null;
export function validRate(x,now=Date.now()){
 const observed=Date.parse(x?.date+'T00:00:00Z');
 return x?.base==='USD'&&x.quote==='PEN'&&Number.isFinite(x.rate)&&x.rate>=1&&x.rate<=10&&/^\d{4}-\d{2}-\d{2}$/.test(x.date)&&Number.isFinite(observed)&&observed<=now+86400000&&now-observed<=7*86400000;
}
export function binanceMinor(cents,rate){
 if(!Number.isSafeInteger(cents)||cents<=0||!Number.isFinite(rate)||rate<1||rate>10)throw Error('Invalid price or rate');
 const minor=Math.ceil(cents*BINANCE_MULTIPLIER/rate);
 if(!Number.isSafeInteger(minor)||minor<=0)throw Error('Invalid quote');
 return minor;
}
export async function currentRate(){
 if(cached&&cached.expires>Date.now())return cached.fx;
 if(pending)return pending;
 pending=(async()=>{
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),10000);
  try{
   const response=await fetch('https://api.frankfurter.dev/v2/rate/usd/pen',{headers:{Accept:'application/json'},redirect:'manual',signal:controller.signal});
   if(!response.ok)throw Error('FX unavailable');
   const x=await response.json();
   if(!validRate(x))throw Error('Invalid or stale FX');
   const fx={rate:x.rate,date:x.date};cached={fx,expires:Date.now()+TTL};return fx;
  }finally{clearTimeout(timer)}
 })();
 try{return await pending}finally{pending=null}
}
