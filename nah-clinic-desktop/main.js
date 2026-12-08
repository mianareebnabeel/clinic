'use strict';

const { app, BrowserWindow, Menu, protocol } = require('electron');
const path = require('path');
const fs = require('fs');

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

/**
 * Serve a request from the bundled app/ directory. No '..' escapes, no
 * directory listing.
 *
 * Electron 22 note: this shell targets Electron 22.3.27 (the last release
 * line that still runs on Windows 7/8/8.1 — Electron 23+ dropped them, and
 * the clinic PC is Windows 8). `protocol.handle` (Fetch-API style) only
 * exists in Electron 25+, so the app:// scheme is served with the older
 * `protocol.registerFileProtocol` instead. Behaviour matches the previous
 * protocol.handle version: '/' defaults to index.html, paths must stay
 * inside app/ (403-equivalent otherwise), missing files and directories
 * are not-found, and files are served by Chromium's file fetcher (MIME
 * type from the extension, asar-aware) — the same result the old
 * net.fetch(file://…) primary path produced.
 */
function handleAppRequest(request, callback) {
  try {
    let pathname = decodeURIComponent(new URL(request.url).pathname);
    if (pathname === '/' || pathname === '') pathname = '/index.html';
    const resolved = path.normalize(path.join(APP_DIR, pathname));
    // Must stay inside app/ (also blocks encoded '..' — it was decoded above).
    if (resolved !== APP_DIR && !resolved.startsWith(APP_DIR + path.sep)) {
      callback({ error: -10 }); // net::ERR_ACCESS_DENIED (was HTTP 403)
      return;
    }
    let stat;
    try {
      stat = fs.statSync(resolved);
    } catch {
      callback({ error: -6 }); // net::ERR_FILE_NOT_FOUND (was HTTP 404)
      return;
    }
    if (!stat.isFile()) {
      callback({ error: -6 }); // net::ERR_FILE_NOT_FOUND (was HTTP 404)
      return;
    }
    callback({ path: resolved });
  } catch (e) {
    callback({ error: -2 }); // net::ERR_FAILED (was HTTP 500)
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

  // Spellcheck suggestions on right-click (v2.2.50, item 1): Chromium
  // underlines misspellings, but Electron shows no context menu by
  // default, so the suggestions never appeared. Build the menu from the
  // context-menu params: dictionary suggestions first (clicking one
  // replaces the misspelling), "Add to dictionary", then the standard
  // edit actions for editable fields. Electron 22 supports all of this.
  mainWindow.webContents.session.setSpellCheckerLanguages(['en-US']);
  mainWindow.webContents.on('context-menu', (_event, params) => {
    const template = [];
    if (params.misspelledWord) {
      for (const suggestion of params.dictionarySuggestions) {
        template.push({
          label: suggestion,
          click: () => mainWindow.webContents.replaceMisspelling(suggestion),
        });
      }
      if (params.dictionarySuggestions.length > 0) template.push({ type: 'separator' });
      template.push({
        label: 'Add to dictionary',
        click: () => mainWindow.webContents.session.addWordToSpellCheckerDictionary(params.misspelledWord),
      });
      template.push({ type: 'separator' });
    }
    if (params.isEditable) {
      template.push(
        { role: 'cut', enabled: params.editFlags.canCut },
        { role: 'copy', enabled: params.editFlags.canCopy },
        { role: 'paste', enabled: params.editFlags.canPaste },
        { type: 'separator' },
        { role: 'selectAll', enabled: params.editFlags.canSelectAll },
      );
    } else if (params.selectionText) {
      template.push({ role: 'copy' });
    }
    if (template.length === 0) return;
    Menu.buildFromTemplate(template).popup({ window: mainWindow });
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

// The en-US spellcheck dictionary ships with the app (dictionaries/,
// copied to resources by electron-builder's extraResources). Chromium
// otherwise downloads it on first use — the clinic PC's internet is
// intermittent, and right-click suggestions must work offline from the
// first run. Copy it once into userData/Dictionaries, where Chromium
// looks for it; an existing copy (downloaded or user-updated) is left
// alone. This runs at module top level, before any window or session
// exists: Chromium's spellcheck service scans the Dictionaries folder
// when it first initializes, and a copy made later (even in whenReady)
// can miss that scan. Any failure just falls back to Chromium's own
// download.
function ensureSpellcheckDictionary() {
  try {
    const name = 'en-US-10-1.bdic';
    const src = app.isPackaged
      ? path.join(process.resourcesPath, 'dictionaries', name)
      : path.join(__dirname, 'dictionaries', name);
    const dir = path.join(app.getPath('userData'), 'Dictionaries');
    const dest = path.join(dir, name);
    if (fs.existsSync(src) && !fs.existsSync(dest)) {
      fs.mkdirSync(dir, { recursive: true });
      fs.copyFileSync(src, dest);
    }
  } catch { /* spellcheck falls back to Chromium's dictionary download */ }
}
ensureSpellcheckDictionary();

app.whenReady().then(() => {
  protocol.registerFileProtocol('app', handleAppRequest);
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
