import test from 'node:test';
import assert from 'node:assert/strict';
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
  assert.match(result.markup,/global-snow\.css\?v=20261226-gold-confetti/);
  assert.match(result.markup,/newyear-confetti\.js/);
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
