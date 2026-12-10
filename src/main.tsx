import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

// Register Service Worker with automatic update checks to avoid stale version conflicts
const updateSW = registerSW({
  immediate: true,
  onRegisteredSW(_swUrl, registration) {
    if (!registration) return;
    window.setInterval(() => {
      registration.update().catch(() => {});
    }, 15 * 60 * 1000);
  },
  onNeedRefresh() {
    updateSW(true).catch(() => {});
  },
});

createRoot(document.getElementById('root')!).render(<App />);
