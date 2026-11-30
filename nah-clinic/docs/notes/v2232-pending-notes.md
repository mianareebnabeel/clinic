# Pending changes for the next clinic app version (v2.2.32) — stylish Dx like ℞

v2.2.31 DELIVERED 2026-11-16 ~21:29 (808/808, vc33, APK ONLY).
v2.2.31 exe NOT built (blocked on his confirmation; APK-only standing rule).

Reported by the user in THIS chat 2026-11-16 ~21:35, his words: "Dx b
stylish likho na jesy Rx h" (write Dx stylishly too, like Rx is).
"Likho" = AUTHORIZED to build (fix on the just-delivered version).

## Item

1. STYLE "Dx" LIKE "℞". v2.2.31 replaced the "DIAGNOSIS" heading with
   the text "Dx" but kept the small green bold label styling. The user
   wants Dx STYLED like the ℞ symbol: same large decorative serif
   symbol style (green, prominent), as ℞ appears above the Rx table.
   Apply the ℞ styling to the Dx label above the diagnosis text.
   EN + UR (Latin "Dx" in both, same as v2.2.31). Same template serves
   the single Rx and the double-sided Rx page — both get it.
   Verify by READING the headless renders (EN + UR, with vitals +
   diagnosis present): Dx must look like a matching companion to ℞,
   not a small label. Fit-to-page must still hold (Dx is larger than
   the old label — re-check 12-med Rx = 1 page, double-sided = 2).

2. QUANTITY MULTIPLIER OUT OF THE DOSE COLUMN (added 2026-11-16 ~21:42,
   screenshot ~/workspace/user/files/71932_0_0p0w.jpg). Medicine #7 is
   a syrup with quantity 2; the dose column shows "1 Tea Spoon (×2)",
   which reads as if the DOSE is doubled. FIX: DOSE shows only the
   dose ("1 Tea Spoon"); quantity goes next to the medicine code
   ("NAH-1132 × 2"), only when qty > 1. EN + UR, single + double-sided
   Rx. Leave the tablet pack-size display ("1 Tablet (20)") as is.
3. INSTRUCTIONS BLOCK RESTYLE (same message). He asked whether the
   instructions look professional — they don't: one short line floating
   in white space. FIX: bordered box matching the APPROVED vitals box
   style (thin dark-green border, header strip). Content is his own
   text — presentation only. EN + UR, single + double-sided. Re-verify
   fit-to-page (box adds height).
