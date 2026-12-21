(() => {
  'use strict';
  let promptEvent = null;
  const standalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  let card, button, dialog, guide;
  const refresh = () => { if (card) card.hidden = standalone(); };
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); promptEvent = e; refresh(); });
  window.addEventListener('appinstalled', () => { promptEvent = null; if (card) card.hidden = true; if (dialog?.open) dialog.close(); });
  const mode = window.matchMedia('(display-mode: standalone)');
  if (mode.addEventListener) mode.addEventListener('change', refresh);
  const main = document.querySelector('main');
  if (!main) return;
  card = document.createElement('section');
  card.className = 'tn-pwa-card';
  card.setAttribute('aria-label','Aplicación oficial');
  card.innerHTML = '<img src="/assets/pwa-icon-192.jpg" width="64" height="64" alt=""><div class="tn-pwa-copy"><span class="tn-pwa-label">APP OFICIAL</span><b>TheNabijo Store</b><small>Tu tienda, a un toque de distancia.</small></div><button type="button" class="tn-pwa-button" aria-label="Instalar aplicación oficial de TheNabijo Store"><span aria-hidden="true">↓</span> Instalar app</button>';
  button = card.querySelector('button');
  main.prepend(card);
  dialog = document.createElement('dialog');
  dialog.className = 'tn-pwa-dialog';
  dialog.setAttribute('aria-labelledby','tn-pwa-title');
  dialog.innerHTML = '<img src="/assets/pwa-icon-192.jpg" width="80" height="80" alt=""><h2 id="tn-pwa-title">Instala TheNabijo Store</h2><p class="tn-pwa-guide"></p><button type="button" class="tn-pwa-button">Entendido</button>';
  guide = dialog.querySelector('p');
  dialog.querySelector('button').addEventListener('click', () => dialog.close());
  document.body.append(dialog);
  const instructions = () => {
    guide.textContent = ios
      ? 'Abre esta página en Safari, toca Compartir y selecciona Añadir a pantalla de inicio. Activa Abrir como app web si aparece esa opción.'
      : 'Abre esta página en Chrome o Edge. En el menú del navegador, selecciona Instalar aplicación o Añadir a pantalla de inicio. Si estás dentro de otra app, abre el enlace en tu navegador.';
    if (!dialog.open) dialog.showModal();
  };
  button.addEventListener('click', async () => {
    if (!promptEvent) { instructions(); return; }
    const event = promptEvent; promptEvent = null; button.disabled = true;
    try { await event.prompt(); const result = await event.userChoice; if (result.outcome === 'accepted') card.hidden = true; }
    catch (_) { instructions(); }
    finally { button.disabled = false; }
  });
  refresh();
  if (standalone() && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const splash = document.createElement('div');
    splash.className = 'tn-pwa-splash'; splash.setAttribute('aria-hidden','true');
    splash.innerHTML = '<img src="/assets/pwa-icon-192.jpg" width="116" height="116" alt=""><b>TheNabijo Store</b>';
    document.body.append(splash);
    setTimeout(() => splash.remove(), 780);
  }
  if ('serviceWorker' in navigator && window.isSecureContext) {
    navigator.serviceWorker.register('/sw.js', {scope:'/',updateViaCache:'none'}).catch(() => {});
  }
})();
