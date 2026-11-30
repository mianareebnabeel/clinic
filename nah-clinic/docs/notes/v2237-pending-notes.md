# v2.2.37 — pending notes (started 2026-11-17 ~10:33)

## Request (this chat, ~10:33, screenshot 72158_1_ayox.jpg)
User on the Edit visit RX-00003 screen (v2.2.36 smart-fill box visible):
"Yar asy na aye side py khi icon aye assistant ka or page khuly jesy dusri apps MN
ai assistant hota h wesy he UI b wesa ho"
= Don't show the smart-fill box inline in the visit form. There should be an
assistant icon somewhere on the side; tapping it opens a page, like AI assistants
in other apps; the UI should be like that too.

## Confirmed from the screenshot
- v2.2.36 IS installed on his phone (smart-fill box renders on Edit visit).
- Live AI test result (deploy + secret + actual AI reply) still NOT reported by him.

## Proposed design (mockup shown for approval BEFORE building — standing preview rule)
1. REMOVE the inline "Patient condition — AI smart-fill" box + "Fill with AI" button
   from New Visit / Edit Visit.
2. Floating assistant button (FAB): circular green button with sparkle/AI icon,
   bottom-right, above the bottom nav on mobile (bottom-right on desktop too).
   Global — visible on all screens.
3. Tap → AI Assistant page (the existing chat, polished to a modern assistant look:
   clean chat UI, welcome, suggestion chips, input bar at bottom).
4. Context-aware smart-fill: when opened from a New/Edit Visit form, the chat shows
   the visit context (chip "Filling visit RX-00003"); user types the condition in
   the chat (Roman Urdu/Urdu/English); AI parses and fills the form fields; a
   "Back to visit" action returns to the form with fields filled.
5. The confirm-before-write rule still applies to all AI data changes (chat actions);
   smart-fill still only fills the form, nothing saves until the visit saves.

## Status
- Mockup generated and shown 2026-11-17 ~10:3x. **APPROVED by him (thumbs-up)** — build authorized.
- **DELIVERED 2026-11-17 ~11:06 (APK ONLY, vc39)**: `~/workspace/your_files/NAHC-Clinic-2.2.37.apk` (7,844,998 bytes, SHA-256 `2c0b7e998e4cbbac19a5d38fbb29559daf88698bd9dccfe4728ced520f3a1223`), bundle `index-BLsxVh51.js`. aapt2: com.nahc.clinic vc39 / 2.2.37; apksigner VERIFIED; no sw.js in APK; bundle has 2.2.37 + FAB markers, no key leakage (generativelanguage ×0, GEMINI_API_KEY ×0, AIza ×0), no "Fill with AI" / "alg-smartfill".
- **Edge Function NOT touched — no re-deploy needed** (same parse-visit mode, same `gemini-assistant` function). Tests pin the function file at v2.2.36.

## What was built
- Inline smart-fill box REMOVED from the visit form (box JSX, Fill with AI button, condition state, `.alg-smartfill` CSS — all gone).
- Global floating assistant FAB: circular dark green #14432c, white filled sparkle icon, 56px, fixed bottom-right; mobile 12px above the 62px bottom nav (bottom calc(74px + safe-area)), desktop 24px/24px. Hidden on the assistant page itself + never on login. Haptics wired. Content bottom padding raised so nothing is permanently covered (mobile 9rem, desktop 6rem).
- FAB opens the existing AI Assistant chat (More-menu entry kept). Context rides the nav entry (`ALGNavState.assistantFill`, applied in the same commit as the page): chip "Filling visit RX-00003" / "Filling new visit" with a × that leaves fill mode. Fill-mode UI: condition placeholder, attach hidden, fill empty state with a Roman Urdu example. Chat polish (in-system): pill input, circular send/attach, pill chips, 16px bubble radius. No version footer anywhere.
- Fill from chat: same v2.2.36 rules (only stated fields; age/gender into EMPTY patient fields only, held for the register form when no patient is selected — new key `nahClinicPendingPatientFill_v1`, cleared on logout); nothing saves until the visit saves. Chat confirms ("Done — the visit form is filled (…fields…). Check it before saving.") + "Back to visit" button (session state, not stored in history). The draft is the source of truth — the fill applies to the live draft, and the DRAFT's patientId wins over the context's.
- Deliberate: the in-app ← arrow from the assistant still pops the More tab's stack; "Back to visit" is the designed return path. Single-draft caveat (pre-existing, documented in code): the draft key holds ONE visit, so a stored draft for a different visit is replaced — consistent with the form's own unmount save, NOT fixed here.

## Verification (all headless, FRESH Chrome profile per run, mocked Edge Function)
- **Unit tests: 985/985 (48 files)** — 951 baseline + 34 new in `src/tests/ALGV2237.test.ts` (chip label, draft-apply, pending fill, nav context, source-scan wiring, version pins). tsc clean.
- **Headless: 47/47 checks** (`v2237/verify-v2237.mjs`, run 6, bundle index-BLsxVh51.js asserted fresh): FAB 56×56 dark green, 12px above the nav, hidden on the assistant page; inline box gone; FAB from Dashboard = general chat (no chip, 4 suggestions, attach); FAB from New visit = "Filling new visit" chip; Roman Urdu "45 saal ka aadmi, pait mein dard, BP 140/90, sugar 180" → parse-visit request → confirmation + Back to visit → form fields filled, doctor's typed symptoms intact, age 45 / gender Male applied to the patient, no prescription saved; chip × → general chat, Q&A fills nothing; edit RX-0003 → "Filling visit RX-0003" chip → English condition fills the edit's draft; offline in fill mode → banner + friendly message, no crash; desktop FAB bottom-right (24px, scrollbar-adjusted), nav hidden.
- **Regressions hold**: diet exactly 1 A5 page (`diet-check.mjs`); 12-med Rx single print A5 = 1 page; double-sided A5 exactly 2 pages EN + UR; bill rows 10/11/12 print in full; single print A4 = 1 A4 page; A4/A5 picker works.
- **Renders read by Muse**: fab-dashboard, fab-visit, fab-desktop, asst-general, asst-fillchip, asst-fillchip-edit, filled-form (all in `~/workspace/clinic-software/v2237/`).

## Bugs caught by the headless runs (both fixed in this build)
1. **Nav dedupe swallowed the fill context (REAL BUG)**: `sameFill(undefined, {all-undefined})` returned true, so when the More tab already had a general assistant entry on top, opening from a new visit (context all-undefined — the patient is picked IN the form, not via `startVisit`) was a no-op and the chip never appeared. Fix: `sameFill` now treats presence as significant — a defined context object ≠ no context. +2 unit tests pin it (empty context ≠ general; push over a general entry and back).
2. **Duplicated hint in fill mode (render-read catch)**: the fill-mode hint paragraph + the fill-mode empty state said nearly the same thing, stacked. Fix: the hint shows only once messages exist (reminder role); with an empty chat the empty state carries it. Pinned by a headless check (instruction appears exactly once).
- Two more failures were SCRIPT bugs, not app bugs: the offline send appends only the assistant error (+1 message, not +2 — the user message is never echoed offline), and the desktop FAB right-edge must allow for the 15px scrollbar (1366−15−24=1327).

## Still pending (his side)
- On-device confirmation of v2.2.37 (install-over + data intact; FAB feel + position on his OPPO; live fill with the REAL Edge Function — the deploy click + live AI test from v2.2.35/36 are still unconfirmed).
- His live AI test result (deploy + secret + actual AI reply) still NOT reported by him.
