# Naseem Ashraf Clinic — desktop app (Electron wrapper)

Bundles the clinic React app (production build) into a desktop app.
Source of the web app is NOT here: `app/` is a **snapshot copy** of
`~/workspace/clinic-software/nah-clinic/dist/` (re-copied 2026-11-12 ~21:20 PKT,
Phase 12 v2.2.14 — patient registration numbers PT-0001 → NHC-101+).
If the web app is rebuilt, re-copy `dist/` into `app/` and rebuild the installers.

## Layout

- `main.js` — Electron main process. One 1280x800 window (min 1024x640),
  loads the app over the privileged custom `app://` scheme (see below —
  `file://` white-screens this ES-module build), nodeIntegration
  OFF, contextIsolation ON, no preload. Default app menu kept.
- `package.json` — name `naseem-ashraf-clinic`, version 2.2.14, appId
  `com.nahc.clinic`, productName `Naseem Ashraf Clinic`. electron-builder
  config in the `"build"` key: win NSIS (x64) + linux AppImage (x64),
  unsigned (no certificate). Icons are unpacked from the asar
  (`app/ALGLogo*.png`) so the window icon works on Windows.
- `app/` — the copied web-app build (index.html, assets/, logos). `sw.js`
  is DELETED from this copy (service worker is useless inside the desktop
  app — assets are local — and risks serving stale files after an update).

## Build

```sh
cd ~/workspace/clinic-software/nah-clinic-desktop
npm run build:win    # Windows NSIS installer (needs wine, see below)
npm run build:linux  # Linux AppImage (no wine needed)
```

Outputs land in `dist/`; clean-named copies for the user go in
`~/workspace/your_files/` (`NAHC-Clinic-Setup-2.2.11.exe`,
`NAHC-Clinic-2.2.11.AppImage`).

## The `app://` loader (why not file://)

The clinic app is a Vite ES-module build. Module scripts and `crossorigin`
stylesheets are fetched with CORS, which `file://` (opaque `null` origin)
can never satisfy — `mainWindow.loadFile('app/index.html')` leaves a blank
white screen (proven in headless Chromium: "Access to script ... from
origin 'null' has been blocked by CORS policy"). This is the same bug the
Android APK had (fixed there with a localhost server).

`main.js` therefore registers a privileged custom scheme before the app is
ready — `protocol.registerSchemesAsPrivileged([{ scheme: 'app',
privileges: { standard: true, secure: true, supportFetch: true,
corsEnabled: true } }])` — and serves the bundled files from the `app/`
directory, loading `app://index.html`. Since the Windows 8 rebuild
(2026-12-07, see below) the handler is `protocol.registerFileProtocol`
(Electron 22 has no `protocol.handle`); it resolves the request path safely
(no `..` escapes, `/` defaults to `index.html`, not-found for missing files)
and serves via Chromium's file fetcher (MIME from extension, asar-aware).
`webSecurity` is NOT disabled.
The web app's service-worker registration only runs on http/https, so it
stays inert on `app://` — fine, the assets are local anyway.

## Windows build requirements (important)

Two workarounds were needed to build the NSIS installer on this Linux VM:

1. **Wine (user-space, no sudo):** electron-builder runs `makensis.exe`
   under wine. Portable Wine 11.21 (Kron4ek build, amd64-wow64) lives at
   `~/workspace/.local/wine-11.21-amd64-wow64/`, prefix `~/.wine-eb`.
   Build with:
   ```sh
   export PATH=$HOME/workspace/.local/wine-11.21-amd64-wow64/bin:$PATH
   export WINEPREFIX=$HOME/.wine-eb WINEDEBUG=-all
   export WINEDLLOVERRIDES="mscoree=d;mshtml=d"
   npx electron-builder --win nsis --x64
   ```
2. **node_modules patch (re-apply after any fresh `npm install`):**
   stock electron-builder 26.18.0 runs the intermediate NSIS stub installer
   under wine to generate the uninstaller, but the 32-bit NSIS GUI stub
   hangs at startup under this headless wine (killed by builder-util's
   4-minute exec timeout). Patched
   `node_modules/app-builder-lib/out/targets/nsis/NsisTarget.js`,
   function `computeScriptAndSignUninstaller`, `else` branch: try the
   pure-Node `UninstallerReader.exec()` first (the same extractor
   electron-builder itself uses on macOS), fall back to wine on error.
   The patch is marked `LOCAL PATCH (NAHC build, 2026-11-12)` in the file.

Without the patch the Windows build fails after ~4 min with
`wine process failed ERR_ELECTRON_BUILDER_CANNOT_EXECUTE` (exit code null);
without wine it fails immediately with `spawn wine ENOENT`.

## Verified 2026-12-07 (v2.2.49 Win8 rebuild — Electron 22.3.27)

- WHY: the clinic PC is Windows 8 (6.2.9200, 64-bit). The v2.2.49 installer
  built on Electron 45.3.1 installed fine but the app showed "This app
  can't run on your PC" (Electron 23+ dropped Windows 7/8/8.1). Rebuilt the
  SAME v2.2.49 web app (bundle `index-By9HrCgQ.js`, hash `fff88496…`,
  unchanged) on **Electron 22.3.27** (last 22.x; supports Win7/8/8.1),
  pinned exact in package.json. electron-builder stayed 26.18.0 (packages
  Electron 22 fine; NsisTarget.js LOCAL PATCH survived the npm install —
  back it up before any future `npm install` and re-check after).
- main.js: `protocol.handle`/`net.fetch` (Electron 25+) replaced with
  `protocol.registerFileProtocol('app', …)` (callback form), behaviour
  preserved (traversal guard → ERR_ACCESS_DENIED, missing → ERR_FILE_NOT_FOUND,
  Chromium file fetcher serves MIME-by-extension, asar-aware).
  `registerSchemesAsPrivileged` unchanged; nodeIntegration OFF,
  contextIsolation ON, no preload, no file:// load. Verification marker
  from now on: `registerFileProtocol('app', …)` + `loadURL('app://index.html')`
  (older sections below say `protocol.handle` — that was the Electron 45 era).
- Launch-tested the PACKAGED Linux app (Electron 22.3.27) under Xvfb + CDP:
  `app://index.html/`, `__nahcBooted === true`, login screen, zero console
  errors, no Node leak (`window.require`/`process` undefined); userAgent
  `naseem-ashraf-clinic/2.2.49 Chrome/108.0.5359.215 Electron/22.3.27`.
- Windows NSIS installer: exit 0 (wine 11.21 + LOCAL PATCH);
  `dist/builder-debug.yml` line 97 `!include "…/build/installer.nsh"`;
  `v2230/nsis-verify.py` firstheader PASS (stub 58,368 + following
  81,988,259 = 82,046,627), all 5 `NAHC:` pre-clean markers FOUND in the
  compiled header. Asar verified (fresh extract `.verify-tmp/v2249-win8`):
  main.js identical to source, package.json 2.2.49, bundle hash `fff88496…`,
  CDS markers present, no `sw.js`, Nastaleeq only. Windows exe Electron
  version proven by `strings` (`Electron v22.3.27`,
  `Chrome/108.0.5359.215 Electron/22.3.27`) + build log + Linux userAgent.
  Windows .exe verified at file level only — real Win8 run is the user's PC.
- Security: Electron 22 is END-OF-LIFE (Chromium 108, no patches) — accepted
  for Win8 compatibility; mitigations: local-only `app://` content,
  nodeIntegration OFF, contextIsolation ON, no preload, bundle secrets scan
  clean (only Supabase publishable key). npm audit still 403-blocked
  (Unverified). If the clinic PC moves to Win10/11, rebuild on current
  Electron (restore protocol.handle handler from git history / v2.2.49
  Electron 45 build).
- Deliverables (`~/workspace/your_files/`): `NAHC-Clinic-Setup-2.2.49-Win8.exe`
  82,046,627 B, SHA-256
  `07034a66e8ea2a116bfba48aa5e6ea004056730ec3e9265adae57232cf80d059`;
  `window 8.zip` 82,033,365 B, SHA-256
  `775336c333f73b84ffde4cfcd49a75bdaca9d053676671cee348ba444f818f18`
  (contains the Win8 exe). Installs over the broken Electron 45 install
  (same appId/productName/folder; pre-clean replaces it; %APPDATA% data
  untouched).

## Verified 2026-11-16 (v2.2.30-Fixed, installer-only rebuild — tolerates a damaged old uninstaller)

- ROOT CAUSE (proven by wine NSIS diagnostics, `../v2230/wine-nsis-retest.log`):
  the user's on-disk v2.2.29 uninstaller is damaged (fails its own NSIS
  integrity check). The stock v2.2.30 upgrade runs that broken uninstaller
  silently up to 5x (`uninstallOldVersion` in electron-builder 26.18.0's
  `installUtil.nsh`), then shows the misleading "Naseem Ashraf Clinic
  cannot be closed" dialog — which means "the old version could not be
  removed", NOT "the app is running" (hence empty Task Manager, restart
  not helping, Retry looping forever). The shipped installers/uninstallers
  themselves are structurally VALID (7-Zip CRC + NSIS firstheader parse).
