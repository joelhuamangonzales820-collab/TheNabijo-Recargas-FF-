// Global presentation only. Never rewrite APIs, assets, non-GET or non-HTML responses.
export function withSiteSnow(request, response, Rewriter = globalThis.HTMLRewriter) {
  const { pathname } = new URL(request.url);
  if (request.method !== 'GET' || pathname.startsWith('/api/') ||
      pathname.startsWith('/assets/') ||
      !response.headers.get('Content-Type')?.toLowerCase().includes('text/html') ||
      typeof Rewriter !== 'function') return response;
  try {
    return new Rewriter().on('html', {
      element(element) {
        element.setAttribute('data-tn-global-snow', '');
        element.prepend('<link rel="stylesheet" href="/assets/global-snow.css?v=20261226-gold-confetti-premium"><script defer src="/assets/newyear-confetti.js?v=20261226-2"></script>', { html: true });
      }
    }).transform(response);
  } catch {
    // A decorative effect must never prevent a page from rendering.
    return response;
  }
}
