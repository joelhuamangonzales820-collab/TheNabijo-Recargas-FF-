/* TheNabijoStore | seasonal audio. Presentation only; no purchase handlers are modified. */
(()=>{
'use strict';
if(document.getElementById('tn-music-toggle'))return;
const main=document.querySelector('main');if(!main)return;
const preference='tn-holiday-music-muted-v1',session='tn-holiday-music-session-v1',position='tn-holiday-music-position-v1';
const get=(storage,key)=>{try{return window[storage].getItem(key)}catch{return null}};
const put=(storage,key,value)=>{try{window[storage].setItem(key,value)}catch{}};
let muted=get('localStorage',preference)==='1';
let requested=get('sessionStorage',session)==='1';
let starting=false,leaving=false;
const music=new Audio();
music.preload='none';music.loop=true;music.volume=.19;
music.src='/assets/the-nabijo-navidad-2026.mp3';
const previous=Number(get('sessionStorage',position));
if(Number.isFinite(previous)&&previous>0)music.addEventListener('loadedmetadata',()=>{try{if(previous<music.duration)music.currentTime=previous}catch{}},{once:true});
const style=document.createElement('style');
style.textContent=`
#tn-music-row{display:flex;justify-content:flex-end;align-items:center;margin:4px 0 8px;min-height:34px;position:relative;z-index:2}
#tn-music-toggle{appearance:none;display:inline-flex!important;align-items:center;justify-content:center;gap:6px;width:auto!important;min-height:34px;padding:6px 10px!important;border-radius:11px!important;border:1px solid #bda364!important;background:linear-gradient(145deg,#213954,#102134)!important;color:#ffe098!important;font:700 11px/1.2 system-ui,sans-serif!important;cursor:pointer;box-shadow:0 2px 7px #0003}
#tn-music-toggle svg{width:16px;height:16px;flex:none}
#tn-music-toggle[aria-pressed="true"]{background:linear-gradient(145deg,#493918,#1b2b39)!important}
#tn-music-toggle:focus-visible{outline:2px solid #fff0a5;outline-offset:2px}
`;
document.head.append(style);
const row=document.createElement('div');row.id='tn-music-row';
const button=document.createElement('button');button.id='tn-music-toggle';button.type='button';
const icon=document.createElementNS('http://www.w3.org/2000/svg','svg');
icon.setAttribute('viewBox','0 0 24 24');icon.setAttribute('fill','none');icon.setAttribute('stroke','currentColor');icon.setAttribute('stroke-width','1.8');icon.setAttribute('stroke-linecap','round');icon.setAttribute('stroke-linejoin','round');icon.setAttribute('aria-hidden','true');
const shape=document.createElementNS('http://www.w3.org/2000/svg','path');icon.append(shape);
const label=document.createElement('span');button.append(icon,label);row.append(button);main.prepend(row);
function render(){
 const on=!music.paused&&!muted;
 button.setAttribute('aria-pressed',String(on));button.setAttribute('aria-label',on?'Silenciar música navideña':'Activar música navideña');
 button.title=on?'Silenciar música navideña':'Activar música navideña';
 label.textContent=on?'Música activada':'Música';
 shape.setAttribute('d',on?'M3 9v6h4l5 4V5L7 9H3Zm12 0a4 4 0 0 1 0 6m3-9a8 8 0 0 1 0 12':'M3 9v6h4l5 4V5L7 9H3Zm13 1 5 5m0-5-5 5');
}
function blocked(){return leaving||document.hidden||!!document.querySelector('dialog[open]:not(#nav-drawer)')}
function savePosition(){if(Number.isFinite(music.currentTime))put('sessionStorage',position,String(music.currentTime))}
function pause(){if(!music.paused){savePosition();music.pause()}render()}
function play(){
 if(muted||!requested||blocked()||starting||!music.paused)return;
 starting=true;
 try{Promise.resolve(music.play()).then(()=>{if(blocked()||muted)pause()}).catch(()=>{}).finally(()=>{starting=false;render()})}
 catch{starting=false;render()}
}
function sync(){if(blocked()||muted)pause();else play()}
function request(){if(muted)return;requested=true;put('sessionStorage',session,'1');play()}
button.addEventListener('click',()=>{
 if(!music.paused&&!muted){muted=true;put('localStorage',preference,'1');pause()}
 else{muted=false;put('localStorage',preference,'0');request()}
 render();
});
function gesture(e){
 if(!e.isTrusted||e.target?.closest?.('#tn-music-toggle')||muted||blocked())return;
 request();
}
document.addEventListener('click',gesture,{capture:true,passive:true});
document.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' ')gesture(e)},{capture:true,passive:true});
music.addEventListener('play',render);music.addEventListener('pause',render);music.addEventListener('error',render);
document.addEventListener('visibilitychange',sync);
window.addEventListener('pagehide',()=>{leaving=true;pause()});
window.addEventListener('pageshow',()=>{leaving=false;sync()});
window.addEventListener('storage',e=>{if(e.key===preference){muted=e.newValue==='1';sync();render()}});
const observer=new MutationObserver(records=>{
 if(records.some(r=>r.type==='attributes'&&r.target.tagName==='DIALOG'||r.type==='childList'&&[...r.addedNodes,...r.removedNodes].some(n=>n.nodeType===1&&(n.matches('dialog[open]')||n.querySelector('dialog[open]')))))sync();
});
observer.observe(document.body,{attributes:true,attributeFilter:['open'],childList:true,subtree:true});
render();
if(requested&&!muted)sync();
})();
