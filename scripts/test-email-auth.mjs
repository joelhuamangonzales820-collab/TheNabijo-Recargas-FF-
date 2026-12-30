import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {emailAuthRoute,ensureEmailAuth,resolveGoogleIdentity,needsGooglePassword} from '../functions/_lib/email-auth.js';
import {registerAccount} from '../functions/_lib/customer-profile.js';
import {validPasswordSession} from '../functions/_lib/account-closure.js';
import {base32,totp,validSecondFactor,issueTwoStepLogin,finishTwoStepLogin,stampDisabledTwoStep} from '../functions/_lib/two-step.js';
import {isOwner,hasAdminAccess} from '../functions/_lib/admin-access.js';
function fixture(){
 const sql=new DatabaseSync(':memory:');
 const db={
  prepare(query){return make(query,[])},
  async batch(statements){sql.exec('BEGIN');try{const r=[];for(const s of statements)r.push(await s.run());sql.exec('COMMIT');return r}catch(e){sql.exec('ROLLBACK');throw e}}
 };
 function make(q,args){return {bind(...x){return make(q,x)},async run(){const v=sql.prepare(q).run(...args);return{meta:{changes:Number(v.changes)}}},async all(){return{results:sql.prepare(q).all(...args)}},async first(){return sql.prepare(q).get(...args)||null}}}
 return {sql,env:{DB:db,SESSION_SECRET:'test-only-secret-that-is-not-a-real-key-12345',RESEND_API_KEY:'synthetic-test',ADMIN_EMAIL:'owner@example.test'}};
}
const domain='https://thenabijostore.com';
async function call(env,action,b,session=null,origin=domain){
 const r=new Request(domain+'/api/auth/'+action,{method:b?'POST':'GET',headers:b?{'Content-Type':'application/json','Origin':origin,'CF-Connecting-IP':'192.0.2.10'}:{},body:b?JSON.stringify(b):undefined});
 const response=await emailAuthRoute(r,env,action,session,{sessionResponse:async u=>Response.json({ok:true,session:u}),refreshSession:async (u,data)=>Response.json({...data,session:u})});
 return {status:response.status,...await response.json()};
}
async function withMail(fn){
 const original=globalThis.fetch,mails=[];
 globalThis.fetch=async(url,init)=>{assert.equal(String(url),'https://api.resend.com/emails');assert.equal(init.headers.Authorization,'Bearer synthetic-test');const b=JSON.parse(init.body);assert.equal(b.from,'TheNabijoStore <seguridad@thenabijostore.com>');mails.push(b);return Response.json({id:'mock'})};
 try{await fn(mails)}finally{globalThis.fetch=original}
}
const otp=m=>m.text.match(/Código: (\d{6})/)[1];
async function codeTicket(env,mails,email,purpose,session=null){
 const a=await call(env,'email-send',{email,purpose},session);assert.equal(a.status,200,JSON.stringify(a));
 const verify=await call(env,'email-verify',{email,purpose,code:otp(mails.at(-1))},session);assert.equal(verify.status,200,JSON.stringify(verify));return verify.ticket;
}
test('email registration, protected password, alias and email login, duplicate prevention, linked Google ID, and recovery',async()=>withMail(async mails=>{
 const {sql,env}=fixture(),email='player@example.test',pass='strong pass 1234',newpass='changed pass 1234';
 const a=await call(env,'email-send',{email,purpose:'register'});assert.equal(a.status,200);assert.equal(mails.length,1);
 const wrong=otp(mails[0])==='000000'?'999999':'000000';
 assert.equal((await call(env,'email-verify',{email,purpose:'register',code:wrong})).status,400);
 const resend=await call(env,'email-send',{email,purpose:'register'});assert.equal(resend.status,429);assert.equal(mails.length,1);
 const verified=await call(env,'email-verify',{email,purpose:'register',code:otp(mails[0])});assert.equal(verified.status,200);
 const body={email,purpose:'register',ticket:verified.ticket,alias:'Gamer Peru',password:pass};
 const created=await call(env,'email-complete',body);assert.equal(created.status,200,JSON.stringify(created));const uid=created.session.sub;assert.match(uid,/^local:/);assert.equal(sql.prepare('SELECT user_id FROM customer_accounts').get().user_id,uid);
 const hash=sql.prepare('SELECT hash,salt FROM auth_passwords').get();assert.notEqual(hash.hash,pass);assert.equal(hash.hash.length,64);assert.equal(hash.salt.length,48);
 assert.equal(await validPasswordSession(env.DB,created.session),true);
 assert.equal((await call(env,'email-complete',body)).status,400);
 assert.equal((await call(env,'password-login',{identifier:'Gamer Peru',password:'incorrect 123'})).status,401);
 assert.equal((await call(env,'password-login',{identifier:'gamer peru',password:pass})).session.sub,uid);
 assert.equal((await call(env,'password-login',{identifier:email,password:pass})).session.sub,uid);
 assert.equal(await resolveGoogleIdentity(env.DB,{sub:'google-new',email}),uid);
 assert.equal(await resolveGoogleIdentity(env.DB,{sub:'google-new',email}),uid);
 assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM customer_accounts').get().n,1);
 await call(env,'email-send',{email,purpose:'register'});assert.equal(mails.length,1);
 const ticket=await codeTicket(env,mails,email,'reset');
 assert.equal((await call(env,'email-complete',{email,purpose:'reset',ticket,password:newpass})).status,200);
 assert.equal(await validPasswordSession(env.DB,created.session),false);
 assert.equal((await call(env,'password-login',{identifier:email,password:pass})).status,401);
 assert.equal((await call(env,'password-login',{identifier:email,password:newpass})).session.sub,uid);
}));
test('existing Google customer uses the same ID when creating a password and preserves existing records',async()=>withMail(async mails=>{
 const {env,sql}=fixture(),u={sub:'existing-google',email:'old@example.test',name:'Cliente',authMethod:'google'};
 await registerAccount(env.DB,u,true);
 sql.prepare("UPDATE customer_accounts SET alias='Original',alias_key='original' WHERE user_id=?").run(u.sub);
 sql.exec("CREATE TABLE purchases(user_id TEXT,amount INTEGER)");sql.prepare("INSERT INTO purchases VALUES(?,?)").run(u.sub,123);
 assert.equal((await call(env,'password-status',null,u)).configured,false);
 const ticket=await codeTicket(env,mails,u.email,'setup',u);
 assert.equal((await call(env,'email-complete',{email:u.email,purpose:'setup',ticket,password:'another secure pass'},u)).status,200);
 const signed=await call(env,'password-login',{identifier:'Original',password:'another secure pass'});
 assert.equal(signed.session.sub,u.sub);
 assert.equal(sql.prepare('SELECT amount FROM purchases WHERE user_id=?').get(u.sub).amount,123);
 assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM customer_accounts').get().n,1);
 assert.equal(await resolveGoogleIdentity(env.DB,u),u.sub);
}));
test('expired codes, five attempts, wrong origin, unknown reset, sensitive admin accounts, duplicate alias',async()=>withMail(async mails=>{
 const {env,sql}=fixture(),owner={sub:'owner-google',email:'owner@example.test',authMethod:'google',name:'Admin'};
 await registerAccount(env.DB,owner,true);
 assert.equal((await call(env,'password-status',null,owner)).enabled,false);
 await call(env,'email-send',{email:owner.email,purpose:'reset'});assert.equal(mails.length,0);
 await call(env,'email-send',{email:'does-not-exist@example.test',purpose:'reset'});assert.equal(mails.length,0);
 assert.equal((await call(env,'email-send',{email:'fresh@example.test',purpose:'register'},null,'https://evil.example')).status,403);
 const email='fresh@example.test';await call(env,'email-send',{email,purpose:'register'});const code=otp(mails.at(-1));
 const wrong=code==='000000'?'999999':'000000';
 for(let i=0;i<5;i++)assert.equal((await call(env,'email-verify',{email,purpose:'register',code:wrong})).status,400);
 assert.equal((await call(env,'email-verify',{email,purpose:'register',code})).status,400);
 const email2='fresh2@example.test';await call(env,'email-send',{email:email2,purpose:'register'});const code2=otp(mails.at(-1));sql.prepare('UPDATE auth_email_challenges SET expires_at=0 WHERE email_key=?').run(email2);
 assert.equal((await call(env,'email-verify',{email:email2,purpose:'register',code:code2})).status,400);
 assert.equal(isOwner(env,{...owner,authMethod:'password'}),false);assert.equal(await hasAdminAccess(env,{...owner,authMethod:'password'}),false);
 sql.prepare("UPDATE customer_accounts SET alias='Taken',alias_key='taken' WHERE user_id=?").run(owner.sub);
 const email3='third@example.test',ticket=await codeTicket(env,mails,email3,'register');
 assert.equal((await call(env,'email-complete',{email:email3,purpose:'register',alias:'taken',password:'secure pass 1234',ticket})).status,409);
 assert.equal((await call(env,'email-complete',{email:email3,purpose:'register',alias:'Different',password:'secure pass 1234',ticket})).status,200);
}));

