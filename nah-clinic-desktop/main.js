'use strict';

const { app, BrowserWindow, Menu, net, protocol } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');

let mainWindow = null;

// The bundled clinic app is a Vite ES-module build. Module scripts and
// `crossorigin` stylesheets are fetched with CORS, which file:// (opaque
// `null` origin) can never satisfy — loading app/index.html with loadFile()
// leaves a blank white screen (proven in headless Chromium; the same bug the
// Android APK had, fixed there with a localhost server). So the app is served
// over a privileged custom scheme instead: `app://` is a real, secure,
// CORS-enabled origin, and module scripts load normally over it.
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    privileges: { standard: true, secure: true, supportFetch: true, corsEnabled: true },
  },
]);

const APP_DIR = path.join(__dirname, 'app');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.map': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
};

/** Serve a request from the bundled app/ directory. No '..' escapes, no directory listing. */
async function handleAppRequest(request) {
  try {
    let pathname = decodeURIComponent(new URL(request.url).pathname);
    if (pathname === '/' || pathname === '') pathname = '/index.html';
    const resolved = path.normalize(path.join(APP_DIR, pathname));
    // Must stay inside app/ (also blocks encoded '..' — it was decoded above).
    if (resolved !== APP_DIR && !resolved.startsWith(APP_DIR + path.sep)) {
      return new Response('Forbidden', { status: 403 });
    }
    let stat;
    try {
      stat = fs.statSync(resolved);
    } catch {
      return new Response('Not found', { status: 404 });
    }
    if (!stat.isFile()) return new Response('Not found', { status: 404 });
    // Primary path: net.fetch so MIME types come from the file extension.
    // (Electron's file handling is asar-aware, so this works for files packed
    // in app.asar too.)
    try {
      const res = await net.fetch(pathToFileURL(resolved).href);
      if (res.ok) return res;
    } catch {
      // Fall through to the fs fallback below.
    }
    const data = fs.readFileSync(resolved);
    return new Response(data, {
      status: 200,
      headers: { 'Content-Type': MIME[path.extname(resolved).toLowerCase()] || 'application/octet-stream' },
    });
  } catch (e) {
    return new Response('Internal error', { status: 500 });
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 1024,
    minHeight: 640,
    title: 'Naseem Ashraf Clinic',
    icon: path.join(__dirname, 'app', 'ALGLogoIcon.png'),
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      // No preload script: the page gets no Node APIs.
    },
  });

  // Load the bundled clinic app over the custom `app` scheme — works with no
  // internet, and ES modules load (file:// would white-screen; see above).
  mainWindow.loadURL('app://index.html');

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// Minimal menu: keep the default application menu (File/Edit/View/Window/Help
// with standard shortcuts like reload and DevTools) so the app behaves like a
// normal desktop app. No custom items needed.
app.whenReady().then(() => {
  protocol.handle('app', handleAppRequest);
  createWindow();

  app.on('activate', () => {
    // macOS: re-create the window when the dock icon is clicked and no
    // windows are open.
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  // macOS convention: keep the app running until Cmd+Q; on Windows/Linux
  // quit when the last window closes.
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
