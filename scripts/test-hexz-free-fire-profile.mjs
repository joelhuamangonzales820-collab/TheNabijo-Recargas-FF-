import test from 'node:test';
import assert from 'node:assert/strict';
import {hexzVerifyProfile,playerExtras} from '../functions/api/player.js';
import {readFileSync} from 'node:fs';
const env={HEXZ_API_KEY:'hxd_live_fixture'};
const product={id:3,category:'diamonds',name:'572 diamantes'};
const item={sku:'HX-5HU3ZF5N',family_id:'free-fire',region:'LATAM',section:'recharge',min_quantity:1,max_quantity:1,product_id:'exact-live-product'};
const player={name:'BOT PLAYER',uid:'15578127110',level:54,region:'SUR',icon_url:'https://cdn.example.com/icon.png',profile_banner:{image_url:'https://cdn.example.com/banner.webp'},likes:123,clan:{name:'Clan de prueba'}};
test('uses selected exact FF LATAM SKU and returns only actual player info and both distinct images',async()=>{
 const calls=[];
 const reader=async(key,path,body)=>{calls.push({path,body});return path.includes('/catalog')?{ok:true,data:{items:[item],pagination:{next_cursor:'another-page'}}}:{ok:true,data:{status:'valid',product_id:item.product_id,player}}};
 const r=await hexzVerifyProfile(env,product,'15578127110',reader);
 assert.equal(r.status,'valid');assert.equal(r.data.nickname,player.name);assert.equal(r.data.nivel,54);assert.equal(r.data.region,'SUR');assert.equal(r.data.foto,player.icon_url);assert.equal(r.data.bannerUrl,player.profile_banner.image_url);assert.equal(r.data.clan,'Clan de prueba');
 assert.deepEqual(calls[1].body,{product_id:'exact-live-product',target_payload:{player_id:'15578127110'}});assert.equal(calls.length,2);
});
test('never guesses profile from invalid ID, ambiguous SKU, mismatched identity or sandbox key',async()=>{
 for(const [items,data,key,status] of [
 [[item],{status:'invalid'},env,'invalid'],
 [[item,item],{status:'valid',player},env,'unavailable'],
 [[item],{status:'valid',player:{...player,uid:'999999999'}},env,'unavailable'],
 [[item],{status:'valid',player},{HEXZ_API_KEY:'hxd_test_fixture'},'unavailable']
 ]){
  const reader=async(k,path)=>path.includes('/catalog')?{ok:true,data:{items}}:{ok:true,data};
  assert.equal((await hexzVerifyProfile(key,product,'15578127110',reader)).status,status);
 }
 const r=playerExtras({icon:'javascript:alert(1)',banner:'https://cdn.example.com/banner.png',avatar:'123456789'});
 assert.equal(r.foto,null);assert.equal(r.bannerUrl,'https://cdn.example.com/banner.png');
});
test('Free Fire profile banner uses the real verified image and hides if no image is returned',()=>{
 const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
 assert.match(html,/id="ff-player-banner"[^>]*hidden/);assert.match(html,/showProfileImage\(ffBanner/);assert.match(html,/j\.bannerUrls/);
});

test('clan metadata accepts only real returned names and works with nested guild information',()=>{
 assert.equal(playerExtras({player:{clan:{id:'12345'}}}).clan,null);
 assert.equal(playerExtras({data:{player:{guild:{guild_name:'Clan Aurora'}}}}).clan,'Clan Aurora');
 assert.equal(playerExtras({clan:'   '}).clan,null);
 assert.equal(playerExtras({player:{clan_name:'Mi clan'}}).clan,'Mi clan');
 assert.equal(playerExtras({player:{clan:'123456'}}).clan,null);
});
test('profile banner fills the full name rectangle and square tile art is cropped proportionally',()=>{
 const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
 assert.match(html,/#ff-player-card\{[^}]*padding:0/);
 assert.match(html,/#ff-player-banner\{[^}]*width:100%;height:100%;object-fit:cover;object-position:center/);
 assert.match(html,/<div class="ff-player-details"><img id="ff-player-banner"[^>]*><div id="ff-player-name">/);assert.match(html,/#ff-player-banner\[data-square="true"\]\{transform:scale\(2\.5\)/);assert.match(html,/img\.naturalWidth\/img\.naturalHeight<1\.35/);assert.doesNotMatch(html,/--ff-banner-art/);
 assert.match(html,/typeof j\.clan==='string'&&j\.clan\.trim\(\)/);
});
