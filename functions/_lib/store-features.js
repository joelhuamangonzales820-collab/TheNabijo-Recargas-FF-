// Optional programs default to off; errors must not enable either program.
// Owner requested a temporary launch hold. Remove only with explicit approval.
export const RESELLERS_PAUSED=true;
export async function storeFeatures(db){
 const flags={resellers:false,otherGames:false};
 if(!db)return flags;
 try{const rows=(await db.prepare('SELECT feature,enabled FROM store_feature_flags').all()).results;for(const r of rows){if(Object.hasOwn(flags,r.feature))flags[r.feature]=r.enabled===1&&!(r.feature==='resellers'&&RESELLERS_PAUSED)}}catch(e){if(!/no such table:\s*store_feature_flags\b/i.test(String(e?.message||e)))throw e}
 return flags;
}
export async function featureSchema(db){await db.prepare("CREATE TABLE IF NOT EXISTS store_feature_flags(feature TEXT PRIMARY KEY CHECK(feature IN ('resellers','otherGames')),enabled INTEGER NOT NULL CHECK(enabled IN (0,1)))").run()}
export async function publicFeatures(db){try{return await storeFeatures(db)}catch{return {resellers:false,otherGames:false}}}
