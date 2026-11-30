# Pending changes for the next clinic app version (v2.2.30) — logo on PC, bill spacing, double-sided print

v2.2.29 DELIVERED 2026-11-16 ~18:27 (763/763, vc31, APK + Windows exe).

Reported by the user in the MAIN chat 2026-11-16 ~18:40 with 2 screenshots
(`~/workspace/user/files/71595_0_whg2.jpg` — photo of his laptop screen,
`71594_1_718z.jpg` — phone screenshot), his words: "PC py logo ni arha
mobile py arha h Usk elawa bill bht congested h table or date k drmyan
Thora gap dalo or Usk elawa double page Sirf download ka option h print ka
ni". The main-chat assistant already told him all three will be fixed in
v2.2.30 with APK + Windows exe — the build is AUTHORIZED, no batching.

## Items

1. LOGO MISSING ON PC, SHOWS ON MOBILE. The Rx PDF made from the Windows
   exe (`rx-bill-muhammad-uzair-2026-11-16-RX-00003.pdf`, page 1) has NO
   clinic logo in the header — the clinic name block starts at the left
   edge where the logo should be. The SAME pdf's bill page made on mobile
   (APK) SHOWS the logo. Root cause to diagnose: the desktop app serves
   the web app via the custom `app://` protocol (nah-clinic-desktop/main.js)
   — the logo asset (ALGLogo.png, default; Settings also allows a custom
   logo upload) most likely fails to resolve under `app://` while it
   resolves fine over the Android localhost server (127.0.0.1:47111).
   FIX: make the logo render in PDFs from the exe. Preferred robust fix:
   embed the logo as a base64 data URL in the PDF template HTML so it
   cannot depend on path resolution — but diagnose the actual mechanism
   first (how the template references the logo; whether main.js's protocol
   handler serves the asset; whether the asset is in the packaged asar).
   Fix at the shared level if the logo reference is shared (diet plan /
   reports may use it too). Must NOT break the APK path (logo still shows
   from mobile). VERIFICATION LIMIT: no Windows machine here to launch
   the exe — verify everything verifiable (asset in asar, handler serves
   it, template embeds it, headless PDF shows the logo) and flag the
   on-PC check as his.
2. BILL TOO CONGESTED. On the bill page the "Date: 16-11-2026" line sits
   immediately above the table header with essentially no gap (visible in
   his phone screenshot). FIX: add breathing space between the Date line
   and the table (margin above the table / below the date row). Keep it
   to the asked gap; verify a typical bill (1–6 items) still fits ONE A5
   page after the change.
3. DOUBLE-SIDED HAS DOWNLOAD ONLY, NO PRINT. The double-sided Rx+bill is
   only available as Download; there is no Print option. FIX: add a Print
   option for the double-sided document in Rx Actions, using the SAME
   print path as the single-Rx print (merged HTML: Rx no-prices page +
   bill page). English + Urdu.
