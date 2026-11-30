# Pending changes for the next clinic app version (v2.2.28) — Rx fixes

User's instruction (2026-11-13 ~18:48, standing workflow): he dictates changes
one by one; note them here and build the version ONLY when he says so. Do not
build after each item.

v2.2.27 DELIVERED 2026-11-16 ~11:46 (722/722, vc29, APK only) — lists +
safety + UI wins. His on-device confirmation of v2.2.27 still pending.

Dictated 2026-11-16 ~14:11 with 3 screenshots (Rx PDF 71405_0_ejz1.jpg,
patient form 71400_1_hwae.jpg, choose-patient 71399_2_eomu.jpg). He asked
for SUGGESTIONS FIRST on the consultation-fee/discount display — build
only after he picks. All items below were verified against the source
before noting.

## Items (in his words, as he gives them)

1. Diagnosis at the BOTTOM of the Rx — wrong place. "diagnosis ki jaga
   prescription py kaha hoti h medicines Sy uper?" VERIFIED: `algRxSinglePage`
   order is header + patient block + ℞ + table + overflow + fee block +
   instructions + DIAGNOSIS + bottom (`ALGRxTemplate.ts:522-523`) — diagnosis
   prints last. FIX: move the diagnosis block to between the patient block
   and the ℞ sign (above the medicines), English + Urdu Rx. (Diagnosis
   toggle defaults OFF in `ALG_RX_PRINT_DEFAULTS` — he has it ON; the move
   applies whenever it prints.)
2. Vitals on the Rx: if vitals are added in the visit, they must print on
   the Rx as a SIDE COLUMN — ONLY the vitals recorded for that visit, not
   all of them. VERIFIED: vitals do NOT print at all today (zero matches
   for "vital" in ALGRxTemplate.ts / ALGRxPdf.ts / ALGPdfService.ts) even
   though they are stored on the Rx (`vitals?: Record<string, string>`).
3. Vitals have NO units. FIX: add units — BP mmHg, Pulse bpm, Temp °F,
   Weight kg, SpO2 %, Sugar mg/dL — shown in the input labels AND on the
   printed Rx.
4. NO sugar option in the visit vitals. VERIFIED: New Visit vitals row is
   bp / pulse / temp / weight / spo2 only (`ALGNewVisit.tsx:127-129`).
   FIX: add Sugar (mg/dL) to the visit vitals.
5. The "Discount — consultation fee not charged" row looks very bad AND
   the table has become very thick. VERIFIED: the waived-fee row sits IN
   the table and its label wraps to two lines in the narrow FREQUENCY
   column (by design per the CSS comment, `ALGRxTemplate.ts:70-72`).
   CORRECTION (mockup pass 2026-11-16): the real Rx cell padding is
   ALREADY 7px (`.med.rx td` overrides the generic 11px `.med td`) — the
   thickness comes from the wrapped waived row alone, and removing it
   makes the table slim; no padding change needed. See item 7 for the
   solution — he picked option (1).
6. Table text NOT centered. VERIFIED: English `.med th` is left-aligned
   and `.med td` has no centering (Urdu `.med td` IS centered, line 104).
   FIX: center the English table's text columns. PRICE: the real template
   currently CENTERS price (class `c`); the approved mockup shows it
   RIGHT-aligned (standard for money columns) — the build must change
   the price cells/header from class `c` to `r`.
7. Consultation-fee/discount solution — HE PICKED OPTION (1) on 2026-11-16
   ~14:18 ("First option sai lga nechy likh dia jaye"): fee block only —
   waived fee leaves the table entirely; Total = medicines only (fee never
   enters the subtotal when waived); below the table the fee block shows
   "Consultation fee: Rs. 1,000.00 — Not charged". Needs a small money-logic
   change (subtotal excludes the fee when waived; same total as today).
   (Options (2) hide from Rx entirely and (3) slim one-line row were
   offered and NOT picked.)
   DESIGN PRINCIPLE (from his follow-up questions, same day): ALL fee
   communication happens in the fee block below the table — the table
   holds medicines + Total only, never a fee/discount row.
   Also update the New Visit checkbox hint (ALGNewVisit.tsx:142) — it
   currently says "the fee still prints, taken off as a discount", which
   will no longer be true.
8. Per-prescription show/hide options: in the prescription (Rx Actions)
   there must be an option for WHICH things to show and which not — that
   choice applies to THAT prescription only. If changed in Settings, it
   becomes the default. VERIFIED: Settings-level toggles ALREADY exist
   (`ALGRxPrintOptions`: logo, degreeLine, regNo, patientContact,
   patientAgeGender, potencyCol, doseCol, freqCol, instructions,
   diagnosis, feeLine, followup, footer, addressLine) — this item ADDS
   per-Rx overrides in Rx Actions defaulting from Settings, plus a
   vitals toggle for the new vitals block (item 2).
