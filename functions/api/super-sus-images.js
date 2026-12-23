import {ownerSession} from './ciru.js';
const slots=new Set(['128','395','670','1360','2760','7000']);
const max=2*1024*1024;
const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
const json=(body,status=200)=>Response.json(body,{status,headers});
const types=new Set(['image/png','image/jpeg','image/webp']);
function detected(b){
 const str=(a,z)=>String.fromCharCode(...b.slice(a,z));
 if(b.length>=24&&b[0]===137&&str(1,4)==='PNG'&&b[4]===13&&b[5]===10&&b[6]===26&&b[7]===10&&str(12,16)==='IHDR')return 'image/png';
 if(b.length>=12&&b[0]===255&&b[1]===216&&b[2]===255&&b[b.length-2]===255&&b[b.length-1]===217)return 'image/jpeg';
 if(b.length>=20&&str(0,4)==='RIFF'&&str(8,12)==='WEBP'&&['VP8 ','VP8L','VP8X'].includes(str(12,16)))return 'image/webp';
 return null;
}
async function boundedBody(request){
 if(!request.body)return null;
 const reader=request.body.getReader(),parts=[];let size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>max){await reader.cancel();return null}parts.push(value)}}
 finally{reader.releaseLock()}
 if(size===0)return null;
 const out=new Uint8Array(size);let offset=0;for(const part of parts){out.set(part,offset);offset+=part.byteLength}return out;
}
export async function onRequest({request,env}){
 const url=new URL(request.url);
 if(request.method==='GET'&&url.searchParams.get('manage')==='1'){
  if(!await ownerSession(request,env))return json({error:'Solo el propietario.'},403);
  return json({owner:true,storage:!!env.IMAGES});
 }
 const amount=url.searchParams.get('amount');
 if(!slots.has(amount))return json({error:'Paquete inválido.'},400);
 if(!env.IMAGES)return json({error:'Almacenamiento no configurado.'},503);
 const key='super-sus/goldstar/'+amount;
 if(request.method==='GET'||request.method==='HEAD'){
  try{const item=await env.IMAGES.get(key);if(!item)return new Response(null,{status:404,headers});const type=item.httpMetadata?.contentType;if(!types.has(type))return new Response(null,{status:404,headers});
  return new Response(request.method==='HEAD'?null:item.body,{headers:{...headers,'Content-Type':type}})}catch{return json({error:'Imagen no disponible.'},503)}
 }
 if(request.method!=='POST')return json({error:'Método no permitido.'},405);
 if((!['https://thenabijo.pages.dev','https://thenabijostore.com'].includes(new URL(request.url).origin)||request.headers.get('Origin')!==new URL(request.url).origin)||!['https://thenabijo.pages.dev','https://thenabijostore.com'].includes(url.origin)||!await ownerSession(request,env))return json({error:'Solo el propietario puede subir imágenes.'},403);
 const type=request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase();
 if(!types.has(type))return json({error:'Usa PNG, JPG o WEBP.'},415);
 const length=request.headers.get('Content-Length');
 if(length!==null&&(!/^\d+$/.test(length)||Number(length)>max))return json({error:'Máximo 2 MB por imagen.'},413);
 try{
 const bytes=await boundedBody(request);if(!bytes)return json({error:'Archivo vacío o superior a 2 MB.'},413);
 if(detected(bytes)!==type)return json({error:'El contenido no coincide con el formato de imagen.'},415);
 await env.IMAGES.put(key,bytes,{httpMetadata:{contentType:type}});
 return json({ok:true,amount});
 }catch{return json({error:'No se pudo guardar la imagen. Intenta nuevamente.'},503)}
}