- FIX (durable, lives in the repo so all future installers inherit it):
  `build/installer.nsh` + `"include": "installer.nsh"` in the `nsis`
  config of `package.json`. Two layers: (a) `!macro customInit` runs in
  `.onInit` BEFORE old-version detection and pre-cleans a REGISTERED old
  install (install dir + both uninstall registry keys) so
  `uninstallOldVersion` becomes a no-op (no UninstallString → immediate
  return) — this eliminates the "cannot be closed" path entirely; (b)
  `customUnInstallCheck` / `customUnInstallCheckCurrentUser` log +
  ClearErrors + proceed, so even the residual case (user clicks Cancel on
  the dialog) continues the install instead of quitting. Safety guards:
  pre-clean only when an old version is REGISTERED (UninstallString
  exists); the dir must be proven ours (contains our app exe or our
  uninstaller); exe-lock probe — if the old app is RUNNING (its exe
  locked), pre-clean is skipped entirely and the stock flow applies;
  user data is NEVER touched (lives in %APPDATA%, never under the install
  dir). Fresh installs are untouched (no UninstallString → do nothing).
  WARNING: if `installer.nsh` is missing, electron-builder SILENTLY builds
  an installer without the fix — after every Windows build, check
  `dist/builder-debug.yml`: the generated `nsis.script` must contain an
  `!include` line for `installer.nsh` (this build: line 97).
- App build UNCHANGED (installer-only rebuild, version stays 2.2.30):
  built from `nah-clinic-desktop/app/` as-is (NOT re-staged from
  `nah-clinic/dist/` — v2.2.31 web work was running in parallel).
  Bundle `index-Dn7A9I4t.js`, byte-identical to the verified snapshot at
  `../v2230/desktop-app-2.2.30-snapshot`. No APK rebuild, no test run.
- Syntax check: the NSIS include was validated standalone with the NATIVE
  Linux makensis (`~/.cache/electron-builder/nsis-3.0.4.1/.../linux/makensis`,
  NSISDIR set to the bundle) — exit 0 under `-WX`. NOTE: do NOT run
  `makensis.exe` under wine here — it hangs (two timeouts, 120s + 280s,
  no output); electron-builder itself uses the native Linux makensis on
  this platform (see `getMakeNsisPath` legacy bundle, `linux/makensis`).
  Wine EXECUTION also cannot validate NSIS installers on this VM (32-bit
  NSIS exes busy-spin at 99% CPU under headless wine, incl. known-good
  2.2.29) — real proof is the user's PC.
- Verification (all passed): `7zz t` installer "Everything is Ok"
  (8 files); embedded uninstaller extracted (`$R0/Uninstall Naseem
  Ashraf Clinic.exe`, 140,594 bytes — the known-valid size) and `7zz t`
  "Everything is Ok" (4 files); Python NSIS firstheader parse
  (`../v2230/nsis-verify.py` — stub + length_of_all_following_data ==
  file size exactly, siginfo 0xDEADBEEF) passes for installer AND
  uninstaller (uninstaller flags 0x1 = FH_FLAGS_UNINSTALL); GOLD STANDARD:
  the compiled NSIS header (raw deflate after a 4-byte prefix) was
  decompressed and all 5 `NAHC:` DetailPrint markers found in the binary,
  with the old 2.2.30 installer as negative control (marker absent).
  Asar verified in a fresh extract dir (`.verify-tmp/v2230-fixed-win`):
  `main.js` identical, `protocol.handle('app', …)` +
  `loadURL('app://index.html')`, package.json 2.2.30, bundle markers
  `Print Rx + bill`, `Cloud sync`, `Tap to see sync details`, no `sw.js`,
  ALGLogo.png present (81,850 bytes, in `app.asar.unpacked` per
  `asarUnpack` config).
- Deliverable (distinct name — he already has the old installer):
  `~/workspace/your_files/NAHC-Clinic-Setup-2.2.30-Fixed.exe`,
  128,959,996 bytes, SHA-256
  d38327b2f763d3a515d09b458ae16332cb0ff517279fd6ed9d5778d665c73145.
  Old `NAHC-Clinic-Setup-2.2.30.exe` (128,959,723 bytes,
  a93dece075ba2aab…) left untouched. User runs the new installer; no
  manual uninstall needed; data safe (untouched %APPDATA%).

## Verified 2026-11-16 (v2.2.30, PC logo + bill gap + double-sided print + desktop layout + divide button + sync popup + dashboard row)

