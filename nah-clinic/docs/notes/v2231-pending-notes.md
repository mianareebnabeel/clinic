# Pending changes for the next clinic app version (v2.2.31) — fit-to-page, Dx, mobile UI, syrup spoons, numbering + reorder

v2.2.30 DELIVERED 2026-11-16 ~19:23 (778/778, vc32, APK + Windows exe).
Fixed installer for 2.2.30 (tolerates broken old uninstaller) is being built
by a SEPARATE subagent right now — v2.2.31 builds ONLY AFTER that finishes,
because (a) both builders share dist/, and (b) the v2.2.31 exe MUST include
the same fixed NSIS config, or installing it on his PC hits the same
"cannot be closed" wall. Check BUILD-NOTES.md for the recorded NSIS fix
before building the v2.2.31 exe.

Reported by the user in THIS chat 2026-11-16 ~20:40 with 5 screenshots
(`~/workspace/user/files/71632_0_45pz.jpg` — bill spill, `71630_1_rpbf.jpg`
— Rx spill, `71628_2_jner.jpg` — broken mobile UI, `71624_3_uh68.jpg` —
syrup dose in ml, `71617_4_uq13.jpg` — medicines list without numbering),
his words: "Ye chezen bht zruri h fix krna 7 medicine add ki hn to page brh
gye hn page kbi ni brhna chaye diagnosis MN text justify ni h or diagnosis
ki jaga Dx likho like Rx Usk bad mobile UI Dekho khrab hogya bill Dekho vo
b agly page py chla gya Usk bad syrup MN dose Ani chaye spoons MN Usk bad
prescription MN Jo medicine add hoti jati h Uski numbering b show honi
chahye or Sath MN wipe krny ka option b ho mtlb medicine uper nechy krna".
"Fix krna" + "bht zruri" = AUTHORIZED to build (bug fixes on the
just-delivered version, not batched dictation). Screenshots taken ~20:25–
20:36, presumably v2.2.30 APK — reproduce on the current codebase
regardless.

## Items

1. PAGES MUST NEVER GROW (his absolute rule: "page kbi ni brhna chaye").
   With 7 medicines the single Rx became 2 pages (p2 holds only the ℞ +
   INSTRUCTIONS) and the double-sided doc became 3 pages (bill table p2,
   PAYMENT block pushed to p3). FIX: fit-to-page — the single Rx MUST fit
   ONE A5 page and the bill MUST fit ONE A5 page no matter how many
   medicines (double-sided stays exactly 2 pages). Implement progressive
   compaction (reduce row heights / font sizes in steps as content grows)
   with a READABLE floor — he rejected unreadable small text before, so
   do not shrink to illegibility. Test with 7, 10 and 12 medicines +
   a long 3-line diagnosis + vitals + instructions; verify every page
   renders and READ the screenshots. NOTE: the v2.2.30 builder documented
   "6-item bill + discount row spills payment block to a 3rd page" as
   pre-existing/by-design — the user is now EXPLICITLY rejecting that;
   it must be FIXED, not documented.
2. DIAGNOSIS TEXT JUSTIFIED. In the Rx PDF the diagnosis paragraph is
   left-aligned with a ragged right edge. FIX: text-align: justify on
   the diagnosis text. EN + UR (Urdu mirror).
3. "DIAGNOSIS" HEADING → "Dx". Replace the "DIAGNOSIS" label with the
   standard abbreviation "Dx", like the ℞ symbol is used for the
   prescription. Keep the label styling (green bold). EN + UR (Latin
   "Dx" in both, like the Latin vital labels in the Urdu Rx).