4. PC LAYOUT WASTES THE WIDE SCREEN (reported in the main chat 2026-11-16
   ~18:45, screenshot `~/workspace/user/files/3cececcd-18a9-4b5e-9e45-d0e6cf4abd5d_2_eexi.jpg`,
   his words: "Ye Dekho agy etne jaga Khali pri h or sary features nechy
   jaty jarhy hn"). On the PC (maximized Electron window, laptop ~1366px),
   the Edit visit screen (RX-00003) shows the Rx Actions card with ALL
   controls crammed in a narrow strip on the LEFT — about 60% of the
   card's width is EMPTY light-green space on the right — and everything
   stacks vertically downwards. The mobile-first layout does not use the
   wide screen. FIX: desktop responsive layout — at wide widths the
   content must use the full width: Rx Actions groups (RX / BILL /
   DOUBLE-SIDED / SHARE) arranged in a multi-column grid instead of one
   narrow stacked column, form fields in 2 columns where sensible, and
   the content container widened (find the max-width constraining it).
   Apply the same treatment to the other main screens where the same
   narrow-column problem exists (check Dashboard, Patients, New Visit,
   Medicines, Settings). MOBILE LAYOUT MUST STAY EXACTLY AS-IS — no
   changes below the desktop breakpoint. Verify headless at desktop width
   (1366×768, his laptop) with screenshots READ by the builder: Edit
   visit must show no big empty right side; verify at 390×844 that the
   phone layout is unchanged.
5. "DIVIDE ACROSS MEDICINES" BUTTON TOO BIG (reported in the main chat
   2026-11-16 ~18:47, screenshot
   `~/workspace/user/files/52b7794f-d52e-4bcd-9cdd-10450c8aa02d_3_b0z1.jpg`,
   his words: "Ye divide Wala icon dekho Kitna bara h esko equal krna h").
   In the visit builder, the "Total amount (Rs)" input field ("e.g. 16000")
   sits next to a "Divide across medicines" button that is MUCH bigger
   than the input — roughly twice its height and very wide. FIX: make the
   button EQUAL to the input field — same height, proportionate width, so
   they sit as a matched pair. Applies on mobile AND desktop (same button
   style both places). Verify with screenshots at both widths.
6. SYNC INDICATOR MUST BE CLICKABLE (reported in the main chat 2026-11-16
   ~18:48, screenshot
   `~/workspace/user/files/a4bc0923-b7da-4ab5-857e-e9722338dee6_4_mtb8.jpg`,
   his words: "Yha syncing py click krun to pta lgy kia chz sync horhi h").
   The top-bar "Syncing..." pill currently only shows a hover tooltip
   ("Last synced 11/16/2026, 5:48:33 AM"); clicking does nothing. FIX:
   clicking the indicator opens a detail popup showing, in plain words:
   what is syncing / pending, grouped by category (patients, visits,
   medicines, etc. — from the dirty set, NOT raw table names); how many
   items are pending; when the last sync happened; and the last error
   message if there is one. The popup must work on desktop (click) and
   mobile (tap), and close on outside-click / Escape / a close button.
   Keep the hover tooltip as-is. If the sync service does not currently
   expose per-category dirty counts or a last-error state, add that
   tracking (lightweight — the dirty set already exists). Do NOT add a
   "Sync now" button — he did not ask for it.
7. DASHBOARD STAT CARDS UNEVEN (reported in the main chat 2026-11-16
   ~18:49, screenshot
   `~/workspace/user/files/a2900fcf-777c-46fa-b6fe-16bb9887f3d9_5_iezj.jpg`,
   his words: "Usk elawa dashboard MN ye even ni ha"). The Dashboard's
   stat cards sit 4 in the first row (Total patients, Patient visits,
   Follow-ups due, Amount receivable) and 1 ALONE in the second row (New
   items required: 0) — the second row looks half-empty. FIX: arrange the
   stat cards evenly on desktop — all visible cards in ONE row with equal
   widths when they fit (5 cards at 1366px easily fit at ~250px each);
   no orphan single card on a second row. Check the Customize behaviour
   (card count can vary) and pick a layout that stays even for the counts
   that occur (e.g. auto-fit grid with a sensible min width). Mobile
   layout unchanged. The sections below (appointments/notes, waiting
   list/visits in 2 columns) are fine — only the stat-cards row is the
   issue.

## Notes
- His screenshots also show Registration No: 155147 STILL printing — he
  has not cleared the sample number yet. Already flagged twice; his action
  item, NOT a build item.
- The bill still shows a "Discount — consultation fee not charged" row for
  waived fees — that is the bill's existing behaviour; he did not complain
  about it. Do NOT change it in this release.

## BUILD RECORD — v2.2.30 DELIVERED 2026-11-16 (778/778 tests, vc32, APK + Windows exe)

All 7 items built, verified headless (mobile 390×844 + desktop 1366×768,
fresh Chrome profile, full seed: 1,027 medicines + 102 combos) and
packaged. Deliverables in `~/workspace/your_files/`:
`NAHC-Clinic-2.2.30.apk` (7,828,614 bytes, SHA-256 `7552dd04…`) +
`NAHC-Clinic-Setup-2.2.30.exe` (128,959,723 bytes, SHA-256 `a93dece0…`).
Work files/screenshots/logs: `~/workspace/clinic-software/v2230/`.

1. LOGO ON PC PDFs — ROOT CAUSE PROVEN LIVE (Electron CDP probe,
   `v2230/diag-logo.mjs` + `diag-logo2.mjs`): Electron's `fetch()` THROWS
   ("Failed to fetch") for `app://` URLs — every fetch variant failed
   (relative, absolute, no-cors, even the JS bundle) — while
   `XMLHttpRequest` GET returns 200 with the exact bytes (81,850) and
   `<img>` loads fine. So the old fetch-based `algLoadLogo`
   (`src/services/ALGPdfService.ts`) ALWAYS failed on PC → logo `''` →
   no logo in any PC PDF; on Android (real http localhost server) fetch
   works, hence mobile showed it. FIX (shared level — covers Rx, bill,
   diet, BP/sugar + finance reports): `algLoadLogo` rewritten — data-URL
   short-circuit (custom logos), XHR blob load (primary), fetch fallback,
   `undefined` on total failure. No main.js change (the handler was
   already serving the asset correctly). VERIFIED: (a) headless PDFs show
   the logo on every page (ds-1/ds-2/ds6-2/rx-1 rendered + read); (b)
   Electron probe on the NEW build (`probe-logo-v2230.mjs`, bundle
   index-Dn7A9I4t.js, `__nahcBooted` true): XHR→FileReader returns a
   data URL (109,158 chars) under `app://`, fetch still throws
   (mechanism unchanged — the fix routes around it); (c) asar contains
   ALGLogo.png (81,850 bytes) + the XMLHttpRequest loader (6 hits).
   5 new unit tests (data-URL short-circuit, empty URL, XHR success with
   faked XHR+FileReader, failure → undefined, no-XHR path).
2. BILL DATE/TABLE GAP — `.alg-rx .med.bill { margin-top: 10px; }` in
   `ALG_BILL_CSS` (`src/services/ALGBillTemplate.ts`). VERIFIED: routine
   6-item bill (RX-00008: 6 items + fee, no discount) still fits ONE A5
   page (double-sided PDF exactly 2 pages, bill page read — gap visible,
   totals + payment + QR all on the page). NOTE: a 6-item bill WITH a
   discount row spills its payment block onto a 3rd page — but it does
   that at margin 0 too (proven by `margin-probe.mjs`), i.e. pre-existing
   pagination behaviour, NOT a v2.2.30 regression; v2.2.19's BUILD-NOTES
   already document it as by design ("a bill with a discount row still
   takes 2 pages"). The verify script asserts this explicitly (3 pages)
   so a future fix updates the expectation deliberately.
3. DOUBLE-SIDED PRINT — `algDoubleSidedPrintHtml` (pure join helper) +
   `algPrintRxBill` (`src/services/ALGRxPdf.ts`, same no-prices view as
   the PDF, pages renumbered, `algPrintHtml(..., 'A5')`); "Print Rx +
   bill" button in the Double-sided group (`ALGRxActions.tsx`,
   `'doublePrint'` run kind). VERIFIED: print iframe holds 2 A5 pages —
   p1 Rx with NO prices/fee + embedded logo, p2 bill WITH totals;
   English + Urdu (same code path, per-print language radios).
4. PC LAYOUT — the emptiness was the `.alg-agroups` single-column flex,
   NOT the container (`.alg-main` max-width 1280px does not bind at
   1366px; content area ≈1130px after the 236px sidebar). FIX
   (`src/styles/ALGVisit.css`, `@media (min-width: 901px)` only): Rx
   Actions groups in a 2-column grid. Dashboard/Settings/Patients/New
   Visit/Medicines already had desktop grids — verified visually at
   1366px, no other screen has the empty-right-side problem. VERIFIED:
   grid is 2 cols (354px + 354px), buttons reach 96% of card width
   (was ~40%), screenshot read. Mobile unchanged (no CSS below 901px
   touched; m-edit-visit/m-dashboard read).
5. DIVIDE BUTTON — root cause: the input was an unstyled browser-default
   box (~22px) while the button carried app metrics (~38px at Large-text
   root). FIX (`ALGVisit.css`): input + button share font-size, vertical
   padding (.55rem) and border width → equal height at any root font
   size, incl. Large text. VERIFIED: 44px = 44px on desktop AND mobile
   (measured + screenshots read).
6. SYNC POPUP — `ALG_SYNC_CATEGORY_LABELS` (14 entities → plain words)
   + `algPendingByCategory` (sums to `algDirtyCount`; meta dirty counts
   as one 'Settings' item) + `algSyncPopupModel` (plain-words status
   lines) in `ALGSyncService.ts`; pill `onClick` toggles the popup
   (`ALGLayout.tsx`, tooltip kept exactly as-is, `aria-expanded` added);
   popup closes on outside-click / Escape / Close button; failed-state
   error strip unchanged (auto-opens, Retry intact). `ALGApp.tsx` threads
   `pendingByCategory` through all sync-state updates. NO "Sync now"
   button (not asked). VERIFIED: 7 unit tests (grouping, plain labels,
   sums, empty state, status lines, error passthrough); headless desktop
   + mobile — popup shows categories + total + last sync + last error,
   closes all three ways; tooltip still present. One old test updated:
   `ALGV2218Shell` expected the old pill aria-label 'Tap to see the
   error' — now 'Tap to see sync details' (the pill opens the popup,
   which also shows the error).
