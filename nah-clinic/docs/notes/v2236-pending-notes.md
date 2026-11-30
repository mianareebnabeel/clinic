# Pending changes for the next clinic app version (v2.2.36) — editable Rx lines + AI smart-fill for visits

v2.2.35 DELIVERED 2026-11-17 ~06:58 (900/900, vc37, APK ONLY).
v2.2.35 exe NOT built (blocked on his confirmation; APK-only standing rule).

Reported by the user in THIS chat 2026-11-17 ~07:00, his words:
"Usk elawa medicine JB prescription MN add ho jaye to edit krny ka
option aye or Jo ai h na usko Sara Kuch hinglish urdu English jesy b
patient ki condition likhi jaye to vo diagnosis or patient complain
khudi fill krdy English MN convert krk agr age likhy to age fill krdy
mtlb sab Kuch change kr sky quickly".

## Item 1 — EDITABLE PRESCRIPTION LINES
In the prescription builder (New Visit + Edit Visit), each added
medicine line gets an EDIT option (tap the line or an edit button) that
opens an editor for that line's dose, frequency, timing, quantity,
potency/size (whatever applies to the line's form). Save updates the
line IN PLACE (order preserved); Cancel leaves it unchanged. Reorder
(↑/↓) + remove unchanged. No more remove-and-re-add to fix a dose.
Verify headless: add 3 lines, edit the middle line's dose + qty,
confirm the line updates in place, order unchanged, printed Rx
reflects the edit.

## Item 2 — AI SMART-FILL FOR THE VISIT FORM
New Visit form (shared with Edit Visit): a dedicated free-text box
("Patient condition" — accepts Roman Urdu/Hinglish, Urdu script, or
English) + a "Fill with AI" button. The AI parses the text and fills
the form fields, converting to ENGLISH:
- complaint (EN), diagnosis (EN — HIS STYLE: short, professional
  medical terms, no dashes, one neat clean final sentence),
- age (if stated), gender (if stated), vitals (BP/pulse/temp/weight/
  SpO2/sugar if stated), history (EN, if stated), symptoms (EN, if
  stated).
- Fill ONLY what the text states — NEVER invent. Fill/overwrite the
  form fields from the parsed result and show a short note of what
  was filled; the user reviews everything in the editable form and
  nothing saves until the visit is saved (the form IS the review
  step — consistent with the confirm-before-change guardrail).
- Needs internet + clinic login (same as the assistant); offline
  shows the same friendly message.
EDGE FUNCTION UPDATE: add a "parse-visit" mode (new system prompt +
JSON output schema) to the SAME function. Update the canonical file
`~/workspace/clinic-software/v2235/gemini-assistant/index.ts` IN
PLACE (bump its internal version comment) — do NOT fork a second
copy. Add an "Updating" section to DEPLOY.md (open the function →
Code tab → paste new file → Deploy updates). The user must RE-DEPLOY
after this version (delivery will use versioned filenames).
Model: same gemini-3.8-flash.
Verify headless (mocked function responses): Roman Urdu condition →
fields fill correctly; Urdu-script condition → fields fill; English
condition → fields fill; missing fields stay absent; no invented
values. Re-check fit-to-page (12-med Rx = 1 page) + diet 1 page.

## Item 3 — FULL-INTEGRATION REVIEW (added 2026-11-17 ~07:02, his
words: "Ai full integrated hona chahye koi issue ni chahye mjhy har
angle Sy dekho or socho"). Review the WHOLE AI surface (Phase 1 chat
+ smart-fill) from every angle; fix anything found: (1) all AI paths
through the same function, consistent errors; (2) offline friendly
everywhere, no stuck UI; (3) not-logged-in/expired friendly; (4)
function-not-deployed friendly; (5) missing/wrong secret surfaced
clearly; (6) Gemini errors (429/timeout) friendly, UI never stuck;
(7) malformed AI output handled, never crashes/writes bad data;
(8) confirm rule everywhere (chat preview dialog, smart-fill form —
verify nothing auto-saves); (9) all AI writes via validated services
(duplicates/invalid rejected); (10) no key leakage re-verified;
(11) calls never block UI, thinking indicators; (12) CHAT HISTORY
PERSISTED locally per-device (localStorage, NOT synced — fixes the
Phase 1 limit without a db/sync change); (13) Edge Function smoke
tests for ALL modes + error paths + CORS + JWT; (14) regression
(diet 1 page, fit-to-page, print, sync); (15) Q&A grounded in the
snapshot only, no invented data. Report as a checklist; live Gemini
calls cannot be verified here (his key) — say so, do not claim it.

