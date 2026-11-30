# v2.2.41 — pending notes (started 2026-11-17 ~15:19)

## 1. LIVE TEST — 503 AGAIN + SIDE CHATS ASK (2026-11-17 ~15:17–15:19)
Screenshots: `~/workspace/user/files/72284_4_cors.jpg` (Aria chat, 3:17),
`72287_1_drun.jpg` + `72286_2_4jdx.jpg` + `72285_3_hmzn.jpg` (Muse app UI:
sidebar chat list, TABS/SPACES/CHANNELS/SIDE CHATS menu, main chat screen).
His words: "Ye issue h Usk elawa side chat ka option b chahye taky har patient
ki ALG ho sky history nikl sky or main chat b ho mny tumn hzaar bar bol dia
mjhy har chez tumhary Jese chahye ab MN ss bhjta hun mjhy vo sab chahye".

## 2. THE 503 — DIAGNOSIS (verified by Muse, do not re-litigate)
- Screenshot shows "Aria could not answer: This model is currently
  experiencing high demand..." — the 2.2.36 function says "The AI could not
  answer:", the 2.2.38+ function says "Aria could not answer:" (grep-verified
  in both files). SO THE DEPLOYED FUNCTION IS 2.2.38+ WITH THE FALLBACK
  (shouldFallback on 503). The error still reached him because the fallback
  model (gemini-3.5-flash-lite) was ALSO overloaded at 15:17 — both Gemini
  models busy. (His message that failed: "Uzair ki baqi chezen b fill kro Jo
  Jo us report Sy mil skta h" + KUB photo.)
- FIX (app-side, NO function change — the 2.2.40 proxy forwards whatever model
  the app sends): app-side MODEL CHAIN of 3+ models (verify IDs by web search;
  known-good gemini-3.8-flash + gemini-3.5-flash-lite + 1–2 more), advancing on
  503/429/404/timeout; plain-words message when ALL fail ("Aria can't answer
  right now — all of Gemini's models are busy..."), never the raw Gemini text.

## 3. SIDE CHATS PER PATIENT + MAIN CHAT (Muse-like)
- Thread list (from a "Chats" button in the Aria header), Muse-sidebar style:
  "Main chat" on top + one entry per patient chat (name + code, last-message
  preview + time).
- Main chat = current general chat; EXISTING history migrates into it (do NOT
  wipe).
- Patient chat: "New chat" → pick patient → thread linked to them; snapshot
  SCOPED to that patient (visits, Rx history, reports). Entry from the patient
  record too if easy.
- Per-thread state: own history (local, cap 50 each, never synced), own
  attached file, own fill context. FAB opens the LAST USED thread.
- Delete thread (confirm; deletes only that thread's local history, never
  clinic data). Auto-named threads, no manual rename.

## 4. GOOD NEWS FROM THE SAME SCREENSHOTS (live confirmations)
- v2.2.39 IS installed on his phone (full-screen chat, sparkle icon, "still
  attached" row all visible).
- Aria ADDED A PATIENT live: "Done: Added Uzair — NHC-104" (add-patient +
  confirm flow work on-device).
- Report impression extraction worked (English text at the top of the chat).
- Deployed function is 2.2.38+ (Aria wording) — he DID deploy a newer function
  at some point. Whether the 2.2.40 proxy is deployed yet: UNCONFIRMED.

## 5. STATUS
- v2.2.41 BUILD RUNNING (builder spawned ~15:19). APK ONLY, NO function file
  (2.2.40 proxy unchanged). vc43.

## 6. BUILD PLAN (builder, 2026-11-17)
- MODEL CHAIN (verified by web search, Nov 2026): pair 1 gemini-3.8-flash +
  gemini-3.5-flash-lite (existing constants — the proxy tries both inside one
  call); pair 2 gemini-3.6-flash + gemini-3.1-flash-lite. 4 models, max 2
  proxy calls per user message, alternating Flash/Lite across capacity pools.
  Classification from the RAW error (status + function body): 429 retryable;
  502 retryable UNLESS 'Gemini rejected' (400/401/403) or 'GEMINI_API_KEY'
  (config); 404 function / 401 login / network NOT retryable. Chain lives in
  algInvokeAriaProxy, so chat + parse-visit + parhez all get it.
  Sources: gemini-3.8-flash stable/free (federicocalo.dev 13 Nov 2026,
  lilachbullock.com 16 Nov 2026, chatbotdaily.com 1 Nov 2026);
  gemini-3.6-flash stable/free, "previous-generation Flash", still supported
  (lilachbullock.com, chatbotdaily.com, polarison.com verified 16 Nov 2026);
  gemini-3.5-flash-lite stable/free (all sources); gemini-3.1-flash-lite
  stable/free, shutdown possible from 7 May 2027 (federicocalo.dev,
  aitopup.io) — last resort only. NOT used: gemini-2.5-flash/pro (deprecated
  2 Nov 2026), gemini-3.7-flash (deprecated 8 Oct 2026), gemini-4-argon/carbon
  (paid only), gemini-4-hydrogen (stable 12 Nov 2026, only 5 days old).
- PLAIN-WORDS OVERLOAD MESSAGE when all models fail: "Aria can't answer
  right now — all of Gemini's models are busy. Please try again in a little
  while." Other mappings unchanged.
- THREADS: new key nahClinicAssistantThreads_v1 { threads, lastUsedId };
  thread = { id, patientId?, messages (cap 50), lastFile, updatedAt };
  patient thread id `patient:<patientId>` (deterministic, one per patient).
  Migration from the old single-chat keys on first load (old keys removed
  after). Quota overflow strips file data, keeps messages. Threads key added
  to ALG_LOCAL_DATA_KEYS (logout clears it).
- Patient-scoped snapshot: algAssistantContext(db, query, patientId?) adds a
  `patient` section (visits, Rx history, readings, appointments) + PATIENT
  CHAT paragraph in the chat prompt ("is ka/is ki" = them).
- Patient-profile entry: nav entry assistantPatientId (same pattern as
  assistantFill) + "Chat with Aria" button on the profile.
- Fill: belongs to the thread it opened in (the visit's patient thread, or
  Main chat for a new visit with no patient); the chip shows only there.

## 7. BUILD RECORD — v2.2.41 DELIVERED 2026-11-17 ~10:52 PKT (APK ONLY)
- Unit tests: **1,127/1,127 pass** (1080 baseline + 47 new in
  `src/tests/ALGV2241.test.ts`: chain order + advance-on-503/429/404/timeout +
  stop-at-end; overload message mapping; classifier incl. body-read-once;
  thread create/ensure/delete/touch; per-thread isolation; migration
  incl. corrupt record + missing Main chat; quota overflow; preview/time;
  patient-scoped snapshot; wiring source checks; version pins). tsc clean.
  NOTE: ALGV2236's persistent-429 case now expects the plain overload
  message (deliberate v2.2.41 behaviour change); the raw 429 mapping itself
  is unchanged and still tested in ALGV2238. The canonical Edge Function file
  is UNCHANGED (still v2.2.40, line 5) — NO function file in this version.
- Headless (fresh Chrome profile per run, mocked proxy, auto-accept dialogs):
  **run 5 = 121/121 checks pass** (`verify-run5.log`, bundle
  `index-ykn382wD.js`). Runs 1–4: run 1 crashed at phase E (FAB/draft bug,
  fixed — see below); run 2 crashed at N.3 (50-message cap, wait-on-count
  fixed to wait-on-text); run 3 = 119/121 (two T.4 harness bugs — Main chat
  legitimately carries the migrated file); run 4 = 121/121 (pre-CSS-fix).
  Diet check: PASS — exactly 1 A5 page (`diet-dt_diabetes.pdf`, MediaBox
  [0 0 419.53 595.28]). Regressions verified in the harness: 12-med Rx 1
  page, double-sided exactly 2 pages EN+UR, bill rows 10/11/12, A4/A5 picker,
  2.2.39 full-screen chat + input 8px above nav at 390×844 AND 393×873.
- REAL BUG FOUND + FIXED in headless run 1: the FAB's `openAssistant` read
  the visit's patient from the NAVIGATION target (`visit.patientId`) — but
  when the doctor opens New Visit from the tab and picks the patient IN the
  form, the nav target has no patientId, so the fill opened in Main chat
  instead of the patient's thread. FIX: `openAssistant` now falls back to
  the Rx DRAFT (`algLoadRxDraft` + `algDraftMatches` — only a draft
  belonging to THIS visit counts; an edit draft never leaks into a new
  visit): `patientId: visit.patientId ?? draftPatient`. Pinned by a unit
  test.
- HEADER CROWDING FIX (after run 4 renders): at 390px with Large text ON,
  the patient name truncated to "M..." and "NHC-104" + "Clear chat" wrapped.
  Fix (mobile ≤900px): Chats button icon-only, title 1.15rem, header gaps
  12px→8px, Clear chat nowrap 0.9rem, subtitle nowrap+ellipsis. Run 5
  re-verified 121/121; renders re-read — header now reads "Muham…" +
  "NHC-104" on one line with single-line "Clear chat" (name truncation is
  by design at this width; first name + code stay identifiable).
- Renders read (all run 5, `~/workspace/clinic-software/v2241/`):
  `aria-threads-list.png` (Main chat row + sparkle icon + preview + time +
  "New chat"), `aria-patient-chat.png` (patient thread, fixed header,
  scoped answer), `aria-chat-empty.png` (Main chat centered empty state +
  4 chips), `aria-chat-tall.png` (393×873, input pinned above nav),
  `aria-thread-fill.png` ("Filling new visit" chip in the patient thread +
  fill exchange + "Back to visit"), `aria-report.png`, `aria-fab-icon.png`,
  `aria-fab-desktop.png`.
- APK: `~/workspace/your_files/NAHC-Clinic-2.2.41.apk` — **7,857,286 bytes,
  SHA-256 `7dc2905ca1f849699c9f7755336b6449260d4b3ab2b0b889a801599715f0043a`**,
  bundle `index-ykn382wD.js` (1,485.65 kB). aapt2: com.nahc.clinic vc43 /
  2.2.41. apksigner VERIFIED. Bundle markers: "2.2.41" ×3, "Aria" ×40,
  gemini-3.8-flash / gemini-3.5-flash-lite / gemini-3.6-flash /
  gemini-3.1-flash-lite ×1 each; "AI Assistant" ×0, generativelanguage ×0,
  GEMINI_API_KEY ×0, AIza ×0; no sw.js. dist → assets synced BEFORE
  build.sh (staged copy had the stale v2.2.40 bundle `index-Dgh3uQqC.js`).
- NOT verified (needs his phone): the 4-model chain against REAL Gemini
  overload (mock proves the chain logic, not live capacity); threads +
  migration on his real history; the 2.2.40 proxy still needs deploying
  ONCE if he hasn't (the app keeps working against the old function until
  then — the chain harmlessly retries the same two models there).
- KNOWN LIMIT: gemini-3.1-flash-lite (last-resort model) may be retired
  from 7 May 2027 — if retired, the proxy 404s and the chain just ends; a
  future version can swap it.
