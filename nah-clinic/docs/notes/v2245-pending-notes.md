# v2.2.45 — pending notes (dictated 2026-11-19 ~17:40)

## 1. BULK PRICE CHANGE (Inventory)
- One-click option to change the default medicine prices (Rs 200 / 450 etc.)
  across medicines.
- THREE parts: (a) direct price change option (set a price), (b) percentage
  increase option (e.g. +10%), (c) SELECT which medicines to apply it to
  (checkboxes / select all).
- Design: selection mode in Inventory (checkbox per row + Select all) →
  "Change prices" button (when ≥1 selected) → dialog with Set-price mode
  (pick variant + new price) and Increase-by-% mode (all price variants of
  selected medicines, rounded to whole rupees — money rule) → confirm step
  showing count + summary → applies through existing services (syncs).

## 2. THREE-DOT (⋮) OVERFLOW MENUS
- Combinations: add a ⋮ menu on rows and move the small per-row options
  there. Inventory: same — inventory options into inventory's ⋮ menu.
  "Baqi b" — apply the same pattern to the other lists too (Medicines,
  Patients, Appointments, wherever per-row actions are scattered).
- POTENCY REMARK — AMBIGUOUS (see §4).

## 3. RX ACTIONS REDESIGN
- "Prescription MN Jo etnyy sary options hn print send vo bht bury LG rhy hn
  ya UI thk kro ya unka koi Hal kro ye professionalism ni h" — the many
  options (Print, Send, Download, etc.) look bad and unprofessional.
- Fix: redesign — primary actions (Print, Download) as two clear buttons,
  secondary actions (Print Rx + bill, Send on WhatsApp, Share, show/hide
  toggles) consolidated into a ⋮ "More actions" menu. Mockup generated for
  approval (standing preview rule for visual changes).

## 4. POTENCY IN COMBINATIONS — RESOLVED BY PARENT DECISION (2026-11-19 ~18:12)
- He delegated it: "Thk he tum dekh lo koi kami ya missing ho to". Parent
  checked the code directly. FINDINGS: combinations correctly have NO single
  potency (ALGCompound has no potency field; ALGNewVisit.tsx:369-372, v2.2.23
  item 6: "a combination has no single potency"). Component potencies DO
  exist and show correctly: CpdForm has a potency dropdown per component,
  and the Combinations list "Contains" column shows `medName + potency`
  (ALGMedicines.tsx:148-149). HR (Masood) combos correctly show none — no
  components, no potency by nature.
- THE ONE GENUINE GAP: the INTERNAL medicine chart PDF
  (algBuildMedicineChartPdf, ALGPdfService.ts:77) drops component potencies
  (`k.medName` only) while the app's own list shows them. Chart is internal
  ("never given to patients"), so including potencies is safe + consistent.
- DECISION: add ONLY the chart fix to v2.2.45 (components as
  `medName + potency`, same format as the list; keep the 80-char slice; unit
  test + headless check). Do NOT add a potency field to compounds. Do NOT
  put component potencies on the patient-facing Rx (exposes the recipe,
  defeats codes-only privacy). Sent to the running builder ~18:12.

## 5. STATUS — BUILT + DELIVERED 2026-11-19 ~18:3x (APK ONLY, NO function file)
- Mockup APPROVED by him with a 👍 reaction (~17:41). Builder subagent
  spawned ~18:09; build completed ~18:3x.
- Version: 2.2.45, versionCode 47. Bundle `index-BEbklv2O.js`
  (1,500.49 kB) + CSS `index-DBkyvDdz.css`.

### What shipped
1. **Bulk price change (Inventory)** — selection mode: checkbox per row +
   "Select all" selecting ALL medicines matching the current search/filter
   (not just the visible 50/page); selection bar with count + Clear +
   "Change prices" (≥1 selected). Dialog, two modes: (a) Set price — pick
   a variant (form+size, shown as "label — on N of M") + new price → that
   variant on all selected (medicines without it skipped, never given a
   new variant); (b) Increase by % — ALL variants of all selected,
   rounded to WHOLE rupees. Confirm step before applying (affected of
   selected, skipped with reason, change description, up to 3 example
   conversions; Apply disabled when affected === 0). Applies through the
   existing medicine services (syncs like any other edit); Rs 0 /
   negative refused; per-medicine Edit price path kept. Service:
   `algBulkPriceChange` / `algBulkPricePreview` / `algBulkPriceVariants`
   in ALGMedicineService.ts (never mutates input db; stored
   `perTabletPrice` scaled in %-mode only, min 1; Rs 0 variants stay 0
   in %-mode; medicine top-level `price` follows the first variant).
2. **⋮ overflow menus** — shared component `ALGRowMenu.tsx`: ⋮ icon
   button (44×44) or full button when triggerText set; menu is
   `position:fixed`, measured from the button rect (right-aligned,
   clamped to viewport, flips above when no room below), never shifts
   layout or clips in a table cell/card row; closes on backdrop tap,
   Escape, scroll, resize, or after an action; every item a 44px row;
   `danger` items red; button click stops propagation (rows stay
   tappable). Applied to: Inventory (Stock in, Stock out, Set stock &
   reorder level, Change price), Medicines singles + combinations
   (Edit, Deactivate/Activate), templates (Rename, Delete), Appointments
   (Start visit [conditional], Edit, Delete; status select stays INLINE).
   **Patients: NO menu** — Patients rows have no per-row buttons at all
   (the row itself opens the profile); nothing to move. Guard-tested.
   Nothing removed — every option still reachable.
