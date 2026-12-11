import test from 'node:test';
import assert from 'node:assert/strict';
import {parseOpenCloudUser,confirmRobloxOpenCloud} from '../functions/api/roblox-player.js';
const data={path:'users/123',id:'123',name:'ExampleUser',displayName:'Example'};
test('accept exact authenticated username and ID only',()=>{
 assert.equal(parseOpenCloudUser(data,123,'exampleuser').openCloudConfirmed,true);
 for(const patch of [{id:'456'},{path:'users/456'},{name:'OtherUser'},{displayName:''},{isDeleted:true}])assert.equal(parseOpenCloudUser({...data,...patch},123,'ExampleUser'),null);
});
test('missing key makes no requests; secret is used only at official HTTPS endpoint',async()=>{
 assert.equal(await confirmRobloxOpenCloud({},{id:123},'ExampleUser',()=>{throw Error('unexpected')}),null);
 const result=await confirmRobloxOpenCloud({ROBLOX_OPEN_CLOUD_KEY:'test-key'},{id:123},'ExampleUser',async(url,opts)=>{
 assert.equal(url,'https://apis.roblox.com/cloud/v2/users/123');assert.equal(opts.redirect,'error');assert.equal(opts.headers['x-api-key'],'test-key');return Response.json(data);
 });
 assert.equal(result.id,123);
});