9. Age vs DOB: "agr age ka option h to dob kio h" — VERIFIED: the patient
   form has BOTH Age and Date of birth with NO linkage (`ALGPatientForm.tsx`);
   the Rx prints `p.age` directly; DOB is only shown on the patient
   profile and validated (not in the future). RECOMMENDATION GIVEN: age
   stays the primary field (it is what the Rx prints and what patients
   know); DOB stays optional, and entering a DOB auto-fills the age — so
   he only ever enters one. ALTERNATIVE: remove DOB entirely. Awaiting
   his call.
10. "Choose a patient" dropdown (New Visit) must ALSO have a "Register new
    patient" option alongside — so he does not have to leave New Visit to
    add a patient. VERIFIED: native `<select>` (`ALGNewVisit.tsx:114-117`).
    After saving, the new patient should be selected in the visit.
11. (2026-11-16 ~14:18) Double-sided print option: ONE PDF with the
    PRESCRIPTION on page 1 and the BILL on page 2, both A5 — so one A5
    sheet prints Rx on the front, bill on the back. VERIFIED: both are
    already A5 portrait jsPDF (`ALGRxPdf.ts:110`, `ALGBillPdf.ts:84`) —
    the option merges them into a single 2-page PDF (longer bills: Rx
    pages first, then bill pages). Lives in Rx Actions alongside the
    existing Download Rx / Download bill options.
12. (2026-11-16 ~14:18, his two questions — DESIGN PROPOSED, awaiting his
    confirmation) Charged-fee clarity + partial-fee display:
    - Q1 "fee charge krni h to kesy pta lgy ga patient ko k 1000 add h":
      TODAY the fee block only shows the amount ("CONSULTATION FEE
      Rs. 1,000.00") with nothing saying it is in the total — the
      "Total (includes consultation fee)" label is used ONLY when the fee
      line is hidden. FIX: when the fee is charged, the fee block reads
      "Consultation fee: Rs. 1,000.00 (included in total)".
    - Q2 "fee 1000 h lkn 500 le h to usko pta lgy k 1000 ki jaga 500 dia":
      TODAY impossible — the visit's fee box holds ONE number (typing 500
      loses the 1,000), and the discount row is generic ("Discount") and
      applies to medicines + fee together. FIX: the visit snapshots the
      STANDARD fee (Settings default at save time) alongside the CHARGED
      fee; when they differ the fee block shows both lines:
      "Consultation fee: Rs. 1,000.00" + "Fee charged: Rs. 500.00
      (included in total)". (Snapshot, not a live Settings lookup, so an
      old Rx reprinted later still shows the fee that applied then.)
    - The three fee-block states after this change: charged in full →
      "Consultation fee: Rs. 1,000.00 (included in total)"; waived →
      "Consultation fee: Rs. 1,000.00 — Not charged" (item 7, picked);
      partial → both lines as above. Same design in the Urdu Rx.

## Flagged to him (not a build item)

- "Registration No: 155147" is STILL printing on real prescriptions (his
  screenshot, Rx-00003, Muhammad Uzair, 16-11-2026) — that number was
  confirmed SAMPLE on 2026-11-12. He must clear it in Settings (clinic
  details → Registration No, blank it) or give the real number. Flagged
  again 2026-11-16.

## Preview before building (his question 2026-11-16 ~14:22)

- He asked "Yar ye premium or official lgy ga?" about the redesign — so a
  PREVIEW mockup is being made first (his standing preference for visual
  changes): two static HTML mockups from the real Rx template CSS in
  `~/workspace/clinic-software/refs/` — (a) his real case (Muhammad Uzair,
  waived fee) with diagnosis above the medicines + vitals side column +
  centered table + new fee block, (b) the same with the partial-fee block
  (1,000 → 500). Registration No OMITTED from the mockups (sample number
  — must not be baked into a preview image). Build v2.2.28 only after he
  approves the preview.
- FEEDBACK 2026-11-16 ~14:28: "Nice" overall, BUT "Vital box ni premium
  LG rha na he official" — the light-green filled vitals box looks
  neither premium nor official. REVISION: 3 vitals-box style variants
  being mocked up on the waived-fee case for him to pick: (A) clinical
  table — no fill, thin dark-green border, header in the medicines-table
  header green, hairline row separators; (B) accent bar — white, thick
  dark-green left border only; (C) no box — VITALS heading with a thin
  rule under it, vitals in a clean 2×2 grid. Everything else in the
  layout stays as approved.