3. **Rx Actions redesign** (per the approved mockup) — "Show codes only"
   checkbox + EN/UR language radios stay VISIBLE above the buttons; two
   solid primaries side by side: Print (opens the A5/A4 paper-size
   picker) + Download (Rx PDF); "⋯ More actions" below with 7 items in
   order: Print Rx + bill, Download Rx + bill, Generate bill, Send Rx
   on WhatsApp, Send bill on WhatsApp, Share, Show / hide details.
   Show / hide details toggles the existing per-Rx overrides panel
   (unchanged). NEW `share()`: Rx PDF through the native share sheet
   via `algSharePdfOnWhatsApp` (share sheet only — nothing sent
   automatically; web/desktop falls back to downloading the PDF +
   "PDF downloaded — share it from your downloads."). Layout-only: no
   print/PDF logic changes; double-sided no-prices rule untouched.
4. **Chart PDF potency fix** (§4) — `algBuildMedicineChartPdf`
   (ALGPdfService.ts:77) now renders components as
   `${k.medName}${k.potency ? ` ${k.potency}` : ''}`, same format as the
   list's Contains column; 80-char slice kept. Patient-facing Rx still
   never shows component potencies; no potency field on compounds.

### Verification
- Unit tests: **1244/1244 (56 files)** — 1219 baseline + 25 new in
  `ALGV2245.test.ts` (bulk set/percent/preview/variant-list/no-mutation;
  active toggles; chart PDF potencies — user-made combo shows "Berberis
  Vulgaris Q" + "Cantharis 200", HR unchanged; potency guards —
  ALGCompound has no potency field, Rx PDF never maps components;
  source-scan tests for the redesign + menus; version pins). tsc clean.
  Two old test patterns rewritten for intended behavior change (same as
  v2.2.42 did): ALGV2217 (grouped actions → two primaries + More menu)
  and ALGV2227 (row-tap + 44px buttons now via the menu).
- Headless: **196/196** (`verify-v2245.mjs`, run 4, fresh Chrome
  profile, mocked proxy). Phase T (31 new checks): bulk flow end-to-end
  (3 rows → Set price 10ml Rs 500 → confirm → applied, other variants
  untouched, dirty-set marked; then +10% → 550/275/220/1705); Select-all
  selects the FULL filtered set (1131 items, not just the visible 50);
  Inventory menu (open/close via Escape + backdrop, Stock in via menu
  pre-selects item + direction in, Change price via menu opens the
  dialog with 1 selected); Medicines menu (Deactivate → "(inactive)" →
  Activate); Combinations menu (Edit/Deactivate on the test combo);
  Appointments menu (Start visit/Edit/Delete; Edit opens the form);
  Rx Actions (primaries + EN/UR radios + More menu with all 7 items in
  order, show/hide panel toggles both ways, Download = 1 A5 page,
  Print opens the picker); chart PDF contains the potencies.
  Regressions hold: diet exactly 1 A5 page (diet-check.mjs), 12-med Rx
  1 page, double-sided exactly 2 pages EN+UR, bill rows 10/11/12, A4/A5
  picker, threads, duplicate guard, model chain (Muse last), input 8px
  above nav at both viewports.
  - Run 1 was 195/196: one HARNESS bug (Rx Actions check queried
    globally; the profile shows 5 visits, each with its own Rx Actions)
    — scoped to RX-00012, no app change.
  - Run 3 was 193/196: the screenshot scroll used smooth scrolling
    (`html { scroll-behavior: smooth }` in ALGAnimate.css) and the
    still-animating scroll closed the More menu via its scroll listener
    right after opening — harness fix: `behavior: 'instant'` on both
    scrollIntoView calls. No app change. (The menu closing on scroll is
    intended behavior.)
  - Renders read: bulk-price-dialog, bulk-price-confirm, inventory-menu
    (shows the updated 550/275/220/1705 prices in the list), combo-menu,
    rx-actions-new (matches the approved mockup), rx-actions-menu (all
    7 items, flips above the button when no room below).
  - Seed note: the harness seed's 102 HR combos span NAH-201–NAH-305
    (not 201–302), so the test combo pushed as NAH-303 COLLIDED with a
    seeded HR combo and the duplicate repair reassigned it to NAH-223
    (next free code) — the app working as designed (v2.2.18 rule:
    seeded product keeps its code). No test asserted NAH-303.
- APK: `~/workspace/your_files/NAHC-Clinic-2.2.45.apk`,
  **7,865,478 bytes**, SHA-256
  `7068df5ceb39f18ab03ea0dfa7f4a1d7c5f37704fa779ce508ab1103c3f1d090`.
  aapt2: com.nahc.clinic vc47 / 2.2.45. apksigner VERIFIED (1 signer).
  Bundle `index-BEbklv2O.js` ONLY (stale 2.2.44 `index-CC83xMGd.js`
  absent — dist → assets synced BEFORE build.sh per the AGENTS.md
  lesson). Bundle markers: "2.2.45" ×1, "Aria" ×41,
  "meta/muse-spark-1.3" ×1, Doctor Mode identity
  ("You are Aria, the clinical AI assistant") ×2, "Filling visit" ×2,
  "Main chat" ×1, "Change prices" ×2, "More actions" ×1.
  "AI Assistant" ×0, "consult a doctor" ×0,
  "muse-spark-1.3-contributor" ×0, no sw.js, no key leakage
  (generativelanguage / GEMINI_API_KEY / AIza / OPENROUTER_API_KEY /
  openrouter.ai all ×0).
- Pre-existing visual nits NOT touched (out of scope): the inventory
  list renders "15/21tablets" with no space before "tablets"; the
  Medicines header buttons overflow at 390px with Large text ON.
- On-device confirmation PENDING (only he can test on his phone):
  bulk price flow on real data, ⋮ menus on his OPPO, Rx Actions feel.