test('authenticated password change rotates old sessions and TOTP is optional, replay resistant, recoverable, and preserves account identity',async()=>withMail(async mails=>{
 const {env,sql}=fixture(),email='mfa@example.test',pass='strong original password',next='new strong password';
 const ticket=await codeTicket(env,mails,email,'register');
 const created=await call(env,'email-complete',{email,purpose:'register',ticket,alias:'Secure player',password:pass});
 const old=created.session,uid=old.sub;
 assert.equal((await call(env,'password-change',{currentPassword:'wrong password',password:next},old)).status,403);
 assert.equal((await call(env,'password-change',{currentPassword:pass,password:next},null)).status,401);
 const changed=await call(env,'password-change',{currentPassword:pass,password:next},old);
 assert.equal(changed.status,200,JSON.stringify(changed));assert.equal(await validPasswordSession(env.DB,old),false);assert.equal(await validPasswordSession(env.DB,changed.session),true);
 assert.equal((await call(env,'password-login',{identifier:email,password:pass})).status,401);
 const session=changed.session;
 assert.equal(await totp(base32(new TextEncoder().encode('12345678901234567890')),1),'287082');
 assert.equal((await call(env,'mfa-begin',{currentPassword:'wrong password'},session)).status,403);
 const setup=await call(env,'mfa-begin',{currentPassword:next},session);assert.equal(setup.status,200);assert.match(setup.secret,/^[A-Z2-7]{32}$/);
 assert.ok(!sql.prepare('SELECT secret FROM auth_totp_pending').get().secret.includes(setup.secret));
 const current=Math.floor(Date.now()/30000),code=await totp(setup.secret,current);
 const enabled=await call(env,'mfa-enable',{currentPassword:next,nonce:setup.nonce,code},session);
 assert.equal(enabled.status,200,JSON.stringify(enabled));assert.equal(enabled.recoveryCodes.length,8);
 assert.equal(await validSecondFactor(env.DB,session),false);assert.equal(await validSecondFactor(env.DB,enabled.session),true);
 const normal=await call(env,'password-login',{identifier:email,password:next});assert.equal(normal.session.sub,uid);assert.equal(await validSecondFactor(env.DB,normal.session),false);
 const pending=await issueTwoStepLogin(env,normal.session);assert.ok(pending);
 assert.equal(await finishTwoStepLogin(env,pending,code),null); // enrollment code cannot be replayed
 const nextCode=await totp(setup.secret,current+1);
 const signed=await finishTwoStepLogin(env,pending,nextCode);assert.equal(signed.sub,uid);assert.equal(await validSecondFactor(env.DB,signed),true);
 assert.equal(await finishTwoStepLogin(env,pending,enabled.recoveryCodes[0]),null); // login ticket single-use
 const google={sub:uid,email,authMethod:'google'},googlePending=await issueTwoStepLogin(env,google);
 assert.equal(await validSecondFactor(env.DB,google),false);
 const recovered=await finishTwoStepLogin(env,googlePending,enabled.recoveryCodes[0]);assert.equal(recovered.sub,uid);
 const another=await issueTwoStepLogin(env,google);assert.equal(await finishTwoStepLogin(env,another,enabled.recoveryCodes[0]),null);
 assert.ok(!JSON.stringify(sql.prepare('SELECT digest FROM auth_totp_recovery').all()).includes(enabled.recoveryCodes[1].replaceAll('-','')));
 const disabled=await call(env,'mfa-disable',{currentPassword:next,code:enabled.recoveryCodes[1]},enabled.session);
 assert.equal(disabled.status,200,JSON.stringify(disabled));assert.equal(await validSecondFactor(env.DB,enabled.session),false);assert.equal(await validSecondFactor(env.DB,session),false);
 assert.equal(await validSecondFactor(env.DB,disabled.session),true);
 assert.equal(await issueTwoStepLogin(env,google),null);assert.equal(await validSecondFactor(env.DB,await stampDisabledTwoStep(env.DB,google)),true);
 assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM customer_accounts').get().n,1);
}));

