import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {withSiteSnow} from '../functions/_lib/site-snow.js';
const html=()=>new Response('<!doctype html><html><body>test</body></html>',{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'private, no-store'}});
const req=(path='/',method='GET')=>new Request('https://example.test'+path,{method});
class FakeRewriter {
  on(selector,handler){ assert.equal(selector,'html'); this.handler=handler; return this; }
  transform(response) {
    let attr='',markup='';
    this.handler.element({setAttribute:(key,value)=>{attr=` ${key}="${value}"`;},prepend:(value,options)=>{assert.equal(options.html,true);markup=value;}});
    return {source:response,attr,markup};
  }
}
test('gold New Year confetti is injected into themed GET HTML pages and preserves original response headers',()=>{
  const original=html();
  const result=withSiteSnow(req('/perfil.html'),original,FakeRewriter);
  assert.equal(result.source,original);
  assert.match(result.attr,/data-tn-global-snow/);
  assert.match(result.markup,/global-snow\.css\?v=20261226-gold-confetti-premium/);
  assert.match(result.markup,/newyear-confetti\.js\?v=20261226-2/);
  assert.equal(result.source.headers.get('Cache-Control'),'private, no-store');
});
test('does not rewrite APIs, assets, other methods, or JSON',()=>{
 for(const request of [req('/api/catalog'),req('/assets/example.html'),req('/','HEAD'),req('/','POST')]){
   const original=html(); assert.equal(withSiteSnow(request,original,FakeRewriter),original);
 }
 const json=Response.json({ok:true});assert.equal(withSiteSnow(req(),json,FakeRewriter),json);
});
test('returns original page if the decorative rewriter is unavailable or fails',()=>{
 const original=html();
 assert.equal(withSiteSnow(req(),original,null),original);
 class BrokenRewriter{on(){throw Error('test')}}
 assert.equal(withSiteSnow(req(),original,BrokenRewriter),original);
});

const celebration=readFileSync(new URL('../assets/newyear-confetti.js',import.meta.url),'utf8');
const styles=readFileSync(new URL('../assets/global-snow.css',import.meta.url),'utf8');
function fixture(reduced=false){
 class Element{
  constructor(tag){this.tag=tag;this.children=[];this.attributes={};this.values={};this.style={setProperty:(key,value)=>this.values[key]=value};}
  setAttribute(k,v){this.attributes[k]=v;}
  append(...nodes){for(const n of nodes)this.children.push(...(n.tag==='fragment'?n.children:[n]));}
 }
 const body=new Element('body');
 const window={matchMedia:q=>({matches:reduced&&q.includes('prefers-reduced-motion')})};
 const document={body,createElement:tag=>new Element(tag),createDocumentFragment:()=>new Element('fragment'),getElementById:id=>body.children.find(n=>n.id===id)};
 const context={document,window};
 return {body,context};
}
test('premium foil layer has 62 papers and eight subtle side glints, remains inert, and does not duplicate',()=>{
 const {body,context}=fixture();
 vm.runInNewContext(celebration,context);vm.runInNewContext(celebration,context);
 assert.equal(body.children.length,1);
 const layer=body.children[0];
 assert.equal(layer.id,'tn-newyear-confetti');
 assert.equal(layer.attributes['aria-hidden'],'true');
 assert.ok(Object.hasOwn(layer.attributes,'inert'));
 assert.equal(layer.children.filter(n=>n.tag==='i').length,62);
 assert.equal(layer.children.filter(n=>n.className==='tn-ny-spark').length,8);
 assert.ok(new Set(layer.children.filter(n=>n.tag==='i').map(n=>n.values['--fall'])).size>10);
 for(const p of layer.children.filter(n=>n.tag==='i')){
  assert.ok(parseFloat(p.values['--x'])>=0&&parseFloat(p.values['--x'])<100);
  assert.ok(parseFloat(p.values['--fall'])>=12);
 }
 assert.match(styles,/pointer-events:none!important/);
 assert.match(styles,/nth-of-type\(n\+41\)/);
 assert.match(styles,/tn-ny-edge-firework 15s/);
});
test('reduced-motion users get no decorative DOM or motion',()=>{
 const {body,context}=fixture(true);vm.runInNewContext(celebration,context);
 assert.equal(body.children.length,0);
 assert.match(styles,/prefers-reduced-motion:reduce\),print/);
});
