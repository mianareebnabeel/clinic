# Pending changes for the next clinic app version (v2.2.33) — old visits' per-form instruction text → general instruction

v2.2.32 DELIVERED 2026-11-16 ~22:01 (831/831, vc34, APK ONLY).
v2.2.32 exe NOT built (blocked on his confirmation; APK-only standing rule).

Reported by the user in THIS chat 2026-11-16 ~22:43 with screenshot
`~/workspace/user/files/71942_0_rjkz.jpg` (RX-00003 double-sided, on his
phone), his words: "Ye kia ha" (what is this?). The screenshot shows the
INSTRUCTIONS box containing "Take in a little water." — the OLD per-form
text — even though v2.2.32 removed the per-form suggestions. CAUSE: this
is an EXISTING visit (RX-00003, created before v2.2.32); its instructions
field already holds "Take in a little water." (auto-filled by the old
suggestion when the visit was created) and v2.2.32 does not rewrite saved
visits. The user said "little water wghera sab khtm krdo bs yhi ay"
(remove ALL of it, only the general instruction should come) — so the
old text must go from EXISTING visits too. FIX as its own release
(bug report on the just-delivered version).

The same screenshot CONFIRMS on-device: stylish Dx ✓, "NAH-1132 × 2" +
clean "1 Tea Spoon" ✓, instructions box ✓, 7 meds on 1 page ✓.

## Item

1. MIGRATION: OLD PER-FORM INSTRUCTION TEXT → GENERAL INSTRUCTION.
   On load, for every visit: if the instructions field EXACTLY matches
   one of the three old auto-filled strings — "Take in a little
   water.", "Take with water.", "Shake well before use." — replace it
   with the general instruction: "Take medicine half an hour before
   or after meals. Avoid coffee, tea, mint and strong-smelling
   substances." ALSO fill visits with EMPTY instructions with the
   general instruction (his rule is absolute: every Rx carries it).
   Custom doctor-typed text (anything else) is NEVER touched.
   - Run in algNormalizeLoadedDb() on EVERY load path (v2.2.12 lesson:
     migrations must run on all load paths, not just one).
   - Follow the existing migration dirty-marking pattern so the change
     syncs to Supabase; do not invent a new mechanism.
   - The Urdu Rx already prints the Urdu line when the field holds the
     English general text verbatim (v2.2.32) — the migration writes the
     English text, so Urdu Rxs get the Urdu line automatically.
   - Verify headless: seed visits with (a) "Take in a little water.",
     (b) "Shake well before use.", (c) custom text "Avoid cold drinks.",
     (d) empty instructions — then confirm the printed Rx shows the
     general instruction for (a)/(b)/(d) and the custom text untouched
     for (c). EN + UR. Fit-to-page re-check (12-med Rx = 1 page,
     double-sided = 2 pages).

2. REMOVE THE INSTRUCTIONS BOX (added 2026-11-16 ~22:45, his words:
   "Yar ye box htao jldi box bht bura LG rha h or bht over
   prescription LG rhi h"). He HATES the v2.2.32 box — it makes the
   prescription look overdone. Revert to the pre-v2.2.32 plain
   presentation: "INSTRUCTIONS" label + text below, no border, no
   header strip. EN + UR. The general instruction TEXT stays (item 1
   still applies — only the box presentation goes). Remove the box CSS
   + markup; update the v2.2.32 tests asserting the box. Re-verify
   fit-to-page + READ the renders. LESSON: the box was built WITHOUT
   a preview (against the standing preview rule for visual changes)
   and he hated it — the rule exists for exactly this reason.

## Notes
- Version: 2.2.33, versionCode 35. Deliverables: APK ONLY (standing
  rule; exe only if he confirms — if he does, it is the 2.2.33 exe
  with the fixed NSIS config).
- Do NOT touch nah-clinic-desktop/.

## Build record — v2.2.33 DELIVERED 2026-11-16 ~22:57 (843/843 tests, vc35, APK ONLY)
- File: `~/workspace/your_files/NAHC-Clinic-2.2.33.apk` (7,832,710 B,
  SHA-256 a447cdc30edb4e9f…). aapt2: com.nahc.clinic, vc35, 2.2.33;
  apksigner verify OK; bundle index-CDaXz7ko.js, "2.2.33" ×1,
  general instruction ×1, instr-box ×0, no sw.js in assets.
- Item 1 — migration (`ALGMigration.ts:algMigrateRxInstructions`,
  wired into `algNormalizeLoadedDb`, runs on every load path):
  exact-match replacement of the three old per-form strings with the
  general instruction; empty/whitespace/missing instructions filled;
  custom text NEVER touched; changed records COPIED, never mutated
  in place; idempotent. Syncs via the existing boot-diff pattern
  (test proves the plain diff marks migrated prescriptions dirty).
  Old strings live ONLY in `ALGMigration.ts` (the ALGV2220 guard
  test scans only ALGMedicineService.ts, so it still passes).
- Item 2 — instructions box REMOVED (`ALGRxTemplate.ts`): plain
  "INSTRUCTIONS" label + text below, no border, no header strip,
  EN + UR. All `.instr-*` CSS gone (base + fit levels L1–L6 + UR
  L4/L5). v2.2.32 item-3 tests rewritten to assert the plain
  presentation (the two box-CSS tests merged into one "no box CSS
  anywhere" test — 831 − 1 + 13 new = 843).
- Tests: 843/843 pass, tsc clean. New `ALGV2233.test.ts` (13 tests):
  exact-match ×3, empty-fill, custom untouched, contains-but-not-
  exact untouched (incl. trailing space), already-general same
  reference, idempotency, copy-not-mutate, other-fields-unchanged,
  runs in normalize, boot-diff pickup, migrate→render EN+UR.
  ALGV2220 m8 gap-test fixture given custom instructions (its
  premise needed a normalize-identical prescription; v2.2.33
  changes empty/old-instruction prescriptions).
- Headless verification (fresh Chrome profile, bundle confirmed
  `index-CDaXz7ko.js`, log `v2233/verify-run1.log`): **30/30 checks
  passed, exit 0.** Stored-db checks after boot: RX-00021/22
  migrated, RX-00023 custom untouched, RX-00024/25 filled; seed-wide
  0 old text left, 0 empty left, both seed custom texts untouched.
  Fit-to-page holds: 7/12-med single Rx 1 A5 page EN; 12-med UR 1
  page; 12-med double-sided exactly 2 pages EN + UR. Diet still
  exactly 1 A5 page (`diet-check.mjs` PASS, log `diet-run1.log`).
  Renders READ: rx21 (EN, general line, plain, no box), rx21ur
  (UR line, plain, no box), rx23 (custom "Avoid cold drinks.",
  plain), rx24 (empty→general, plain), rx12/rx12ur (12 meds, 1
  page, "NAH-1132 × 2" + clean "1 Tea Spoon"), ds12-2 (bill +
  payment block + QR on page 2).
- CHROME LAUNCH (new, record for future builders): /opt/meta-chromium
  now REFUSES to start without the Hatch WebGL domain policy:
  add `--hatch-webgl-allowed-domains-file=/var/lib/hatch-browser/rootfs-base/usr/share/hatch/chromium/webgl-allowed-domains.txt
  --hatch-webgl-allowed-domains-sha256=8097045f0459c96c4cdc76e3a1af4e0f43f640b4b59c43d6db35e3641c0264c6`
  (file holds the sentinel `hatch-webgl-all-origins-v1`).
- His on-device confirmations still needed: install-over + data
  intact; old visit RX-00003 now prints the general line (plain,
  no box) EN + UR; a visit with custom instructions still prints
  its own text.