4. GENERAL HOMEOPATHIC INSTRUCTION ONLY (added 2026-11-16 ~21:46,
   CORRECTED ~21:47, his words: "Take medicine likho or little water
   wghera sab khtm krdo bs yhi ay"). The instructions on EVERY Rx are
   ONLY the general instruction — EN "Take medicine half an hour
   before or after meals. Avoid coffee, tea, mint and strong-smelling
   substances." / UR "دوا کھانے سے آدھا گھنٹہ پہلے یا بعد میں لیں۔
   کافی، چائے، پودینہ اور تیز خوشبو والی اشیاء سے پرہیز کریں۔" REMOVE
   the per-form suggestions entirely ("Take in a little water.",
   "Take with water.", "Shake well before use." must NEVER appear);
   the auto-fill default becomes the general instruction regardless
   of form. The Instructions field stays editable per visit; whatever
   is in it prints. NOT a fixed line alongside typed text (my earlier
   reading — WRONG, discarded). Update the tests asserting the old
   suggestions (ALGV2220.test.ts etc.). Re-verify fit-to-page.

## Notes
- Version: 2.2.32, versionCode 34. Deliverables: APK ONLY (standing
  rule; exe only if he confirms — if he does, it is the 2.2.32 exe
  with the fixed NSIS config, NOT a 2.2.31 exe).
- Do NOT touch nah-clinic-desktop/ (the fixed NSIS config lives there;
  the exe build comes separately if confirmed).

## Build record — v2.2.32 DELIVERED 2026-11-16 ~22:05 (831/831, vc34, APK ONLY)

Deliverable: ~/workspace/your_files/NAHC-Clinic-2.2.32.apk
(7,832,710 bytes, SHA-256 52e46af842a82c97ce490f8e3e7d6815df1534dd9337152ab29a4de150c6f27a;
aapt2 com.nahc.clinic vc34 / 2.2.32; apksigner VERIFIED, 1 signer;
bundle index-CPtd39T4.js — markers "2.2.32" x4, general instruction x1,
instr-box x8, old suggestion fn x0; no sw.js in assets). Work dir
~/workspace/clinic-software/v2232/ (verify-v2232.mjs, diet-check.mjs,
full-seed.json, run logs /tmp/v2232/run2.log + run3.log + diet.log).

### What changed
1. Dx styled like ℞: new `.dx-sign` class (Georgia serif, 30px, bold,
   #14432c, line-height 1) in ALGRxTemplate.ts; `algRxDiagnosisHtml`
   uses it. Shrinks with the fit levels (26px L2, 24px L3–5, 20px L6).
   Dedicated class (not `.rx-sign` reuse) so the existing test
   `indexOf('>Dx<') < indexOf('rx-sign')` still passes. EN + UR.
2. Quantity out of the dose column: `algRxDoseText` /
   `algRxDoseTextUrdu` return dose-only for non-Tablet forms; new
   `algRxQtySuffix(m)` returns ` × ${qty}` for non-Tablet qty > 1;
   `algRxRows` appends it to the medicine label, ellipsizing the name
   to the width left after the suffix (via `algTextWidthPx`) so a long
   name can never truncate the suffix away; in Urdu mode the
   label+suffix is wrapped in `.lat` so bidi cannot reorder "× 2".
   FULL DOSE DETAILS overflow lines also carry the suffix. Tablet
   pack-size display ("1 Tablet (20)") UNCHANGED. Bill UNCHANGED.
   WhatsApp share does not use `algRxDoseText` (verified).
3. Instructions in a bordered box like the approved vitals box:
   `.instr-box` (1px #14432c border), `.instr-head` (#eef5f1 strip,
   heading CENTRED), `.instr-body` (keeps class `.t` so Urdu + fit
   sizes apply). Fit compaction at L1–L6. Content is the doctor's
   own text — presentation only.
4. General instruction IS the instruction (REVISED — see item 4
   above): `algInstructionSuggestionForForm` REMOVED (no references
   left in src); new `ALG_RX_GENERAL_INSTRUCTIONS` const +
   `algDefaultInstructions()` in ALGMedicineService.ts; the New Visit
   auto-fill (`onAddForm`, first medicine only, never overwrites
   typed text) fills it regardless of form. The Urdu prescription
   prints the Urdu version when the field still holds the English
   text verbatim (canonical swap in `algRxInstructions`, like dose
   strings stored in English and translated at print); edited text
   prints exactly as typed. The first (wrong) "fixed line alongside
   typed text" implementation was reverted in full — including its
   hairline CSS and the test asserting the box prints with no typed
   text (the section is omitted again when empty, as before — the
   ALGRxAndPdf "omits empty sections" test passes again).
   "Leave the rest" honoured: `algInstructionSuggestionForForm`'s
   removal is the ONLY suggestion change; dose suggestions untouched.
   No per-form text survives in app source (grep-verified; a test in
   ALGV2220 asserts it for ALGMedicineService.ts).

### Fit-to-page recoveries (the taller Dx + box + 2-line general
instruction add height; all L6-or-lower, margins/padding only — NO
font shrinks below the v2.2.31 floors)
- `.dx-sign` line-height 1 (saves ~5–6px); Dx 20px at L6.
- Diagnosis cell padding moved from inline `padding-top:8px` to
  class `.diag-cell { padding-top: 2px; }`, 0 at L4–L6 (also aligns
  Dx top with the vitals box top).
- L6 zero-margin pass (added after run 2 — the UR 12-med Rx still
  spilled its instructions block to page 2; PIL measurement of the
  renders put the shortfall at ~5–15px): `.bar` margin 0, `.h`
  margin-top 0 (fee heading only — the box/vitals headings use
  inline margin-top:0), `.rx-sign` margin 0, `.t` margin-top 0
  (EN + UR), `.instr-box` margin-top 2px, vitals-head padding
  2px, page padding-top 6mm → 4mm (ALGV2231 assertion updated).
  Total ~27px at L6. The footer stays at 6mm
  (`algRxFitBottomMm` UNCHANGED — the limit is untouched).
- `.instr-body` margin leak fixed: the L4–L6 `.t` rules
  (margin-top: 3px) were overriding the body's base `margin-top: 0`
  by specificity, adding 3px of dead space INSIDE the box at L4–L6
  (and the UR `.t` rule outranks the EN body rule). Now explicit
  `margin-top: 0` on `.instr-body` at L4/L5/L6 (EN) + UR L4/L5
  rules; UR L6 is covered by the UR `.t` margin-top: 0 change.

### Tests
831/831 pass (was 808 in v2.2.31; +23 net: ALGV2232 22 tests —
Dx 7, qty 5, box 6, general instruction 3, L6 tightening 1 —
plus ALGV2220 rewritten: 3 tests replace the 2 per-form ones).
tsc clean (via `npm run build`). Two test failures happened along
the way and were fixed, not skipped: (a) ALGRxAndPdf "omits empty
sections" — caused by the first (wrong) item-4 reading, fixed by
the revert; (b) my own new ALGV2220 guard test — my doc comment
quoted the old strings, reworded.

### Headless verification (fresh Chrome profile per run; stock
puppeteer Chrome — /opt/meta-chromium/chrome fails to start here)
- Run 2 (items 1–4, bundle index-xOsBY9Kh.js): 42/43 — only the
  UR 12-med single Rx spilled (2 pages). All other page counts,
  Dx computed styles, and the builder auto-fill checks passed.
