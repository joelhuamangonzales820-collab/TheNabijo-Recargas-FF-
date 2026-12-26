/* Decorative New Year confetti. No data, payments or interaction handlers. */
(()=>{'use strict';
  if(document.getElementById('tn-newyear-confetti')||!document.body)return;
  if(window.matchMedia('(prefers-reduced-motion: reduce)').matches)return;
  const layer=document.createElement('div');
  layer.id='tn-newyear-confetti';layer.setAttribute('aria-hidden','true');layer.setAttribute('inert','');
  const fragment=document.createDocumentFragment(),count=40;
  for(let i=0;i<count;i++){
    const paper=document.createElement('i'),fall=11+(i*7%13);
    paper.style.setProperty('--x',((i*37.17+8)%99).toFixed(1)+'%');
    paper.style.setProperty('--w',(3+i%4)+'px');
    paper.style.setProperty('--h',(6+(i*3)%6)+'px');
    paper.style.setProperty('--fall',fall+'s');
    paper.style.setProperty('--delay',(-fall*((i*0.61803398875)%1)).toFixed(2)+'s');
    paper.style.setProperty('--drift',((i%2?1:-1)*(14+i*13%40))+'px');
    paper.style.setProperty('--rot',((i*49)%360)+'deg');
    paper.style.setProperty('--alpha',(.55+(i%5)*.075).toFixed(2));
    fragment.append(paper);
  }
  layer.append(fragment);document.body.append(layer);
})();