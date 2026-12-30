// Public reference estimates only. Never used to settle or change an order.
export const EXCHANGE_MARGIN = 0.03;
export const COUNTRIES = [
 {
  "code": "PE",
  "name": "Perú",
  "currency": "PEN",
  "flag": "🇵🇪"
 },
 {
  "code": "MX",
  "name": "México",
  "currency": "MXN",
  "flag": "🇲🇽"
 },
 {
  "code": "CO",
  "name": "Colombia",
  "currency": "COP",
  "flag": "🇨🇴"
 },
 {
  "code": "BO",
  "name": "Bolivia",
  "currency": "BOB",
  "flag": "🇧🇴"
 },
 {
  "code": "CL",
  "name": "Chile",
  "currency": "CLP",
  "flag": "🇨🇱"
 },
 {
  "code": "AR",
  "name": "Argentina",
  "currency": "ARS",
  "flag": "🇦🇷"
 },
 {
  "code": "EC",
  "name": "Ecuador",
  "currency": "USD",
  "flag": "🇪🇨"
 },
 {
  "code": "US",
  "name": "Estados Unidos",
  "currency": "USD",
  "flag": "🇺🇸"
 },
 {
  "code": "DO",
  "name": "República Dominicana",
  "currency": "DOP",
  "flag": "🇩🇴"
 },
 {
  "code": "ES",
  "name": "España",
  "currency": "EUR",
  "flag": "🇪🇸"
 },
 {
  "code": "IT",
  "name": "Italia",
  "currency": "EUR",
  "flag": "🇮🇹"
 },
 {
  "code": "BR",
  "name": "Brasil",
  "currency": "BRL",
  "flag": "🇧🇷"
 },
 {
  "code": "UY",
  "name": "Uruguay",
  "currency": "UYU",
  "flag": "🇺🇾"
 },
 {
  "code": "PY",
  "name": "Paraguay",
  "currency": "PYG",
  "flag": "🇵🇾"
 },
 {
  "code": "CR",
  "name": "Costa Rica",
  "currency": "CRC",
  "flag": "🇨🇷"
 },
 {
  "code": "GT",
  "name": "Guatemala",
  "currency": "GTQ",
  "flag": "🇬🇹"
 },
 {
  "code": "HN",
  "name": "Honduras",
  "currency": "HNL",
  "flag": "🇭🇳"
 },
 {
  "code": "SV",
  "name": "El Salvador",
  "currency": "USD",
  "flag": "🇸🇻"
 },
 {
  "code": "PA",
  "name": "Panamá",
  "currency": "USD",
  "flag": "🇵🇦"
 },
 {
  "code": "NI",
  "name": "Nicaragua",
  "currency": "NIO",
  "flag": "🇳🇮"
 },
 {
  "code": "VE",
  "name": "Venezuela",
  "currency": "VES",
  "flag": "🇻🇪"
 }
];
const CURRENCIES = new Set(COUNTRIES.map(c=>c.currency).filter(c=>c!=='PEN'));
export const validCountry = code => typeof code==='string' && COUNTRIES.some(c=>c.code===code);
export function filterRates(rows,now=Date.now()){
 const rates={};
 if(!Array.isArray(rows))return rates;
 for(const row of rows){
  if(row?.base!=='PEN'||!CURRENCIES.has(row.quote)||!Number.isFinite(row.rate)||row.rate<=0||row.rate>1e9)continue;
  if(typeof row.date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(row.date))continue;
  const t=Date.parse(row.date+'T00:00:00Z');
  if(!Number.isFinite(t)||t>now+86400000||now-t>7*86400000)continue;
  if(!rates[row.quote]||rates[row.quote].date<row.date)rates[row.quote]={rate:row.rate,date:row.date};
 }
 return rates;
}
let cache=null,pending=null;
export async function internationalRates(){
 if(cache&&cache.expires>Date.now())return cache.rates;
 if(pending)return pending;
 pending=(async()=>{
  const url=new URL('https://api.frankfurter.dev/v2/rates');
  url.searchParams.set('base','PEN');url.searchParams.set('quotes',[...CURRENCIES].join(','));
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),10000);
  try{
   const r=await fetch(url.toString(),{headers:{Accept:'application/json'},redirect:'manual',signal:controller.signal});
   if(!r.ok)throw Error('FX unavailable');
   const rates=filterRates(await r.json());
   if(!Object.keys(rates).length)throw Error('FX unavailable');
   cache={rates,expires:Date.now()+300000};
   return rates;
  }finally{clearTimeout(timeout)}
 })();
 try{return await pending}finally{pending=null}
}
export async function ensureCountryPreferences(db){
 await db.prepare('CREATE TABLE IF NOT EXISTS customer_countries (user_id TEXT PRIMARY KEY REFERENCES customer_accounts(user_id) ON DELETE CASCADE, country TEXT NOT NULL, updated_at INTEGER NOT NULL)').run();
}
