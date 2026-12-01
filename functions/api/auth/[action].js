const enc=new TextEncoder();
const b64=b=>btoa(String.fromCharCode(...b)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const un64=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(s.length/4)*4,'=')),c=>c.charCodeAt(0));
const random=()=>b64(crypto.getRandomValues(new Uint8Array(32)));
const cookie=(n,v,age)=>n+'='+v+'; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age='+age;
const get=(r,n)=>r.headers.get('Cookie')?.split(';').map(x=>x.trim()).find(x=>x.startsWith(n+'='))?.slice(n.length+1);
const key=e=>crypto.subtle.importKey('raw',enc.encode(e.SESSION_SECRET),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
async function seal(e,o){const p=b64(enc.encode(JSON.stringify(o)));return p+'.'+b64(new Uint8Array(await crypto.subtle.sign('HMAC',await key(e),enc.encode(p))))}
async function read(e,s){try{const [p,h,...rest]=s.split('.');if(rest.length||!await crypto.subtle.verify('HMAC',await key(e),un64(h),enc.encode(p)))return null;const o=JSON.parse(new TextDecoder().decode(un64(p)));return o.exp>Date.now()?o:null}catch{return null}}
const json=(o,status=200)=>Response.json(o,{status,headers:{'Cache-Control':'no-store'}});
const redirect=(url,cookies=[])=>{const h=new Headers({Location:url,'Cache-Control':'no-store'});for(const c of cookies)h.append('Set-Cookie',c);return new Response(null,{status:302,headers:h})};
const origin='https://thenabijo.pages.dev', callback=origin+'/api/auth/callback';
export async function onRequest({request:r,env:e,params}){
const action=params.action; if(!e.SESSION_SECRET||e.SESSION_SECRET.length<32||!e.GOOGLE_CLIENT_ID||!e.GOOGLE_CLIENT_SECRET||!e.ADMIN_EMAIL)return json({error:'Configuración pendiente'},503);
if(new URL(r.url).origin!==origin)return json({error:'Origen no autorizado'},403);
try{
if(action==='login'&&r.method==='GET'){const state=random(),verifier=random();const challenge=b64(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(verifier))));const u=new URL('https://accounts.google.com/o/oauth2/v2/auth');u.search=new URLSearchParams({client_id:e.GOOGLE_CLIENT_ID,redirect_uri:callback,response_type:'code',scope:'openid email profile',state,code_challenge:challenge,code_challenge_method:'S256',prompt:'select_account'});return redirect(u.toString(),[cookie('oauth_state',await seal(e,{state,verifier,exp:Date.now()+600000}),600)])}
if(action==='callback'&&r.method==='GET'){const q=new URL(r.url).searchParams,s=await read(e,get(r,'oauth_state'));if(!s||s.state!==q.get('state')||!q.get('code'))return json({error:'Inicio de sesión inválido. Regresa a la tienda.'},400);const t=await fetch('https://oauth2.googleapis.com/token',{method:'POST',body:new URLSearchParams({code:q.get('code'),client_id:e.GOOGLE_CLIENT_ID,client_secret:e.GOOGLE_CLIENT_SECRET,redirect_uri:callback,grant_type:'authorization_code',code_verifier:s.verifier})});if(!t.ok)return json({error:'Google rechazó la autenticación'},401);const token=await t.json();const p=await fetch('https://openidconnect.googleapis.com/v1/userinfo',{headers:{Authorization:'Bearer '+token.access_token}});if(!p.ok)return json({error:'No se pudo verificar la cuenta'},401);const u=await p.json();if(u.email_verified!==true||!u.sub||!u.email)return json({error:'Correo no verificado'},403);return redirect('/',[cookie('session',await seal(e,{sub:u.sub,email:u.email,name:u.name||'',exp:Date.now()+28800000}),28800),cookie('oauth_state','',0)])}
if(action==='logout'&&r.method==='POST'){if(r.headers.get('Origin')!==origin)return json({error:'Origen inválido'},403);return redirect('/',[cookie('session','',0)])}
if(action==='me'&&r.method==='GET'){const u=await read(e,get(r,'session'));return json(u?{authenticated:true,name:u.name,email:u.email,admin:u.email.toLowerCase()===e.ADMIN_EMAIL.trim().toLowerCase()}:{authenticated:false})}
return json({error:'Ruta no disponible'},404)
}catch{return json({error:'No se pudo completar la autenticación'},500)}
}