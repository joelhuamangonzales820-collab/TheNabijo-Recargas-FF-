// Owner-approved Super Sus retail prices, in integer PEN cents. No provider credentials.
const entries=[
 ['100','100',290,'goldstar'],['128 Goldstar','128 Goldstar',280,'goldstar'],
 ['310','310',850,'goldstar'],['395 Goldstar','395 Goldstar',830,'goldstar'],
 ['520','520',1420,'goldstar'],['670 Goldstar','670 Goldstar',1390,'goldstar'],
 ['1060','1,060',2870,'goldstar'],['1360 Goldstar','1,360 Goldstar',2800,'goldstar'],
 ['2180','2,180',5880,'goldstar'],['2760 Goldstar','2,760 Goldstar',5790,'goldstar'],
 ['5600','5,600',15070,'goldstar'],['7000 Goldstar','7,000 Goldstar',14000,'goldstar'],
 ['Weekly Card','Tarjeta semanal',350,'membership'],['Monthly Card','Tarjeta mensual',3500,'membership'],
 ['1+1 Gift Pack','Paquete regalo 1+1',1100,'membership'],['SuperPass','SuperPass',1800,'membership'],
 ['SuperPassBundle','SuperPass Bundle',3300,'membership'],['SuperVIP','SuperVIP',3900,'membership']
];
const normalize=s=>String(s||'').trim().replace(/\s+/g,' ').toLowerCase();
export function superSusRetail(items){
 const rows=Array.isArray(items)?items:[];
 return entries.map(([suffix,name,cents,category])=>{
  const matches=rows.filter(p=>normalize(p?.name)===normalize('Super Sus '+suffix)&&p.region==='GLOBAL');
  return {name,region:'GLOBAL',cents,category,available:matches.length===1&&matches[0].in_stock===true,confirmed:matches.length===1};
 });
}
