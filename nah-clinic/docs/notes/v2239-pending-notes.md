# v2.2.39 — pending notes (started 2026-11-17 ~13:39)

## 1. LIVE TEST v2.2.38 — AI WORKS, BUT TWO FAILURES (2026-11-17 ~13:33–13:36)
Screenshots: `~/workspace/user/files/72248_1_qhra.jpg` (13:33, fresh Aria page),
`72249_0_zjhk.jpg` (13:36, chat). GOOD NEWS: the AI IS answering live now
(overload passed and/or the 2.2.38 fallback worked) and the input bar is fully
above the nav on-device (fix CONFIRMED). FAILURES:
a. REPORT ANSWER WRONG: he sent the KUB ultrasound photo, asked "Details nikalo
   sari urdu MN awnser do" → Aria replied (in Urdu) "no reference range is
   printed on the report, so no value can be flagged — consult the doctor".
   WRONG: an ultrasound has narrative findings, not lab values. He replied
   "MN doctor he hon pathri ka size kia h or kaha h" (I AM the doctor — what is
   the stone's size and where is it). The FIRST extraction (English impression)
   had worked. ROOT CAUSES: (i) the report-mode prompt is lab-report-shaped
   ("no printed range" fallback) and misfires on imaging; (ii) the follow-up
   carried NO photo (file attaches only to the message that has it), so the
   model answered without the report. FIX: imaging reports extract ALL findings
   WITH measurements + impression, never the "no range" answer; carry the most
   recent attached file forward into follow-up requests.
b. UI COMPLAINTS: "UI tumhary jesa chahye blkl tumhary jesa har chez Sara apna
   code copy krlo please function b" — he wants the UI EXACTLY like Muse's,
   everything, "copy your whole code please, functions too". HONEST LIMIT
   (told to him): Muse's app code is not available to copy — but Aria's chat
   can be rebuilt to look/feel the same. "Khali space h nechy" — big empty
   space below the content (fresh page: content at top, void below, input
   floating). "ai ka Avatar ni sai LG rha icon he lga do" — the avatar doesn't
   look right, put an icon instead. "baqi Kam abi b bs guzara h" — the rest is
   still just mediocre.
- STONE SIZES (from the 12:41 extraction — given to him directly in chat):
  right kidney 10mm lower pole + 7mm distal ureter near VUJ (mild obstruction);
  left kidney three calculi, largest 8mm upper pole; bladder no calculus.

## 2. v2.2.39 SCOPE (builder spawned ~13:39)
- UI rebuild like the Muse chat: dedicated full-screen chat page (hide the
  global top bar + search on the Aria page; own clean header: back + icon +
  "Aria" + Clear chat); empty state VERTICALLY CENTERED; input pinned JUST
  above the nav (~8px gap, no big band, no overlap); no empty void anywhere.
- ICON instead of avatar everywhere (header, messages, FAB); avatar files
  REMOVED from the APK. No new images.
- Report fix (function): imaging → all findings with measurements + impression,
  never "no reference range" (that fallback is lab-only); lab reports still
  extract narrative findings/impression too. Language follows the user.
- Document follow-ups: most recent attached file carried forward into later
  requests (downscale once, reuse).
- APK + function file 2.2.39; user must RE-DEPLOY the function. Phase 2
  ("work like Muse") still AFTER the base works.

## 3. STATUS
- v2.2.39 BUILD RUNNING (builder spawned ~13:39).
- v2.2.38 on-device CONFIRMED: AI answering live; input bar above nav; Aria
  name + "Ask Aria..." + message avatars all visible in his screenshots.
- Whether he re-deployed the 2.2.38 function file is UNCONFIRMED (replies work,
  but the version is not observable from here).

## 4. IMPLEMENTATION DECISIONS (builder, 2026-11-17)
- Layout: `<main>` gets `alg-main-assistant` on the Aria page (height
  100dvh, padding 0, flex column); the section is a full-height flex
  column (max-width 820px, centred on desktop). The messages area is
  flex: 1 with its own scroll — the page itself never scrolls. The
  input sits in flow at the bottom with section padding-bottom
  calc(70px + safe-area) on mobile = the same 8px gap as v2.2.38 — the
  "tightening" is the layout itself (the input is ALWAYS at the screen
  bottom now, never left in flow after a short chat). The sticky input
  rule is GONE.
- The global top bar is hidden ONLY on the Aria page (layout guard
  `page !== 'assistant'`); the sync error strip + popup still render
  (they sit outside the header). The sidebar burger is unreachable
  from the Aria page on mobile — the bottom nav still works (like a
  WhatsApp chat screen). Desktop keeps the sidebar column.
- The chat header carries the back arrow (the shell's goBack, shown
  only when canGoBack) + sparkle icon + "Aria" + Clear chat (right,
  only when messages exist). Clear chat also drops the carried file.
- Report `notes`: the function prompt puts imaging findings (one short
  line each, WITH measurements) into a new `notes` array on the report
  object; the app validates + renders them as a list. Lab reports keep
  findings/noRange/impression; the "no printed range" line only renders
  when noRange is non-empty, so imaging reports never show it.
- Carry-forward: `lastFile` state, set at SEND time when a new file was
  attached (attaching then removing does NOT carry it). Persisted in
  localStorage only when the base64 is <= 1.5M chars (a downscaled
  photo is ~100–600 KB; a big PDF stays in memory only). A "still
  attached" row above the input shows the carried document + Remove.
- LOGOUT (small principled fix, not in the brief): the assistant chat
  key + last-file key are now in ALG_LOCAL_DATA_KEYS — the logout
  dialog promises "clears the patient data stored on this device" and
  the chat holds patient questions + report text. The chat key was
  missed when v2.2.36 introduced it.

## §5. Build record — DELIVERED 2026-11-17 ~13:57 (APK ONLY)

- Version 2.2.39, versionCode 41. Bundle `index-hSTWtj3p.js`
  (1,436.68 kB), CSS `index-DgjlFGy_.css`.
- Unit tests: **1034/1034 (50 files)** — 1013 baseline + 21 new in
  `ALGV2239.test.ts` (KUB notes validation, last-file persistence,
  carry-forward wiring, full-screen layout source checks, logout keys,
  version pins). tsc clean.
- Function smoke tests: **34/34** (`v2235/smoke-test.mjs`, +4 new —
  imaging envelope intact with notes/sizes, prompt splits lab vs
  imaging + forbids "no reference range", imaging reply carries stone
  sizes, lab report still flags + impression with notes empty).
- Headless verification: **62/62** (`v2239/verify-v2239.mjs`, log
  `v2239/verify-run1.log`, FRESH Chrome profile, bundle freshness
  asserted `index-hSTWtj3p.js`, Large text ON, mocked Edge Function).
  Measured: empty state centre 393 vs chat centre 393 (dead centre,
  chat 68–718); input gap exactly **8px** at 390×844 AND 393×873,
  long chat, list at top AND bottom; no global top bar/search/
  Shortcuts on the Aria page; own header back + 44px sparkle icon +
  "Aria" + Clear chat; 6/6 message icons 32px; page never scrolls
  (doc == vh); FAB 56×56 dark green, sparkle svg, no img, above nav;
  desktop FAB 24px offsets, nav hidden, chat column 820px centred at
  x=384; KUB photo → 4 notes with 7/10/8 mm, no "No printed range",
  impression shown; carried-file row + localStorage (611,476 chars);
  follow-up WITHOUT re-attaching carries the SAME downscaled file
  (identical: true) and gets the Urdu answer with the sizes; fill-chip
  flow intact (Roman Urdu → parse-visit → Back to visit → fields
  filled, typed symptoms intact, nothing saved); 502 → Aria's friendly
  error bubble. Regressions: 12-med Rx single A5 = 1 page, double-sided
  A5 exactly 2 pages EN + UR, bill rows 10/11/12 in full, A4 single =
  1 A4 page. Bundle: "2.2.39" ×1, "Aria" ×33, "AI Assistant" ×0,
  "aria-avatar" ×0, key leakage ×0.
- Renders READ: aria-chat-empty (centred icon + chips + hint, input
  pinned above nav), aria-chat-tall (393×873, long chat, Clear chat,
  message icons, input pinned), aria-fab-icon (Dashboard, global top
  bar intact there, sparkle FAB), aria-report (KUB notes + impression,
  no range line; the "Sync failed" strip in that render is the
  sandbox's offline-to-Supabase state, not an app bug).
- Diet check: **exactly 1 A5 page** (diet-dt_diabetes.pdf, 195,892 B).
- APK: `~/workspace/your_files/NAHC-Clinic-2.2.39.apk`,
  **7,844,998 bytes**, SHA-256
  `6da778f9cc4f89d75a5e8930500d9dc71bdc5a168e6a85701c54053150d6d27c`.
  aapt2: com.nahc.clinic vc41 / 2.2.39. apksigner VERIFIED (1 signer).
  Bundle `index-hSTWtj3p.js` in the APK. No sw.js, NO avatar files in
  the APK (assets root: ALGLogo.png, ALGLogoIcon.png, index.html).
  "AI Assistant" ×0, "aria-avatar" ×0, key leakage ×0.
- Function file: `~/workspace/your_files/NAHC-Gemini-Assistant-Edge-Function-2.2.39.ts`,
  **20,410 bytes**, SHA-256
  `78944b25ea6ec7d20200f8ba073af2bdaa98c97df744216f07e3f3da248697c7`.
  Guide: `~/workspace/your_files/NAHC-Gemini-Assistant-Setup-Guide-2.2.39.md`
  (6,290 bytes; new v2.2.39 update section on top — ultrasound/X-ray
  fix; secret stays, do NOT re-add).
- **He must RE-DEPLOY the function** for the report fix (the APK alone
  does not fix it). Whether he re-deployed the 2.2.38 function is
  still UNCONFIRMED — the 2.2.39 file includes the 2.2.38 fallback,
  so one re-deploy covers both.
- NOT verified on-device (only he can): the imaging prompt on the real
  KUB photo (smoke tests prove the envelope + prompt text, not that
  Gemini follows the prompt), the carry-forward on his phone, the
  Muse-like feel of the rebuilt chat, FAB feel on his OPPO.
- Phase 2 (full coverage: save-as-template by chat, parhez from the
  web + verify + diet-plan document, learning from his Rx history)
  is still AFTER the base works — v2.2.40+, NOT in this version.
- Chrome + dist server left running for the builder session; kill
  them at session end (chrome on 9222, python http.server on 8471,
  profile /tmp/v2239-profile).
