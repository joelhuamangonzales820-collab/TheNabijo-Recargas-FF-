 // Classify only explicit supplier age labels; never infer age from a Robux amount.
export function robloxAgeGroup(name,section=''){
 const s=(String(name)+' '+String(section)).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[−–—]/g,'-');
 const minor=/(?:\bu[\s_-]*18\b|\bunder[\s_-]*18\b|\bmenor(?:es)?(?:\s+de)?\s+18\b|\bmenos\s+de\s+18\b|\bbelow[\s_-]*18\b|(?:^|[\s(\/])(?:-|<)\s*18\b|\b18\s*-\s*(?=$|[)\s]))/.test(s);
 const adult=/(?:\bo[\s_-]*18\b|\bover[\s_-]*18\b|\bmayor(?:es)?(?:\s+de)?\s+18\b|\b18\s*(?:anos\s*)?(?:o\s+mas|and\s+over|or\s+older|and\s+older)\b|(?:^|[\s(\/])(?:\+|>=)\s*18\b|\b18\s*\+|\badult(?:os|s)?\b)/.test(s);
 return minor===adult?null:minor?'u18':'18plus';
}

// Extract an actual Robux denomination; do not infer one from age labels.
export function robuxAmount(name){
 const s=String(name||'').replace(/\b(?:18\s*\+|\+\s*18|(?:o|u|over|under)[\s_-]*18)\b/gi,' ');
 const pattern='(?:[0-9]{1,3}(?:[,.\\s][0-9]{3})+|[0-9]+)';
 const a=s.match(new RegExp('(?:^|[^\\d])('+pattern+')\\s*robux\\b','i'));
 const b=s.match(new RegExp('\\brobux\\s*[:–—-]?\\s*('+pattern+')(?!\\d|\\s*[+-])','i'));
 const match=a||b;
 if(!match)return null;
 const n=Number(match[1].replace(/[,.\\s]/g,'').replace(/\s/g,''));
 return Number.isSafeInteger(n)&&n>0&&n<=1000000?n:null;
}
