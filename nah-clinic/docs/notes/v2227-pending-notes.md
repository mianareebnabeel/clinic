# v2.2.27 build — lists + safety + UI wins (authorized 2026-11-16 ~11:28)

User's instruction (2026-11-13 ~18:48, standing workflow): he dictates changes
one by one; note them here and build the version ONLY when he says so. This
version was authorized by his tap on "Start v2.2.27 — lists + safety + UI
wins" (2026-11-16 ~11:28), after the combined Claude + ChatGPT audit verdict.

Scope = P1 + P2 + P3 ONLY from the combined fix list
`~/workspace/clinic-software/audit-2026-11-16/combined-fix-list-2026-11-16.md`.
P4 (startup), P5 (sync parallelization), P6 (font subsetting) and the
deprioritized items are NOT in this version — later versions.

## P1 — Lists + instant feedback (the real fix for "still not smooth")

Both audits + verification agree: Medicines renders all 1,027 rows in ONE
React commit, and the nav highlight mounts in that SAME commit (measured
headless 4x: highlight + content appear together ~2,265 ms after tap).
Fix:
1. Medicines: paginate/virtualize (40-60 rows at a time); memoize `meds` /
   `cpds` filter+sort (`ALGMedicines.tsx:41-53`); debounce search 150-200 ms
   (`:82`); reuse one `Intl.Collator`. SEARCH MUST STILL SEARCH ALL 1,027
   (filter the full list, show the first N of the filtered results).
2. Inventory: same treatment (1,129 rows, 13,724 DOM elements, slowest page).
3. Masood Prices + Masood/My combinations tabs: same treatment.
4. New Visit medicine selector: memoize the parent's `options` array
   (`ALGNewVisit.tsx:237-239`) + cap the open dropdown (currently all
   1,027 `<li>`).
5. Decouple the nav-highlight commit from the content mount so a tap gives
   instant visual feedback even while the heavy list renders (highlight
   paints first, content follows — NOT the v2.2.25 380 ms deferral, which
   was reverted in v2.2.26; this is highlight-first, not content-delayed).

## P2 — Origin risk + privacy flags (Android shell)

1. B1 port-pinning: MainActivity stores the last-used port in
   SharedPreferences and prefers it on the next boot (fall back to
   first-free 47111-47120 as now if it is busy). Add a VISIBLE warning
   when the app opens on a different port than last time (or the db looks
   empty on a previously-used install) — plain words, what happened +
   what to do. Do NOT use WebViewAssetLoader (needs androidx, would
   strand the 47111 data on a third origin).
2. B2: `allowBackup="true"` → `false` in AndroidManifest.xml.
3. B3: drop `setAllowUniversalAccessFromFileURLs(true)` +
   `setAllowFileAccessFromFileURLs(true)`; add a network security config
   permitting cleartext only for 127.0.0.1/localhost. KEEP
   `setAllowFileAccess(true)` while the file:// fallback exists. Bridge
   (saveFile/sharePdf) stays.

## P3 — Cheap UI wins (same release)

1. C1: hide the global patient search on Medicines/Inventory pages (it
   eats a whole 45 px row on mobile and confuses with the medicine
   search), or make its placeholder context-aware.
2. C3: whole medicine row tappable (opens edit); Edit links (27x22 px)
   become real 44 px buttons; bump `.alg-link` touch padding.
3. C2: compact rows for combinations + Masood Prices (mirror the v2.2.20
   singles compact pattern, 80 px rows).
4. C4: aria-labels on the 3 unlabelled file inputs (Settings logo/QR,
   Backup). The "~30 small text" elements are the Rx preview miniature
   (by design) — no fix needed.

## Version / delivery

- Version 2.2.27, APK versionCode 29 (v2.2.26 was vc28). APK ONLY
  (standing instruction: "Sirf apk do").
- Deliverable: `~/workspace/your_files/NAHC-Clinic-2.2.27.apk`
  (VERSIONED filename — his phone's downloader appends " (n)" after
  ".apk" on repeat downloads).
- Standing constraints: localStorage keys never change; diet plan exactly
  ONE A5 page; no service_role key; APK localhost server (127.0.0.1
  47111-47120) + boot watchdog kept; sw.js stays OUT of APK assets.