## Item 4 — MEDICAL REPORT READING (added 2026-11-17 ~07:04, his
words: "document prhny Sy Murad Mera reports b hn vo identify kry ga
kia issues hn"). The document upload must handle lab/medical reports,
not just medicine lists. The AI detects the document type: REPORT
(lab, blood test, ultrasound/X-ray report) → read all values, compare
EACH against the report's OWN printed reference range, list abnormal
findings in plain words (value, printed range, high/low) + written
findings/impression, shown as a chat summary. MEDICINE LIST → existing
extraction, unchanged. RULES: report ONLY what is on the paper (never
invent values, never guess a missing range); NO diagnosis, NO
treatment suggestions — it identifies the issues, the doctor decides.
Unreadable photo → graceful "unreadable" + ask for a clearer photo.
Edge Function: extend document mode with report detection + report
prompt + structured findings output. Tests + headless verification
(mocked) for reports. FUTURE IDEA (not building now): report
findings → visit diagnosis integration.

## Notes
- Version: 2.2.36, versionCode 38. Deliverables: APK ONLY (standing
  rule; exe only if he confirms — if he does, it is the 2.2.36 exe
  with the fixed NSIS config).
- Do NOT touch nah-clinic-desktop/.
- Chrome in this VM needs the Hatch WebGL domain policy flags to
  start — exact switches + SHA are recorded in the v2233 notes.

## BUILD RECORD — v2.2.36 DELIVERED 2026-11-17 (APK ONLY)
Tests **951/951** (900 baseline + 51 new in `ALGV2236.test.ts`), tsc clean.
Edge Function smoke tests **22/22** (`v2235/smoke-test.mjs`, 13 old + 9 new).
Headless **46/46** (`v2236/verify-v2236.mjs`, fresh Chrome profile, mocked
function via CDP Fetch interception). Diet still exactly **1 A5 page**.
APK `~/workspace/your_files/NAHC-Clinic-2.2.36.apk` (7,840,902 bytes,
SHA-256 `621c752427557620…`), aapt2 com.nahc.clinic vc38 / 2.2.36,
apksigner VERIFIED v3, 1 signer; bundle `index-PUniW0iv.js` (the exact
bundle verified headless) contains "2.2.36" ×1, "parse-visit" ×1,
"gemini-assistant" ×1; generativelanguage ×0, GEMINI_API_KEY ×0, AIza ×0;
no sw.js. Exe NOT built (APK-only standing rule).

### What changed
- **Item 1 — editable lines** (`algEditRxItem` in ALGPrescriptionService;
  editor dialog in ALGNewVisit): every builder line has an Edit button;
  dose/frequency/timing/quantity/potency-or-size edit in place, order
  preserved, qty re-prices (qty × unit); Cancel leaves the line alone;
  Escape/backdrop-click close. Verified headless: 3 lines, middle line
  dose 5→7 Drops + qty 1→3, Rs 1,350, order unchanged, saved visit's
  PRINTED Rx shows "7 Drops" + "Nux Vomica × 3".
- **Item 2 — smart-fill** (new `ALGSmartFillService.ts`; box at the top
  of the New Visit form): Roman Urdu / Urdu-script / English condition
  → English complaint/diagnosis (his style: short, professional, no
  dashes, one sentence)/symptoms/history/vitals; fill only what the
  text states, malformed values dropped field by field. Age/gender go
  onto the selected patient ONLY into EMPTY fields (already-set fields
  are skipped and the note says so); with no patient selected they are
  held for the register-patient form. The form IS the review step —
  headless-proven: no prescription saved by a fill. Offline disables
  Fill with the shared offline message; 404 / missing-key body /
  malformed reply all show friendly errors, UI never stuck.
- **Item 3 — full-integration review**: chat history now PERSISTS
  locally per-device (`nahClinicAssistantChat_v1`, cap 50, never
  synced) with a Clear chat button; the Edge Function's own error body
  is read and surfaced (a missing key names the secret); Gemini calls
  time out at 45 s (env `GEMINI_TIMEOUT_MS`) → friendly "took too long";
  thinking indicators on both AI paths. **REAL BUG FOUND + FIXED by
  reading the renders**: the page-in animation (`alg-page-in … both`)
  left a permanent identity transform on every screen section, which
  broke `position: fixed` for ALL dialogs — on a scrolled page the edit
  dialog's buttons sat below the viewport (backdrop 4094px tall).
  Fix: fill mode `both` → `backwards` (entrance identical, transform
  gone after it ends) + `.alg-dialog` max-height `calc(100dvh - 2rem)`
  with internal scroll. Pinned by 2 unit tests + a headless
  viewport-rect check (dialog top 36 / bottom 808 in an 844px viewport
  at scrollY 1444). This fix also heals the assistant confirm dialog
  and the print picker on scrolled pages.