7. DASHBOARD STAT CARDS — the 5 KPI cards are hardcoded
   (`ALGDashboard.tsx`); Customize toggles WIDGETS only, never these
   cards, so the count is always 5. FIX (`ALGDashboard.css`):
   `.alg-kpis` `repeat(4,…)` → `repeat(5, minmax(0, 1fr))`. VERIFIED: all
   5 in ONE row, equal 204px widths at 1366px (measured + screenshot);
   mobile unchanged (2-col rule ≤1100px intact).

Tests: 778/778 (763 baseline + 15 new in `ALGV2230.test.ts`); tsc clean.
Headless: mobile 21/21 + desktop 13/13 checks; diet still exactly 1 A5
page (`diet-check.mjs`); EN + UR Rx previews read, unchanged apart from
intended fixes. APK: aapt2 `com.nahc.clinic` vc32 / 2.2.30, apksigner
VERIFIED, new bundle, no sw.js. Exe: asar verified in fresh extract dir
(`.verify-tmp/v2230-win`) — main.js identical, `protocol.handle('app',
…)` + `loadURL('app://index.html')`, package.json 2.2.30, all bundle
markers, no sw.js, logo asset present.

HARNESS LESSONS (for the next verify run):
- A dirty form raises `window.confirm()` on tab switches, and a JS dialog
  BLOCKS the renderer's main thread until CDP dismisses it — the first
  verify run hung 5+ minutes on exactly this (Settings dirty from the
  Urdu-radio click). `v2230/cdp.mjs` now auto-accepts dialogs via
  `Page.handleJavaScriptDialog`. Keep this in every future harness copy.
