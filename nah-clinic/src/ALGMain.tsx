import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import ALGApp from './ALGApp';
import './styles/ALGMain.css';

// Offline app shell: register the service worker only on http(s) — it cannot
// run from file:// (Android APK WebView) or in tests, where this is a no-op.
if (typeof window !== 'undefined' && 'serviceWorker' in navigator
  && (window.location.protocol === 'http:' || window.location.protocol === 'https:')) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => { /* offline shell is optional */ });
  });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ALGApp />
  </StrictMode>,
);

// Boot watchdog signal (see index.html): the JS module executed and render was called.
(window as unknown as { __nahcBooted?: boolean }).__nahcBooted = true;