- Web app: all 7 items. (1) LOGO ON PC PDFs — root cause proven live
  with an Electron CDP probe: `fetch()` THROWS for `app://` URLs (every
  variant failed) while `XMLHttpRequest` returns 200 with the exact bytes
  and `<img>` loads fine — so the old fetch-based `algLoadLogo` always
  failed on PC (logo `''`) while working on Android's localhost server.
  `algLoadLogo` rewritten (data-URL short-circuit, XHR primary, fetch
  fallback) at the shared level (Rx, bill, diet, reports). Verified on
  the new build under `app://`: XHR→FileReader returns a data URL
  (109,158 chars), fetch still throws (mechanism unchanged — the fix
  routes around it); headless PDFs show the logo on every page. (2) Bill
  Date/table gap: `.med.bill { margin-top: 10px; }` — routine 6-item bill
  still fits ONE A5 page (2-page double-sided PDF); a 6-item bill WITH a
  discount row spills its payment block, but does so at margin 0 too
  (pre-existing, by design since v2.2.19). (3) "Print Rx + bill" in Rx
  Actions (same print path as single-Rx print, Rx page price-free,
  EN + UR). (4) Desktop layout: Rx Actions groups in a 2-col grid above
  901px (buttons reach 96% of card width, was ~40%); other screens
  already had desktop grids, verified visually — mobile unchanged.
  (5) Divide button = input height (44px = 44px, desktop + mobile).
  (6) Sync pill opens a detail popup (categories in plain words, total,
  last sync, last error; closes on outside-click / Escape / Close;
  tooltip kept; no "Sync now" button). (7) Dashboard stat cards
  `repeat(5, …)` — all 5 in one even row at 1366px (204px each); mobile
  unchanged. Tests 778/778 (15 new, `ALGV2230.test.ts`). Headless 34/34
  (mobile 21/21 + desktop 13/13) — both double-sided PDF pages rendered
  and read (Rx page has the logo + no money info; bill page has the logo
  + gap + totals); diet still exactly 1 A5 page.
- Windows NSIS installer: exit 0 (wine 11.21 + NsisTarget.js LOCAL PATCH,
  still in place); `win-unpacked/resources/app.asar` verified in a fresh
  extract dir (`.verify-tmp/v2230-win`): `main.js` identical to source,
  contains `protocol.handle('app', …)` and
  `loadURL('app://index.html')`, `package.json` version 2.2.30, bundle
  markers incl. `2.2.30`, `Print Rx + bill`, `Cloud sync`,
  `Divide across medicines`, `Sr. No.`, `Cephalandra Indica`, `15/21`,
  `Download Rx + bill`, `XMLHttpRequest`, `alg-sync-pop`,
  `waiting to sync`, `med.bill` + `margin-top: 10px`, `alg-agroups`,
  KPI `repeat(5,minmax(0,1fr))`; no `sw.js` in the asar; ALGLogo.png
  present (81,850 bytes). Windows .exe verified at file level only — no
  Windows machine here to launch it on. No AppImage this release (user
  asked for APK + Windows only).
- APK (versionCode 32): apksigner verify OK, `aapt2 dump badging`
  package `com.nahc.clinic` versionCode 32 versionName 2.2.30, new bundle
  `index-Dn7A9I4t.js`, no `sw.js` in assets.
- SHA-256 (copies in `~/workspace/your_files/`):
  - exe:      a93dece075ba2aabff57fd3b31a6ee1cc82e47d969a7a2ce7966140b44f7b109
  - APK:      7552dd040f69d99cdda1be00eb34bd42d942f13f94e7cd937444b3c147e3a623 (versionCode 32)

## Verified 2026-11-16 (v2.2.29, double-sided Rx without prices + "Sr. No." header)

- Web app: (1) double-sided print (Rx page 1 + bill page 2) — the Rx pages
  now carry NO prices and NO fee info at all (no PRICE column, table
  rebalanced; no Total row; no fee block), forced via
  `algDoubleSidedRxView` regardless of the visit's showPrice, Settings
  toggles or per-Rx overrides; the bill keeps all money info and the
  single Download Rx is unchanged. (2) The Rx row-number column has the
  "Sr. No." header (Urdu: "نمبر شمار"), column widened 16px → 34px,
  funded by the FREQUENCY column (128 → 110 names, 144 → 126 codes) so
  medicine widths stay exactly as v2.2.28. Tests 763/763 (14 new,
  `ALGV2229.test.ts`). Headless 10/10 — both double-sided PDF pages
  rendered and read (Rx page has no money info even with a fee-line
  override forcing it on; bill page has the full totals); diet still
  exactly 1 A5 page.
- Windows NSIS installer: exit 0 (wine 11.21 + NsisTarget.js LOCAL PATCH,
  still in place); `win-unpacked/resources/app.asar` verified in a fresh
  extract dir (`.verify-tmp/v2229-win`): `main.js` identical to source,
  contains `protocol.handle('app', ...)` and
  `loadURL('app://index.html')`, `package.json` version 2.2.29, bundle
  markers incl. `Sr. No.`, `نمبر شمار`, `2.2.29`, `Cephalandra Indica`,
  `15/21`, `Download Rx + bill`; no `sw.js` in the asar. Windows .exe
  verified at file level only — no Windows machine here to launch it on.
  No AppImage this release (user asked for APK + Windows only).
- APK (versionCode 31): apksigner verify OK, `aapt2 dump badging`
  package `com.nahc.clinic` versionCode 31 versionName 2.2.29, all bundle
  markers, no `sw.js` in assets.
- SHA-256 (copies in `~/workspace/your_files/`):
  - exe:      287f1368c712c7d1d6dc090d9b012ce88840b012c9d68e8d370b895da1d80303
  - APK:      92ec85b4a78f762ed760e1b6d2f781cba2d01552ef74f59fecb83ac75ae233a6 (versionCode 31)

## Verified 2026-11-15 (v2.2.23, glassy restyle + drops sizing + Rx fixes)

- Web app: all 8 items from `~/workspace/clinic-software/v2223-pending-notes.md`. (1) Syrups have a size, not a potency (free Size field, 60ml/120ml/240ml suggestions, in the add-medicine form and the builder). (2) Medicines list shows no potency label at all when no potency is entered; syrups show Size. (3) Glassy bottom nav (bar 3): frosted dark-glass pill, active tab a raised green/teal circle above the bar with a concave notch, bubble glides between tabs. (4) Glassy Dashboard V2 whole-app restyle: frosted-glass cards over warm cream/beige with orange/teal bokeh, 16px radii, emerald #34d399, sans-serif, light + dark glass; CSS transitions only. (5) Rx columns rebalanced (names 52/76/128, codes 60/84/144), rows still exactly 31px. (6) Combination dose bug fixed — picking a combination resets Dose to "5 Drops" (Bottle → drops dose), potency hidden for combinations; headless testing caught a real bug the unit tests missed (dose form derived only from the picked variant, undefined until a size is chosen) — fixed via `algBuilderDoseForm` (first-variant fallback) + regression tests. (7) Dotted vertical separators run the full Rx/bill table height, closed with a solid border under Total. (8) Drops sizing everywhere: 5ml Rs 250 / 10ml Rs 450 / 30ml Rs 1550 / Tablets 15/21 Rs 200, two-step builder (medicine first, then size; refused without a size), auto-applied for new drops/combinations (new combination: Bottle 1 unit · Rs 450), untouched Rs 1500 standard values upgraded to Rs 1550 (exact-set match only). Added lines record the picked size.
- Tests 608/608 (35 new, `ALGV2223.test.ts`). Headless Chromium (390×844, seeded session): 30/30 checks — login, glass light+dark, nav bubble 10%→70%, medicines rows, add-medicine 4 sizes, syrup Size field, builder dose reset, size two-step + refusal, Rx widths 16/126/52/76/128/71, rows 31px, dotted separators, solid close; diet still exactly 1 page (scale 0.755).
- APK (versionCode 25): apksigner verify OK, `aapt2 dump badging` package `com.nahc.clinic` versionCode 25 versionName 2.2.23, all bundle markers incl. `__nahcGoBack` + `2.2.23` + `Choose a size first.`, no `sw.js` in assets. Windows NSIS + Linux AppImage: exit 0; both asars verified (fresh extract dirs `.verify-tmp/v2223-win`, `.verify-tmp/v2223-linux`): `main.js` identical, contains `protocol.handle('app', ...)` and `loadURL('app://index.html')`, package.json 2.2.23, all 12 bundle markers, no `sw.js`. Packaged Linux app launch-tested under Xvfb + CDP: page loads at `app://index.html/`, `__nahcBooted === true`, DOM shows the real login screen. Windows .exe verified at file level only.
- SHA-256 (copies in `~/workspace/your_files/`):
  - exe:      14ca2ca7135cff91b76af654c2f1194e0374f3acee9e79e9223f10c5818ba7c4
  - AppImage: e08827f8336f10342287a86cbd81f3df235a4b14e68abb0056cab8300bc60fc1
  - APK:      ac574e86338a94ff105e449237b82429e76f155cb80bef848c531eaaba67f09e (versionCode 25)
  - zip:      b0b439958647ee2e5811fd65ef89b970c518421c4fd1e6e4536f98797a97ddab (156 files)

