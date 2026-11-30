# v2.2.44 — pending notes (started 2026-11-18 ~17:45)

## 1. USER PASTED A 5-ITEM FIX SPEC (from another AI — he was shopping for AI
help in the main chat: "mjhy ye sb paste krk ai dhunda ha apny lye")
Muse evaluated each item against verified project facts. Items 3 + 5 are
genuine improvements (BUILDING in v2.2.44). Items 1, 2, 4 are NOT applied as
written — each would be a regression or is already done better. He was told
the reasons plainly in the reply.

## 2. ITEM 1 — REJECTED: primary gemini-2.5-flash + retry + fallback to
2.5-flash-lite
- gemini-2.5-flash is DEPRECATED per Google's official docs (API access
  limited to existing users; from 1 Dec 2026 ALL requests auto-route to
  gemini-3.5-flash-lite). Switching the primary to it would be a downgrade.
- Retry + fallback ALREADY EXIST and are stronger: app-side chain of 4 Gemini
  models (3.8-flash + 3.5-lite, then 3.6-flash + 3.1-lite) + Muse via
  OpenRouter as final fallback; the function also retries on 429/503/504/404.
- The 2s retry delay is not added: the chain advances to a DIFFERENT model,
  so waiting would only slow failures down.

## 3. ITEM 2 — REJECTED: clear the attached file on send, remove "still
attached"
- Carry-forward is a DELIBERATE feature built in v2.2.39 at HIS OWN request —
  his follow-ups ("is ki baqi chezen btao") failed without the report
  attached. Removing it would re-break follow-ups. The spec's author didn't
  know that history.
- The spec's underlying concern (re-upload cost per message) is addressed by
  the tighter compression in this version (item 3): the carried file is the
  compressed copy, now ≤250 KB.
- Offered: if he still wants it gone (e.g. auto-clear after the next
  message), say so.

## 4. ITEM 4 — REJECTED: 60s frontend timeout (+ try/catch + CORS)
- try/catch + CORS ALREADY in the function (verified: OPTIONS preflight 200
  with CORS headers; the 502s were the function's OWN timeout responses, not
  unhandled crashes).
- A 60s frontend timeout would BREAK the chain: worst case is ~2 minutes (up
  to 3 proxy calls × 45s per-attempt timeout when models are slow). A 60s cap
  would kill the chain mid-flight, before Muse ever gets tried.

## 5. ITEM 5 — BUILDING: Doctor Mode system prompt
"You are Aria, the clinical AI assistant for Dr. Muhammad Nabeel Ashraf at
Naseem Ashraf Homeopathic Clinic. The user is always the doctor, never a
patient. Never advise the user to consult a doctor. Directly extract all
clinical findings, exact measurements (e.g., stone size, location), and
medical details in the language requested (Urdu, Hinglish, or English), while
keeping the preview-before-save rule active."
- Applied to the main chat system prompt (+ parse-visit where relevant).
  Prompts live in the app (ALGAriaPrompts.ts) — NO function change.
- ALL "consult a doctor / consult your doctor / see a doctor / doctor se
  consult" phrasing removed from prompts + reply templates (grep-verified).
  DISTINCTION: "doctor verify kar lein" (addressing HIM as the doctor — the
  parhez marking) STAYS; "doctor se consult karein" (telling him to see a
  doctor) GOES.
- No-treatment-suggestions rule KEPT (extraction ≠ prescribing; the doctor
  decides treatment). Confirm-before-save KEPT. Lab range logic KEPT.
- WORDING DECISION (builder): the spec's sentence "Never advise the user
  to consult a doctor" CONTAINS the substring "consult a doctor" — which
  the guard test + bundle check require to be ×0 (a prohibition is not
  advice, but a naive grep cannot tell them apart, and verification greps
  the bundle). The prohibition is therefore worded WITHOUT the forbidden
  substrings: "Never tell him to go to a doctor or seek another doctor's
  opinion — he IS the doctor." Same force, and the ×0 guard stays
  meaningful. The identity + extraction sentences are verbatim from the
  spec. (Verified: NO "consult a doctor" phrasing existed in the current
  source at all — every prior "consult" hit was "consultation fee".)