- **Item 4 — report reading**: chat prompt detects the document type;
  REPORT → structured `report` object (abnormal findings only, each
  against its OWN printed range, HIGH/LOW badges; values without a
  printed range go to `noRange`, never flagged; impression copied from
  the paper; unreadable → graceful clearer-photo message). The app
  validates every finding before showing one. NO diagnosis, NO
  treatment — the AI identifies issues, the doctor decides. Verified
  headless (mocked): findings + impression shown, all-normal → "within
  their printed ranges", unreadable handled, medicine lists unchanged
  (no report block).
- **Edge Function** (canonical `v2235/gemini-assistant/index.ts`,
  updated IN PLACE, 17,246 bytes): parse-visit mode + report reading
  + timeout + shared error mapping; model stays gemini-3.8-flash
  (fallback gemini-3.5-flash-lite). DEPLOY.md updated (v2.2.36 title +
  "Updating" section). **THE USER MUST RE-DEPLOY the function** (Code
  tab → paste new file → Deploy updates; the secret stays, no re-add).
  Delivery uses versioned filenames for the function + guide.

### Full-integration review checklist (item 3)
1. Same function, consistent errors — PASS (chat + parse-visit, one
   error path via `algAssistantErrorText`).
2. Offline friendly everywhere — PASS (chat banner + disabled send;
   smart-fill disabled + hint; headless-verified both).
3. Not-logged-in/expired — PASS (401 → "login has expired"; unit +
   headless error paths; live JWT behaviour is Supabase-platform, not
   testable here).
4. Function not deployed — PASS (404 → "not set up yet", headless).
5. Missing/wrong secret — PASS (function body surfaced, names the
   secret; headless + unit).
6. Gemini errors — PASS (429 friendly, timeout 45 s → friendly 502;
   smoke-tested; UI never stuck — headless).
7. Malformed AI output — PASS (parsers drop bad fields, never crash,
   never write bad data; unit + headless).
8. Confirm rule — PASS (chat preview dialog; smart-fill form review;
   headless-proven nothing auto-saves; age/gender patient fill is the
   one deliberate exception — empty fields only, named in the note).
9. Validated writes — PASS (all AI writes via existing services;
   duplicates/invalid rejected — v2.2.35 tests still passing).
10. No key leakage — PASS (bundle + APK grep ×0 ×3; source-scan test).
11. Non-blocking calls + thinking indicators — PASS ("Filling…" /
    thinking bubble; headless).
12. Chat history persisted — FIXED (localStorage, per-device, cap 50,
    Clear chat; headless-verified across navigation).
13. Edge Function smoke tests — PASS (22/22: chat + parse-visit +
    report envelopes + timeout + CORS + error paths; JWT ON is a
    Dashboard setting, verified by inspection not by test).
14. Regression — PASS (diet 1 A5 page; 12-med Rx 1 A5 page;
    double-sided exactly 2 A5 pages; print + fit-to-page + bill
    numbers 10/11/12 all re-verified; sync paths untouched).
15. Q&A grounding — PASS by construction (snapshot-only prompt +
    compact context; live grounding needs his key — NOT verified live).
+ Report reading — PASS (mocked headless + unit; live report reading
  needs his key — NOT verified live).
+ Dialog viewport bug — FOUND + FIXED (see above).

### Cannot be verified here (his key / his devices)
- Live Gemini calls (chat, smart-fill, report reading) — needs the
  deployed function + his GEMINI_API_KEY secret.
- JWT verification end to end — needs the clinic login user to exist
  (still pending from v2.2.35).
- On-device install-over + data intact; real printed Rx; dialog feel
  on his OPPO.
- The tab-nav click is occasionally swallowed right after a dialog
  closes in headless Chrome (needed a retry in the harness twice) —
  harness-only timing so far, not reproduced as an app bug; watch for
  it if he reports a missed tap.

### Harness notes (for the next builder)
- Fresh Chrome profile per run is MANDATORY — the service worker
  served the previous build's CSS from the old profile even after a
  rebuild (the dialog fix "didn't work" until a fresh profile).
- The v2236 seed has no syrup-form medicine — the harness adds Ashoka
  Syrup in-script (v2231 pattern); full-seed.json itself is unchanged.
- `save()` stays on the New Visit page (shows the saved Rx in place)
  — await the save on the db, not on navigation.
- The printed qty suffix rides on the NAME ("Nux Vomica × 3") unless
  hideNames is on, when it rides on the code ("NAH-1132 × 2").
- The smart-fill note/error use the generic `.alg-ok` / `.alg-err`
  classes inside `.alg-smartfill` (no dedicated classes).
- Never `pkill -f` a pattern that appears in the exec command itself —
  it kills the exec shell; kill by port-PID instead.
