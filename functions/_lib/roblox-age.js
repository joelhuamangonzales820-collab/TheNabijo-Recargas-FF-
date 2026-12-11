 // Classify only explicit supplier age labels; never infer age from a Robux amount.
export function robloxAgeGroup(name,section=''){
 const s=(String(name)+' '+String(section)).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[−–—]/g,'-');
 const minor=/(?:\bu[\s_-]*18\b|\bunder[\s_-]*18\b|\bmenor(?:es)?(?:\s+de)?\s+18\b|\bmenos\s+de\s+18\b|\bbelow[\s_-]*18\b|(?:^|[\s(\/])(?:-|<)\s*18\b|\b18\s*-\s*(?=$|[)\s]))/.test(s);
 const adult=/(?:\bo[\s_-]*18\b|\bover[\s_-]*18\b|\bmayor(?:es)?(?:\s+de)?\s+18\b|\b18\s*(?:anos\s*)?(?:o\s+mas|and\s+over|or\s+older|and\s+older)\b|(?:^|[\s(\/])(?:\+|>=)\s*18\b|\b18\s*\+|\badult(?:os|s)?\b)/.test(s);
 return minor===adult?null:minor?'u18':'18plus';
}

// Extract an actual Robux denomination; do not infer one from age labels.
export function robuxAmount(name){
 const s=String(name||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[−–—]/g,'-')
 .replace(/(?:\b(?:over|under|o|u)[\s_-]*18\b|\b(?:mayor(?:es)?|menor(?:es)?)(?:\s+de)?\s+18(?:\s+anos)?\b|\b18\s*\+|(?:^|[^\d])(?:\+|-|>=|<)\s*18\b|\b18\s*(?:anos\s*)?(?:o\s+mas|and\s+over|or\s+older|and\s+older)\b)/gi,' ');
 const nums=[...s.matchAll(/(?<![\d,.])(?:\d{1,3}(?:[,. ]\d{3})+|\d+)(?![\d,.])/g)];
 if(nums.length!==1)return null;
 const n=Number(nums[0][0].replace(/[,. ]/g,''));
 // Accept explicit Robux or a bare denomination in an already classified Roblox offer.
 const rest=s.replace(nums[0][0],'').replace(/\bpor\s+usuario\b/gi,'').replace(/\b(?:roblox|robux|adult(?:os|s)?|global|recarga|recharge|top[\s-]*up|paquete|pack)\b/gi,'').replace(/[\s()[\]{}:|+_-]/g,'');
 if(rest)return null;
 return Number.isSafeInteger(n)&&n>0&&n<=1000000?n:null;
}
