# Pending changes for the next clinic app version (v2.2.34) — A4 + A5 print choice

v2.2.33 DELIVERED 2026-11-16 ~22:56 (843/843, vc35, APK ONLY).
v2.2.33 exe NOT built (blocked on his confirmation; APK-only standing rule).

Reported by the user in the MAIN chat (relayed here 2026-11-17 ~06:30 with
build authorization): "Print option add karo — A4 aur A5 dono chahiye."
Print option mein dono paper sizes hone chahiye — A4 (poora A4 page) aur
A5 (jo abhi PDF mein hai). User print karte waqt choose kare A4 ya A5.
Double-sided Rx+bill ke liye bhi (jahan pehle sirf download ka option
tha, print ka nahi — v2.2.30 ne double-sided PRINT add kiya tha).

## Item

1. PRINT PAPER-SIZE CHOICE: A4 / A5, chosen AT PRINT TIME.
   - Applies to ALL print paths: single Rx print, double-sided
     Rx+bill print (and bill print if a separate print path exists).
     EN + UR.
   - When the user taps any Print option, show a paper-size picker
     (A4 / A5) before printing. Default: A5 (current behaviour
     preserved as the default).
   - A4 = the SAME Rx design scaled proportionally to fill the FULL
     A4 page (A4 is 2× A5 area, linear factor √2 ≈ 1.414). Same
     content, same layout proportions — just bigger, filling the
     page. NOT the A5 content centred small on an A4 sheet.
   - Fit-to-page rule holds at BOTH sizes (his absolute rule: pages
     must never grow): single Rx = 1 page, double-sided = exactly
     2 pages, at 7/10/12 meds EN+UR, A4 AND A5.
   - A5 output must be UNCHANGED from v2.2.33 (verify no regression).
   - The print preview should reflect the chosen size.
   - OUT OF SCOPE: PDF downloads stay A5 (he asked for the PRINT
     option only). Diet plans untouched (exactly 1 A5 page, standing
     requirement).
   - Verify headless: print-path output at A4 and A5, single +
     double-sided, EN + UR, 12 meds — READ the renders. Confirm A4
     content fills the page (not small/centred, not overflowing or
     clipped) and A5 matches v2.2.33. Fit-to-page re-check at both
     sizes.

## Build record — v2.2.34 DELIVERED 2026-11-17 ~06:50 (857/857 tests, vc36, APK ONLY)
- File: `~/workspace/your_files/NAHC-Clinic-2.2.34.apk` (7,832,710 B,
  SHA-256 b75be92bf5c00557…). aapt2: com.nahc.clinic, vc36, 2.2.34;
  apksigner verify OK (v3, 1 signer); bundle index-sU_upku5.js,
  "2.2.34" ×3, "Paper size" ×1, `T7=1.4142` + `zoom:${T7}` (the
  template interpolation — the literal "zoom:1.4142" never appears in
  the minified bundle), bill "width:30px" ×1, "width:22px" ×0, no
  sw.js in assets.
- Item 1 — print paper-size choice (`ALGPrintService.ts`,
  `ALGRxPdf.ts`, `ALGRxActions.tsx`): tapping Print or Print Rx +
  bill opens a "Paper size" dialog (existing .alg-dialog pattern,
  Escape/backdrop/Cancel to close, sync-popup dismiss pattern);
  A5 default, A4 the SAME design scaled by √2
  (`ALG_PRINT_A4_SCALE = 1.4142`, `zoom` on .alg-rx — zoom scales
  LAYOUT so pagination stays one page per sheet; transform would
  not). The choice persists while the Rx Actions panel is open.
  `algPrintCss(size)` extracted as a pure function; the A5 CSS is
  byte-identical to v2.2.33 (pinned by test). `algPrintRx` /
  `algPrintRxBill` take an optional size (default A5). PDF
  downloads stay A5; diet untouched. No standalone bill print
  exists (bill prints only inside double-sided), so nothing else
  needed the picker.
- BONUS FIX found in verification: the bill # column was 22px —
  fits ONE digit only, so rows 10+ printed as "1..." in the REAL
  print path (the PDF download never showed it: html2canvas
  measures text differently). Pre-existing since the print path
  arrived (v2.2.30) — the A5 print CSS is byte-identical to
  v2.2.33, so v2.2.34 did not cause it. Fixed: # col 22→30px,
  funded from ITEM (total stays 469px; ellipsize budget updated
  to match). Same pattern as the v2.2.29 Sr. No. widening.
- Tests: 857/857 pass, tsc clean (843 baseline + 14 new in
  ALGV2234.test.ts: A5 CSS byte-identical, A4 CSS rules, scale
  math incl. the 210/148-overflow proof, bill # 30px + widths sum
  469). Version pins updated across ALGV2219/2221–2227 + sw.js
  cache name → nahc-clinic-v2.2.34.
- Headless verification (fresh Chrome profile, bundle confirmed
  `index-sU_upku5.js`, log `v2234/verify-run3.log`): **47/47
  checks passed.** Picker: opens with A5 default; Cancel prints
  nothing; double-sided hint names Rx + bill. A4 single 12-med:
  iframe rect exactly 791×1119px (the zoomed A5 page),
  printToPDF → exactly 1 A4 page, ink 0.834 × 0.897 (FILLS the
  sheet). A5 single: rect 559×791px, no zoom, 1 A5 page.
  Double-sided A4/A5: exactly 2 pages, Rx no prices p1, bill p2,
  bill # cells fit (scrollWidth check) at both sizes. UR 12-med:
  single A4 = 1 page, double-sided A4 = 2 pages. 7-med A4 = 1
  page. Download regression: Rx PDF still exactly 1 A5 page.
  Diet still exactly 1 A5 page (`diet-run2.log` PASS).
  Renders READ: print-a4-12-1 (A4 fills the page, all 12 meds,
  no clipping), print-a5-12-1 (matches v2.2.33), print-ds-a4-12-2
  (A4 bill, 10/11/12 visible, payment block + QR on the page),
  print-ur-a4-12-1 (Nastaleeq correct, fills A4).
  Run 1 was 35/37 — a HARNESS bug (the picker remembers the last
  size, so the A5 runs printed A4 until the harness selected A5
  explicitly); run 2 45/45 before the bill fix; run 3 47/47 after.
- Harness note: v2234/cdp.mjs adds `newSession()` (a second tab
  for Page.printToPDF — the command prints the main frame only,
  so the captured print-iframe HTML is document.write-n into a
  fresh tab at the app origin, then printToPDF with
  preferCSSPageSize + printBackground). Chrome launch as in the
  v2233 notes (WebGL flags). CAREFUL: `pkill -f` with a pattern
  that appears in your own exec command line kills your own
  shell — use the bracket trick (`chrome-profile[2]`).
- His on-device confirmations still needed: install-over + data
  intact; Print → picker → A4 prints a full A4 page from his
  phone (WebView print path); A5 print unchanged; double-sided
  A4 print; a 10+ item bill showing 10/11/12.
