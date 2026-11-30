# Pending changes for the next clinic app version (v2.2.29) — double-sided Rx without prices

v2.2.28 DELIVERED 2026-11-16 ~15:12 (749/749, vc30, APK only) — 12 Rx items.

## The item (his words, 2026-11-16 ~18:10)

"Ek imp chz agr double side print Wala option press ho mean bill b Hoga to
usmy prescription py prices or fee k bary MN ek word b ni hona hona chaye
asi chezen mjhy tumn btani prti hn tumn ye chez btani chahye thi mjhy"

FIX (bug/design gap in the just-delivered v2.2.28 double-sided feature —
fixed promptly as its own release, per the standing workflow): when the
DOUBLE-SIDED print option is used (Rx page 1 + bill page 2 in one PDF),
the PRESCRIPTION page must carry NO prices and NO fee information at all —
not a single word:
- NO PRICE column in the medicines table (table rebalances, no empty gap
  where the column was)
- NO Total row
- NO consultation fee block (no "CONSULTATION FEE", no amount, no
  "(included in total)" / "Not charged" text)

The BILL page (page 2) keeps ALL money info unchanged — that is where
prices and fee belong. The regular single "Download Rx" is UNCHANGED
(keeps prices + fee, since no bill comes with it). Applies to English AND
Urdu Rx. The no-prices rule is ABSOLUTE for double-sided mode — it applies
regardless of per-Rx overrides or Settings toggles.

## Item 2 — medicines table number-column heading (his question, 2026-11-16 ~18:12)

"Usk bad jaha 1 2 3 likha ata h mean medicine number waha uper heading
blank h waha sr. Ya # ya serial number ya medicine number kia sai rhy ga
ya Kuch or tum btao vo likhna h"

The first column of the Rx medicines table has the row numbers (1, 2, 3)
but a BLANK header. MY RECOMMENDATION (he asked me to decide): **"Sr. No."**
— the standard on Pakistani prescriptions, bills and official forms; short
and instantly understood. NOT "# " (reads like a spreadsheet, not a formal
prescription), NOT "Serial Number" (too long for the narrow column), NOT
"Medicine Number" (wrong meaning — the medicines already have NAH codes;
this is the row serial). The column is narrow, so widen it slightly and
rebalance the table widths to fit "Sr. No." without wrapping. URDU Rx:
use "نمبر شمار" (the standard Urdu term) for the same header. Applies to
the normal Rx AND the double-sided no-prices Rx. Added to the v2.2.29
build (same release — the build had just started).

## Windows build too (his instruction, 2026-11-16 ~18:12)

"Kro or mjhy window ki file b dene h" — for v2.2.29 he wants the WINDOWS
file as well, not just the APK. So v2.2.29 delivers APK + Windows NSIS exe
(both versioned filenames in ~/workspace/your_files/). NO AppImage, NO zip
— only the two he asked for. This is an EXCEPTION to the standing
"APK ONLY" instruction (in place since v2.2.24) for this release; do not
assume it applies to future releases without him saying so. Desktop build
notes: nah-clinic-desktop/BUILD-NOTES.md (wine 11.21 + NsisTarget.js local
patch); the app:// protocol in main.js must be kept, never file://.

## Lesson (his meta-point — recorded, not just noted)

He is right: this was an obvious domain implication of the feature he
asked for (Rx printed together with a bill carries no prices), and I
should have raised it BEFORE building v2.2.28 instead of him catching it
after delivery. Standing lesson (also in AGENTS.md): when a requested
feature has an obvious domain implication, flag it proactively during
design/preview — do not wait for the user to catch it.

## Second item (same release, 2026-11-16 ~18:12)

The Rx medicines table's first column (row numbers 1, 2, 3) had a BLANK
header. Added "Sr. No." — the recommendation, he asked Muse to decide
("tum btao vo likhna h"). NOT "#" (spreadsheet-like), NOT "Serial Number"
(too long), NOT "Medicine Number" (wrong meaning — medicines already have
NAH codes). Urdu Rx: "نمبر شمار". Applies to the normal Rx AND the
double-sided no-prices Rx.

## Packaging change (same release, 2026-11-16 ~18:13)

He wants the Windows file too ("window ki file b dene h"). v2.2.29
delivers TWO files: APK + Windows NSIS exe. NO AppImage, NO zip.

## Build record — v2.2.29 DELIVERED 2026-11-16 ~18:30 (763/763, vc31, APK + Windows exe)

- THE FIX (double-sided no-prices): `algBuildRxBillPdf` now builds the Rx
  pages from `algDoubleSidedRxView(v)` (new pure helper in ALGRxPdf.ts),
  which forces `rx.showPrice: false`. The template already gates ALL
  money on showPrice, so that one flag hides the PRICE column (the table
  rebalances — MEDICINE takes the freed width, no gap), the Total row,
  the discount row and the fee block. ABSOLUTE: it applies regardless of
  the visit's own showPrice, the Settings toggles or any per-Rx override
  (overrides are print toggles; none can reintroduce prices — the fee
  block itself requires showPrice). The bill call keeps the original
  `v.rx`, so the bill keeps ALL money info. The single Download Rx /
  Print / WhatsApp paths never go through the helper — unchanged.