- Verification: full test suite (baseline 685/685) + new tests for the new
  behaviour; headless before/after measurements with the existing rigs
  (`audit-2026-11-16/audit-measure*.mjs`, `chatgpt-verify/measure*.mjs`)
  — Medicines open, Inventory open, clear search, nav-highlight timing;
  diet still 1 A5 page; English + Urdu Rx unchanged; screenshots read.
  NO real-device test possible here — his phone is the real test.

## Build record — v2.2.27 DELIVERED 2026-11-16 ~12:00 PKT (builder subagent)

- Deliverable: `~/workspace/your_files/NAHC-Clinic-2.2.27.apk` (7,824,518
  bytes, SHA-256 `b4005f68daae…`, aapt2 badging com.nahc.clinic
  versionCode 29 / versionName 2.2.27, apksigner verify OK). APK ONLY.
- Tests: 722/722 pass (38 files; baseline 685 + 37 new in
  `src/tests/ALGV2227.test.ts`). `npx tsc -b --noEmit` clean.
  Production build: `dist/assets/index-YegwDZfS.js` 1,377.79 kB.
- Headless verification (fresh Chrome profile, 390×844, full seed
  1,027 medicines + 102 compounds): 36/36 checks in
  `~/workspace/clinic-software/v2227/verify-v2227.mjs` — 50 rows on
  first paint on every list, "Show more" grows by 50, search still
  searches all 1,027 (debounced 200 ms), global search hidden on
  Medicines/Inventory, rows tappable, Edit buttons 44 px, compact
  combo rows (158 px, was 302–324) + Masood rows (92 px), picker
  capped at 50 with footer, port-change notice shows, per-tab stacks
  + back button intact, dark mode flat highlight unchanged, English
  + Urdu Rx previews unchanged. 9 screenshots read (in v2227/).
- Headless measurements at 4× CPU (`measure-v2227.mjs`,
  `measure-v2227.log`) — LOCAL evidence only, never on-device:
  - Nav highlight → Medicines: 17–166 ms (v2.2.26: 2,265 ms); content
    mounts 51–373 ms (was 2,265 ms). Highlight paints BEFORE content
    in every run (double-rAF decoupling works).
  - Medicines open: 87–111 ms, ZERO long tasks (was 377–2,468 ms,
    long tasks up to 1,770 ms). DOM 563–569 elements (was 8,380).
  - Inventory open: 104–161 ms, ZERO long tasks (was 2,212–4,688 ms).
    DOM 781 elements (was 13,724).
  - Masood Prices open: 84–103 ms (was 734–2,207 ms); one 54–70 ms
    long task remains (the price table's first render).
  - Type "nux": 243–254 ms incl. 200 ms debounce, no long tasks
    (was ~378 ms + 198 ms long task). Clear search: 279–296 ms
    (was 988–1,800 ms).
  - Dashboard open: 104–110 ms (was 215–325 ms).
- Diet plan: exactly 1 A5 page (MediaBox 419.53 × 595.28 pt).
- Android (by inspection + compiled-manifest dump): allowBackup=false
  in the compiled manifest; network_security_config.xml present in
  the APK (cleartext only 127.0.0.1/localhost); MainActivity
  port-pinning (nahc_prefs/nahc_last_port, tryBind, ?algPortChanged=1
  + Toast) present; setAllowUniversalAccessFromFileURLs /
  setAllowFileAccessFromFileURLs calls gone (only a historical comment
  remains); setAllowFileAccess(true) kept; no WebViewAssetLoader, no
  androidx. sw.js absent from APK assets. Bundle markers present:
  2.2.27, algPortChanged, alg-show-more, alg-rowbtn, "Show more",
  "type to narrow down", "different connection than last time",
  alg-c-rate, alg-combo-more; stale markers gone: 2.2.26, alg-nav-px,
  alg-tabnav-fill.
- Work files: `~/workspace/clinic-software/v2227/` (cdp.mjs,
  verify-v2227.mjs, measure-v2227.mjs + .log, diet-check.mjs,
  full-seed.json, 9 screenshots).
- NOT verifiable here (his to confirm on his OPPO): install over the
  old APK + data intact; Medicines/Inventory feel; the port-change
  warning path (only triggers when the pinned port is busy — rare);
  boot after the cleartext change (config verified well-formed +
  referenced; 127.0.0.1 is explicitly permitted, so boot should be
  unaffected, but only a real install proves it).
