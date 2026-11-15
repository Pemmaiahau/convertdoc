/** Registers the service worker in production builds and surfaces updates. */
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js', { scope: '/' })
      .then((reg) => {
        reg.addEventListener('updatefound', () => {
          const sw = reg.installing;
          if (!sw) return;
          sw.addEventListener('statechange', () => {
            if (sw.state === 'installed' && navigator.serviceWorker.controller) {
              // A new version is ready; activate on next navigation.
              document.documentElement.setAttribute('data-pf-update', 'ready');
              window.dispatchEvent(new CustomEvent('pf-sw-update'));
            }
          });
        });
      })
      .catch(() => {
        /* registration failures are non-fatal */
      });
  });
}