- HE PICKED (A) Clinical table, 2026-11-16 ~14:34, with one change:
  "Vital centralized ho" — the vitals content must be CENTERED (matching
  the centered table he asked for in item 6). REVISION 2: variant A
  re-rendered with the VITALS heading centered and each row's label+value
  centered as one unit (e.g. "BP 120/80 mmHg" centered in the row) —
  preview to be shown before building.
- REVISION 2b, same minute: "Or Thora compact ho bht gap h center mn" —
  the box must ALSO be more compact, too much empty gap inside it.
  Tighten the row padding/height (shorter box, rows closer together)
  along with the centering, in the same re-render.
- REVISION 2 DONE 2026-11-16 ~14:35: `v2228-rx-vitals-A-centered.png` —
  heading centered, each row one centered unit, tighter spacing
  (row padding 5→3px, line-height 1.65→1.4). Shown to him for approval.
- CORRECTION 2026-11-16 ~14:37 (my misread — owned): "Sirf heading vital
  centerline krny ka bola tha or vitals k drmyan Jo bht zaida gap tha
  usko km krny ka bola tha" — ONLY the VITALS HEADING was to be centered;
  the ROWS stay label-left / value-right as in variant A. The gap to
  reduce was the VERTICAL gap BETWEEN the vitals rows. REVISION 3:
  variant A + centered heading only + tighter rows (rows NOT centered).
  Rendered as `v2228-rx-vitals-A-final.png`, shown ~14:40.