- "Sr. No." header: `algRxTableOpen` emits `<th>Sr. No.</th>` (EN) /
  `<th>نمبر شمار</th>` (UR, new `srNo` label in ALG_RX_UR_LABELS). The
  row-number column widened 16px → 34px: "Sr. No." measures 24.5px at
  the 8px header font and "نمبر شمار" 21px at 11px Nastaleeq (both
  measured in headless Chromium with the real fonts), so one width fits
  both with room to spare. The FREQUENCY column funds it (128 → 110
  names, 144 → 126 codes) so the MEDICINE widths stay EXACTLY as
  v2.2.28 — a medicine name has no safety net if it truncates, while an
  over-long frequency always prints in full in FULL DOSE DETAILS. The
  common "3x daily · Before meal" (~97px real) still fits the 110px
  column in production (verified headlessly — full text in the cell, no
  ellipsis, no details block). Consequence for the test-time estimate
  (0.5/char calls that string 120px): the ALGV2218 boundary fixtures now
  use the plain '3x daily' frequency, with comments explaining why; the
  ALGV2223 freq-width guard is 100px usable (was 110) and the ALGV2216
  truncation expectation moved one step earlier ('2 doses in 3 days ·
  …'). Funding it from MEDICINE instead was tried first and REVERTED:
  it truncated 'HR-100 (TEETHING AID)' (21 chars, 120.2px real), a real
  seeded remedy name that fits today. No Supabase/schema changes.
- Version bumps: 2.2.29 / vc31 everywhere (package.json, ALG_APP_VERSION,
  sw.js cache nahc-clinic-v2.2.29, AndroidManifest, desktop package.json,
  all version-asserting test literals in ALGV2219/2221–2227).
- Tests: 763/763 (40 files; baseline 749 + 14 new in ALGV2229.test.ts:
  double-sided page has no PRICE/Total/fee-block/"Rs."/Discount in EN +
  UR, charged/waived/partial/discounted; override cannot reintroduce the
  fee line; table rebalances to 469 with no price column; single Rx
  unchanged; bill keeps all totals; diagnosis/vitals/instructions/FULL
  DOSE DETAILS kept; "Sr. No."/"نمبر شمار" headers in both languages and
  in the double-sided Rx; the widened column fits both headers).
  `tsc -b --noEmit` clean. Vite build clean
  (`dist/assets/index-Bwvg2kgE.js`, 1,384.64 kB).
- Headless: 10/10 (`~/workspace/clinic-software/v2229/verify-v2229.mjs`,
  fresh Chrome profile, 390×844, full seed). The charged RX-00005 was
  seeded with a per-Rx override forcing the fee line ON over a Settings
  default of OFF — the single Rx PDF shows the fee block (override
  wins), the double-sided Rx page shows NO money info at all (absolute
  rule wins over the override). Both PDF pages rendered via pdftoppm and
  READ: double-sided p1 = diagnosis + vitals + instructions, table with
  Sr. No. header and no PRICE/Total/fee; p2 = bill with Rs. 450.00 +
  fee Rs. 1,000.00 + Total Rs. 1,450.00; single Rx = prices + fee block
  "(included in total)". EN + UR Settings previews read: "Sr. No." /
  "نمبر شمار" headers present, no blank header. Diet still exactly 1 A5
  page (diet-check.mjs PASS).
- Deliverables (both in `~/workspace/your_files/`):
  - `NAHC-Clinic-2.2.29.apk` — 7,828,614 bytes, SHA-256 prefix
    `92ec85b4a78f`; aapt2 com.nahc.clinic vc31/2.2.29; apksigner OK;
    sw.js absent; bundle markers incl. "Sr. No.", "نمبر شمار", "2.2.29".
  - `NAHC-Clinic-Setup-2.2.29.exe` — 128,959,482 bytes, SHA-256 prefix
    `287f1368c712`; NSIS via wine 11.21 + the NsisTarget.js LOCAL PATCH
    (still in place); asar verified in fresh extract dir
    `.verify-tmp/v2229-win` (main.js identical to source, contains
    `protocol.handle('app', …)` + `loadURL('app://index.html')`,
    package.json 2.2.29, all bundle markers, no sw.js). Windows .exe
    verified at file level only — no Windows machine here to launch it.
- Work files: `~/workspace/clinic-software/v2229/` (verify script, diet
  check, full-seed copy, preview screenshots, ds/rx file names).
- His on-device checks pending (same as v2.2.28): printed English + Urdu
  Rx, double-sided print on a real printer (Rx front with NO prices,
  bill back), install-over + data intact; plus the new exe install on
  his Windows PC.
