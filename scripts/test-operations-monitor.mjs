import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {pendingPaidFilter,paymentTimeSQL} from '../functions/_lib/order-monitor.js';
import {hexzHealthSummary,operationsHexzStatus} from '../functions/_lib/hexz-diamonds.js';
import {criticalLabels} from '../functions/_lib/operations-alerts.js';

const diamond={sku:'HX-UFSNHD3F',family_id:'free-fire',name:'Free Fire 100 Diamantes + 10 Bono',region:'LATAM',section:'recharge',currency:'USD',min_quantity:1,max_quantity:1,in_stock:true,product_id:'private',price:'0.7078'};
test('HEXZ status fails closed, distinguishes stock, balance and $3 cap without leaking credentials',async()=>{
 assert.deepEqual(hexzHealthSummary(null),{ok:false});
 assert.deepEqual(await operationsHexzStatus({HEXZ_API_KEY:'hxd_test_dummy'}),{ok:false,configured:false});
 const summary=hexzHealthSummary({products:[diamond],available:7078,key:{secret:'fake'}});
 assert.equal(summary.ok,true);
 assert.equal(summary.packages.length,6);
 assert.deepEqual(summary.packages[0],{amount:110,known:true,available:true,priceExceeded:false});
 assert.equal(summary.packages[1].known,false);
 assert.equal(JSON.stringify(summary).includes('private'),false);
 assert.equal(JSON.stringify(summary).includes('fake'),false);
 assert.equal(hexzHealthSummary({products:[diamond],available:7077}).packages[0].available,false);
 const over=hexzHealthSummary({products:[{...diamond,price:'3.7079'}],available:100000}).packages[0];
 assert.equal(over.priceExceeded,true);
 assert.equal(over.available,false);
});
test('monitor excludes unpaid, wallet top-ups, delivered and archived test orders; timestamps use available audits',()=>{
 const names=new Set(['royal_test_orders','yape_auto_audit','yape_approval_audit','yape_closed_windows']);
 assert.match(pendingPaidFilter(names),/o\.status='paid' AND o\.product_id>0 AND o\.payment_id IS NOT NULL.*NOT EXISTS/);
 assert.doesNotMatch(pendingPaidFilter(new Set()),/royal_test_orders/);
 const time=paymentTimeSQL(names);
 assert.match(time.joins,/LEFT JOIN yape_closed_windows cw/);
 assert.match(time.paidAt,/aa.approved_at,ma.approved_at,CASE WHEN cw.closed_at>=o.created THEN cw.closed_at END,o.submitted,o.created/);
 assert.deepEqual(paymentTimeSQL(new Set()),{joins:'',paidAt:'COALESCE(o.submitted,o.created)'});
});
test('every server critical alert keeps its title and opens operations from the service worker',async()=>{
 const source=readFileSync(new URL('../sw.js',import.meta.url),'utf8');
 const handlers={},notifications=[];
 vm.runInNewContext(source,{self:{addEventListener:(name,fn)=>{handlers[name]=fn},registration:{showNotification:async(title,opts)=>{notifications.push({title,...opts})}}}});
 for(const [kind,label] of Object.entries(criticalLabels)){
  let pending;
  handlers.push({data:{json:()=>({kind})},waitUntil:p=>{pending=p}});
  await pending;
  const n=notifications.at(-1);
  assert.equal(n.body,label);
  assert.equal(n.data.url,'/operaciones');
 }
});
