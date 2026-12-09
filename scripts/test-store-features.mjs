import test from 'node:test';
import assert from 'node:assert/strict';
import {storeFeatures,publicFeatures,RESELLERS_PAUSED} from '../functions/_lib/store-features.js';
const db=rows=>({prepare:()=>({all:async()=>({results:rows})})});
test('revendedores permanece pausado incluso si existe un registro activo',async()=>{assert.equal(RESELLERS_PAUSED,true);assert.deepEqual(await storeFeatures(db([{feature:'resellers',enabled:1},{feature:'otherGames',enabled:1}])),{resellers:false,otherGames:true});});
test('sin registros o base de datos no habilita programas',async()=>{assert.deepEqual(await storeFeatures(db([])),{resellers:false,otherGames:false});assert.deepEqual(await publicFeatures(null),{resellers:false,otherGames:false});});
test('un error en la base de datos no habilita programas',async()=>{assert.deepEqual(await publicFeatures({prepare(){throw Error('D1 no disponible')}}),{resellers:false,otherGames:false});});