## Verified 2026-11-13 (v2.2.21, system back button)

- Web app: new `window.__nahcGoBack()` bridge (ALGApp + `src/utils/ALGSystemBack.ts`): closes the logout dialog, then the sidebar drawer (registered closer, priority 10), then navigates back via the same goBack the in-app ← arrow uses; returns false only at the Dashboard root. Android wrapper keeps the `onBackPressed()` override (no androidx, minSdk 29 — the framework dispatcher needs API 33): asks the bridge via `evaluateJavascript`, and at the root does double-press-to-exit (2 s window, Toast "Press back again to exit"). The old `web.canGoBack()/goBack()` path is gone — the SPA has no WebView history, which is why back used to close the app. sw.js cache name bumped to `nahc-clinic-v2.2.21` (v2.2.20 had skipped the bump).
- Tests 525/525 (15 new, `ALGV2221.test.ts`: closer registry, bridge decision order, wiring incl. MainActivity strings). Headless Chromium (390×844, seeded session): 26/26 checks (`~/workspace/clinic-software/v2221/verify-back.mjs`) — bridge false at root, true + navigation from Medicines / Patients / profile / New visit, drawer closes first, logout dialog dismisses, still signed in.
- APK (versionCode 23): apksigner verify OK (v3 scheme), `aapt2 dump badging` package `com.nahc.clinic` versionCode 23 versionName 2.2.21, all bundle markers incl. `__nahcGoBack` + `2.2.21`, no `sw.js` in assets. Windows NSIS + Linux AppImage: exit 0; both asars verified (fresh extract dirs `.verify-tmp/v2221-win`, `.verify-tmp/v2221-linux`): `main.js` identical, contains `protocol.handle('app', ...)` and `loadURL('app://index.html')`, package.json 2.2.21, all 12 bundle markers, no `sw.js`. Packaged Linux app launch-tested under Xvfb + CDP (needs `--no-sandbox` as root): loads at `app://index.html/`, `__nahcBooted === true`, real login screen. Windows .exe verified at file level only.
- SHA-256 (copies in `~/workspace/your_files/`):
  - exe:      2ebe654f5d6734fc7dcd309dd3fafe18722e50ed643ecb383d5da40a2b96cd50
  - AppImage: 1673b6042cd6baabab445d33e3807bb64d9aa644ffd868aae3dccfa1f7c43be7
  - APK:      399562ce18b84c5301a57785c6d0b7c716e5fac4ee79f761318e2c0f789a9c8d (versionCode 23)
  - zip:      dfb6efe464d4d65674e9a68775f66679e4f860dea1361f8a38be437d5ed12ead (149 files)

## Verified 2026-11-13 (v2.2.20, `app://` loader)

- Windows NSIS installer: exit 0; Linux AppImage: exit 0. `win-unpacked/` +
  `linux-unpacked/` `resources/app.asar` both verified (fresh extract dirs
  `.verify-tmp/v2220-win`, `.verify-tmp/v2220-linux`): `main.js` identical
  in both, contains `protocol.handle('app', ...)` and
  `loadURL('app://index.html')`, `package.json` version 2.2.20, bundle
  `index-CzoNhG4t.js` with markers `Cephalandra Indica`, `15/21`,
  `0300 4686692`, `NAH-`, `Masood Prices`, `NHC-`, `HR-06`, `sharePdf`,
  `2.2.20`, `alg-nav-theme`, `alg-compact-oneline`, `nahClinicRxDraft_v1`;
  no `sw.js` in either asar. APK (versionCode 22): apksigner verify OK
  (v3 scheme), `aapt2 dump badging` package `com.nahc.clinic` versionCode 22
  versionName 2.2.20, all bundle markers, no `sw.js` in assets.
