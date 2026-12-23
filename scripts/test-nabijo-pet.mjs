import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const source=readFileSync(new URL('../assets/nabijo-ai-send.js',import.meta.url),'utf8');

function simulateRobot(){
 let now=0,tick,blocked=false,focused=false;
 const nodes=[],messages=[];
 function node(tag){
  const classes=new Set();
  return {tag,hidden:false,style:{},children:[],classList:{add(...items){for(const v of items)classes.add(v)},remove(...items){for(const v of items)classes.delete(v)},toggle(){}},
   setAttribute(){},removeAttribute(){},addEventListener(){},append(...items){this.children.push(...items)},getBoundingClientRect(){const width=this.id==='tn-ai-pet-bubble'?230:68,height=this.id==='tn-ai-pet-bubble'?70:68;const left=parseFloat(this.style.left)||240,top=parseFloat(this.style.top)||400;return {left,top,width,height,right:left+width,bottom:top+height}},
   set textContent(value){this.text=value;if(this.id==='tn-ai-pet-bubble')messages.push({value,time:now})},get textContent(){return this.text}
  };
 }
 const document={
  readyState:'complete',hidden:false,documentElement:{clientWidth:360},get activeElement(){return {matches:()=>focused}},
  body:{append(...els){nodes.push(...els)}},createElement:node,getElementById:id=>nodes.find(x=>x.id===id),
  querySelector:()=>blocked?{}:null,querySelectorAll:()=>[],addEventListener(){}
 };
 const window={innerHeight:720,innerWidth:360,addEventListener(){}};
 runInNewContext(source,{document,window,location:{pathname:'/',search:''},URLSearchParams,localStorage:{getItem:()=>null,setItem(){}},matchMedia:()=>({matches:false,addEventListener(){}}),Date:{now:()=>now},setInterval:fn=>{tick=fn}});
 return {messages,advance(ms){const end=now+ms;while(now<end){now+=Math.min(350,end-now);tick()}},block(){blocked=true},unblock(){blocked=false},focus(){focused=true},blur(){focused=false}};
}
test('floating assistant greets first, then offers useful spaced tips rather than jokes',()=>{
 const pet=simulateRobot();
 pet.advance(2500);
 assert.equal(pet.messages.length,1);
 assert.match(pet.messages[0].value,/¡Hola!.*Nabijo IA.*TheNabijoStore/);
 pet.advance(25000);assert.equal(pet.messages.length,1);
 pet.advance(60000);assert.ok(pet.messages.length>=3);
 for(let i=1;i<pet.messages.length;i++){assert.ok(pet.messages[i].time-pet.messages[i-1].time>=35000);assert.doesNotMatch(pet.messages[i].value,/chiste|voltereta/)}
 assert.notEqual(pet.messages[1].value,pet.messages[2].value);
});
test('tips are deferred while a dialog is open or a customer is typing',()=>{
 const pet=simulateRobot();
 pet.advance(3000);pet.block();pet.advance(45000);assert.equal(pet.messages.length,1);
 pet.unblock();pet.focus();pet.advance(15000);assert.equal(pet.messages.length,1);
 pet.blur();pet.advance(3500);assert.equal(pet.messages.length,2);
});
test('all four game entry points load the new assistant and use the joined store name',()=>{
 for(const page of ['index.html','super-sus.html','roblox.html','blood-strike.html']){
  const html=readFileSync(new URL('../'+page,import.meta.url),'utf8');
  assert.match(html,/nabijo-ai-send\.js\?v=20261223-brand/);
  assert.match(html,/TheNabijoStore/);
  assert.doesNotMatch(html,/TheNabijo Store|TheNabijo<\/span> <span class="tn-store">Store/);
 }
 const manifest=JSON.parse(readFileSync(new URL('../manifest.webmanifest',import.meta.url),'utf8'));
 assert.equal(manifest.name,'TheNabijoStore');
});