test('Google password setup is mandatory, restricted, one-time and requires no second email',async()=>withMail(async mails=>{
 const {env,sql}=fixture(),google={sub:'existing-google-required',email:'google-required@example.test',name:'Google client',authMethod:'google'};
 await registerAccount(env.DB,google,true);await ensureEmailAuth(env.DB);
 sql.prepare("UPDATE customer_accounts SET alias='Original Google',alias_key='original google' WHERE user_id=?").run(google.sub);
 sql.exec("CREATE TABLE existing_orders(user_id TEXT,amount INTEGER)");sql.prepare("INSERT INTO existing_orders VALUES(?,?)").run(google.sub,1234);
 assert.equal(await needsGooglePassword(env,google),true);
 const admin={sub:'owner-test',email:'owner@example.test',authMethod:'google'};await registerAccount(env.DB,admin,true);
 assert.equal(await needsGooglePassword(env,admin),false);
 const session={...google,setupOnly:true};
 const status=await call(env,'password-status',null,session);assert.equal(status.required,true);assert.equal(status.directSetup,true);assert.equal(status.configured,false);
 assert.equal((await call(env,'google-password-setup',{password:'new secure password'},null)).status,401);
 assert.equal((await call(env,'google-password-setup',{password:'new secure password'},google)).status,401);
 assert.equal((await call(env,'password-change',{currentPassword:'new secure password',password:'different password'},session)).status,403);
 assert.equal((await call(env,'google-password-setup',{password:'short'},session)).status,400);
 assert.equal((await call(env,'google-password-setup',{password:'new secure password'},{...admin,setupOnly:true})).status,403);
 const saved=await call(env,'google-password-setup',{password:'new secure password'},session);
 assert.equal(saved.status,200,JSON.stringify(saved));assert.equal(saved.session.sub,google.sub);assert.equal(saved.session.setupOnly,undefined);assert.equal(saved.next,'/');
 assert.equal(await needsGooglePassword(env,google),false);
 assert.equal((await call(env,'google-password-setup',{password:'attempt overwrite'},session)).status,409);
 assert.equal((await call(env,'password-login',{identifier:google.email,password:'new secure password'})).session.sub,google.sub);
 assert.equal((await call(env,'password-login',{identifier:'Original Google',password:'new secure password'})).session.sub,google.sub);
 assert.equal(mails.length,0);assert.equal(sql.prepare('SELECT amount FROM existing_orders WHERE user_id=?').get(google.sub).amount,1234);
 const fresh={sub:'new-google-no-alias',email:'new-google@example.test',authMethod:'google'};await registerAccount(env.DB,fresh,true);
 const created=await call(env,'google-password-setup',{password:'new secure password'},{...fresh,setupOnly:true});assert.equal(created.next,'/perfil.html?setup=1');
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM customer_accounts').get().n,3);
}));