- v2.2.20 changes (7 user-reported items + the m8 audit gap + a builder/lists
  follow-up from his screenshots). (1) Dosage-form filter chips on the
  Medicines page (All / Drops / Syrup / Tablets / Powder + extras), combines
  with search. (2) Compact medicine cards on mobile (333px → 80px per row,
  4 visible per screen) + side-by-side header buttons; class-based compact
  rows shared by medicines, patients and the builder's added-items list
  (357px → 111px). (3) Masood combinations get their own tab (102 HR combos);
  My combinations is user-made only. (4) Add-medicine form cascade
  (form auto-fills variants; manual edits stick). (5) Prescription draft
  persistence across navigation + reload (debounced autosave, Clear form,
  restored notice; New Visit confirm removed). (6) Diet logo 48px → 72px;
  the empty Date was a real bug — the template-preview path passed no
  startDate; fixed at both layers, all 5 templates × 3 languages still fit
  exactly 1 page. (7) Per-tablet pricing: per-tablet price per medicine
  (default Rs 200 ÷ 20 = Rs 10), quantity input on tablet lines, Masood
  per-tablet "(cost)" options, quantity prints on the Rx. (8) Form-aware
  dose in the builder (Drops "5 Drops", Tablet "1 Tablet", Syrup "5 ml",
  Powder "1 Powder" — the dose never shows another form's unit), dose
  suggestions per form, per-form instruction suggestion on the first item,
  Form filter in the builder picker. (9) Compact patients list (one line:
  code · name · phone, tap opens the profile). (10) Variant dropdown spans
  2 columns so the full text shows; theme toggle moved into the sidebar
  menu on phones (top bar is a single row at 320–430px). (m8) Migrated
  legacy records are marked dirty on boot so the first sync pushes them.
  Tests 510/510 (58 new, `ALGV2220.test.ts`).
- Headless Chromium over http:// (fresh Chrome profile): 49/49 UI checks
  pass (login, watchdog quiet, compact rows A/B, tabs, filter, draft,
  per-tablet builder, dose switching incl. typed doses, form filter,
  instructions, top bar at 320/360/390/430px, sidebar theme toggle);
  diet 15/15 combos 1 page, date + bigger logo confirmed on a rendered PDF.
  Two real bugs found and fixed during verification: the unit-price input
  was stretched full-width by `table.alg-cardrows td .alg-price
  { width: 100% }` (now excludes `.alg-compact-rows`), and the 72% name
  basis broke in the narrower builder card (replaced by a flex line-break
  trick). Launch-tested the PACKAGED Linux app under Xvfb + CDP: page loads
  at `app://index.html/`, `__nahcBooted === true`, DOM shows the real login
  screen. Windows .exe verified at file level only — no Windows machine
  here to launch it on.
- SHA-256 (copies in `~/workspace/your_files/`):
  - exe:      e36947c5fcf8ba341ff0fb8ce9fc3054bdd001173189ba537b8e47da624e354e
  - AppImage: 26f4f8066b866efa3f522ccf357443022367afb399735978b52908725d1b4326
  - APK:      680531e6265f9646812b0c7c6e81f0bcc9ea2e9c67349722662ccedb5b0f7582 (versionCode 22)
  - zip:      bbd6611b8d25c5da50d7a349a889841c674f40ed475d760ef4cc4d5f657b062d

## Verified 2026-11-13 (v2.2.19, `app://` loader)

- Windows NSIS installer: exit 0; Linux AppImage: exit 0. `win-unpacked/` +
  `linux-unpacked/` `resources/app.asar` both verified (fresh extract dirs
  `.verify-tmp/v2219-win`, `.verify-tmp/v2219-linux`): `main.js` identical
  in both, contains `protocol.handle('app', ...)` and
  `loadURL('app://index.html')`, `package.json` version 2.2.19, bundle
  `index-B-ejeL5i.js` with markers `Cephalandra Indica`, `15/21`,
  `0300 4686692`, `NAH-`, `Masood Prices`, `NHC-`, `HR-06`, `sharePdf`,
  `2.2.19`; no `sw.js` in either asar. APK (versionCode 21): apksigner
  verify OK, `aapt2 dump badging` package `com.nahc.clinic` versionCode 21
  versionName 2.2.19, all 8 bundle markers, no `sw.js` in assets.
- v2.2.19 changes: fixes ALL 50 Minor findings of the pre-launch audit
  (4 were already fixed in v2.2.18 — verified with evidence, not re-fixed;
  1, device-clock trust, documented as a known limitation: a server-stamped
  `updated_at` would break the C1 push-time/watermark logic). Data/sync:
  `algGenId` uses `crypto.randomUUID()`; restore blocked while syncing;
  safety-copy failure warns instead of aborting migration; legacy loads
  persist with a warning even when the report fails; dead `invoice`
  counter removed. Money: `algRxTotalAmount` renamed
  `algRxPrintedTotalAmount` (display-only); divide gives zero-weight lines
  Rs 0 in all positions; payment status recomputed in `algAddPayment`,
  zero-total visits stored Paid; fractional typed prices rounded before
  the total; Masood prices labelled "(cost)" in the Rx dropdown; Finance
  counts visits (orphan Rx excluded, but still counted as outstanding
  debt); discounts/waived fees reported in Finance, daily summary and
  Dashboard. PDFs: no dangling `·` in the monitor header (also fixed the
  initial `ALG_CLINIC.registration` leaving a bare 'Registration No: '
  label); empty BP/sugar reports carry the disclaimer, continuation pages
  a compact patient header; 6-item bill QR 110px → 76px + pagination
  slack 14 → 8 — measured headless with the real pagination logic, the
  routine bill (logo, no discount) now fits on 1 page with a 14px margin
  (it spilled by 8px before); a bill with a discount row still takes 2
  pages, by design. Auth/settings: slow sign-in check and post-logout
  confirmation shown on the login screen; session expiry mid-use opens a
  sign-in overlay over the still-mounted app (drafts preserved);
  login errors collapsed to one generic message; offline banner reactive;
  show-password toggle + reset hint; fresh install shows "Not synced
  yet"; backups stamped with clinic name + app version (20 MB cap, older
  backups still import); logos keep aspect ratio in jsPDF reports, WebP
  supported; widget visibility per-device (localStorage, seeded once
  from the old setting); consultation-fee default is a Settings field
  (Rs 500 fallback); service-worker cache name bumped to v2.2.19.
  UI: sync dot stays visible on mobile; Settings "Saved." goes to the
  shell notice banner; Inventory low-stock tile/banner reconciled with a
  breakdown + fixed pluralisation; patient age capped at 120, future DOB
  rejected, phone needs 10 digits, "34 years" accepted; follow-ups sort
  ascending; "+ In"/"− Out" relabelled "Record in/out"; Rs 0 price warns
  on save; mobile tab bars get a scroll fade; follow-ups stat card
  scrolls to the Dashboard widget; Settings preview uses the local date.
  Tests 452/452 (32 new, `ALGV2219.test.ts`).
- Launch-tested the PACKAGED Linux app under Xvfb + CDP (see
  `launch-test.mjs`, fresh :98 display): page loads at `app://index.html/`,
  `__nahcBooted === true`, DOM shows the real login screen (incl. the new
  Show-password toggle and forgot-password hint). Windows .exe verified
  at file level only — no Windows machine here to launch it on.
- Headless Chromium over http:// (fresh Chrome profile): login screen
  renders, watchdog panel absent (did not trigger).
- SHA-256 (copies in `~/workspace/your_files/`):
  - exe:      585b22c5b145bc3673c1fbf59e2648500436d01fca197831dadda68f84f31c54
  - AppImage: d9f8507f517362a99a3a5c2420ab7f5820e4704898641e612caa5eae4f507125
  - APK:      1382c92ec805c7705d50c5d9f2ca1a3c86a943b7987e6c86486129abeb5c39da (versionCode 21)
  - zip:      d4d7357b44e4707f3f2fab06b5be137f148fc2dc4793bab46dd8df8bb5fe8ca9

## Verified 2026-11-13 (v2.2.18, `app://` loader)

- Windows NSIS installer: exit 0; Linux AppImage: exit 0. `win-unpacked/` +
  `linux-unpacked/` `resources/app.asar` both verified: `main.js` identical
  in both, contains `protocol.handle('app', ...)` and
  `loadURL('app://index.html')`, `package.json` version 2.2.18, bundle
  `index-Dlcd9Tqq.js` with markers `Cephalandra Indica`, `15/21`,
  `0300 4686692`, `NAH-`, `Masood Prices`, `NHC-`, `HR-06`, `sharePdf`,
  `2.2.18`; no `sw.js` in either asar. NOTE: verify into FRESH extract
  dirs — re-using `.verify-tmp/asar-win` from a previous version merges
  the old bundle into the listing and the marker grep hits the stale file.
- v2.2.18 changes: fixes ALL 3 Critical + ALL 31 Major findings of the
  pre-launch audit (report at `~/workspace/clinic-software/
  audit-2026-11-13/pre-launch-audit-2026-11-13.md`). C1: pushes stamped
  with push time (no more silent two-device divergence); C2: over-long
  dose/frequency prints in full in a "FULL DOSE DETAILS" block below the
  Rx table; C3: logout clears all local patient data after a backup
  offer (RLS single-owner migration SQL supplied separately — run only
  after the clinic auth user exists). Sync: duplicate-code repair for
  medicines/compounds/RX, deterministic HR codes (HR-N → NAH-(200+N)),
  counters re-derived, deterministic seed ids + dedup, fresh-check
  extensions, per-field meta dirty + field-level settings merge, save-
  before-state ordering, corrupt-load snapshot, cross-tab guard,
  non-destructive watchdog overlay, visible sync errors + auto-retry,
  image downscale on upload, settings-draft preservation, undo-restore,
  tombstones in backups. Money: negative prices rejected, % discount on
  charged amount only, whole-rupee grand totals, daily-summary
  reconciliation, feeLine gating, fee clamp, live paid on edit-visit.
  PDFs: JS ellipsis (real "…" in PDFs), wrapped monitor notes, diet
  block splitting + repeated headers, bidi-isolated Urdu date. UI: draft
  protection on all six forms. Tests 420/420 (115 new). HR codes shift
  on existing installs (HR-24+: NAH-223→NAH-224 … HR-105: NAH-302→
  NAH-305); user compounds in NAH-201–305 may move to the lowest free
  code. Old Rx line-item codes are not rewritten.
