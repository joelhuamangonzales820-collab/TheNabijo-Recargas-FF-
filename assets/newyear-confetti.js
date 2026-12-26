/* Decorative New Year confetti. No data, payments or interaction handlers. */
(()=>{'use strict';
  if(document.getElementById('tn-newyear-confetti')||!document.body)return;
  if(window.matchMedia('(prefers-reduced-motion: reduce)').matches)return;
  const layer=document.createElement('div');
  layer.id='tn-newyear-confetti';layer.setAttribute('aria-hidden','true');layer.setAttribute('inert','');
  const fragment=document.createDocumentFragment(),count=62;
  for(let i=0;i<count;i++){
    const paper=document.createElement('i'),fall=12+(i*7%15);
    paper.style.setProperty('--x',((i*37.17+8)%99).toFixed(1)+'%');
    paper.style.setProperty('--w',(3+i%5)+'px');
    paper.style.setProperty('--h',(6+(i*5)%8)+'px');
    paper.style.setProperty('--fall',fall+'s');
    paper.style.setProperty('--delay',(-fall*((i*0.61803398875)%1)).toFixed(2)+'s');
    paper.style.setProperty('--drift',((i%2?1:-1)*(14+i*13%40))+'px');
    paper.style.setProperty('--rot',((i*49)%360)+'deg');
    paper.style.setProperty('--alpha',(.48+(i%5)*.075).toFixed(2));
    fragment.append(paper);
  }
  // The gold glints stay near alternating sides, avoiding the central text.
  for(let i=0;i<8;i++){
    const spark=document.createElement('b');
    spark.className='tn-ny-spark';
    spark.style.setProperty('--x',(i%2?88+i%3*3:4+i%3*3)+'%');
    spark.style.setProperty('--y',(7+(i*29)%83)+'%');
    spark.style.setProperty('--size',(9+i%4*3)+'px');
    spark.style.setProperty('--pulse',(6+i%4)+'s');
    spark.style.setProperty('--delay',(-(i*1.71)%7).toFixed(2)+'s');
    fragment.append(spark);
  }
  layer.append(fragment);document.body.append(layer);
})();