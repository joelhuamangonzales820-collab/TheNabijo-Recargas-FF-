// Administrative access is resolved from the verified session on every request.
export function normalizeAdminEmail(value){return typeof value==='string'?value.trim().toLowerCase():'';}
export function isOwner(env,u){const owner=normalizeAdminEmail(env.ADMIN_EMAIL);return u?.authMethod!=='password'&&!!owner&&typeof u?.sub==='string'&&!!u.sub&&normalizeAdminEmail(u.email)===owner;}
export async function ensureAdminRoles(db){await db.batch([
 db.prepare("CREATE TABLE IF NOT EXISTS store_admins (email TEXT PRIMARY KEY, granted_by TEXT NOT NULL, granted_at INTEGER NOT NULL)"),
 db.prepare("CREATE TABLE IF NOT EXISTS store_admin_audit (id INTEGER PRIMARY KEY AUTOINCREMENT,email TEXT NOT NULL, action TEXT NOT NULL, actor TEXT NOT NULL, created INTEGER NOT NULL)")
]);}
export async function hasAdminAccess(env,u){
 if(u?.authMethod==='password')return false;
 if(isOwner(env,u))return true;
 const email=normalizeAdminEmail(u?.email);
 if(!env.DB||!normalizeAdminEmail(env.ADMIN_EMAIL)||typeof u?.sub!=='string'||!u.sub||!email)return false;
 try{await ensureAdminRoles(env.DB);return !!await env.DB.prepare('SELECT 1 FROM store_admins WHERE email=?').bind(email).first()}catch{return false}
}
export async function adminRolesRoute(request,env,u){
 const json=(o,status=200)=>Response.json(o,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
 if(!isOwner(env,u))return json({error:'Solo el propietario puede administrar los accesos.'},403);
 if(!env.DB)return json({error:'Base de datos no disponible'},503);
 await ensureAdminRoles(env.DB);
 const owner=normalizeAdminEmail(env.ADMIN_EMAIL);
 if(request.method==='GET'){
  const rows=await env.DB.prepare('SELECT email,granted_at FROM store_admins WHERE email<>? ORDER BY granted_at DESC,email').bind(owner).all();
  return json({owner,admins:rows.results});
 }
 if(request.method!=='POST'||(!['https://thenabijo.pages.dev','https://thenabijostore.com'].includes(new URL(request.url).origin)||request.headers.get('Origin')!==new URL(request.url).origin))return json({error:'Solicitud no autorizada'},403);
 const raw=await request.text();if(raw.length>1500)return json({error:'Solicitud demasiado larga'},400);
 let b;try{b=JSON.parse(raw)}catch{return json({error:'Solicitud inválida'},400)}
 const email=normalizeAdminEmail(b?.email);
 if(email.length>254||!(/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(email))||!['grant','revoke'].includes(b?.action)||b?.confirmed!==true)return json({error:'Ingresa un correo válido y confirma la acción.'},400);
 if(email===owner)return json({error:'La cuenta propietaria no se puede retirar ni modificar.'},409);
 const now=Date.now();
 const change=b.action==='grant'?env.DB.prepare('INSERT OR IGNORE INTO store_admins(email,granted_by,granted_at) VALUES(?,?,?)').bind(email,u.sub,now):env.DB.prepare('DELETE FROM store_admins WHERE email=?').bind(email);
 const [result]=await env.DB.batch([change,env.DB.prepare('INSERT INTO store_admin_audit(email,action,actor,created) SELECT ?,?,?,? WHERE changes()=1').bind(email,b.action,u.sub,now)]);
 return json({ok:true,changed:result.meta.changes===1});
}