- Launch-tested the PACKAGED Linux app under Xvfb + CDP (see
  `launch-test.mjs`, fresh :98 display): page loads at `app://index.html/`,
  `__nahcBooted === true`, DOM shows the real login screen. Windows .exe
  verified at file level only — no Windows machine here to launch it on.
- Headless Chromium over http:// (fresh Chrome profile): login screen
  renders, watchdog overlay element absent (did not trigger).
- SHA-256 (copies in `~/workspace/your_files/`):
  - exe:      b74b2e9d313676ab5eda5785bb270f8824583463fb0cf8f4db5bb91fbcdce27a
  - AppImage: ff7d4bd1e0541f05a3258d4ec08009c12a90793f3e6f8029731dbc2fcf671f0e
  - APK:      1be1cc3c4f62ce7fe6300986d11127f90c4a123800525bd4d476d217b465a8a5 (versionCode 20)

## Verified 2026-11-12 (v2.2.16, `app://` loader)

- Windows NSIS installer: exit 0; Linux AppImage: exit 0. `win-unpacked/` +
  `linux-unpacked/` `resources/app.asar` both verified: `main.js` identical
  in both, contains the `app` protocol handler and
  `loadURL('app://index.html')`, `package.json` version 2.2.16, bundle
  `index-Ck655zeD.js` with markers `Cephalandra Indica`, `15/21`,
  `0300 4686692`, `NAH-`, `Masood Prices`, `NHC-`, `HR-06`, `2.2.16`,
  `DOSE / FREQ`, `ur-cell`, `sharePdf`; no `sw.js` in either asar.
