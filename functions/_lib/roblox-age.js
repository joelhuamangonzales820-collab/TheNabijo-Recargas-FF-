 // Classify only explicit supplier age labels; never infer age from a Robux amount.
export function robloxAgeGroup(name,section=''){
 const s=(String(name)+' '+String(section)).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[−–—]/g,'-');
 const minor=/(?:\bu[\s_-]*18\b|\bunder[\s_-]*18\b|\bmenor(?:es)?(?:\s+de)?\s+18\b|\bmenos\s+de\s+18\b|\bbelow[\s_-]*18\b|(?:^|[\s(\/])(?:-|<)\s*18\b|\b18\s*-\s*(?=$|[)\s]))/.test(s);
 const adult=/(?:\bo[\s_-]*18\b|\bover[\s_-]*18\b|\bmayor(?:es)?(?:\s+de)?\s+18\b|\b18\s*(?:anos\s*)?(?:o\s+mas|and\s+over|or\s+older|and\s+older)\b|(?:^|[\s(\/])(?:\+|>=)\s*18\b|\b18\s*\+|\badult(?:os|s)?\b)/.test(s);
 return minor===adult?null:minor?'u18':'18plus';
}