4. MOBILE UI BROKEN (horizontal overflow). On his phone the patient
   profile / visit view is shifted with content cut off on BOTH sides:
   "RX-00003" cut on the left, "Due Rs 3,650" cut on the right,
   complaint/diagnosis text cut on the left, search bar cut on the
   left. The page is wider than the viewport. FIX: diagnose the
   overflowing element at 390px with a long diagnosis + Due amount
   (likely the visit-card header flex row not wrapping, or a v2.2.30
   desktop-grid leak — CHECK, don't guess) and fix so NO screen
   overflows horizontally on mobile. Verify at 390px AND 320px on all
   main screens (Dashboard, Patients/profile, New Visit, Medicines,
   Settings) — READ the screenshots.
5. BILL ON NEXT PAGE. Same as item 1's bill half, called out separately:
   with 7 items + fee + discount row, the PAYMENT block (JazzCash + QR)
   spilled to a 3rd page. FIXED by item 1's fit-to-page; verify the
   7-item + fee + discount bill fits ONE page with the payment block.
6. SYRUP DOSE IN SPOONS. The syrup dose dropdown offers ml values
   ("5 ml", "10 ml", "2.5 ml"). FIX: syrup dose options must be
   spoon-based (e.g. "1 Tea Spoon", "2 Tea Spoons", "1 Table Spoon",
   "1/2 Tea Spoon"). Also change the form-aware syrup dose default
   (v2.2.20: "5 ml") to "1 Tea Spoon" for consistency. Drops/Tablets/
   Powder unchanged.
7. NUMBERING + REORDER IN THE PRESCRIPTION BUILDER. As medicines are
   added in New Visit / Edit Visit, each item must SHOW its number
   (1, 2, 3…) and have a reorder control to move it up/down (he said
   "swipe" — he means reorder; implement up/down buttons, reliable on
   mobile + desktop). Numbers update after reorder. The printed Rx
   order follows the builder order (Sr. No. is positional — already
   true). Same builder component serves New Visit + Edit Visit.

## Notes
- Registration No 155147 STILL prints on all his PDFs (visible in
  screenshots 1–2) — flagged twice already; his action item, NOT a
  build item. Do not re-flag in this release's delivery.
- Version: 2.2.31, versionCode 33. Deliverables: APK + Windows exe
  (versioned filenames in ~/workspace/your_files/). The exe MUST be
  built with the fixed NSIS config from the installer-fix work.

## Build record — v2.2.31 APK DELIVERED 2026-11-16 ~16:28 PKT (APK ONLY, exe later)

Tests 808/808 (778 baseline + 30 new in ALGV2231.test.ts), tsc clean.
Web bundle `dist/assets/index-DIOt2abV.js`. APK
`~/workspace/your_files/NAHC-Clinic-2.2.31.apk` (7,832,710 bytes,
SHA-256 `43d3532a76fb6034…`), aapt2 `com.nahc.clinic` vc33 / 2.2.31,
apksigner VERIFIED (v3 scheme), bundle markers in-APK confirmed
(`alg-fit-6` ×23, `2.2.31` ×7), no sw.js in the APK.

### What changed per item
1. PAGES NEVER GROW — fit-to-page density levels 0–6 (was 0–3).
   Levels 1–3 were measured headless and did NOT fit: 10-med EN Rx
   spilled its INSTRUCTIONS block (short ~2px), 12-med EN its fee +
   instructions (~48px), 7-med UR both blocks (~26px). Levels 4–6
   tighten what 1–3 left alone: the Total row (its 7px padding survived
   every level — the .tot rule beats fit rules on specificity, so L4–6
   name it outright), the vitals box, the logo (84→64→52px, scoped to
   the new `.alg-rx-head` class so the bill's QR is untouched) and the
   page top padding; level 6 also moves the footer up 4mm
   (`algRxFitBottomMm`, used by BOTH builders' limit formulas) and was
   deepened once more after UR 12-med still spilled by ~1px (padding
   8→6mm, bottom 8→6mm, bar/rx-sign/h margins). Readable floor HOLDS:
   EN 9px table / 11px body at every level; UR 11px/12px through L5,
   10.5px table at L6 only (extreme case, ~8pt printed, legible —
   read on the render). Each level restates the FULL tightening (only
   one alg-fit-N class is ever on a page). Bill levels 4–6 added as
   insurance (QR floor 48px). Verified: single Rx ONE A5 page at 7/10/
   12 meds EN + UR; double-sided exactly 2 pages at 7/10/12 EN + UR.
2. Diagnosis JUSTIFIED (`.diag-t { text-align: justify }`, EN + UR).
3. "DIAGNOSIS" → "Dx" (Latin in both languages; UR label no longer
   'تشخیص').
4. MOBILE OVERFLOW — root cause: `.alg-visit summary` flex row with no
   wrap + `.alg-grow` with no `min-width: 0`, so the full diagnosis
   text forced the page wider than the phone. Fix: summary shows a
   ≤80-char preview (`algVisitSummaryText`), summary wraps, min-width
   0 + overflow-wrap anywhere, global `overflow-x: clip` guard.
   Verified NO overflow at 390px AND 320px on all main screens WITH
   Large text ON (his screenshots show large text).
5. BILL PAYMENT BLOCK stays on the same page — verified: 12-item bill
   + fee + discount + waived-fee rows + PAYMENT block (JazzCash + QR)
   on ONE page (ds12-2 render read).
6. SYRUP DOSE IN SPOONS — `ALG_DOSE_DEFAULTS.Syrup` = '1 Tea Spoon';
   suggestions ['1 Tea Spoon', '2 Tea Spoons', '1 Table Spoon',
   '1/2 Tea Spoon']; Urdu translations added. Drops/Tablets/Powder
   unchanged.
7. NUMBERING + REORDER in the builder (New + Edit Visit share the
   component) — `#` column (1, 2, 3…) + ↑/↓ buttons (36px, disabled
   at the ends) via pure `algMoveRxItem`; printed Rx order follows
   builder order (Sr. No. is positional).
   BONUS FIX (found by verification): the double-sided PDF filename
   is now `rx-bill-ur-<slug>.pdf` for Urdu (was the same name as
   English — `algDoubleSidedFileName`, unit-tested).

### Verification (headless, fresh Chrome profile, bundle confirmed loaded)
- `~/workspace/clinic-software/v2231/verify-v2231.mjs` run 4:
  **53/53 checks passed, exit 0** (log `verify-run3.log`/`verify-run4.log`).
  Page counts: EN Rx 1 page @7/10/12; UR Rx 1 page @7/10/12; DS 2
  pages @7/10/12 EN + UR. Diet plan still exactly 1 A5 page
  (`diet-check.mjs` PASS). Screenshots READ: rx12-1, rx12ur-1 (L6,
  readable), ds12-2 (payment block on page), m-profile (fits 390px,
  large text), m-builder-numbered (numbers + ↑/↓ + disabled ends),
  rx-preview-urdu (Dx), rx12ur-2 (gone — single page now).
- His on-device confirmations still needed: install-over + data
  intact; 7+ medicine Rx prints 1 page on his phone; mobile UI at
  390px; syrup spoons in the builder; reorder on his phone.

### Harness lessons (do NOT repeat)
- STALE SERVICE WORKER: run 2 verified the OLD bundle (renders
  pixel-identical to run 1) because the SW served cached assets from
  the shared Chrome profile. ALWAYS use a FRESH Chrome profile per
  verify run (kill Chrome, rm -rf the profile dir, relaunch with the
  WebGL flags); the script now FAILS LOUDLY if the loaded bundle ≠
  the current dist bundle.
- CHROME DROPS DUPLICATE DOWNLOADS: headless Chrome +
  Page.setDownloadBehavior silently drops a 2nd download whose
  filename already exists in the dir (proven by probe-dl-dup.mjs —
  no ` (1)` suffix). That was the UR double-sided "failure", not an
  app bug; the -ur filename fix removes the collision.
- DRAFT POLLUTION: the Rx draft (`nahClinicRxDraft_v1`) persists
  across runs in a shared profile and restored run 1's 2 lines into
  run 2's builder (5 rows). The script now clears it at seed time.
- COMBO "Nothing matches" row: typing a name with no match renders
  `<li class="alg-combo-none">Nothing matches "…"</li>` — a naive
  `li` text search clicks it and tests nothing. The script excludes
  `.alg-combo-none` and asserts the pick registered. The seed has NO
  Ashoka and NO syrup medicine at all (all 1,027 are Drops) — the
  script seeds one (Ashoka Syrup, NAH-9001).
- LARGE TEXT key is '1'/'0', not 'true' — the first run stored
  'true' and tested with large text OFF.
- VARIANT index 0 is the "Choose size…" placeholder when >1 variant
  — the first run's Ashoka add failed on it. Pick the first REAL
  option.
- EXIT CODE: `node … | tail` masks node failures (tail exits 0) —
  run 1's 30/40 was misread as a pass. Always redirect to a file.
- NEVER `pkill -f` with a pattern that appears in your own command
  line — it kills your own shell (twice). Kill Chrome by PID
  (from `ss -ltnp` / `ps`) instead.
- The UR double-sided download works fine in isolation (probe
  `probe-ur-ds.mjs`); the verify failures were the filename
  collision above.

## Still to do for v2.2.31
- Windows exe (with the fixed NSIS config — check
  `dist/builder-debug.yml` for the `!include` line; desktop
  `package.json` version bump to 2.2.31 belongs to that build).
  APK-only per his "Mjhy prescription bnani h urgent h phly mobile
  Wala kro" (2026-11-16 ~20:41).
