import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {playerExtras} from '../functions/api/player.js';

test('extracts real avatar links from nested verifier responses and never guesses an item id',()=>{
 const a=playerExtras({data:{player:{basicInfo:{headPic:{url:'//images.example.com/avatar.png'},likes:'1,200'},profile:{avatar:{imageUrl:'https://cdn.example.com/other.png'}}}}});
 assert.equal(a.foto,'https://cdn.example.com/other.png');
 assert.deepEqual(a.avatarUrls,['https://cdn.example.com/other.png','https://images.example.com/avatar.png']);
 assert.equal(a.likes,1200);
 const b=playerExtras({avatar:902044006,headPic:'902044006',photo:'javascript:alert(1)',profile:{profilePicture:'https://user:secret@cdn.example.com/x',banner:'https://cdn.example.com/banner.png'}});
 assert.equal(b.foto,null);assert.deepEqual(b.avatarUrls,[]);
 const c=playerExtras({profile:{avatar:{url:'https://localhost.local/a'}},avatarUrl:'http://cdn.example.com/image.png'});
 assert.equal(c.avatarUrl,null);
});
test('supports raster base64 avatars from the verifier but rejects data SVG and non-images',()=>{
 const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a+5sAAAAASUVORK5CYII=';
 assert.equal(playerExtras({avatarBase64:png}).foto,'data:image/png;base64,'+png);
 assert.equal(playerExtras({avatar:'data:image/svg+xml;base64,PHN2Zz4='}).foto,null);
 assert.equal(playerExtras({avatar:'aGVsbG8gd29ybGQ='}).foto,null);
});

class Element{
 constructor(tag){this.tag=tag;this.children=[];this.hidden=false;this.isConnected=true;this.textContent='';const set=new Set();this.classList={add:x=>set.add(x),remove:x=>set.delete(x),contains:x=>set.has(x)};}
 append(...nodes){for(const n of nodes){n.isConnected=true;n.parent=this;this.children.push(n)}}
 after(n){this.afterNode=n}
 remove(){this.isConnected=false;if(this.parent)this.parent.children=this.parent.children.filter(n=>n!==this)}
 replaceChildren(){this.children=[]}
 querySelector(q){return this.children.find(x=>x.tag===q)||null}
 setAttribute(){}
}
function setup(script){
 const ids=Object.fromEntries(['track-form','track-id','track-status','track-result','track-more','track-player','track-player-name','track-player-id','track-player-source','track-login'].map(x=>[x,new Element(x)]));
 const box=new Element('div'),fallback=new Element('svg'),btn=new Element('button');box.append(fallback);ids['track-player'].querySelector=()=>box;ids['track-form'].append(btn);
 const requests=[];
 const fetch=(url,options)=>url.startsWith('/api/yape/orders?')?Promise.resolve(Response.json({orders:[{id:'test',player_id:'12345',nickname:'Verified player',product_name:'110 diamantes',cents:300,created:Date.now(),status:'delivered'}],next:null})):new Promise(resolve=>requests.push({resolve,options}));
 const code=readFileSync(new URL('../assets/'+script,import.meta.url),'utf8');
 vm.runInNewContext(code,{document:{querySelector:q=>ids[q.slice(1)]??null,createElement:t=>new Element(t)},location:{search:''},fetch,URL,URLSearchParams,Intl,AbortController,setTimeout:()=>1,clearTimeout:()=>{}});
 return {ids,box,fallback,requests};
}
const flush=()=>new Promise(r=>setImmediate(r));
for(const script of ['order-tracking.js','order-tracking-games.js']){
 test(script+' tries a second avatar if the first fails and shows only the current account',async()=>{
  const {ids,box,fallback,requests}=setup(script);const doSearch=id=>{ids['track-id'].value=id;ids['track-form'].onsubmit({preventDefault(){}})};
  doSearch('12345');await flush();assert.equal(requests.length,1);
  doSearch('67890');await flush();assert.equal(requests.length,2);assert.equal(requests[0].options.signal.aborted,true);
  requests[0].resolve(Response.json({valido:true,nickname:'Old account',avatarUrls:['https://cdn.example.com/old.png']}));await flush();assert.equal(box.querySelector('img'),null);
  requests[1].resolve(Response.json({valido:true,nickname:'New account',avatarUrls:['https://cdn.example.com/fails.png','https://cdn.example.com/works.png']}));await flush();
  let img=box.querySelector('img');assert.equal(img.src,'https://cdn.example.com/fails.png');img.onerror();img=box.querySelector('img');assert.equal(img.src,'https://cdn.example.com/works.png');img.onload();assert.equal(img.hidden,false);assert.equal(fallback.hidden,true);
  assert.equal(ids['track-player-name'].textContent,'New account');
  doSearch('99999');await flush();requests[2].resolve(Response.json({valido:true,nickname:'No avatar',avatarUrls:[]}));await flush();
  assert.equal(box.querySelector('img'),null);assert.equal(fallback.hidden,false);assert.equal(ids['track-player-source'].afterNode.textContent,'Avatar no disponible en el verificador.');
 });
}
