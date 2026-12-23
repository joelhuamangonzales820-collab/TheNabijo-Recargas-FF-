import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const page=readFileSync(new URL('../mobile-legends.html',import.meta.url),'utf8');
const home=readFileSync(new URL('../index.html',import.meta.url),'utf8');
test('Mobile Legends: los 11 montos y los 4 pases tienen los precios aprobados',()=>{
 const diamonds=[...page.matchAll(/data-kind="diamonds" data-amount="(\d+)" data-price-cents="(\d+)"/g)].map(m=>[+m[1],+m[2]]);
 assert.deepEqual(diamonds,[[5,50],[55,360],[172,990],[275,1590],[565,3300],[1222,6990],[1842,10500],[2453,13790],[2987,16800],[4910,27400],[6048,33900]]);
 assert.deepEqual([...page.matchAll(/data-kind="pass" data-pass="\d+" data-price-cents="(\d+)"/g)].map(m=>+m[1]),[650,350,1690,3400]);
 assert.equal((page.match(/class="availability">Próximamente/g)||[]).length,15);
});
test('Mobile Legends: vista de solo lectura sin checkout ni proveedor',()=>{
 const mobileCard=home.match(/<a href="\/mobile-legends\.html" class="tn-game-card tn-game-mobile-legends"[^>]*>[\s\S]*?<\/a>/)?.[0];
 assert.ok(mobileCard);
 assert.match(mobileCard,/<span class="tn-game-cta">Seleccionar juego/);
 assert.doesNotMatch(mobileCard,/Próximamente|Ver catálogo|tn-game-coming/);
 assert.match(home,/<div class="tn-game-card tn-game-coming tn-game-ea-fc">/);
 assert.match(page,/pagos aún no están habilitados/);
 assert.doesNotMatch(page,/<(?:form|button)\b|\/api\/|yape-checkout/i);
 assert.deepEqual([...page.matchAll(/<script\b[^>]*src="([^"]+)"[^>]*>/g)].map(m=>m[1]),['/assets/usdt-prices.js?v=1']);
 assert.equal((page.match(/<script\b/g)||[]).length,1);
 assert.equal((page.match(/<img\b/g)||[]).length,17);
});

test('Mobile Legends: las ilustraciones PNG y los valores USDT corresponden a cada precio aprobado',()=>{
 const cards=[...page.matchAll(/<article\b[^>]*data-kind="(diamonds|pass)" data-(?:amount|pass)="(\d+)" data-price-cents="(\d+)">([\s\S]*?)<\/article>/g)];
 const passNames=['pase-semanal','elite-semanal','elite-mensual','pase-crepuscular'];
 assert.equal(cards.length,15);
 for(const [,kind,n,cents,body] of cards){
   const name=kind==='diamonds'?'ML-'+n+'-diamantes.png':'ML-'+passNames[+n-1]+'.png';
   assert.ok(body.includes('src="/assets/ml-products/'+name+'"'));
   assert.ok(body.includes('data-usdt-cents="'+cents+'"'));
   assert.ok(body.includes('S/ '+(+cents/100).toFixed(2)));
   const bytes=readFileSync(new URL('../assets/ml-products/'+name,import.meta.url));
   assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
 }
 assert.match(page,/data-usdt-note/);
});
