(()=>{'use strict';const launch=document.querySelector('#tn-track-launch'),dialog=document.querySelector('#tn-track-dialog'),close=document.querySelector('#tn-track-close');if(!launch||!dialog||!close)return;
function open(){if(dialog.open)return;dialog.showModal();document.querySelector('#track-id').focus({preventScroll:true})}
launch.addEventListener('click',open);close.addEventListener('click',()=>dialog.close());
dialog.addEventListener('click',e=>{if(e.target!==dialog)return;const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close()});
const drawer=document.querySelector('#nav-drawer');if(drawer){const link=drawer.querySelector('a[href="/mis-pedidos.html#seguimiento"]');if(link)link.addEventListener('click',e=>{if(e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;e.preventDefault();e.stopImmediatePropagation();if(drawer.open)drawer.close();open()},{capture:true})}
dialog.addEventListener('close',()=>launch.focus({preventScroll:true}));
})();