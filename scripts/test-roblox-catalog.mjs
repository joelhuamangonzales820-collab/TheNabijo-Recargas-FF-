import assert from 'node:assert/strict';
import {robloxAgeGroup,robuxAmount} from '../functions/_lib/roblox-age.js';
const rows=[[100,'HX-MQ7AMAHX'],[400,'HX-CBR6T5UR'],[800,'HX-NHCP6BQ6'],[1500,'HX-YQZWG2CE'],[2500,'HX-KQK8B8XU'],[4500,'HX-Q28Y7R25']];
for(const [amount] of rows){
 const name='Roblox por usuario '+amount+' Robux (18+)';
 assert.equal(robuxAmount(name),amount);
 assert.equal(robloxAgeGroup(name,'recharge'),'18plus');
 assert.notEqual(robloxAgeGroup('Roblox por usuario '+amount+' Robux (U18)','recharge'),'18plus');
}
assert.equal(robuxAmount('Roblox por usuario 1,500 Robux (18+)'),1500);
assert.equal(robuxAmount('Roblox por usuario 100 Robux extra 50 (18+)'),null);
assert.equal(robloxAgeGroup('Roblox 800 Robux','pin'),null);
console.log('Roblox: six real catalog names parsed correctly');
