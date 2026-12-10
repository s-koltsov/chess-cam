import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

declare const __APP_VERSION__: string;
declare const __IS_BUILD__: boolean;

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  const setupServiceWorker = () => {
    const expectedSwName = `sw-v${__APP_VERSION__}.js`;

    if (!__IS_BUILD__ || !import.meta.env.PROD) {
      // Avoid stale Service Worker cache during local dev preview
      navigator.serviceWorker.getRegistrations().then((regs) => {
        for (const reg of regs) {
          reg.unregister().catch(() => {});
        }
      }).catch(() => {});
      return;
    }

    const swUrl = `./${expectedSwName}`;
    const hadDifferentController = Boolean(
      navigator.serviceWorker.controller &&
        !navigator.serviceWorker.controller.scriptURL.endsWith(`/${expectedSwName}`)
    );
    let refreshing = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadDifferentController || refreshing) return;
      refreshing = true;
      window.location.reload();
    });

    // Clean up any older sw.js or previous sw-v* registrations (bypasses aggressive Nginx .js cache)
    navigator.serviceWorker
      .register(swUrl, { scope: './', updateViaCache: 'none' })
      .then((registration) => {
        navigator.serviceWorker.getRegistrations().then((regs) => {
          for (const reg of regs) {
            const urls = [
              reg.active?.scriptURL,
              reg.waiting?.scriptURL,
              reg.installing?.scriptURL,
            ].filter((u): u is string => Boolean(u));
            const matchesExpected = urls.some((u) => u.endsWith(`/${expectedSwName}`));
            if (reg !== registration && urls.length > 0 && !matchesExpected) {
              reg.unregister().catch(() => {});
            }
          }
        }).catch(() => {});

        window.setInterval(() => {
          registration.update().catch(() => {});
        }, 15 * 60 * 1000);
      })
      .catch(() => {});
  };

  if (document.readyState === 'complete') {
    setupServiceWorker();
  } else {
    window.addEventListener('load', setupServiceWorker, { once: true });
  }
}

createRoot(document.getElementById('root')!).render(<App />);