- Tab switches restore the tab's stack top (e.g. Patients tab re-opens
  the last-viewed profile, not the list) — waitFor must accept either h1.
- The newest visit auto-opens on the profile and sorts first — scope
  per-visit selectors (toggles, buttons) to the target visit's
  `details.alg-visit`, never a document-wide first match (the first
  desktop run toggled RX-00008 while asserting on RX-00005).
- The sync dirty set lives in localStorage key `nahClinicDirty_v1`
  (NOT a `*sync*` key) and persists across re-seeds — the boot-diff can
  mark seed records dirty, so popup counts in later runs include
  leftovers from earlier runs.

His on-device/on-PC checks still pending: logo on PC PDFs (the item-1
fix — Electron-proven here, his PC is the final word), printed English +
Urdu Rx, double-sided PRINT (not just download), install-over + data
intact, sync popup on his phone + PC, desktop layout at 1366px, divide
button, dashboard row.

---
## FIXED INSTALLER (2026-11-16 ~20:45, installer-only rebuild, app unchanged)

PROBLEM (reported ~19:50, his screenshots): uninstalling v2.2.29 throws
"NSIS Error — Installer integrity check has failed"; installing v2.2.30
reports "Naseem Ashraf Clinic cannot be closed" with NO clinic process
running (Task Manager empty, persists after restart). Portable ZIP sent
as fallback ~19:58. His instruction 20:01: find the error, make a file
that installs ignoring this issue AND uninstalls cleanly.