- REVISION 4, 2026-11-16 ~14:45: "Gap or Kam kro bp or agy Usk number MN
  asy he baqio MN b" — reduce the HORIZONTAL gap inside each row between
  the label and its number (the space-between layout pins the value to
  the far right, leaving a big empty middle). FIX: rows become
  LEFT-ALIGNED label+value pairs with a small fixed gap ("BP 120/80
  mmHg" as one close unit) — NOT centered (he rejected centered rows)
  and NOT space-between. Heading stays centered, rows stay tight.
- REVISION 5, 2026-11-16 ~14:51 — he is frustrated, rightly: "O Yar pagal
  ho? Space km krny ka bola tha tumny blkl Sath jor dia km kro taky
  table ki widhth b Kam ho". MY MISREAD (owned): he wanted the gap
  REDUCED, not eliminated — and the POINT was the vitals BOX (table)
  getting NARROWER. FIX: rows BACK to space-between (label left, value
  right, visible gap between them) AND the vitals column narrowed
  (diagnosis cell 62% → 70%, vitals ~30% ≈ 140px) so the label–value gap
  roughly halves AND the box is visibly narrower. Heading stays
  centered, rows stay tight. Verify the widest row ("120/80 mmHg")
  still fits on one line after narrowing.
- HIS QUESTION 2026-11-16 ~14:35: "Sugar vital MN ati h kia?" — ANSWERED:
  technically NO, blood sugar is not one of the classic vital signs (BP,
  pulse, temp, respiratory rate, SpO2 are; sugar is a blood-test
  reading), BUT clinics commonly show it with vitals, especially a sugar
  clinic. HIS CALL PENDING: keep Sugar in the visit vitals + Rx vitals
  box (as mocked up), or take it out — in which case sugar is recorded
  in the monitoring section only (where BP/sugar tracking + reports
  already live) and item 4's visit-vitals sugar input is dropped.
- BUILD AUTHORIZED 2026-11-16 ~14:53: "Done kro start kro" — the final
  mockup is approved, build v2.2.28 now (APK ONLY, versionCode 30).
  DECISIONS APPLIED (he never said otherwise across 5 mockup rounds, and
  "Done kro" approves the mockup as shown): Sugar STAYS in the visit
  vitals + Rx vitals box (item 4 as noted); item 9 builds the
  RECOMMENDATION (DOB optional, auto-fills age); item 12 builds the
  PROPOSED design (partial-fee mockup was in the "Nice"-approved pair).
  If he corrects any of these after delivery, it is a small follow-up
  change, not a rebuild reason.
- FINAL APPROVED VITALS DESIGN (from `v2228-rx-vitals-A-final.html/.png`,
  the build's reference): style A clinical table — thin dark-green
  border, header strip #eef5f1 with VITALS heading CENTERED, hairline
  row separators, rows space-between (label left, bold value+unit
  right), tight spacing (row padding 3px, line-height 1.4, header
  padding 4px), NARROWER column (diagnosis 70%, vitals ~30% ≈ 140px).
  Fee-block states reference: `v2228-rx-mockup-partial.png` (partial)
  + `v2228-rx-mockup-waived.png` (waived).

## Build record — v2.2.28 DELIVERED 2026-11-16 ~15:15 PKT (builder subagent)
- Authorized 2026-11-16 ~14:53 ("Done kro start kro"). APK ONLY,
  versionCode 30, versionName 2.2.28. Deliverable
  `~/workspace/your_files/NAHC-Clinic-2.2.28.apk` (7,828,614 bytes,
  SHA-256 `5626e5dd0d0e…`); aapt2 badging (com.nahc.clinic, vc30,
  vn 2.2.28) + apksigner verify confirmed; sw.js absent from APK
  assets; bundle markers present ("Download Rx + bill", "vitals-box",
  "2.2.28"). Desktop package.json also bumped to 2.2.28 (kept in sync,
  no desktop build delivered).
- All 12 items built (see the item list above + the build subagent's
  task brief): diagnosis above the medicines (EN+UR); vitals side
  column in the approved style-A clinical-table design (thin
  dark-green border, #eef5f1 header strip, centered VITALS heading,
  space-between rows, tight spacing, narrow ~30% column); Sugar in
  the visit vitals with units everywhere (BP mmHg, Pulse bpm,
  Temp °F, Weight kg, SpO2 %, Sugar mg/dL); waived fee out of the
  table (fee never enters the subtotal when waived — same total as
  before); English table text centered, PRICE right-aligned (class r;
  Urdu mirrors to left-aligned); fee block below the table in three
  states — charged "(included in total)", waived "— Not charged",
  partial two lines ("Rs. 1,000.00" + "Fee charged: Rs. 500.00
  (included in total)"); per-Rx print overrides in Rx Actions (15
  toggles incl. new Vitals block, Settings stays the default);
  DOB auto-fills age (entry-time only); "+ Register new patient" in
  the New Visit picker (inline form, new patient selected on save);
  double-sided Rx+bill PDF (Rx pages first, then bill pages, all A5,
  page numbers renumbered across the merged document); standard-fee
  snapshot on every save (old records without one print the single
  charged line).
- NO Supabase schema change needed: sync rows carry the full record
  as JSONB, so `standardFee` + `printOverrides` sync automatically.
  No normalize step needed either — all new fields optional with safe
  fallbacks (undefined standardFee → single fee line; undefined
  printOverrides → Settings defaults; missing sugar → '').
- Tests: 749/749 pass (39 files; baseline 722 + 27 new in
  `src/tests/ALGV2228.test.ts`). `npx tsc -b --noEmit` clean.
  Production build: `dist/assets/index-BzeQohIo.js` 1,384.55 kB.
  Version-bump assertions in ALGV2219–ALGV2227 updated to 2.2.28 /
  vc30 (the usual per-release churn); ALGV2217 groups test updated
  to 4 groups (Rx / Bill / Double-sided / Share).
- Headless verification (fresh Chrome profile, 390×844, full seed
  1,027 medicines + 102 compounds + Muhammad Uzair test patient with
  3 prescriptions in the 3 fee states): 28/28 checks in
  `~/workspace/clinic-software/v2228/verify-v2228.mjs` — vitals row
  shows all 6 vitals with units; picker offers Register new patient;
  DOB 1990-05-20 auto-fills age 36; new patient saved (NHC-105) and
  selected; per-Rx toggles show 15 checkboxes, override stored on
  the Rx only, Settings untouched, toggling back clears it;
  double-sided PDF downloads with 2 A5 pages; partial + charged Rx
  PDFs each 1 A5 page; EN preview has the vitals box + diagnosis
  above medicines + right-aligned PRICE + "(included in total)" fee
  block + no discount row; UR preview RTL with Urdu VITALS heading
  and Latin vitals (bidi-safe). 4 screenshots read (in v2228/) +
  all 4 downloaded PDF pages rendered with pdftoppm and read:
  waived Rx (Total Rs. 450, fee block "Not charged"), bill page 2
  (Total Rs. 450, matches Rx), partial Rx (Total Rs. 950, both fee
  lines), charged Rx (Total Rs. 1,450, "(included in total)").
  Diet plan STILL exactly 1 A5 page (diet-check.mjs PASS).
- Two headless checks failed on the first run and passed on re-run:
  timing flakes (the first run's Chrome was still warming up after
  the heavy PDF renders). The Urdu wait is now a waitFor on the Urdu
  heading instead of a fixed 800 ms sleep. Lesson (again): after
  html2canvas renders, prefer waitFor over sleep.
- STILL HIS TO CHECK on-device: printed English + Urdu Rx (real
  printer), double-sided print on a real printer (Rx front / bill
  back on one A5 sheet), and the Sugar-in-vitals call if he wants it
  changed (small follow-up, not a rebuild reason).