- v2.2.16 changes (from the user's screenshot of a real Rx PDF): (1) ONE
  medicine = ONE row, never more — the Rx medicine table is rebuilt as a
  fixed-layout 5-column table (# | MEDICINE | DOSE / FREQ | URDU | PRICE,
  pixel widths computed by `algRxMedLayout`, summing to the 469px A5 content
  width): potency rides first in the medicine cell ("30 · Arnica Montana")
  so a long name can only truncate the name, never the potency; dose +
  frequency + timing share one cell ("5 Drops, 3x daily · Before meal");
  the Urdu dose line has its own column, one line, digits
  ("5 قطرے، دن میں 3 مرتبہ، کھانے سے پہلے", 8px Nastaleeq); every cell is
  nowrap + ellipsis with a fixed 16px line-height, so long data truncates
  instead of stretching the row. Measured in headless Chromium with the
  real Nastaleeq font: every medicine row is exactly 31px (was 84px),
  header 21px, in privacy mode and names mode, worst-case data (long HR
  names, "2 doses in 3 days · Empty stomach", 6-medicine Rx with a
  Rs 10,000+ total); a real Rx PDF built end-to-end through
  `algBuildRxPdf` is 1 A5 page with the same 31px rows. The bill table got
  the same fixed-layout treatment (its PRICE column is wide enough for the
  longest money string incl. the "- " prefix, so "- Rs. 1,083.00" can never
  truncate). (2) Consultation fee ABOVE the total: the fee is now a table
  row (Rx order: medicines → discount → fee → waived-fee → TOTAL last;
  the bill already had fee above total). Totals math unchanged.
  Tests 290/290 (14 new).
- Launch-tested the PACKAGED Linux app under Xvfb + CDP (see
  `launch-test.mjs`, fresh :98 display): page loads at `app://index.html/`,
  `__nahcBooted === true`, DOM shows the real login screen. Windows .exe
  verified at file level only — no Windows machine here to launch it on.
- SHA-256 (copies in `~/workspace/your_files/`):
  - exe:      54611907e49df28b838d9ca2f59b1d14b6d3094311b0d74897d7b5d4af93c02d
  - AppImage: 1b0898cbbf834fab0ab435f79d49dad5b407138d06dd6c2a7e193f07f220a627
  - APK:      7154e55e471e54df7d94bcff6ec871984071bfce500e96916c3efc4abaf19821 (versionCode 18)

## Verified 2026-11-12 (v2.2.15, `app://` loader)

- Windows NSIS installer: exit 0; Linux AppImage: exit 0. `win-unpacked/` +
  `linux-unpacked/` `resources/app.asar` both verified: `main.js` identical
  in both, contains the `app` protocol handler and
  `loadURL('app://index.html')`, `package.json` version 2.2.15, bundle
  `index-CpILJDJV.js` with markers `Cephalandra Indica`, `15/21`,
  `0300 4686692`, `NAH-`, `Masood Prices`, `NHC-`, `HR-06`, `2.2.15`,
  `sharePdf`, `Follow-ups due`, `wa.me/`; no `sw.js` in either asar.
- v2.2.15 changes: 7 features — (1) 102 Dr. Masood HR combinations seeded as
  prescribable combinations (NAH-2xx, store prices, empty components +
  indication, source 'masood'); (2) Send Rx/bill on WhatsApp (APK share
  sheet via AndroidBridge.sharePdf, web/desktop download + wa.me fallback);
  (3) prescription templates (saved from a visit, applied with current
  prices, synced via clinic_meta); (4) daily summary (Dashboard widget +
  Finance tab); (5) Urdu instructions on Rx (auto dose lines + free-text
  field, Settings toggle default ON, Nastaleeq); (6) follow-up reminders
  (Dashboard widget grouped Overdue/Today/Upcoming + wa.me reminder, nothing
  sent automatically); (7) weight/BMI tracking (height on patient, readings
  on the patient record, Weight/BMI tab + trend chart + profile display).
  Tests 276/276 (23 new). Web bundle verified in headless Chromium over
  http://: login screen renders, watchdog does not trigger, fresh seed holds
  1027 medicines + 102 HR combos (HR-06 = NAH-206, Rs 230).
- Build note: the FIRST Windows build failed with makensis
  `Internal compiler error #12345: error creating mmap the size of
  145268001` because /tmp (512M tmpfs) was 100% full with stale verification
  scratch from earlier versions. Clearing /tmp (old apkcheck*/asar*/appimage
  extracts, newspaper debug PNGs) freed 384M and the retry passed. If the
  Windows build fails with an mmap error again, check `df -h /tmp` first.
  Verification extractions now go to
  `~/workspace/clinic-software/.verify-tmp/` (big disk), not /tmp.
- Launch-tested the PACKAGED Linux app under Xvfb + CDP (launch-test.mjs,
  binary is `dist/linux-unpacked/naseem-ashraf-clinic`, not "Naseem Ashraf
  Clinic"): page loads at `app://index.html/`, `__nahcBooted === true`, DOM
  shows the real login screen. Windows .exe verified at file level only —
  no Windows machine here to launch it on.
- SHA-256 (copies in `~/workspace/your_files/`):
  - exe:      b2cb8da94ad0284f649c844a29f7cb7d9ac87848f8024a56635912106da9fda3
  - AppImage: 0c8d7e198cb4aaed8b91ad4593a568c713447a080c3d40e6467a2deb1c08b54b
  - APK:      2adce49baba9c11e2ad876b4905f96872a3e2cb046952307103c6c7a8d6b4bfe (versionCode 17)

## Verified 2026-11-12 (v2.2.14, `app://` loader)

- Windows NSIS installer: exit 0; Linux AppImage: exit 0. `win-unpacked/` +
  `linux-unpacked/` `resources/app.asar` both verified: `main.js` identical
  in both, contains the `app` protocol handler and
  `loadURL('app://index.html')`, `package.json` version 2.2.14, bundle
  `index-CVNy__tn.js` with markers `Cephalandra Indica`, `15/21`,
  `0300 4686692`, `NAH-`, `Masood Prices`, `NHC-`, `2.2.14`;
  no `sw.js` in either asar.
- v2.2.14 changes: patient registration numbers PT-0001 → NHC-101+
  (sequential, prefix NHC, first patient NHC-101; existing patients
  renumbered in original registration order via idempotent
  `algMigratePatientCodes`, run on every load path; duplicate NHC numbers
  from two offline devices are repaired; counter max-merges across sync
  and never drops below 100). Search finds patients by NHC- number or
  digits alone (`algPatientMatchesQuery`). Medicine codes unchanged (NAH-).
- Launch-tested the PACKAGED Linux app under Xvfb + CDP (see
  `launch-test.mjs`, app started with `--remote-debugging-port=9223` on a
  fresh :98 display): page loads at `app://index.html/`,
  `__nahcBooted === true`, DOM shows the real login screen ("Sign in to
  open the clinic app", Email / Password / Sign in). Windows .exe verified
  at file level only — no Windows machine here to launch it on.
- SHA-256 (copies in `~/workspace/your_files/`):
  - exe:      6f52eb441178fb6a6a43ce1096617d70fe374d256d0a89f7c3699fb77c2f1433
  - AppImage: 6ed40f1cea203c962b99f907c487221c38986668881c4f5c246bd7ceba49d57e

## Verified 2026-11-12 (v2.2.13, `app://` loader)

- Windows NSIS installer: exit 0; Linux AppImage: exit 0. `win-unpacked/` +
  `linux-unpacked/` `resources/app.asar` both verified: `main.js` identical
  in both, contains the `app` protocol handler and
  `loadURL('app://index.html')`, `package.json` version 2.2.13, bundle
  `index-CHggEWBh.js` with markers `Cephalandra Indica`, `15/21`,
  `0300 4686692`, `NAH-`, `Masood Prices`, `2.2.13`, `alg-back`;
  no `sw.js` in either asar.
- v2.2.13 changes: FIX — combinations added while a sync was in flight were
  discarded when the sync completed (the shell applied the merged db
  computed from the pre-save snapshot, wiping the save AND its dirty entry;
  proven end-to-end in headless Chromium with the sync's REST calls held).
  The shell now rebases saves made during a sync onto the merged db
  (`algRebaseDb`, local wins, counters max-merged) and carries their dirty
  entries over (`algMergeDirtyAfterSync`); `algIsFreshDb` no longer calls a
  db "fresh" when it holds a combination, a user-added/edited medicine, a
  user-created diet template, saved settings or a dashboard note, so the
  first-sync adopt path cannot wipe them. FEATURE — back arrow (←) in the
  top bar on every screen except the Dashboard, driven by a navigation
  history stack (44px tap target, mobile top bar still wraps, 0px overflow).
- Launch-tested the PACKAGED Linux app under Xvfb + CDP: page loads at
  `app://index.html/`, `__nahcBooted === true`, DOM shows the real login
  screen ("Sign in to open the clinic app", Email / Password / Sign in).
  Windows .exe verified at file level only — no Windows machine here to
  launch it on.
- SHA-256 (copies in `~/workspace/your_files/`):
  - exe:      c62094b5ecd82c7266db2301b6c4caba68019bb706fd13adc7fdfc223e00a09d
  - AppImage: 0d13961ac9382ea08f8d4eaaac034705d0a42907948f7536045c908d8f4cadbc

## Verified 2026-11-12 (v2.2.12, `app://` loader)

- Windows NSIS installer: exit 0; Linux AppImage: exit 0. `win-unpacked/` +
  `linux-unpacked/` `resources/app.asar` both verified: `main.js` identical
  in both, contains the `app` protocol handler and
  `loadURL('app://index.html')`, `package.json` version 2.2.12, bundle
  `index-0IeVOz3y.js` with markers `Cephalandra Indica`, `15/21`,
  `0300 4686692`, `NAH-`, `Masood Prices`, `alg-cardrows` (CSS) and the
  diet scale-to-fit code (`__algDietScale`); no `sw.js` in either asar.
- v2.2.12 changes: Bug 1 fix — code migration + 875-remedy top-up now run
  unconditionally on every load path (localStorage, Supabase adopt/pull,
  backup restore), so existing installs finally migrate to NAH- codes and
  get all 1027 remedies; whole-app mobile pass (wide tables become labelled
  cards on phones, top bar wraps, tabs scroll, Rx preview fits); diet chart
  fits exactly one A5 page (compact layout + scale-to-fit, floor 0.7x).
- Launch-tested the PACKAGED Linux app under Xvfb + CDP (see
  `launch-test.mjs`): page loads at `app://index.html/`,
  `__nahcBooted === true`, DOM shows the real login screen ("Sign in to
  open the clinic app", Email / Password / Sign in). Windows .exe verified
  at file level only — no Windows machine here to launch it on.
  NOTE: use a fresh Xvfb display (e.g. :98) for the launch test — the
  long-running :99 instance needs its xvfb-run Xauthority; and never
  `pkill -f` a pattern that appears in your own shell command line.
- SHA-256 (copies in `~/workspace/your_files/`):
  - exe:      02551d257f0a00a929c2123c505d10c03ab75ebb595fb4858fa8506160d986ae
  - AppImage: d9d794a39340acae0777ce88d28be048b19bcb2dd027847bfdc7e99366042d53

## Verified 2026-11-12 (v2.2.11, `app://` loader)

- Windows NSIS installer: exit 0; Linux AppImage: exit 0. `win-unpacked/` +
  `linux-unpacked/` `resources/app.asar` both verified: `main.js` identical
  in both, contains the `app` protocol handler and
  `loadURL('app://index.html')`, `package.json` version 2.2.11, bundle
  `index-GM83XBe7.js` with markers `Cephalandra Indica`, `15/21`,
  `0300 4686692`, `NAH-`, `Masood Prices`, `2 doses in 3 days`;
  no `sw.js` in either asar; no `NHC` anywhere (the code prefix stays NAH —
  only the separator changed from `/` to `-`).
- v2.2.11 changes: separate "Masood Prices" tab (all 1027 Masood rates,
  searchable); prescription price box gets a dropdown with Masood quick-pick
  prices; codes migrated NAH/101 → NAH-101 (db v6); Combinations tab rebuilt
  (searchable remedy picker, potency per component, deactivate); flexible
  dose frequencies (weekly / alternate-day / fortnightly / monthly + Custom).
- Launch-tested the PACKAGED Linux app under Xvfb + CDP: page loads at
  `app://index.html/`, `__nahcBooted === true`, DOM shows the real login
  screen ("Sign in to open the clinic app", Email / Password / Sign in).
  Windows .exe verified at file level only — no Windows machine here to
  launch it on.
- SHA-256 (copies in `~/workspace/your_files/`):
  - exe:      17d199bd710896ae580e7a0bc62bff333401564c8b3f5a56d6bb5a00c9b950b2
  - AppImage: 87af61788995c175262c4761bca4b97aba24b042bc21c90aeb8c2bc6d7f4a83e

## Verified 2026-11-12 (v2.2.10, `app://` loader)

- Windows NSIS installer: exit 0; Linux AppImage: exit 0. `win-unpacked/` +
  `linux-unpacked/` `resources/app.asar` both verified: `main.js` identical
  in both, contains the `app` protocol handler and
  `loadURL('app://index.html')`, `package.json` version 2.2.10, bundle
  `index-BOXgL2IM.js` with markers `Cephalandra Indica`, `15/21`,
  `0300 4686692`, `Abies Canadensis`, `Zingiber Officinale`,
  `Abelmoschus Moschatus`, `computer generated prescription` (hyphen-free);
  no `sw.js` in either asar. Defaults now 1027 single remedies (875 from
  Dr. Masood's catalogue); the `X Ray` / `X-ray` top-up id collision is
  disambiguated (`m-def-x-ray` / `m-def-x-ray-2`).
- Launch-tested the PACKAGED Linux app under Xvfb + CDP: page loads at
  `app://index.html/`, `window.__nahcBooted === true`, DOM shows the real
  login screen ("Sign in to open the clinic app", Email / Password /
  Sign in). Windows .exe verified at file level only — no Windows machine
  here to launch it on.
- SHA-256 (copies in `~/workspace/your_files/`):
  - exe:      2e7dc40514964553f5687e25cadbcdc3457be029c8c52657379208d603cf419d
  - AppImage: 09d2346a50ba3772c3a567c40a3a1377cccdba4a30542f19b6acb22724240368

## Verified 2026-11-12 (v2.2.9, `app://` loader)

- Windows NSIS installer: exit 0; Linux AppImage: exit 0. `win-unpacked/` +
  `linux-unpacked/` `resources/app.asar` both verified: `main.js` identical
  in both, contains the `app` protocol handler and
  `loadURL('app://index.html')`, `package.json` version 2.2.9, bundle
  `index-YiB9peUk.js` with markers `Cephalandra Indica`, `15/21`,
  `0300 4686692`, `Rauwolfia Serpentina`, `Terminalia Arjuna`,
  `Allium Sativum`, `computer generated prescription` (hyphen-free); no
  `sw.js` in either asar; no herbal names in the bundle.
- Launch-tested the PACKAGED Linux app under Xvfb + CDP: page loads at
  `app://index.html/`, `window.__nahcBooted === true`, DOM shows the real
  login screen ("Sign in to open the clinic app", Email / Password /
  Sign in). Windows .exe verified at file level only — no Windows machine
  here to launch it on.
- SHA-256 (copies in `~/workspace/your_files/`):
  - exe:      3d0c917bd3cf17232ed0dc01d55ab4a87a24e9840384eaff030e1605e28f5978
  - AppImage: d37df564ba165ba108b1171f7432aa7b47432a5151236f51e64ca3f94e5e807b

## Verified 2026-11-12 (v2.2.8, `app://` loader)

- Windows NSIS installer: 128,912,403 bytes, exit 0; Linux AppImage:
  133,373,885 bytes, exit 0. `win-unpacked/` + `linux-unpacked/`
  `resources/app.asar` both verified: `main.js` contains the `app`
  protocol handler and `loadURL('app://index.html')` (identical in both
  builds), `package.json` version 2.2.8, bundle `index-ChxAb55N.js` with
  markers `Cephalandra Indica`, `15/21`, `0300 4686692`, `font-size:18px`,
  no `sw.js` in the asar.
- Launch-tested the PACKAGED Linux app under Xvfb + CDP: page loads at
  `app://index.html/`, `window.__nahcBooted === true`, DOM shows the real
  login screen ("Sign in to open the clinic app", Email / Password /
  Sign in). Windows .exe verified at file level only — no Windows machine
  here to launch it on.
- SHA-256 (copies in `~/workspace/your_files/`):
  - exe:      95a924657e7c77b98d8d60923c5295528e6e52ca453d5acdc4e134bc2b010747
  - AppImage: 8eddb611cc8eec86a09d983f812aa1fc63a83f82f0fd0e4592c574d72e66f1b1

## Verified 2026-11-12 (v2.2.4, `app://` loader)

- Windows NSIS installer: 128,910,593 bytes, exit 0; Linux AppImage:
  133,370,016 bytes, exit 0. `win-unpacked/` + `linux-unpacked/`
  `resources/app.asar` both verified: `main.js` contains the `app`
  protocol handler (`protocol.handle('app', ...)`,
  `registerSchemesAsPrivileged`) and no `file://` load (the only
  `file://` mentions are comments), `package.json` version 2.2.4, bundle
  `index-DIWLiE4r.js` with markers `Cephalandra Indica`, `15/21`,
  `0300 4686692`, no `sw.js` in the asar.
- Launch-tested the PACKAGED app: `linux-unpacked/naseem-ashraf-clinic
  --no-sandbox` under Xvfb with CDP remote debugging — the page loads at
  `app://index.html/`, React boots (`window.__nahcBooted === true`), and
  the DOM shows the real login screen ("Sign in to open the clinic app",
  Email / Password / Sign in), zero watchdog errors, zero console errors.
  The Windows .exe was verified at file level only (asar contents,
  identical main.js) — no Windows machine here to launch it on.
- SHA-256 (copies in `~/workspace/your_files/`):
  - exe:      babea9462278b21c81b6953437e2228fec42c28a5a3fc3348a56f0ad9aeade15
  - AppImage: 7f710d23ae85768549a4cad94d5aabbfdbcf06e5e2b5814eceed6f6f54c18648

## Verified 2026-11-12 (v2.2.0, old file:// loader — superseded)

- Windows NSIS installer: 128,898,457 bytes, exit 0; `win-unpacked/
  resources/app.asar` contains all 13 files (`/main.js`, `/package.json`,
  `/app/index.html`, `/app/sw.js`, logos, font, CSS, 3 JS bundles).
- Linux AppImage: 133,353,555 bytes, exit 0; asar verified the same way;
  smoke-tested — `linux-unpacked/naseem-ashraf-clinic --no-sandbox` under
  Xvfb launches and stays running (only benign D-Bus errors in the log).
- Versions: electron 45.3.1, electron-builder 26.18.0.
- SHA-256 (copies in `~/workspace/your_files/` match `dist/` originals):
  - exe:      8a4bc4e18f9c422d66ef28187283324b33511f1e833880b8f03d29d77fdf4e15
  - AppImage: 96415588b3db9f09ad34ec8b707153e7a95c9e33c0a7b154672125cf05624b42