ROOT CAUSE (proven by wine NSIS diagnostics, `v2230/wine-nsis-retest.log`):
his on-disk v2.2.29 uninstaller is damaged. The v2.2.30 upgrade runs that
broken uninstaller silently up to 5x (electron-builder 26.18.0
`uninstallOldVersion`), then shows the misleading "cannot be closed"
dialog — it means "the old version could not be removed", NOT "the app
is running". Shipped installers/uninstallers are structurally VALID.

FIX: `nah-clinic-desktop/build/installer.nsh` + `"include":
"installer.nsh"` in package.json `nsis` config (durable — all future
installers inherit it). `customInit` pre-cleans a REGISTERED old install
(install dir + registry keys) before old-version detection, so
`uninstallOldVersion` is a no-op; `customUnInstallCheck` (+CurrentUser)
logs + ClearErrors + proceeds as second layer. Guards: only when
registered; dir must be proven ours; exe-lock probe skips pre-clean if
the old app is running; user data (%APPDATA%) NEVER touched. Fresh
installs untouched. WARNING: if installer.nsh is missing, electron-builder
SILENTLY builds without the fix — check dist/builder-debug.yml for the
`!include` line after every Windows build (this build: line 97).

BUILD: from `nah-clinic-desktop/app/` as-is (NOT re-staged from
nah-clinic/dist — v2.2.31 web work running in parallel; snapshot at
`v2230/desktop-app-2.2.30-snapshot`). App version stays 2.2.30, bundle
index-Dn7A9I4t.js byte-identical to snapshot. NSIS syntax validated with
the NATIVE Linux makensis (exit 0, -WX) — makensis.exe under wine HANGS
here (two timeouts); electron-builder uses linux/makensis on this
platform. Wine execution cannot validate NSIS installers on this VM.

VERIFIED: 7zz t installer "Everything is Ok" (8 files); embedded
uninstaller 140,594 bytes, 7zz t "Everything is Ok"; NSIS firstheader
parse (stub + length_of_all_following_data == file size, siginfo
0xDEADBEEF) passes for installer + uninstaller; decompressed NSIS header
contains all 5 NAHC: markers (old installer = negative control, absent);
asar verified in fresh extract dir (`.verify-tmp/v2230-fixed-win`):
main.js identical, app:// protocol, package.json 2.2.30, bundle markers,
no sw.js, ALGLogo.png 81,850 bytes.

DELIVERABLE: `~/workspace/your_files/NAHC-Clinic-Setup-2.2.30-Fixed.exe`,
128,959,996 bytes, SHA-256
d38327b2f763d3a515d09b458ae16332cb0ff517279fd6ed9d5778d665c73145.
User runs it; no manual uninstall needed; data safe. Real proof is his PC.
