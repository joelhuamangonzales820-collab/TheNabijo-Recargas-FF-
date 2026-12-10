// Server-only Hexz direct diamond adapter. Never use sandbox keys for live sales.
const BASE='https://distribution.hexzrecargas.com';
const encoder=new TextEncoder();
const hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');
export function hexzConfigured(env){
 return env.HEXZ_DIAMONDS_ENABLED==='true'&&/^hxd_live_[A-Za-z0-9_-]+_[A-Za-z0-9_-]{43}$/.test(env.HEXZ_API_KEY||'')&&/^[1-9][0-9]{0,3}$/.test(String(env.HEXZ_PEN_CENTS_PER_USD||''));
}
export function usdUnits(value){
 if(typeof value!=='string'||!/^\d{1,9}\.\d{4}$/.test(value))throw Error('Importe Hexz inválido');
 return BigInt(value.replace('.',''));
}
export function usdToPenCent(value,rate){
 if(!Number.isSafeInteger(rate)||rate<=0||rate>9999)throw Error('Tipo de cambio inválido');
 const v=(usdUnits(value)*BigInt(rate)+9999n)/10000n;
 if(v>BigInt(Number.MAX_SAFE_INTEGER))throw Error('Importe fuera de rango');
 return Number(v);
}
export async function hexzRequest(env,method,path,body,idem){
 const key=env.HEXZ_API_KEY||'';
 if(!/^hxd_(live|test)_[A-Za-z0-9_-]+_[A-Za-z0-9_-]{43}$/.test(key))throw Error('Llave Hexz inválida');
 if(!path.startsWith('/api/v1/'))throw Error('Ruta Hexz inválida');
 const raw=body===undefined?'':JSON.stringify(body),ts=String(Math.floor(Date.now()/1000)),nonce=crypto.randomUUID().replace(/-/g,'');
 const digest=hex(await crypto.subtle.digest('SHA-256',encoder.encode(raw)));
 const secret=key.slice(-43),keyId=key.slice(0,-44);
 const hmac=await crypto.subtle.importKey('raw',encoder.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const sig=hex(await crypto.subtle.sign('HMAC',hmac,encoder.encode([ts,nonce,method,path,digest].join('\n'))));
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),method==='GET'?6000:20000);
 try{
 const response=await fetch(BASE+path,{method,redirect:'error',signal:controller.signal,headers:{'Content-Type':'application/json','X-Hexz-Key':keyId,'X-Hexz-Timestamp':ts,'X-Hexz-Nonce':nonce,'X-Hexz-Signature':sig,...(idem?{'Idempotency-Key':idem}:{})},body:raw||undefined});
 const data=await response.json();
 if(!response.ok){const e=Error('Hexz HTTP '+response.status);e.status=response.status;e.code=data?.error?.code;throw e}
 return data;
 }finally{clearTimeout(timer)}
}
export async function hexzBalance(env){
 const a=await hexzRequest(env,'GET','/api/v1/balance');
 if(a.currency!=='USD')throw Error('Moneda Hexz no admitida');
 return /^-/.test(a.available_balance)?0n:usdUnits(a.available_balance);
}
export async function hexzCatalog(env){
 const items=[],seen=new Set();let cursor=null;
 do{
 const path='/api/v1/catalog?family=free-fire&region=LATAM&section=recharge&limit=200'+(cursor?'&cursor='+encodeURIComponent(cursor):'');
 const data=await hexzRequest(env,'GET',path);
 if(!Array.isArray(data.items))throw Error('Catálogo Hexz inválido');
 items.push(...data.items);cursor=data.pagination?.next_cursor||null;
 if(cursor){if(seen.has(cursor)||seen.size>=10)throw Error('Paginación Hexz inválida');seen.add(cursor)}
 }while(cursor);
 return items;
}
export function hexzMatch(items,amount){
 if(!Number.isSafeInteger(amount)||amount<1)return null;
 const matches=items.filter(p=>p.family_id==='free-fire'&&p.region==='LATAM'&&p.section==='recharge'&&p.type==='recharge'&&p.currency==='USD'&&p.in_stock===true&&p.status==='active'&&p.min_quantity===1&&p.max_quantity===1&&p.requires_target===true&&Array.isArray(p.target_fields)&&p.target_fields.length===1&&p.target_fields[0]==='player_id'&&typeof p.product_id==='string'&&/^[A-Za-z0-9_-]{1,150}$/.test(p.product_id)&&String(p.name||'').trim().replace(/\s+/g,' ').toLowerCase()==='free fire '+amount+' diamantes');
 return matches.length===1?matches[0]:null;
}
export async function hexzQuotes(env,locals,amountFor,margin,profitable){
 const result=new Map();
 if(!hexzConfigured(env))return result;
 const [products,balance]=await Promise.all([hexzCatalog(env),hexzBalance(env)]);
 const rate=Number(env.HEXZ_PEN_CENTS_PER_USD);
 for(const local of locals){
 if(local.category!=='diamonds'||local.unit)continue;
 const p=hexzMatch(products,amountFor(local.name));if(!p)continue;
 const cost=usdToPenCent(p.price,rate);
 if(balance>=usdUnits(p.price)&&profitable(cost,local.cents,margin(local)))result.set(local.id,{id:'hexz:'+p.product_id,precioCent:cost,price:p.price,rate});
 }
 return result;
}
export async function hexzValidate(env,productId,playerId){
 return hexzRequest(env,'POST','/api/v1/player/validate',{product_id:productId,target_payload:{player_id:playerId}});
}
export async function hexzCreate(env,productId,playerId,reference){
 const payload={items:[{catalog_item_id:productId,quantity:1,target_payload:{player_id:playerId}}],note:reference,on_failure:'refund'};
 // Repeat only the exact same request with the same idempotency key, never another supplier.
 let data;
 for(let attempt=0;attempt<2;attempt++){
 try{data=await hexzRequest(env,'POST','/api/v1/orders',payload,reference);break}
 catch(e){if(attempt||e.status&&e.status<500)throw e}
 }
 if(!data?.order?.id||typeof data.order.id!=='string')throw Error('Pedido Hexz sin identificador');
 return data.order;
}
export async function hexzOrder(env,id){
 const data=await hexzRequest(env,'GET','/api/v1/orders/'+encodeURIComponent(id));
 if(data?.order?.id!==id)throw Error('Identificador Hexz no coincide');
 return data.order;
}
