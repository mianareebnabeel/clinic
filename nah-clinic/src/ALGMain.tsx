import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import ALGApp from './ALGApp';
import ALGErrorBoundary from './components/ALGErrorBoundary';
import './styles/ALGMain.css';

// Offline app shell: register the service worker only on http(s) — it cannot
// run from file:// (Android APK WebView) or in tests, where this is a no-op.
if (typeof window !== 'undefined' && 'serviceWorker' in navigator
  && (window.location.protocol === 'http:' || window.location.protocol === 'https:')) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').then((reg) => {
      // G6: an open tab is told when a new version is ready instead of
      // silently running the old shell until some later reload.
      reg.addEventListener('updatefound', () => {
        const worker = reg.installing;
        if (!worker) return;
        worker.addEventListener('statechange', () => {
          if (worker.state === 'installed' && navigator.serviceWorker.controller) {
            const bar = document.createElement('div');
            bar.setAttribute('role', 'status');
            bar.style.cssText = 'position:fixed;left:12px;right:12px;bottom:12px;z-index:9998;background:#123c2a;color:#fff;padding:12px 16px;border-radius:12px;display:flex;gap:12px;align-items:center;justify-content:space-between;font-family:system-ui,sans-serif';
            const text = document.createElement('span');
            text.textContent = 'A new version of the clinic app is ready.';
            const btn = document.createElement('button');
            btn.textContent = 'Reload to update';
            btn.style.cssText = 'padding:8px 14px;border-radius:8px;border:0;cursor:pointer;font:inherit;font-weight:700';
            btn.onclick = () => window.location.reload();
            bar.append(text, btn);
            document.body.appendChild(bar);
          }
        });
      });
    }).catch(() => { /* offline shell is optional */ });
  });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ALGErrorBoundary>
      <ALGApp />
    </ALGErrorBoundary>
  </StrictMode>,
);

// Boot watchdog signal (see index.html): the JS module executed and render was called.
(window as unknown as { __nahcBooted?: boolean }).__nahcBooted = true;
