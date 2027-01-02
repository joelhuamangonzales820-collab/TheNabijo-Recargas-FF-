(()=>{
const rb=!!document.querySelector('#rb-payment'),sus=!!document.querySelector('#sus-payment'),blood=!!document.querySelector('#blood-payment'),ml=!!document.querySelector('#ml-payment');
const game=rb?'roblox':sus?'super-sus':blood?'blood-strike':ml?'mobile-legends':'free-fire';
const pay=document.querySelector(rb?'#rb-payment':sus?'#sus-payment':blood?'#blood-payment':ml?'#ml-payment':'#pagar'),section=document.querySelector('#yape'),dialog=document.querySelector(rb?'#rb-verify':sus?'#verificar-id':blood?'#blood-verify':ml?'#ml-verify':'#pedido');
const player=document.querySelector(rb?'#rb-username':sus?'#sus-player':blood?'#blood-id':ml?'#ml-id':'#jugador'),price=document.querySelector(rb?'#rb-review-total':sus?'#sus-order-price':blood?'#blood-order-price':ml?'#ml-price':'#precio');
if(!pay||!section||!dialog||!player||!price)return;
const storage='thenabijo-yape-pending';
let epoch=0,busy=false,complete=false,countdown=null;
function stored(){try{return JSON.parse(sessionStorage.getItem(storage)||'null')}catch{return null}}
function remember(o){try{sessionStorage.setItem(storage,JSON.stringify(o))}catch{}}
function forget(){try{sessionStorage.removeItem(storage)}catch{}}
// The catalogue, order and payment all use integer cents. Never round soles.
function matchesBase(o,expected){const base=o.baseCent??o.cents,discount=o.discountCent??0;return Number.isSafeInteger(expected)&&expected>0&&base===expected&&Number.isSafeInteger(o.cents)&&o.cents>0&&Number.isSafeInteger(discount)&&discount>=0&&o.cents===base-discount&&(discount===0||!!o.campaign)}
function priceConflict(o,expected){show('El precio del pedido no coincide con el catálogo. No realices la transferencia. Si todavía no pagaste, cancela el pedido y vuelve a comprar. Si ya pagaste, contacta con soporte.');const summary=node('div',undefined,'yp-summary');summary.append(node('p','Precio seleccionado'),node('strong','S/ '+(expected/100).toFixed(2)),node('p','Importe del pedido anterior: S/ '+(o.cents/100).toFixed(2)));section.append(summary);if(o.paidDeclared!==true&&!o.bankDeclared)cancelOrderOption(o);}
function securityMessage(el,e){if(typeof window.showSecuritySupport==='function')window.showSecuritySupport(el,e);else el.textContent=e?.message||'Contacta a soporte antes de volver a pagar.'}
function node(tag,text,cls){const el=document.createElement(tag);if(text!==undefined)el.textContent=text;if(cls)el.className=cls;return el}
const style=node('style');
style.textContent=`
#yape-payment-dialog{position:fixed;inset:0;margin:auto;width:min(94vw,430px);max-height:90dvh;padding:20px;border:1px solid #3e5277;border-radius:24px;background:linear-gradient(155deg,#142845,#091525);color:#f5f7ff;overflow:auto;overscroll-behavior:contain;box-shadow:0 25px 90px #000a}
#yape-payment-dialog::backdrop{background:#030919ad;backdrop-filter:blur(10px)}
#yape-payment-dialog .yp-top{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:14px}
#yape-payment-dialog .yp-brand{display:flex;align-items:center;gap:10px}
#yape-payment-dialog .yp-logo{background:#74269b;color:white;font-weight:900;font-size:20px;letter-spacing:-1px;border-radius:12px;padding:9px 12px}
#yape-payment-dialog .yp-title{font-size:19px;margin:0;color:#fff}
#yape-payment-dialog .yp-close{width:36px;height:36px;padding:0;border-radius:50%;background:#ffffff16;color:white;font-size:20px;flex:none}
#yape-payment-dialog #yape{background:none;padding:0;margin:0;border-radius:0}
#yape-payment-dialog p{font-size:13px;line-height:1.5;margin:8px 0;color:#c6d2e5;overflow-wrap:anywhere}
#yape-payment-dialog .yp-summary{background:#09172b;border:1px solid #344967;border-radius:14px;padding:12px;text-align:center;margin:10px 0}
#yape-payment-dialog .yp-summary strong{color:#ffd044;font-size:30px;margin:4px 0;font-variant-numeric:tabular-nums}
#yape-payment-dialog .yp-summary p{margin:4px 0}
#yape-payment-dialog .yp-binance-estimate{font-size:14px;line-height:1.25;text-align:center}
#yape-payment-dialog .yp-binance-estimate:empty{display:none}
#yape-payment-dialog .yp-binance-estimate .tn-usdt-price{font-size:1em!important;margin:0;color:#f0b90b!important}
#yape-payment-dialog .yp-card{background:#10223b;border:1px solid #344967;border-radius:16px;padding:12px;margin:12px 0}
#yape-payment-dialog .yp-qr{display:block;width:min(100%,210px);height:auto;margin:10px auto;border:8px solid white;border-radius:12px;background:white}
#yape-payment-dialog .yp-center{text-align:center}
#yape-payment-dialog .yp-label{display:block;font-size:13px;font-weight:700;color:#e6ecf8;margin:6px 0}
#yape-payment-dialog .yp-number-row{display:flex;flex-direction:column;align-items:center;gap:8px}
#yape-payment-dialog input{width:100%;min-width:0;margin:0;background:#071426;border:1px solid #486080;border-radius:10px;color:white;padding:11px;font-size:16px}
#yape-payment-dialog .yp-number{text-align:center;font-weight:800}
#yape-payment-dialog .yp-copy{width:auto;min-height:32px;flex:none;background:#75299a;color:#fff;font-size:11px;padding:7px 15px;border-radius:9px}
#yape-payment-dialog .yp-countdown{display:flex;align-items:center;justify-content:center;gap:10px;border:1px solid #5c5030;background:#ffd0440d;color:#ffd044;border-radius:12px;padding:10px;margin:10px 0;font-size:13px}
#yape-payment-dialog .yp-countdown strong{font-size:23px;color:inherit;line-height:1;margin:0;font-variant-numeric:tabular-nums;letter-spacing:1px}
#yape-payment-dialog .yp-countdown[data-urgent=true]{color:#ff9a91;border-color:#a84d51;background:#a84d5126}
#yape-payment-dialog .yp-verify-card{border-color:#647ea5;padding:16px}#yape-payment-dialog .yp-verify-card h3{font-size:19px;text-align:center;color:#ffd044;margin:0 0 10px}#yape-payment-dialog .yp-code-example{display:block;width:100%;height:auto;border-radius:10px;margin:12px auto 5px;background:#fff}#yape-payment-dialog .yp-code{text-align:center;letter-spacing:10px;font-size:25px;font-weight:800;margin:7px 0 12px}
#yape-payment-dialog .yp-method{display:flex;gap:6px;flex-wrap:wrap;margin:8px 0 12px}#yape-payment-dialog .yp-method button{width:auto;flex:1;background:#192e49;color:#e1eafa;border:1px solid #506783;font-size:12px;padding:10px 7px}#yape-payment-dialog .yp-method button[aria-pressed=true]{background:#ffd044;color:#101827;border-color:#ffd044}#yape-payment-dialog .yp-bank input{margin:5px 0 9px}#yape-payment-dialog .yp-code::placeholder{letter-spacing:6px;color:#8192ad}
#yape-payment-dialog .yp-primary{background:linear-gradient(135deg,#ffe38f,#d7a13c);color:#101827;border:1px solid #ffe39a;border-radius:14px;display:block;width:100%;box-sizing:border-box;min-height:54px;padding:14px 16px;margin:10px 0 0;font:inherit;font-size:16px;font-weight:850;text-align:center;cursor:pointer;box-shadow:0 4px 14px #d7a13c33}#yape-payment-dialog .yp-primary[hidden]{display:none!important}#yape-payment-dialog .yp-primary:disabled{opacity:.5;cursor:not-allowed}
#yape-payment-dialog .yp-cancel-order{background:transparent;color:#ffabb3;border:1px solid #a84d51;display:block;margin:10px auto 0;border-radius:10px;width:78%;min-height:40px;padding:9px 12px;font-size:12px;font-weight:600;cursor:pointer}#yape-payment-dialog .yp-cancel-order:disabled{opacity:.5}
#yape-payment-dialog .yp-wallet{background:transparent;color:#e0e9fa;border:1px solid #61789b;margin-top:8px;border-radius:12px}
#yape-payment-dialog .yp-meta{font-size:11px;color:#aebcd0}
#yape-payment-dialog .yp-feedback:empty{display:none}
#yape-payment-dialog .yp-choice-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin:14px 0}#yape-payment-dialog .yp-choice{min-width:0;width:100%;min-height:88px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:5px;background:#080f1d;color:#f7faff;border:1px solid #36465b;border-radius:15px;padding:12px 5px;box-shadow:0 3px 9px #0003}#yape-payment-dialog .yp-choice[aria-pressed=true]{border-color:#ffd044;background:#172b42;box-shadow:0 0 0 1px #ffd044,inset 0 0 15px #ffd04412}#yape-payment-dialog .yp-choice .yp-logo{font-size:22px;background:linear-gradient(130deg,#ac2bae,#75219d);border-radius:10px;padding:5px 20px}#yape-payment-dialog .yp-choice-balance{color:#57e6a3;font-size:17px;margin:0;line-height:1.2;font-variant-numeric:tabular-nums}#yape-payment-dialog .yp-choice-title{font-size:15px;color:#fff;margin:5px 0 0}#yape-payment-dialog .yp-choice-hint{text-align:center;min-height:22px}#yape-payment-dialog .yp-choice-confirm:disabled{opacity:.45}
#yape-payment-dialog .yp-choice.yp-wallet-card{position:relative;overflow:hidden;isolation:isolate;border:1px solid #e9c477;background:radial-gradient(ellipse at 95% 5%,#d8aa4a45,transparent 55%),linear-gradient(145deg,#30271a,#0d0c0a 65%,#292116);color:#f8e1a2;box-shadow:inset 0 1px 0 #fff0bd66,0 4px 0 #70501f,0 6px 16px #0005;min-height:106px;padding:10px 6px}
#yape-payment-dialog .yp-wallet-card::before{content:"";position:absolute;inset:4px;border:1px solid #d6ac5b45;border-radius:11px;pointer-events:none;z-index:-1}
#yape-payment-dialog .yp-wallet-card .yp-choice-balance{color:#ffdf83;font-size:clamp(15px,4.7vw,23px);max-width:100%;overflow-wrap:anywhere;font-variant-numeric:tabular-nums;text-shadow:0 1px 0 #624714}
#yape-payment-dialog .yp-wallet-label{font-size:11px;letter-spacing:.06em;font-weight:850;color:#ffedbe}#yape-payment-dialog .yp-wallet-note{font-size:10px;color:#e2cda2;font-weight:650}
#yape-payment-dialog .yp-wallet-card[aria-pressed=true]{border:2px solid #ffe39a;box-shadow:0 0 0 2px #d6ac5b66,inset 0 1px 0 #fff0bd66,0 0 15px #ffce4a44}
#yape-payment-dialog .yp-choice:focus-visible{outline:3px solid #fff0b5;outline-offset:3px}
@media(prefers-reduced-motion:reduce){#yape-payment-dialog .yp-wallet-card{transition:none}}
#yape-payment-dialog .yp-track{text-align:center;padding:18px 12px;border-radius:16px;border:1px solid #776132;background:#ffd0440c}
#yape-payment-dialog .yp-track h3{font-size:23px;color:#ffd044;margin:8px 0}
#yape-payment-dialog .yp-track[data-state=sent]{border-color:#38b981;background:#12392d}
#yape-payment-dialog .yp-track[data-state=sent] h3{color:#75f0b0}
#yape-payment-dialog .yp-track[data-state=attention]{border-color:#a84d51;background:#a84d5126}
#yape-payment-dialog .yp-track[data-state=attention] h3{color:#ffb2ba}
#yape-payment-dialog .yp-track-icon{font-size:34px;line-height:1.3;display:inline-grid;place-items:center;width:48px;height:48px}
#yape-payment-dialog .yp-track[data-state=review] .yp-track-icon{color:#ffd044}
#yape-payment-dialog .yp-clock{width:42px;height:42px;animation:yp-clock-turn 2.4s linear infinite;transform-origin:center}
@keyframes yp-clock-turn{to{transform:rotate(360deg)}}
#yape-payment-dialog .feedback{border-top:1px solid #38536d;margin:18px 0 8px;padding-top:14px;text-align:left}
#yape-payment-dialog .feedback h2{font-size:17px;color:#ffd044}
#yape-payment-dialog .stars{display:flex;justify-content:center;gap:2px;margin:10px 0}
#yape-payment-dialog .stars button{width:auto;background:transparent;color:#9aacc4;font-size:32px;line-height:1;padding:5px;flex:1}
#yape-payment-dialog .stars button.selected{color:#ffd044}
#yape-payment-dialog .quick-reviews{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0}
#yape-payment-dialog .quick-reviews button{width:auto;background:#102541;color:#dbeafe;border:1px solid #45658a;font-size:12px;padding:8px;border-radius:999px}
#yape-payment-dialog .quick-reviews button[aria-pressed=true]{background:#ffd044;color:#111827;border-color:#ffd044}
#yape-payment-dialog .feedback textarea{display:block;width:100%;resize:vertical;min-height:85px;background:#08162a;color:#fff;border:1px solid #45658a;border-radius:12px;padding:10px;font:inherit;margin:8px 0}
#yape-payment-dialog .feedback label{display:block;font-size:12px;line-height:1.5;margin:8px 0}
#yape-payment-dialog .feedback input[type=checkbox]{width:auto;margin:0 5px 0 0}
#yape-payment-dialog .feedback .rated{color:#ffd044;font-size:24px;letter-spacing:3px}
#yape-payment-dialog .feedback .review-comment{white-space:pre-wrap}
@media(prefers-reduced-motion:reduce){#yape-payment-dialog .yp-clock{animation:none}}
#yape-payment-dialog .yp-track-steps{display:flex;justify-content:space-between;gap:6px;margin:14px 0;font-size:11px;color:#98a8bd}
#yape-payment-dialog .yp-track-steps span[data-done=true]{color:#75f0b0;font-weight:750}
#yape-payment-dialog a{color:#ffd044}
@media(prefers-reduced-motion:reduce){#yape-payment-dialog[open],#yape-payment-dialog::backdrop{animation:none!important}}
`;
style.textContent+='\n#yape-payment-dialog .yp-official-logo{display:block;width:64px;height:64px;object-fit:contain;border-radius:12px;margin:0;padding:0;border:0;background:transparent}#yape-payment-dialog .yp-brand{min-width:0;flex:1}#yape-payment-dialog .yp-title{font-size:clamp(15px,4.2vw,19px);line-height:1.3;white-space:normal}';
style.textContent += "#yape-payment-dialog .yp-choice:not(.yp-wallet-card){justify-content:center;align-items:center}#yape-payment-dialog .yp-choice:not(.yp-wallet-card) .yp-official-logo{width:76px;height:76px;max-width:100%;object-fit:contain;margin:auto;padding:0;border-radius:12px;box-shadow:none}";
style.textContent+=`
#yape-payment-dialog.yp-binance-compact[open]{display:flex;flex-direction:column;box-sizing:border-box;max-height:96dvh;padding:12px;overflow:hidden}
#yape-payment-dialog.yp-binance-compact .yp-top{flex:none;margin-bottom:6px}
#yape-payment-dialog.yp-binance-compact .yp-title{font-size:16px;line-height:1.2}
#yape-payment-dialog.yp-binance-compact #yape{display:flex;flex-direction:column;min-height:0;gap:5px;overflow:hidden}
#yape-payment-dialog .yp-binance-body{min-height:0;overflow:auto;overscroll-behavior:contain;flex:1 1 auto}
#yape-payment-dialog .yp-binance-body p{font-size:11px;line-height:1.3;margin:3px 0}
#yape-payment-dialog .yp-binance-body .yp-summary{margin:5px 0;padding:5px 8px}
#yape-payment-dialog .yp-binance-body .yp-summary strong{font-size:25px;line-height:1.1}
#yape-payment-dialog .yp-binance-body .yp-card{padding:8px;margin:5px 0}
#yape-payment-dialog .yp-binance-body .yp-countdown{margin:5px 0;padding:5px;font-size:11px}
#yape-payment-dialog .yp-binance-body .yp-countdown strong{font-size:17px}
#yape-payment-dialog .yp-binance-body .yp-qr{width:min(100%,112px);height:auto;margin:4px auto;border-width:4px}
#yape-payment-dialog .yp-binance-body .yp-label{font-size:11px;margin:4px 0 2px}
#yape-payment-dialog .yp-binance-body .yp-number-row{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:6px}
#yape-payment-dialog .yp-binance-body .yp-number{box-sizing:border-box;padding:6px;font-size:18px;min-height:34px}
#yape-payment-dialog .yp-binance-body .yp-copy{background:#F0B90B;color:#151515;padding:6px 9px;font-size:10px;min-height:34px;white-space:nowrap;font-weight:800}
#yape-payment-dialog .yp-binance-footer{flex:none;display:grid;grid-template-columns:minmax(0,1.3fr) minmax(0,1fr);gap:5px;align-items:center;background:#101f33;padding-top:5px;border-top:1px solid #344967}
#yape-payment-dialog .yp-binance-footer .yp-primary,#yape-payment-dialog .yp-binance-footer .yp-cancel-order{width:100%;margin:0;padding:8px 5px;min-height:40px;font-size:12px;border-radius:9px;box-sizing:border-box}
#yape-payment-dialog .yp-binance-footer .yp-cancel-order{color:#ffb2ba;background:#54232e;border-color:#ad5363}
#yape-payment-dialog .yp-binance-footer .yp-wallet{grid-column:1/-1;margin:0;min-height:27px;padding:4px;font-size:10px;width:100%}
#yape-payment-dialog .yp-binance-footer .yp-feedback{grid-column:1/-1;margin:0;font-size:11px}
`;

// Compact first step for Yape: responsive QR and recipient details, with payment actions in one view.
style.textContent+=`
#yape-payment-dialog.yp-yape-compact[open]{box-sizing:border-box;width:min(94vw,430px);max-height:calc(100dvh - 16px);padding:14px;border-radius:20px;overflow:auto}
#yape-payment-dialog.yp-yape-compact .yp-top{margin-bottom:6px;gap:8px}
#yape-payment-dialog.yp-yape-compact .yp-title{font-size:clamp(16px,4.4vw,19px);line-height:1.2}
#yape-payment-dialog.yp-yape-compact .yp-close{width:34px;height:34px;min-height:34px;flex:none}
#yape-payment-dialog.yp-yape-compact #yape{display:flex;flex-direction:column;gap:8px;margin:0;padding:0;min-width:0}
#yape-payment-dialog.yp-yape-compact p{font-size:12px;line-height:1.3;margin:0}
#yape-payment-dialog.yp-yape-compact .yp-yape-product{font-size:13px;color:#e8f1ff;font-weight:750;overflow-wrap:anywhere;text-align:center}
#yape-payment-dialog.yp-yape-compact .yp-yape-transfer{display:grid;grid-template-columns:minmax(0,0.9fr) minmax(0,1.15fr);align-items:center;gap:12px;margin:0;padding:10px;background:linear-gradient(145deg,#142a43,#0b192d);border:1px solid #406185;border-radius:14px;box-sizing:border-box}
#yape-payment-dialog.yp-yape-compact .yp-yape-qr-col{display:flex;flex-direction:column;align-items:center;gap:6px;min-width:0;text-align:center}
#yape-payment-dialog.yp-yape-compact .yp-yape-qr-col .yp-qr{display:block;width:min(100%,144px);height:auto;max-height:none;box-sizing:border-box;border:4px solid #fff;border-radius:8px;margin:0;object-fit:contain;background:white}
#yape-payment-dialog.yp-yape-compact .yp-yape-qr-col p{font-size:11px;color:#c4d2e4}
#yape-payment-dialog.yp-yape-compact .yp-yape-details{min-width:0;display:flex;flex-direction:column;align-items:stretch;gap:5px}
#yape-payment-dialog.yp-yape-compact .yp-yape-details .yp-label{font-size:11px;line-height:1.25;margin:0;color:#c6d6ea}
#yape-payment-dialog.yp-yape-compact .yp-yape-amount{font-size:clamp(23px,6.3vw,30px);line-height:1.1;color:#ffd044;letter-spacing:-.7px;white-space:nowrap;font-weight:850;font-variant-numeric:tabular-nums;text-align:left}
#yape-payment-dialog.yp-yape-compact .yp-yape-recipient{display:block;line-height:1.25;font-size:13px;color:#f4f7ff;font-weight:800;overflow-wrap:anywhere}
#yape-payment-dialog.yp-yape-compact .yp-number-row{min-width:0;display:flex;flex-direction:column;align-items:stretch;gap:4px}
#yape-payment-dialog.yp-yape-compact .yp-number{box-sizing:border-box;width:100%;min-width:0;min-height:34px;padding:5px 6px;margin:0;text-align:left;font-size:16px;font-variant-numeric:tabular-nums;letter-spacing:.1px;border-radius:8px}
#yape-payment-dialog.yp-yape-compact .yp-copy{box-sizing:border-box;width:100%;min-height:34px;padding:5px 6px;white-space:nowrap;font-size:11px;font-weight:800;line-height:1.2;margin:0;border-radius:8px;background:linear-gradient(135deg,#9638ba,#702093);color:white;border:1px solid #b568cd;cursor:pointer}
#yape-payment-dialog.yp-yape-compact .yp-feedback:not(:empty){font-size:11px;line-height:1.25}
#yape-payment-dialog.yp-yape-compact .yp-countdown{margin:0;padding:7px;min-height:35px;box-sizing:border-box;font-size:12px;gap:8px}
#yape-payment-dialog.yp-yape-compact .yp-countdown strong{font-size:19px}
#yape-payment-dialog.yp-yape-compact .yp-yape-actions{display:grid;grid-template-columns:minmax(0,1.25fr) minmax(0,1fr);align-items:stretch;gap:7px}
#yape-payment-dialog.yp-yape-compact .yp-yape-actions .yp-primary,#yape-payment-dialog.yp-yape-compact .yp-yape-actions .yp-cancel-order{width:100%;min-height:44px;box-sizing:border-box;margin:0;padding:7px 5px;font-size:13px;line-height:1.2;border-radius:10px}
#yape-payment-dialog.yp-yape-compact .yp-yape-actions .yp-primary{font-weight:850}
#yape-payment-dialog.yp-yape-compact .yp-yape-actions .yp-cancel-order{color:#ffc4c9;background:linear-gradient(135deg,#782b39,#4b1b27);border-color:#bd5965;font-weight:800}
#yape-payment-dialog.yp-yape-compact .yp-yape-actions .yp-feedback,#yape-payment-dialog.yp-yape-compact .yp-yape-actions .yp-wallet{grid-column:1/-1;margin:0}
#yape-payment-dialog.yp-yape-compact .yp-yape-actions .yp-wallet{width:100%;min-height:30px;padding:5px;font-size:11px;font-weight:700;border-radius:8px}
@media(max-width:350px){
 #yape-payment-dialog.yp-yape-compact[open]{padding:10px}
 #yape-payment-dialog.yp-yape-compact .yp-yape-transfer{gap:8px;padding:8px}
 #yape-payment-dialog.yp-yape-compact .yp-number{font-size:15px}
 #yape-payment-dialog.yp-yape-compact .yp-yape-amount{font-size:22px}
}
@media(max-height:460px){
 #yape-payment-dialog.yp-yape-compact[open]{padding:9px}
 #yape-payment-dialog.yp-yape-compact #yape{gap:5px}
 #yape-payment-dialog.yp-yape-compact .yp-yape-transfer{padding:6px}
 #yape-payment-dialog.yp-yape-compact .yp-yape-details{gap:3px}
 #yape-payment-dialog.yp-yape-compact .yp-top{margin-bottom:4px}
}
`;

style.textContent+=`
#yape-payment-dialog{box-sizing:border-box;border:1px solid #d4ae61;background:radial-gradient(ellipse at 94% 0%,#b3873d4a,transparent 42%),radial-gradient(ellipse at 5% 95%,#14537e49,transparent 50%),linear-gradient(148deg,#182f50,#0c1a30 58%,#0a1526);box-shadow:inset 0 1px 1px #ffe7a64a,0 5px 0 #594421,0 20px 65px #000a;scrollbar-color:#a78342 #102037}
#yape-payment-dialog .yp-title{color:#fff2d1;font-weight:800;text-shadow:0 2px 3px #0007}
#yape-payment-dialog .yp-close{border:1px solid #dbb66c99;background:linear-gradient(145deg,#35435b,#14263c);box-shadow:0 2px 0 #060f1c}
#yape-payment-dialog .yp-summary,#yape-payment-dialog .yp-card{border-color:#b3925590;background:radial-gradient(ellipse at 95% 0%,#d7a8461c,transparent 55%),linear-gradient(155deg,#152b46,#0b192d);box-shadow:inset 0 1px 0 #ffe3a31a,0 4px 0 #091423}
#yape-payment-dialog .yp-choice:not(.yp-wallet-card){border-color:#ab8b50;background:radial-gradient(ellipse at 50% 0%,#d8b04c20,transparent 55%),linear-gradient(145deg,#192f4a,#101b30);box-shadow:inset 0 1px 0 #ffe4a524,0 4px 0 #0a1421,0 7px 14px #0004}
#yape-payment-dialog .yp-method-list .yp-choice:not(.yp-wallet-card){display:grid;grid-template-columns:52px minmax(0,1fr);grid-template-rows: auto auto;gap:2px 12px;align-items:center;justify-items:start;min-height:64px;padding:8px 13px;text-align:left}
#yape-payment-dialog .yp-method-list .yp-choice:not(.yp-wallet-card) .yp-official-logo{grid-row:1/4;width:48px;height:48px;margin:0}
#yape-payment-dialog .yp-method-list .yp-bank-label{text-align:left;align-self:end}
#yape-payment-dialog .yp-method-list .yp-choice:not(.yp-wallet-card) small{color:#b9c9df;align-self:start}
#yape-payment-dialog .yp-method-list .yp-choice.yp-wallet-card{min-height:64px;display:grid;grid-template-columns:minmax(0,1fr) auto;grid-template-rows:auto auto;gap:4px 8px;align-items:center;text-align:left;justify-items:start;padding:10px 13px}
#yape-payment-dialog .yp-method-list .yp-wallet-card .yp-choice-balance{grid-column:2;grid-row:1/3}
#yape-payment-dialog .yp-method-list .yp-wallet-card .yp-wallet-note{grid-column:1;grid-row:2}
#yape-payment-dialog .yp-method-list .yp-choice .yp-bank-mosaic{border-radius:9px;object-fit:contain;box-sizing:border-box;background:white}
#yape-payment-dialog .yp-bank-label{font-size:13px;font-weight:850;text-align:center;color:#fff0c4}
#yape-payment-dialog .yp-bank-field{box-sizing:border-box;width:100%;margin:5px 0 11px;padding:11px;border:1px solid #b6985f;border-radius:10px;background:#0c192c;color:#fff;font:inherit;min-height:42px}
#yape-payment-dialog .yp-bank-actions{display:grid;grid-template-columns:1.2fr 1fr;gap:8px}
#yape-payment-dialog .yp-bank-actions .yp-primary,#yape-payment-dialog .yp-bank-actions .yp-cancel-order{width:100%;margin:0;min-height:44px;font-size:12px;padding:8px}
#yape-payment-dialog .yp-bank-actions .yp-feedback{grid-column:1/-1}
#yape-payment-dialog .yp-choice[aria-pressed=true]{border-color:#ffe29b;box-shadow:0 0 0 1px #f7cc6c,0 4px 0 #71531e,inset 0 1px 0 #fff0a963}
#yape-payment-dialog.yp-yape-compact .yp-yape-transfer{grid-template-columns:minmax(0,.83fr) minmax(0,1.17fr);gap:9px 10px;border-color:#d1ab62;background:radial-gradient(ellipse at 95% 0%,#c6983a24,transparent 52%),linear-gradient(145deg,#162f4c,#0c1c33);box-shadow:inset 0 1px 1px #ffe5a32a,0 4px 0 #071525}
#yape-payment-dialog.yp-yape-compact .yp-yape-amount-head{grid-column:1/-1;display:grid;justify-items:center;gap:3px;text-align:center;padding:6px 4px 9px;border-bottom:1px solid #be9c5c55}
#yape-payment-dialog.yp-yape-compact .yp-yape-amount-head .yp-label{margin:0;color:#f2dfb5;font-size:11px}
#yape-payment-dialog.yp-yape-compact .yp-yape-amount{font-size:clamp(27px,8vw,36px);color:#ffd774;text-align:center;text-shadow:0 2px 0 #76521d,0 4px 14px #ffc04d30}
#yape-payment-dialog.yp-yape-compact .yp-yape-qr-col{gap:5px}
#yape-payment-dialog.yp-yape-compact .yp-yape-qr-col .yp-qr{width:min(100%,142px);border-width:4px}
#yape-payment-dialog.yp-yape-compact .yp-number-row{display:grid;grid-template-columns:minmax(0,1fr) 32px;align-items:center;gap:4px;min-width:0;white-space:nowrap}
#yape-payment-dialog.yp-yape-compact .yp-number{min-width:0;width:100%;font:800 clamp(12px,3.9vw,16px)/1.2 system-ui,sans-serif;letter-spacing:0;white-space:nowrap;text-overflow:clip;padding:7px 4px}
#yape-payment-dialog.yp-yape-compact .yp-copy{width:32px;min-width:32px;height:34px;padding:0;display:grid;place-items:center;font-size:19px;border-radius:8px;flex:none;background:linear-gradient(155deg,#b050ca,#702193);box-shadow:0 2px 0 #4d175f}
#yape-payment-dialog.yp-yape-compact .yp-copy svg{width:17px;height:17px;display:block}
#yape-payment-dialog.yp-yape-compact .yp-yape-recipient{font-size:14px;font-weight:850;color:#fff2d0}
#yape-payment-dialog.yp-yape-compact .yp-yape-details .yp-label{font-size:11px;line-height:1.25}
#yape-payment-dialog.yp-yape-compact .yp-yape-discount{font-size:11px;color:#b6efc7}
#yape-payment-dialog.yp-yape-compact .yp-yape-actions .yp-primary{box-shadow:0 3px 0 #98702b,0 6px 10px #0004}
#yape-payment-dialog.yp-yape-compact .yp-yape-actions .yp-cancel-order{box-shadow:0 3px 0 #4b1925}
#yape-payment-dialog.yp-tracking-view[open]{padding:14px;max-height:calc(100dvh - 18px)}
#yape-payment-dialog.yp-tracking-view .yp-top{margin-bottom:7px}
#yape-payment-dialog.yp-tracking-view .yp-track-sum{margin:11px 0 9px;padding:10px}
#yape-payment-dialog.yp-tracking-view .yp-track-sum strong{font-size:27px;color:#ffd774;text-shadow:0 2px 0 #79541e}
#yape-payment-dialog.yp-tracking-view .yp-track-id{font-size:11px;color:#aebfd4;margin:6px 0;overflow-wrap:anywhere}
#yape-payment-dialog.yp-tracking-view .yp-track-link{display:block;padding:11px 12px;margin:9px 0 4px;border-radius:10px;border:1px solid #d1ac64;background:linear-gradient(150deg,#fbe5a1,#c99340);color:#22180a;text-align:center;font-size:13px;font-weight:850;text-decoration:none;box-shadow:0 3px 0 #725020}
#yape-payment-dialog.yp-tracking-view .yp-meta{font-size:11px;line-height:1.4}
#yape-payment-dialog .yp-wait-feedback:before{content:"";display:inline-block;width:11px;height:11px;margin-right:6px;border:2px solid #ffffff33;border-top-color:#ffd774;border-radius:50%;vertical-align:-2px;animation:yp-clock-turn .8s linear infinite}
@media(max-width:340px){#yape-payment-dialog.yp-yape-compact .yp-yape-transfer{gap:7px;padding:7px;grid-template-columns:minmax(0,.76fr) minmax(0,1.24fr)}#yape-payment-dialog.yp-yape-compact .yp-number-row{grid-template-columns:minmax(0,1fr) 29px}#yape-payment-dialog.yp-yape-compact .yp-copy{width:29px;min-width:29px}#yape-payment-dialog.yp-tracking-view[open]{padding:11px}}
@media(prefers-reduced-motion:reduce){#yape-payment-dialog .yp-wait-feedback:before{animation:none}}
`;
document.head.append(style);
const modal=node('dialog');modal.id='yape-payment-dialog';modal.setAttribute('aria-labelledby','yp-title');
const top=node('div',undefined,'yp-top'),brand=node('div',undefined,'yp-brand'),title=node('h2','Realice el pago con el siguiente monto','yp-title'),close=node('button','✕','yp-close');
title.id='yp-title';close.type='button';close.setAttribute('aria-label','Cerrar ventana de pago');brand.append(title);top.append(brand,close);modal.append(top,section);document.body.append(modal);
pay.textContent=blood?'CONTINUAR CON EL PAGO':'REALIZAR PAGO';
function setBusy(value){busy=value;close.disabled=value}
function stopCountdown(){if(countdown!==null){clearInterval(countdown);countdown=null}}
function show(text,heading='Realice el pago con el siguiente monto'){title.textContent=heading;modal.classList.remove('yp-binance-compact','yp-yape-compact','yp-tracking-view');stopCountdown();section.hidden=false;section.replaceChildren(node('p',text));if(!modal.open)modal.showModal()}
function expire(o){show('El plazo de 15 minutos ha vencido. No realices otra transferencia. Si ya pagaste, contacta con soporte e indica el número de pedido. Si no pagaste, cierra esta ventana para iniciar un nuevo pedido.');section.append(node('p','Pedido: '+o.orderId,'yp-meta'));const link=node('a','Consultar Mis pedidos');link.href='/mis-pedidos.html';section.append(link)}
function startCountdown(o,box,clock){
  const tick=()=>{const left=Math.max(0,Math.ceil((o.expires-Date.now())/1000));clock.textContent=String(Math.floor(left/60)).padStart(2,'0')+':'+String(left%60).padStart(2,'0');box.dataset.urgent=String(left<=60);if(left===0&&!busy)expire(o)};
  stopCountdown();countdown=setInterval(tick,250);tick();
}
function dismiss(){if(busy)return;stopCountdown();modal.close();if(complete){if(dialog.open)dialog.close()}else if(dialog.open){pay.disabled=false}}
close.onclick=dismiss;modal.addEventListener('cancel',e=>{e.preventDefault();dismiss()});
function reset(){stopCountdown();epoch++;complete=false;setBusy(false);pay.disabled=true;if(modal.open)modal.close();section.hidden=true;section.replaceChildren()}
window.resetYapeCheckout=reset;
async function call(data){
  const r=await fetch('/api/yape/orders',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
  const j=await r.json();if(!r.ok)throw Object.assign(Error(j.error||'No se pudo completar la solicitud'),{httpStatus:r.status,code:j.code,balanceCent:j.balanceCent,missingCent:j.missingCent,blockedUntil:j.blockedUntil});return j;
}
function cancelOrderOption(o,parent=section){
 const button=node('button','CANCELAR PEDIDO','yp-cancel-order'),msg=node('p','','yp-feedback');button.type='button';msg.setAttribute('role','status');
 parent.append(button,msg);
 button.onclick=async()=>{
  if(busy||button.disabled)return;
  if(!confirm('¿Cancelar este pedido? Hazlo solo si todavía no has pagado.'))return;
  const my=epoch;button.disabled=true;setBusy(true);
  try{
   const j=await call({action:'cancel_own',orderId:o.orderId,confirmed:true});
   if(j.status!=='cancelled')throw Error('No se confirmó la cancelación.');
   if(stored()?.orderId===o.orderId)forget();
   if(my!==epoch)return;
   showTracking(o,'cancelled',null,null,j.message);
   const back=node('button','VOLVER A LA TIENDA','yp-primary');back.type='button';back.onclick=dismiss;section.append(back);
  }catch(e){if(my===epoch){msg.textContent=e.message;button.disabled=false}}
  finally{if(my===epoch)setBusy(false)}
 };
}
function trackingPresentation(status,providerState,remoteState){return window.TNOrderProgress.describe(status,providerState,remoteState)}
function showTracking(o,status,providerState=null,balanceCent=null,detail=null,remoteState=null){
 if(status==='paid'&&(o.manualDelivery===true||Number.isSafeInteger(o.productId)&&o.productId>=950001&&o.productId<=950006))providerState='manual_pending';
 complete=true;stopCountdown();
 const state=trackingPresentation(status,providerState,remoteState);
 show('','Seguimiento de tu pedido');section.replaceChildren();modal.classList.add('yp-tracking-view');
 const track=window.TNOrderProgress.create(status,providerState,remoteState);track.setAttribute('role','status');track.setAttribute('aria-live','polite');
 if((status==='cancelled'||o.bankDeclared===true&&status==='review')&&detail)track.append(node('p',detail,'yp-meta'));
 const summary=node('div',undefined,'yp-summary yp-track-sum');summary.append(node('p',o.product||'Tu pedido'),node('strong',o.binanceAmount?o.binanceAmount+' USDT':'S/ '+(o.cents/100).toFixed(2)));section.append(track,summary);
 if(Number.isSafeInteger(balanceCent))section.append(node('p','Saldo restante: S/ '+(balanceCent/100).toFixed(2)));
 const link=node('a','Consultar Mis pedidos','yp-track-link');link.href='/mis-pedidos.html';section.append(node('p','Pedido: '+o.orderId,'yp-track-id'),link);
 if(['review','sending','delivery','manual'].includes(state.key))section.append(node('p','El estado se actualiza automáticamente. Puedes cerrar esta ventana y seguirlo en Mis pedidos.','yp-meta'));
 if(state.key==='sent'){section.append(node('p','Gracias por comprar en TheNabijoStore.'));if(typeof window.createOrderRating==='function')section.append(window.createOrderRating({id:o.orderId}));}
 return state.key;
}
// Only real server responses change the steps; animation never advances the state.
async function followAutomatic(o,my,status,balanceCent=null,providerState=null){
 let remoteState=null,lastKey=trackingPresentation(status,providerState,remoteState).key;
 for(let i=0;i<44;i++){
  await new Promise(resolve=>setTimeout(resolve,i<4?5000:15000));
  if(my!==epoch||!modal.open||!complete)return;
  try{
   let detail=null;
   if(status==='review'){const r=await call({action:'check_auto',orderId:o.orderId});status=r.status;detail=r.message;if(r.dispatch)providerState=r.dispatch;}
   if(status==='paid'){const r=await fetch('/api/yape/orders?'+new URLSearchParams({view:'delivery_status',orderId:o.orderId}),{cache:'no-store'});const j=await r.json();if(r.ok){status=j.status;providerState=j.providerState;remoteState=j.remoteState;}}
   if(my!==epoch||!modal.open||!complete)return;
   const key=trackingPresentation(status,providerState,remoteState).key;
   if(key!==lastKey){showTracking(o,status,providerState,balanceCent,detail,remoteState);lastKey=key;}
   if(key==='sent'||key==='attention')return;
  }catch{}
 }
}
function walletOption(o,label='PAGAR CON SALDO DE MI BILLETERA'){
  const button=node('button',label,'yp-primary yp-choice-confirm'),msg=node('p','','yp-feedback');
  button.type='button';msg.setAttribute('role','status');section.append(button,msg);
  button.onclick=async()=>{
    if(busy||button.disabled)return;
    if(Date.now()>=o.expires){expire(o);return}
    if(!confirm('¿Usar S/ '+(o.cents/100).toFixed(2)+' de tu billetera para esta compra? No lo hagas si ya pagaste por Yape.'))return;
    if(Date.now()>=o.expires){expire(o);return}
    button.disabled=true;setBusy(true);const my=epoch;msg.classList.add('yp-wait-feedback');msg.textContent='Procesando el pago…';
    try{
      const j=await call({action:'wallet_buy',orderId:o.orderId,expectedCents:o.cents});
      if(!['paid','delivered','review'].includes(j.status))throw Error('El estado del pago aún no está confirmado. Consulta Mis pedidos.');forget();if(my!==epoch)return;showTracking(o,j.status,j.dispatch||null,j.balanceCent);if(['review','paid'].includes(j.status)&&trackingPresentation(j.status,j.dispatch||null).key!=='attention')void followAutomatic(o,my,j.status,j.balanceCent,j.dispatch||null);
    }catch(e){if(my===epoch){
      if(e.code==='INSUFFICIENT_BALANCE'&&Number.isSafeInteger(e.missingCent)&&e.missingCent>0){
        show('No tienes saldo suficiente para esta compra.');
        const box=node('div',undefined,'yp-summary');box.append(node('p','Saldo disponible: S/ '+(e.balanceCent/100).toFixed(2)),node('p','Te falta'),node('strong','S/ '+(e.missingCent/100).toFixed(2)));section.append(box);
        const go=node('button','RECARGAR SALDO POR YAPE','yp-primary');go.type='button';go.onclick=()=>{(window.TNGameFrame?.navigateTop||((url)=>{location.href=url}))('/billetera.html?recargar=1&faltante='+encodeURIComponent(e.missingCent))};section.append(go,node('p','La recarga se acredita después de la revisión. Después podrás volver a la tienda y completar tu compra con saldo.'));
        const back=node('button','VOLVER AL PAGO','yp-wallet');back.type='button';back.onclick=()=>{render(o)};section.append(back);cancelOrderOption(o);
      }else{msg.classList.remove('yp-wait-feedback');securityMessage(msg,e);button.disabled=false}
    }}
    finally{if(my===epoch)setBusy(false)}
  };
  return button;
}
function render(o){
  if(o.binancePilot===true){void renderBinancePreview(o);return;}
  if(o.bankDeclared===true){renderBankCode(o);return;}
  show(o.walletOnly?'Compra con saldo de billetera. No realices transferencias por Yape.':'Selecciona tu método de pago.');
  const summary=node('div',undefined,'yp-summary');const totalPrice=node('strong','S/ '+(o.cents/100).toFixed(2));if(!o.walletOnly&&window.TNPrice)TNPrice.set(totalPrice,o.cents);summary.append(node('p',o.product||document.querySelector('#producto')?.textContent||'Tu pedido'));if(ml&&o.zoneId)summary.append(node('p','Cuenta: '+(o.playerName||'')+' · ID '+o.playerId+' · Zona '+o.zoneId,'yp-meta'));summary.append(node('p','Total a pagar'),totalPrice);if(o.manualDelivery===true||Number.isSafeInteger(o.productId)&&o.productId>=950001&&o.productId<=950006)summary.append(node('p','Promoción por ID · entrega manual después de confirmar el pago. No es una entrega automática.','yp-meta'));if(o.discountCent>0)summary.append(node('p',(o.campaign||'Descuento')+' · Ahorro S/ '+(o.discountCent/100).toFixed(2)));section.append(summary);
  const timer=node('div',undefined,'yp-countdown'),clock=node('strong','15:00');timer.append(node('span','Tiempo para pagar'),clock);section.append(timer);
  if(o.walletOnly){walletOption(o,'PAGAR CON MI SALDO');cancelOrderOption(o);startCountdown(o,timer,clock);return;}
  const heading=node('h3','Métodos de pago','yp-choice-title'),methods=node('div',undefined,'yp-choice-grid');methods.setAttribute('role','group');methods.setAttribute('aria-label','Método de pago');
  const yape=node('button',undefined,'yp-choice'),wallet=node('button',undefined,'yp-choice yp-wallet-card'),balance=node('strong','Consultando…','yp-choice-balance');yape.type=wallet.type='button';const yapeLogo=node('img',undefined,'yp-official-logo');yapeLogo.src='/assets/yape-brand-original.webp';yapeLogo.alt='Yape';yapeLogo.width=76;yapeLogo.height=76;yapeLogo.decoding='async';yape.setAttribute('aria-label','Pagar con Yape');yape.append(yapeLogo,node('strong','Yape','yp-bank-label'),node('small','Código de seguridad','yp-wallet-note'));wallet.append(node('span','◈ MI BILLETERA','yp-wallet-label'),balance,node('small','Saldo de mi billetera','yp-wallet-note'));balance.setAttribute('aria-live','polite');const binance=node('button',undefined,'yp-choice');binance.type='button';binance.setAttribute('aria-label','Pagar con Binance USDT');const binanceLogo=node('img',undefined,'yp-official-logo');binanceLogo.src='/assets/binance-brand-original.svg';binanceLogo.alt='Binance';binanceLogo.width=76;binanceLogo.height=76;binanceLogo.decoding='async';binance.append(binanceLogo,node('strong','Binance','yp-bank-label'),node('small','Pago con USDT','yp-wallet-note'));if(window.TNPrice){const estimate=node('span',undefined,'yp-binance-estimate');TNPrice.set(estimate,o.cents);binance.append(estimate)}const bank=node('button',undefined,'yp-choice');bank.type='button';bank.setAttribute('aria-label','Otros bancos a Yape');const bankLogo=node('img',undefined,'yp-official-logo yp-bank-mosaic');bankLogo.src='/assets/other-banks-yape.webp';bankLogo.alt='Plin, BCP, BBVA e Interbank';bankLogo.width=76;bankLogo.height=76;bankLogo.decoding='async';bank.append(bankLogo,node('strong','Otros bancos a Yape','yp-bank-label'),node('small','Plin · BCP · BBVA y más','yp-wallet-note'));methods.className+=' yp-method-list';methods.style.gridTemplateColumns='minmax(0,1fr)';methods.append(yape,bank,binance,wallet);
  const hint=node('p','Elige un método para continuar','yp-choice-hint');hint.setAttribute('role','status');section.append(heading,methods,hint);
  const proceed=node('button','CONTINUAR AL PAGO','yp-primary yp-choice-confirm');proceed.type='button';proceed.disabled=true;section.append(proceed);const walletPay=walletOption(o,'PAGAR CON MI SALDO');walletPay.hidden=true;
  let selected=null,available=null;const my=epoch;
  function choose(method){selected=method;yape.setAttribute('aria-pressed',String(method==='yape'));bank.setAttribute('aria-pressed',String(method==='bank'));binance.setAttribute('aria-pressed',String(method==='binance'));wallet.setAttribute('aria-pressed',String(method==='wallet'));proceed.hidden=method==='wallet';proceed.disabled=!['yape','bank','binance'].includes(method);walletPay.hidden=method!=='wallet';hint.textContent=method==='binance'?'Paga en USDT. Comprobaremos la disponibilidad antes de mostrar los datos.':method==='yape'?'Paga con Yape y verifica tu operación.':method==='bank'?'Transfiere desde otro banco a Yape. Revisión manual del abono.':available!==null&&available<o.cents?'Saldo insuficiente. Podrás recargar lo que te falta.':'Confirma para pagar desde tu billetera.';}
  binance.setAttribute('aria-pressed','false');binance.onclick=()=>{if(busy)return;choose('binance');fetch('/api/binance?view=availability',{cache:'no-store'}).then(r=>r.ok?r.json():null).then(state=>{if(my===epoch&&selected==='binance'&&state?.available===false)hint.textContent='Binance podría estar temporalmente no disponible. Se comprobará antes de mostrar los datos de pago.'}).catch(()=>{})};bank.setAttribute('aria-pressed','false');bank.onclick=()=>{if(!busy)choose('bank')};yape.setAttribute('aria-pressed','false');wallet.setAttribute('aria-pressed','false');yape.onclick=()=>{if(!busy)choose('yape')};wallet.onclick=()=>{if(!busy)choose('wallet')};proceed.onclick=()=>{if(!busy&&selected==='binance'){if(Date.now()>=o.expires)expire(o);else renderBinancePreview(o);return}if(!busy&&selected==='bank'){if(Date.now()>=o.expires)expire(o);else renderBank(o);return}if(!busy&&selected==='yape'){if(Date.now()>=o.expires)expire(o);else renderYape(o)}};
  fetch('/api/yape/orders?view=wallet_balance',{cache:'no-store'}).then(async r=>{const j=await r.json();if(!r.ok||!Number.isSafeInteger(j.balanceCent))throw Error('Saldo no disponible');if(my!==epoch||!balance.isConnected)return;available=j.balanceCent;balance.textContent='S/ '+(available/100).toFixed(2);if(selected==='wallet')choose('wallet')}).catch(()=>{if(my===epoch&&balance.isConnected)balance.textContent='No disponible'});
  cancelOrderOption(o);
  startCountdown(o,timer,clock);
}
// Binance payments require an authorized, live server quote.
async function binancePreviewData(o){
  const response=await fetch('/api/binance?view=quote&orderId='+encodeURIComponent(o.orderId),{cache:'no-store'});
  const data=await response.json();
  if(!response.ok||!['public','owner-pilot'].includes(data.mode)||data.paymentsEnabled!==true||!/^\d+\.\d{2}$/.test(data.amount)||!/^(?:Nat_[A-F0-9]{16}|NAT-[0-9]{4})$/.test(data.note)||!Number.isFinite(data.rate)||data.expires!==o.expires)throw Error(data.error||'Cotización no disponible.');
  return data;
}
function binanceCopyField(card,label,value,buttonText){
  const row=node('div',undefined,'yp-number-row'),input=node('input',undefined,'yp-number'),copy=node('button',buttonText,'yp-copy'),status=node('p','','yp-feedback');
  input.value=value;input.readOnly=true;input.setAttribute('aria-label',label);input.style.fontSize=value.length>14?'13px':'18px';input.style.fontWeight='800';input.style.textAlign='center';input.style.color='#F0B90B';input.style.width='100%';copy.type='button';copy.style.width='auto';status.setAttribute('role','status');
  copy.onclick=async()=>{try{await navigator.clipboard.writeText(value);copy.textContent='COPIADO ✓';status.textContent=label+' copiado.'}catch{input.focus();input.select();status.textContent='Copia el texto seleccionado manualmente.'}};
  row.append(input,copy);card.append(node('span',label,'yp-label'),row,status);
}
function binancePreviewTimer(o,label,parent=section){
  const timer=node('div',undefined,'yp-countdown'),clock=node('strong','15:00');timer.append(node('span',label),clock);parent.append(timer);startCountdown(o,timer,clock);
}
async function renderBinancePreview(o){
  if(busy)return;
  if(Date.now()>=o.expires){expire(o);return}
  const my=epoch;show('Consultando cotización de Binance…');setBusy(true);
  let data;try{data=await binancePreviewData(o)}catch(e){if(my===epoch){show(e.message+' No realices pagos.');const back=node('button','VOLVER A MÉTODOS DE PAGO','yp-wallet');back.type='button';back.onclick=()=>o.binancePilot?dismiss():render(o);if(o.binancePilot)back.textContent='CERRAR Y CONSULTAR SOPORTE';section.append(back);if(!o.binanceDeclared)cancelOrderOption(o)}return}finally{if(my===epoch)setBusy(false)}
  if(my!==epoch)return;if(Date.now()>=o.expires){expire(o);return}
  if(data.paymentsEnabled){o.binancePilot=true;o.binanceAmount=data.amount;o.binanceDeclared=data.paymentDeclared===true;remember(o);}
  if(o.binanceDeclared){renderBinancePreviewCode(o,data);return;}
  show('Binance Pay · Paso 1 de 2');
  modal.classList.add('yp-binance-compact');
  const body=node('div',undefined,'yp-binance-body'),footer=node('div',undefined,'yp-binance-footer');
  section.firstChild.remove();section.append(body,footer);
  body.append(node('p','Binance Pay · Paso 1 de 2'),node('p',data.paymentsEnabled?'Envía el monto exacto en USDT y agrega la nota obligatoria. No pagues por otro método.':'MODO PRUEBA: no envíes dinero.','yp-feedback'));
  const quote=node('div',undefined,'yp-summary');
  quote.append(node('p',data.paymentsEnabled?'Importe exacto a pagar':'Importe de referencia'),node('strong',data.amount+' USDT'),node('p','USD/PEN S/ '+data.rate.toFixed(4)+' · margen 2% · '+data.rateDate));body.append(quote);
  binancePreviewTimer(o,'Tiempo para pagar',body);
  const card=node('div',undefined,'yp-card');
  const title=node('h3','Datos de Binance Pay');title.style.cssText='color:#F0B90B;font-size:14px;margin:0 0 3px';
  card.append(title,node('p','Destinatario: '+data.receiver.name));
  binanceCopyField(card,'Binance Pay ID',data.receiver.id,'COPIAR ID');
  binanceCopyField(card,data.paymentsEnabled?'Nota obligatoria del pedido':'Nota única del pedido (prueba)',data.note,'COPIAR NOTA');
  body.append(card);
  const paid=node('button','YA PAGUÉ','yp-primary'),feedback=node('p','','yp-feedback');paid.type='button';feedback.setAttribute('role','status');
  paid.onclick=async()=>{if(busy)return;if(Date.now()>=o.expires){expire(o);return}setBusy(true);paid.disabled=true;try{const response=await fetch('/api/binance?view=declare',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({orderId:o.orderId})});const result=await response.json();if(!response.ok||!result.paymentDeclared)throw Error(result.error||'No se pudo registrar la declaración');if(my!==epoch)return;o.binanceDeclared=true;remember(o);renderBinancePreviewCode(o,data)}catch(e){if(my===epoch)feedback.textContent=e.message+' Si ya pagaste, no repitas el pago; consulta Mis pedidos.'}finally{if(my===epoch){setBusy(false);paid.disabled=false}}};
  footer.append(paid);cancelOrderOption(o,footer);footer.append(feedback,node('p','Cancela solo si todavía no transferiste. Si ya pagaste, verifica el ID de orden.','yp-feedback'));
}
function renderBinancePreviewCode(o,data){
  if(Date.now()>=o.expires){expire(o);return}
  show('Binance Pay · Paso 2 de 2');
  const summary=node('div',undefined,'yp-summary');
  summary.append(node('p','Importe exacto'),node('strong',data.amount+' USDT'),node('p','Nota: '+data.note));section.append(summary);
  const form=node('form',undefined,'yp-card yp-verify-card'),label=node('label','ID de orden de Binance Pay','yp-label'),id=node('input',undefined,'yp-number'),verify=node('button','VERIFICAR PAGO','yp-primary'),status=node('p','','yp-feedback');
  id.id='binanceOrderId';id.placeholder='Ingresa el ID de orden';id.autocomplete='off';id.required=true;id.maxLength=128;id.style.width='100%';label.htmlFor=id.id;verify.type='submit';status.setAttribute('role','status');
  form.append(node('h3','Verifica tu operación'),label,id,node('p','Busca el ID de orden en los detalles de la operación de Binance Pay. No ingreses tu contraseña.'),verify,status);
  form.onsubmit=async e=>{e.preventDefault();if(busy)return;if(Date.now()>=o.expires){expire(o);return}const ref=id.value.trim();if(!/^[A-Za-z0-9_-]{1,128}$/.test(ref)){status.textContent='Ingresa un ID de orden válido.';return}const my=epoch;setBusy(true);verify.disabled=true;status.textContent='Comprobando pago, ID de orden y monto exacto…';try{const response=await fetch('/api/binance?view=check-preview',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({orderId:o.orderId,providerOrderId:ref})});const j=await response.json();if(my===epoch){if(j.ok&&['paid','delivered'].includes(j.status)){forget();showTracking(o,j.status,j.dispatch||null,null,j.message);if(j.status==='paid'&&trackingPresentation(j.status,j.dispatch||null).key!=='attention')void followAutomatic(o,my,'paid',null,j.dispatch||null)}else status.textContent=j.message||j.error||'No se pudo comprobar. No repitas el pago.'}}catch{if(my===epoch)status.textContent='Conexión no disponible. No realices pagos.'}finally{if(my===epoch){setBusy(false);verify.disabled=false}}};
  section.append(form);
  const back=node('a','Consultar Mis pedidos','yp-wallet');back.href='/mis-pedidos.html';section.append(back);
  binancePreviewTimer(o,'Tiempo del pedido');try{id.focus({preventScroll:true})}catch{}
}
function renderBank(o){
  if(o.walletOnly||!o.receiver){render(o);return;}
  if(o.bankDeclared){renderBankCode(o);return;}
  show('Desde Plin, BCP, BBVA u otro banco compatible, elige Yape como destino. La confirmación del abono requiere revisión manual.','Otros bancos a Yape');
  const card=node('div',undefined,'yp-card yp-summary');
  card.append(node('p',o.product||'Tu pedido'),node('p','Monto exacto a transferir'),node('strong','S/ '+(o.cents/100).toFixed(2)),node('p','Destinatario: '+o.receiver.name));
  const row=node('div',undefined,'yp-number-row'),number=node('input',undefined,'yp-number'),copy=node('button','COPIAR','yp-copy'),feedback=node('p','','yp-feedback');number.value=o.receiver.number;number.readOnly=true;number.setAttribute('aria-label','Número de Yape');copy.type='button';copy.onclick=async()=>{try{await navigator.clipboard.writeText(o.receiver.number);feedback.textContent='Número copiado.'}catch{number.focus();number.select();feedback.textContent='Copia el número seleccionado.'}};row.append(number,copy);card.append(node('p','Número de Yape'),row,feedback);section.append(card);
  const timer=node('div',undefined,'yp-countdown'),clock=node('strong','15:00');timer.append(node('span','Tiempo para pagar'),clock);section.append(timer);
  const actions=node('div',undefined,'yp-bank-actions'),paid=node('button','YA PAGUÉ','yp-primary');paid.type='button';paid.onclick=()=>{if(!busy&&Date.now()<o.expires){o.bankDeclared=true;remember(o);renderBankCode(o)}};actions.append(paid);cancelOrderOption(o,actions);section.append(actions);
  const back=node('button','CAMBIAR MÉTODO DE PAGO','yp-wallet');back.type='button';back.onclick=()=>{if(!busy&&confirm('Cambia el método solo si aún no has transferido. ¿Continuar?'))render(o)};section.append(back);startCountdown(o,timer,clock);
}
function renderBankCode(o){
  show('Ingresa los datos de tu comprobante. No se confirma el pago hasta que se compruebe el movimiento real recibido en Yape.','Verificar transferencia');
  const summary=node('div',undefined,'yp-summary');summary.append(node('p',o.product||'Tu pedido'),node('strong','S/ '+(o.cents/100).toFixed(2)));section.append(summary);
  const timer=node('div',undefined,'yp-countdown'),clock=node('strong','15:00');timer.append(node('span','Tiempo para registrar'),clock);section.append(timer);
  const form=node('form',undefined,'yp-card yp-verify-card'),bank=node('select',undefined,'yp-bank-field'),sender=node('input',undefined,'yp-bank-field'),ref=node('input',undefined,'yp-bank-field'),submit=node('button','ENVIAR A REVISIÓN','yp-primary'),feedback=node('p','','yp-feedback');
  bank.id='yp-bank-origin';bank.required=true;const blank=node('option','Selecciona tu banco');blank.value='';bank.append(blank);for(const name of ['Plin','BCP','BBVA','Interbank','Scotiabank','Otro banco']){const opt=node('option',name);opt.value=name;bank.append(opt)}
  sender.id='yp-bank-sender';sender.required=true;sender.maxLength=120;sender.placeholder='Nombre completo del titular';sender.autocomplete='name';
  ref.id='yp-bank-reference';ref.required=true;ref.minLength=6;ref.maxLength=80;ref.autocomplete='off';ref.placeholder='Número de operación';
  for(const [text,field] of [['Banco o billetera de origen',bank],['Nombre del remitente',sender],['Número de operación del comprobante',ref]]){const label=node('label',text,'yp-label');label.htmlFor=field.id;form.append(label,field)}
  submit.type='submit';feedback.setAttribute('role','status');form.append(submit,feedback);section.append(form);
  form.onsubmit=async e=>{e.preventDefault();if(busy||submit.disabled)return;if(Date.now()>=o.expires){expire(o);return}const my=epoch;submit.disabled=true;setBusy(true);feedback.textContent='Registrando transferencia…';try{const result=await call({action:'submit_bank',orderId:o.orderId,expectedCents:o.cents,bankName:bank.value,sender:sender.value,reference:ref.value,confirmed:true});if(stored()?.orderId===o.orderId)forget();if(my===epoch){showTracking(o,result.status,null,null,result.message);if(['review','paid'].includes(result.status))void followAutomatic(o,my,result.status)}}catch(err){if(my===epoch){feedback.textContent=err.message;submit.disabled=false}}finally{if(my===epoch)setBusy(false)}};
  section.append(node('p','Conserva tu comprobante. No vuelvas a pagar mientras el pedido esté en revisión.','yp-meta'));startCountdown(o,timer,clock);
}
function renderYape(o){
  if(o.walletOnly){render(o);return;}
  if(o.paidDeclared===true){renderYapeCode(o);return;}
  show('Escanea el QR o copia el número. Transfiere el monto exacto y verifica el destinatario.');
  modal.classList.add('yp-yape-compact');
  section.append(node('p',o.product||document.querySelector('#producto')?.textContent||'Tu pedido','yp-yape-product'));
  const card=node('div',undefined,'yp-card yp-yape-transfer'),qrCol=node('div',undefined,'yp-yape-qr-col'),details=node('div',undefined,'yp-yape-details'),qr=node('img',undefined,'yp-qr');
  qr.src='/assets/yape-qr.png';qr.alt='Código QR de Yape del destinatario';qr.width=245;qr.height=233;
  qrCol.append(qr,node('p','Escanea en Yape'));
  const amountBox=node('div',undefined,'yp-yape-amount-head');amountBox.append(node('span','Monto exacto a pagar','yp-label'),node('strong','S/ '+(o.cents/100).toFixed(2),'yp-yape-amount'));
  if(o.discountCent>0)amountBox.append(node('p',(o.campaign||'Descuento')+' · Ahorro S/ '+(o.discountCent/100).toFixed(2),'yp-yape-discount'));
  const row=node('div',undefined,'yp-number-row'),number=node('input',undefined,'yp-number'),copy=node('button',undefined,'yp-copy'),feedback=node('p','','yp-feedback');
  copy.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/></svg>';copy.setAttribute('aria-label','Copiar número de Yape');copy.title='Copiar número';
  number.value=o.receiver.number;number.readOnly=true;number.id='yp-yape-number';number.setAttribute('aria-label','Número de Yape');copy.type='button';feedback.setAttribute('role','status');
  copy.onclick=async()=>{try{await navigator.clipboard.writeText(o.receiver.number);feedback.textContent='¡Número copiado!';copy.textContent='✓';copy.setAttribute('aria-label','Número copiado')}catch{number.focus();number.select();feedback.textContent='Selecciona y copia el número manualmente.'}};
  const numberLabel=node('label','Número de Yape','yp-label');numberLabel.htmlFor=number.id;
  row.append(number,copy);details.append(numberLabel,row,feedback,node('span','Nombre del destinatario:','yp-label'),node('strong',o.receiver.name,'yp-yape-recipient'));card.append(amountBox,qrCol,details);section.append(card);
  const timer=node('div',undefined,'yp-countdown'),clock=node('strong','15:00');timer.append(node('span','Tiempo para pagar'),clock);section.append(timer);
  const actions=node('div',undefined,'yp-yape-actions'),paid=node('button','YA PAGUÉ','yp-primary');paid.type='button';
  paid.onclick=()=>{if(busy)return;if(Date.now()>=o.expires){expire(o);return}o.paidDeclared=true;remember(o);renderYapeCode(o);};
  actions.append(paid);cancelOrderOption(o,actions);
  const back=node('button','CAMBIAR MÉTODO DE PAGO','yp-wallet');back.type='button';back.onclick=()=>{if(!busy&&confirm('Cambia el método solo si todavía no has realizado una transferencia. ¿Continuar?'))render(o)};actions.append(back);
  section.append(actions);startCountdown(o,timer,clock);
}
function renderYapeCode(o){
  if(o.walletOnly){render(o);return;}
  show('Verificación de pago por Yape');
  const summary=node('div',undefined,'yp-summary');
  summary.append(node('p',o.product||'Tu pedido'),node('p','Importe del pedido'),node('strong','S/ '+(o.cents/100).toFixed(2)));section.append(summary);
  const timer=node('div',undefined,'yp-countdown'),clock=node('strong','15:00');timer.append(node('span','Tiempo para verificar'),clock);section.append(timer);
  const form=node('form',undefined,'yp-card yp-verify-card'),label=node('label','Digite el código de seguridad de su comprobante','yp-label'),input=node('input',undefined,'yp-code'),submit=node('button','VERIFICAR PAGO','yp-primary'),status=node('p','','yp-feedback');
  label.htmlFor='yapeCode';input.id='yapeCode';input.inputMode='numeric';input.pattern='[0-9]{3}';input.maxLength=3;input.required=true;input.autocomplete='off';input.placeholder='000';
  submit.type='submit';status.setAttribute('role','status');
  const example=node('img',undefined,'yp-code-example');example.src='/assets/yape-codigo-ayuda.svg?v=2';example.alt='En el comprobante de Yape, busca los tres números junto a Código de seguridad, indicados por la flecha roja.';example.width=440;example.height=110;
  form.append(node('h3','Verificar pago'),label,example,node('p','Imagen de muestra: usa los tres dígitos de tu propio comprobante, no los de la imagen.','yp-meta'),input,node('p','No ingreses tu clave de acceso a Yape. Solo el código de seguridad de la operación.'),submit,status);submit.textContent='VERIFICAR PAGO AUTOMÁTICAMENTE';section.append(form);
  section.append(node('p','Yape se verifica automáticamente si los datos coinciden.'),node('p','Vence: '+new Date(o.expires).toLocaleString('es-PE'),'yp-meta'),node('p','Pedido: '+o.orderId,'yp-meta'));
  form.onsubmit=async e=>{
    e.preventDefault();if(busy||submit.disabled)return;if(Date.now()>=o.expires){expire(o);return}submit.disabled=true;setBusy(true);const my=epoch;status.classList.add('yp-wait-feedback');status.textContent='En revisión · verificando tu pago automáticamente…';
    try{const result=await call({action:'submit',orderId:o.orderId,code:input.value.trim()});forget();if(my!==epoch)return;showTracking(o,result.status,result.dispatch||null,null,result.message);if(['review','paid'].includes(result.status)&&trackingPresentation(result.status,result.dispatch||null).key!=='attention')void followAutomatic(o,my,result.status,null,result.dispatch||null)}
    catch(e){if(my===epoch){status.classList.remove('yp-wait-feedback');securityMessage(status,e);submit.disabled=false}}
    finally{if(my===epoch)setBusy(false)}
  };
  startCountdown(o,timer,clock);
  if(Date.now()<o.expires){try{input.focus({preventScroll:true});form.scrollIntoView({block:'nearest'});}catch{}}
}
pay.onclick=async()=>{
  if(busy||pay.disabled)return;
  const productId=Number(dialog.dataset.productId),quantity=Number(dialog.dataset.quantity||1),playerId=player.value.trim(),my=epoch;
  const expectedBaseCents=Number(dialog.dataset.unitCents)*quantity,zoneId=ml?document.querySelector('#ml-zone')?.value.trim():null,expectedName=ml?dialog.dataset.verifiedName:null;
  if(ml&&(!/^\d{1,10}$/.test(zoneId||'')||!expectedName||dialog.dataset.verifiedId!==playerId||dialog.dataset.verifiedZone!==zoneId)){show('Verifica nuevamente el ID, la zona y el nombre antes de continuar.');return;}
  if(!Number.isSafeInteger(productId)||!productId)return;
  if(!Number.isSafeInteger(expectedBaseCents)||expectedBaseCents<=0){show('No se pudo comprobar el precio exacto. Actualiza la tienda antes de pagar.');return;}
  complete=false;pay.disabled=true;
  const prior=stored();
  if(prior&&prior.expires>Date.now()){
    if((prior.game||'free-fire')!==game||prior.productId!==productId||prior.playerId!==playerId||(ml&&prior.zoneId!==zoneId)||(prior.quantity||1)!==quantity){show('Tienes un pedido reciente. Si lo abriste por error y todavía no pagaste, puedes cancelarlo aquí. Si ya pagaste, contacta a soporte.');const summary=node('div',undefined,'yp-summary');summary.append(node('p',prior.product||'Pedido anterior'),node('strong','S/ '+(prior.cents/100).toFixed(2)));section.append(summary);if(prior.paidDeclared!==true&&!prior.binanceDeclared&&!prior.bankDeclared)cancelOrderOption(prior);return}
    if(prior.paidDeclared!==true&&!prior.binancePilot&&!matchesBase(prior,expectedBaseCents)){priceConflict(prior,expectedBaseCents);return;}
    if(window.TNPrice)TNPrice.set(price,prior.cents,'S/ '+(prior.cents/100).toFixed(2));else price.textContent='S/ '+(prior.cents/100).toFixed(2);if(prior.bankDeclared===true)renderBankCode(prior);else if(prior.paidDeclared===true)renderYapeCode(prior);else render(prior);return;
  }
  async function startCheckout(walletOnly=false){
  setBusy(true);show('Preparando pedido…');
  try{
    const o=await call({action:'start',...(rb?{game:'roblox',amount:Number(dialog.dataset.amount),eligible:document.querySelector('#rb-eligible')?.checked===true}:sus?{game:'super-sus',product:document.querySelector('#sus-product').value}:blood?{game:'blood-strike'}:ml?{game:'mobile-legends',zoneId,expectedName}:{}),productId,quantity,playerId,expectedBaseCents,coupon:document.querySelector('#tn-coupon-code')?.value.trim()||'',mailboxEmpty:document.querySelector('#mailbox-empty')?.checked===true,walletOnly});
    if(ml&&(o.game!=='mobile-legends'||o.playerId!==playerId||o.zoneId!==zoneId||o.playerName!==expectedName)){show('No se pudo confirmar el destinatario del pedido. No realices pagos; consulta Mis pedidos.');return;}
    o.game=game;o.productId=productId;o.playerId=playerId;o.quantity=quantity;remember(o);
    if(my!==epoch||!dialog.open)return;
    if(!matchesBase(o,expectedBaseCents)){priceConflict(o,expectedBaseCents);return;}
    if(window.TNPrice)TNPrice.set(price,o.cents,'S/ '+(o.cents/100).toFixed(2));else price.textContent='S/ '+(o.cents/100).toFixed(2);render(o);
  }catch(e){if(my===epoch){show(e.message,ml&&String(e.code||'').startsWith('ML_')?'Recarga no disponible':undefined);if(ml&&['ML_OFFER','ML_AMBIGUOUS','ML_CATALOG','ML_QUANTITY'].includes(e.code)){const diagnostic=node('a','VER CATÁLOGO HEXZ','yp-primary');diagnostic.href='/api/mobile-legends-catalog';diagnostic.target='_blank';diagnostic.rel='noopener';section.append(diagnostic)}if((blood||ml)&&e.httpStatus===401){const login=node('a','INICIAR SESIÓN CON GOOGLE','yp-primary');login.href='/api/auth/login';section.append(login)}else if(e.code==='SECURITY_LOCK'){const help=node('div');securityMessage(help,e);section.replaceChildren(help)}else if(e.code==='AMOUNT_BUSY'&&!walletOnly){const useWallet=node('button','COMPRAR CON MI SALDO SIN ESPERAR','yp-primary');useWallet.type='button';useWallet.onclick=()=>{if(!busy&&my===epoch){useWallet.disabled=true;void startCheckout(true)}};section.append(useWallet)}else if(e.code==='INSUFFICIENT_BALANCE'&&walletOnly){const link=node('a','Recargar mi billetera');link.href='/billetera.html?recargar=1';section.append(link)}pay.disabled=false}}
  finally{if(my===epoch)setBusy(false)}
  }
  await startCheckout();
};
})();

