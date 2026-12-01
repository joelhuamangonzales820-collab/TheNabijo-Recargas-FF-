export async function ensureProfiles(db){
  if(!db)throw Error('DB unavailable');
  await db.prepare("CREATE TABLE IF NOT EXISTS customer_profiles (user_id TEXT PRIMARY KEY, alias TEXT NOT NULL COLLATE NOCASE UNIQUE, created_at INTEGER NOT NULL, CHECK(length(alias) BETWEEN 3 AND 24))").run();
}
export async function getProfile(db,userId){
  await ensureProfiles(db);
  return db.prepare('SELECT alias,created_at FROM customer_profiles WHERE user_id=?').bind(userId).first();
}
export function validAlias(value){
  if(typeof value!=='string')return false;
  return /^[A-Za-z0-9_]{3,24}$/.test(value)&&! /^(admin|administrador|soporte|support|moderador|moderator|staff|thenabijo|thenabijorecargasff|system|sistema|root|oficial|official)$/i.test(value.replace(/_/g,''));
}