## 6. ITEM 3 — BUILDING (improved): size-targeted image compression
Spec wanted fixed 1024px/0.75 under 250KB; a fixed 1024px could hurt dense
report text. Implemented as a SIZE TARGET: 1600px/0.85 → if still >250 KB,
1280px/0.80 → if still >250 KB, 1024px/0.75; stop as soon as ≤250 KB; never
below 1024px. Small photos keep full quality; large photos guaranteed a small
payload. 5 MB cap on the original stays. PDFs untouched. "Preparing photo…"
state stays. Downscaled-once-and-reused stays.

## 7. STATUS
- v2.2.44 DELIVERED 2026-11-18 ~18:00 PKT. APK ONLY, NO function file.
  vc46. Scope: Doctor Mode prompt + size-targeted compression only.
  His 3 steps for v2.2.43 (OpenRouter secret, re-deploy 2.2.43 function,
  check credits) are STILL OPEN — unchanged by this version.

## 8. BUILD RECORD (v2.2.44, delivered 2026-11-18)
- Version bump: package.json + ALG_APP_VERSION + sw.js cache → 2.2.44;
  AndroidManifest vc46 / 2.2.44; 16 test files bumped (perl; the first
  pass missed the quoted android:versionCode="45" form in 14 spots).
- Doctor Mode (src/services/ALGAriaPrompts.ts): chat + parse-visit prompt
  openings rewritten with the identity ("You are Aria, the clinical AI
  assistant for Dr. Muhammad Nabeel Ashraf at Naseem Ashraf Homeopathic
  Clinic. The user is always the doctor, never a patient.") + the
  extraction sentence + preview-before-save. WORDING DECISION: the spec's
  sentence "Never advise the user to consult a doctor" CONTAINS the
  substring "consult a doctor", which the guard test + bundle check
  require to be ×0 — so the prohibition is worded WITHOUT the forbidden
  substrings: "Never tell him to go to a doctor or seek another doctor's
  opinion — he IS the doctor." Same force; the ×0 guard stays meaningful.
  Parhez prompts UNCHANGED ("doctor verify kar lein" stays — it addresses
  HIM as the doctor). No-treatment-suggestions + confirm-before-save +
  lab range logic all KEPT. Verified: NO "consult a doctor" phrasing
  existed in the source at all — every prior "consult" hit was
  "consultation fee".
- Compression (src/services/ALGAssistantService.ts): new exports
  ALG_ASSISTANT_IMAGE_TARGET_BYTES (250 KB), ALG_ASSISTANT_IMAGE_MIN_SIDE
  (1024), ALG_ASSISTANT_IMAGE_STEPS [{1600,0.85},{1280,0.8},{1024,0.75}],
  pure algPickCompressionStep(sizes, target). algReadAssistantFile: small
  photo (≤1600px AND ≤250 KB) returns the original untouched; otherwise
  loops the steps (fresh canvas draw from the ORIGINAL each step), stopping
  at the first blob ≤250 KB; last resort = last step's blob even if still
  over; any failure falls back to the original file data. PDFs untouched.
  5 MB original cap stays.
- Unit tests: 1219/1219 PASS (55 files; 1180 baseline + 39 new in
  src/tests/ALGV2244.test.ts — Doctor Mode identity/prohibition/extraction
  in chat + parse prompts; forbidden phrasings ×0 across ALL FOUR prompt
  strings, case-insensitive; parhez marking kept; compression constants +
  steps + picker + per-step sizes + 5 MB cap + PDF acceptance; base64 bound
  pin 250 KB = 341,336 chars; version pins 2.2.44 / vc46 / sw.js cache).
  tsc clean. First run was 1218/1219 (ALGV2238 prompt-opening assertion
  held the old wording) — fixed, re-run green. Old tests updated:
  ALGV2236:207 + ALGV2240:171 (parse opening) + ALGV2238:182 (chat opening).
- Web build: fresh bundle index-CC83xMGd.js (1,490.73 kB), SHA-256
  386c355e7ce3e18d6f9f101ce336fb8c7d5c99b0ed1247ad5624381209b0fde0.
  Dist bundle greps: "2.2.44" ×1; identity ×2; "never a patient" ×2;
  prohibition ×2; "consult a doctor"/"consult your doctor"/"see a
  doctor"/"doctor se consult" ×0; "doctor verify kar lein" ×1;
  "meta/muse-spark-1.3" ×1; "muse-spark-1.3-contributor" ×0;
  "AI Assistant" ×0; generativelanguage ×0; AIza ×0; OPENROUTER_API_KEY ×0.
- Headless (~/workspace/clinic-software/v2244/verify-v2244.mjs, fresh
  Chrome profile per run, mocked proxy): RUN 1 = 164/165 — the one FAIL
  was a STALE HARNESS CHECK (line 442 asserted the parse request contains
  'clinical parser', the OLD parse opening the app correctly no longer
  sends; the request DID carry the new identity). Harness fixed to assert
  'structured ENGLISH visit fields' (no app change). RUN 2 (fresh profile
  /tmp/v2244/chrome-profile2) = 165/165 PASS. New phase S: Doctor Mode in
  the live request (identity + never-a-patient + prohibition + extraction;
  NO "consult a doctor" in the live systemPrompt); compression live
  (2.1 MB photo → 330,180 base64 chars ≤ 341,336 = 250 KB, well under the
  v2.2.38 single-step 611,476 — the ladder stepped down; KUB 7/10/8 mm
  still extract; report list 4 items); carry-forward intact (follow-up
  carries the SAME compressed file, identical: true; Urdu answer with
  sizes). Regressions hold: diet exactly 1 A5 page (standalone check:
  diet-dt_diabetes.pdf, 1 page, MediaBox A5); 12-med Rx 1 page;
  double-sided exactly 2 pages EN+UR; bill rows 10/11/12; A4/A5 picker;
  threads; duplicate guard; model chain (Muse last); input 8px above nav
  at both viewports. Renders read: aria-compression, aria-chat-empty,
  aria-chat-tall, aria-muse-fallback (plus the carried-over set from
  v2.2.43 — UI unchanged in this version).
- APK: ~/workspace/your_files/NAHC-Clinic-2.2.44.apk, 7,861,382 bytes,
  SHA-256 57e60c84a16724adcc4bc04794e4b6233f02a5b9d29e65fb0a48063d3d86b801.
  aapt2: com.nahc.clinic vc46 / 2.2.44. apksigner VERIFIED v3, 1 signer.
  Bundle index-CC83xMGd.js ONLY (stale 2.2.43 index-CG42NKqE.js ABSENT;
  bundle hash in APK matches dist). Bundle markers: "2.2.44" ×1, "Aria"
  ×41, "meta/muse-spark-1.3" ×1, identity ×2, "never a patient" ×2,
  prohibition ×2, "doctor verify kar lein" ×1, "gemini-3.8-flash" ×1,
  "Filling visit" ×2; "AI Assistant" ×0, "consult a doctor" ×0,
  "consult your doctor" ×0, "see a doctor" ×0, "doctor se consult" ×0,
  "muse-spark-1.3-contributor" ×0, generativelanguage ×0,
  GEMINI_API_KEY ×0, AIza ×0, OPENROUTER_API_KEY ×0, "2.2.43" ×0.
  No sw.js in the APK. dist → assets synced (rsync --delete, minus sw.js)
  BEFORE build.sh, per the v2.2.40 lesson.
- NO function file in this version — both changes are app-side. The
  2.2.43 function file (proxy + Muse routing) is still the current one;
  his 3 steps for it remain open.
- LIVE TEST PENDING (only his phone + a real deploy can prove it): real
  Gemini/Muse answers carrying the Doctor Mode identity; a real dense
  report photo through the compression ladder; the Muse fallback (still
  needs his OpenRouter secret + the 2.2.43 function deploy + credits).
