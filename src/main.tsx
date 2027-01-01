import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import {ErrorBoundary} from './components/ErrorBoundary.tsx';
import {PWAInstallPrompt} from './components/PWAInstallPrompt.tsx';
import {startGradualAppCache} from './utils/offlineStore.ts';
import './index.css';

registerSW({
  immediate: true,
  onRegisterError() {
    // Ignore service worker registration errors in restricted preview frames
  },
});

if (document.readyState === 'complete') {
  startGradualAppCache();
} else {
  window.addEventListener('load', () => startGradualAppCache(), {once: true});
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
    <PWAInstallPrompt />
  </ErrorBoundary>
);
