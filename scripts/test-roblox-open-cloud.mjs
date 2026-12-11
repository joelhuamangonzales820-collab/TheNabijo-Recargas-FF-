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
 assert.equal(url,'https://apis.roblox.com/cloud/v2/users/123');assert.equal(opts.redirect,'manual');assert.equal(opts.headers['x-api-key'],'test-key');return Response.json(data);
 });
 assert.equal(result.id,123);
});

test('accept a single matching official ID field, never contradictions',()=>{
 for(const patch of [{id:undefined},{path:undefined},{id:123}])assert.equal(parseOpenCloudUser({...data,...patch},123,'exampleuser').id,123);
 assert.equal(parseOpenCloudUser({...data,id:undefined,path:undefined},123,'exampleuser'),null);
 assert.equal(parseOpenCloudUser({...data,id:'456'},123,'exampleuser'),null);
});
test('diagnostic distinguishes rejected key, permission, and invalid profile without leaking response',async()=>{
 for(const status of [401,403,429,503]){const diagnostic={};assert.equal(await confirmRobloxOpenCloud({ROBLOX_OPEN_CLOUD_KEY:'test-key'},{id:123},'ExampleUser',async()=>new Response('private',{status}),diagnostic),null);assert.equal(diagnostic.reason,'OC_HTTP_'+status);}
 const diagnostic={};assert.equal(await confirmRobloxOpenCloud({ROBLOX_OPEN_CLOUD_KEY:'test-key'},{id:123},'ExampleUser',async()=>Response.json({...data,name:'WrongUser'}),diagnostic),null);assert.equal(diagnostic.reason,'OC_PROFILE_MISMATCH');
});

test('reject redirect without forwarding the API key',async()=>{
 const diagnostic={};let calls=0;
 const result=await confirmRobloxOpenCloud({ROBLOX_OPEN_CLOUD_KEY:'test-key'},{id:123},'ExampleUser',async(url,opts)=>{
  calls++;assert.equal(opts.redirect,'manual');assert.equal(url,'https://apis.roblox.com/cloud/v2/users/123');return new Response(null,{status:302,headers:{Location:'https://example.invalid/'}});
 },diagnostic);
 assert.equal(result,null);assert.equal(calls,1);assert.equal(diagnostic.reason,'OC_REDIRECT_302');
});