- Run 3 (after the L6 tightening, bundle index-CPtd39T4.js):
  **43/43 checks passed**: single Rx 1 page at 7/10/12 EN+UR;
  double-sided exactly 2 pages at 7/10/12 EN+UR; RX-00013 (2 meds)
  1 page EN+UR; Dx 30px Georgia bold rgb(20,67,44) = ℞ in both
  previews; builder auto-fill = general instruction on first add,
  unchanged on second add, no per-form wording. Diet still
  exactly 1 A5 page (diet-dt_diabetes.pdf, 1 page, A5 MediaBox).
- Renders READ by the builder: rx13 (EN — box + general line,
  Dx matching ℞), rx13ur (UR general line renders correctly in
  Nastaleeq), rx12ur-1 (UR 12-med all on ONE page, no clipping,
  "NAH-1132 × 2" + clean dose), rx7-1 (EN 7-med — "NAH-1132 × 2",
  dose "1 Tea Spoon"), ds12-1/ds12-2 (double-sided Rx page still
  carries NO prices/fee; bill page unchanged). No per-form text
  visible anywhere.
- The seeded 7/10/12-med visits now carry the GENERAL instruction
  (2 lines in the box) — the honest worst case, since every new
  real prescription auto-fills it.

### His on-device checks pending
Install-over + data intact; Dx look on his phone; syrup qty-2 row
("NAH-1132 × 2", clean dose); instructions box + general line
(EN + UR); new-visit auto-fill; UR 12-med Rx on 1 page.
(Also still pending from earlier versions: portable v2.2.30 +
fixed installer on his PC; v2.2.31 mobile UI/spoons/reorder;
v2.2.27 nav feel; registration-number answer — sample 155147 or
real; Supabase clinic user + first online login + two-device
sync test.)

