import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {extractBankNotification,parseBankNotification,recordBankObservation} from '../functions/_lib/bank-observations.js';
test('parses plain text and JSON notifications without security code, including fractional amounts',()=>{
 assert.deepEqual(parseBankNotification('Yape! PAGADOR DE PRUEBA te envió un pago por S/ 1'),{sender:'PAGADOR DE PRUEBA',cents:100});
 assert.deepEqual(parseBankNotification('Confirmación de Pago\n Yape! María Pérez te envió un pago por S/ 28,5.'),{sender:'María Pérez',cents:2850});
 assert.deepEqual(extractBankNotification(JSON.stringify({message:'Yape! PAGO EJEMPLO te envió un pago por S/ 15.20'}),'application/json'),{sender:'PAGO EJEMPLO',cents:1520});
 for(const s of ['Yape! PAGO EJEMPLO te envió un pago por S/ 15.20. El cód. de seguridad es: 123','Yape! PAGO EJEMPLO te envió un pago por S/ 0','Yape! PAGO EJEMPLO te envió un pago por S/ 1.234','heartbeat','Yape! PAGO EJEMPLO te envió un pago por S/ 15.20. Código de seguridad: 123'])assert.equal(parseBankNotification(s),null);
 assert.equal(extractBankNotification('invalid','application/json'),null);
});
test('records observations without changing orders, claiming receipts, or dispatching',async()=>{
 const sql=[];const db={prepare(query){const entry={query,values:[]};sql.push(entry);return {bind(...values){entry.values=values;return entry}}},batch:async()=>[]};const hash=async s=>createHash('sha256').update(s).digest();
 const response=await recordBankObservation(db,{sender:'PAGO EJEMPLO',cents:100},hash,1000);
 assert.deepEqual(response,{ok:true,mode:'bank_observation',amountCent:100,verified:false});
 assert.equal(sql.length,4);assert.ok(sql.every(x=>x.query.includes('bank_notification_observations')));
 const webhook=readFileSync(new URL('../functions/api/yape/webhook.js',import.meta.url),'utf8');assert.ok(webhook.indexOf('if(diff)return reply')<webhook.indexOf("==='bank-observe'"));assert.ok(webhook.indexOf("==='bank-observe'")<webhook.indexOf('tryAutoApprove(env,null'));
});
