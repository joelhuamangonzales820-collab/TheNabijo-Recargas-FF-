// Resize receipt images locally before upload; no external service receives them.
export async function prepareReceipt(file){
 if(!file||!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>10*1024*1024)throw Error('Selecciona una captura JPG, PNG o WEBP de hasta 10 MB.');
 const url=URL.createObjectURL(file),img=new Image();
 try{
  await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=()=>reject(Error('No se pudo leer la imagen.'));img.src=url});
  if(!img.naturalWidth||!img.naturalHeight||img.naturalWidth*img.naturalHeight>40000000)throw Error('Imagen demasiado grande o inválida.');
  const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{alpha:false});
  if(!ctx)throw Error('No se pudo preparar la captura.');
  for(const max of [1800,1500,1200,1000]){
   const scale=Math.min(1,max/Math.max(img.naturalWidth,img.naturalHeight));canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0,canvas.width,canvas.height);
   for(const quality of [.9,.8,.7]){const data=canvas.toDataURL('image/jpeg',quality).split(',')[1];if(data&&data.length<=699000)return data}
  }
  throw Error('No se pudo reducir la captura. Elige una imagen más pequeña y legible.');
 }finally{URL.revokeObjectURL(url)}
}
