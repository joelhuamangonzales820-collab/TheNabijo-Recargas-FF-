import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const carousel=html.match(/<section id="promotions-carousel"[^>]*>[\s\S]*?<\/section>/)?.[0]||'';
test('seasonal carousel has seven static banners and controls before catalog or promotion requests',()=>{
 assert.ok(carousel);
 assert.doesNotMatch(carousel.match(/^<section[^>]*>/)[0],/\bhidden\b/);
 const banners=[...carousel.matchAll(/data-seasonal-banner="([^"]+)"/g)].map(m=>m[1]);
 assert.deepEqual(banners,['welcome','free-fire','super-sus','blood-strike','roblox','mobile-legends','fc-mobile']);
 for(const name of banners){assert.ok(carousel.includes('/assets/newyear-carousel/'+name+'.webp'));assert.ok(existsSync(new URL('../assets/newyear-carousel/'+name+'.webp',import.meta.url)))}
 assert.equal((carousel.match(/aria-current="(?:true|false)"/g)||[]).length,8);
 assert.match(carousel,/data-diamond-promo hidden/);assert.match(carousel,/Sin cashback/);assert.match(html,/diamondOfferEnd=Date.parse\('2027-01-01T22:00:00-05:00'\)/);
 assert.ok(html.indexOf(carousel)<html.indexOf("fetch('/api/catalog'"));
 assert.ok(html.indexOf(carousel)<html.indexOf("fetch('/api/promotions'"));
});
test('admin promotions append without replacing or hiding the seasonal artwork on error',()=>{
 assert.match(html,/idx=dots\.length\+newDots\.length/);
 assert.match(html,/slides\.append\(frag\);dotBox\.append\(dotFrag\);dots\.push\(\.\.\.newDots\)/);
 assert.doesNotMatch(html,/slides\.replaceChildren\(frag\)|slides\.parentElement\.hidden=true/);
});
test('home welcome and social shortcuts share a row; rating remains with reviews below games',()=>{
 const row=html.match(/<div class="tn-home-shortcuts">[\s\S]*?<\/nav><\/div>/)?.[0]||'';
 assert.match(row,/id="customer-welcome"/);assert.match(row,/class="whatsapp-group"/);assert.match(row,/class="tn-tiktok-follow"/);
 assert.ok(row.indexOf('class="whatsapp-group"')<row.indexOf('class="tn-tiktok-follow"'));
 const score=html.indexOf('<section class="rating-banner tn-rating-compact"');
 assert.ok(score>html.indexOf('<div class="tn-game-links">'));
 assert.ok(score<html.indexOf('<section id="opiniones"'));
});

