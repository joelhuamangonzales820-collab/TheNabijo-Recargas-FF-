// Only the four public game documents may be framed, and only for the
// same-origin app shell. Account, payment and admin pages always remain DENY.
const games=new Set(['/super-sus','/roblox','/blood-strike','/mobile-legends']);
export function storefrontFrameAllowed(request,response){
 if(request.method!=='GET'||response.status!==200)return false;
 const url=new URL(request.url);
 const path=url.pathname.replace(/\.html$/,'');
 return games.has(path)&&url.searchParams.get('tn_embed')==='1'&&[...url.searchParams.keys()].length===1
  &&request.headers.get('Sec-Fetch-Dest')==='iframe'&&request.headers.get('Sec-Fetch-Site')==='same-origin';
}
export function applyFramePolicy(request,response){
 if(storefrontFrameAllowed(request,response)){
  response.headers.set('X-Frame-Options','SAMEORIGIN');
  // An existing CSP is never removed. The separate policy is intersected by browsers.
  response.headers.append('Content-Security-Policy',"frame-ancestors 'self'");
 }else response.headers.set('X-Frame-Options','DENY');
 return response;
}
