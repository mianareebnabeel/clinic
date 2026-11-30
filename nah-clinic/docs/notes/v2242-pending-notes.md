# v2.2.42 — pending notes (started 2026-11-17 ~18:53)

## 1. USER CHALLENGE — "GEMINI IS NEVER BUSY, THE INTEGRATION MUST BE WRONG"
(~18:53, screenshot ~/workspace/user/files/72393_0_myxu.jpg, 6:52 PM). His
words (voice note, Devanagari transcription): Gemini's models are never busy —
whenever he messages in his apps this never came up; something must be wrong,
the work isn't integrated properly; in the Ahad Newspaper software Gemini
worked fine too, this never came up — why here? The screenshot: Uzair's thread
(NHC-103), "Esk lye kia prhez hona chahye btao mjhy" → Aria started the parhez
search ("Main internet par kidney stone ke patient ke liye dietary precautions
check kar raha hoon") → then the v2.2.41 plain message "Aria can't answer right
now — all of Gemini's models are busy."
- VERIFICATION BY MUSE (same turn): all four chain model IDs checked against
  GOOGLE'S OFFICIAL docs (ai.google.dev/gemini-api/docs/models, crawled
  2026-11-17 13:54 UTC): gemini-3.8-flash, gemini-3.6-flash,
  gemini-3.5-flash-lite, gemini-3.1-flash-lite are ALL real and Stable. The
  model IDs are NOT the problem. Also noted: Gemini 4 models exist now
  (carbon/argon/hydrogen); docs recommend "Gemini 4 Hydrogen or 3.5
  Flash-Lite" for new projects; gemini-2.5-flash deprecated (auto-routes to
  3.5-flash-lite from 1 Dec 2026); gemini-2.5-flash-lite NOT deprecated but
  access-limited to past users.
- DIAGNOSIS (told to him): the 503s are REAL Google-side overload, not an
  integration bug. Proof: (a) model IDs correct per Google; (b) the SAME code
  path sometimes succeeds (his own screenshots: replies at 13:36, patient
  added at 15:17, the parhez-start reply at 18:52) — a broken integration
  would fail consistently; (c) the error text is Google's verbatim 503.
  MOST LIKELY CAUSE: the FREE-tier API key (lowest priority when Gemini is
  busy). The Ahad software's Gemini setup is in his OTHER Muse account —
  Muse does NOT know its key/model, so no direct comparison is possible.
- REAL FIX OFFERED: enable billing (pay-as-you-go) on the Google Cloud
  project — paid tier gets reserved capacity + higher limits; 503s should
  largely disappear. Flash models are the cheapest; clinic volume = very
  little cost (roughly a few rupees a day — estimate, not verified pricing).
  Awaiting his yes for the steps. (Muse cannot enable billing for him — it is
  his Google Cloud account.)

## 2. DUPLICATE PATIENT SPOTTED (same screenshot)
Thread header: "Muhamm… / NHC-103" (Muhammad Uzair, original). Aria earlier
added "Uzair — NHC-104" (15:17). Almost certainly the SAME person, duplicated:
Aria created a new patient instead of finding the existing one. FIX in v2.2.42:
duplicate check on add-patient (see §3). The EXISTING NHC-103/NHC-104 pair is
his to resolve (merge/delete) — the app must NOT auto-merge or auto-delete.
Flagged to him; awaiting his call on which record to keep.

## 3. v2.2.42 SCOPE (builder spawned ~18:53, APK ONLY, no function file)
- Parhez fallback: if the Google-Search-grounded parhez call fails on ALL
  models, retry WITHOUT grounding (Aria's own knowledge) and mark the reply
  CLEARLY ("Internet check nahi ho saka, is liye apni maloomat se bata raha
  hoon — doctor verify kar lein"). Verify-then-document flow unchanged.
  Fallback ONLY for the parhez call. If ungrounded also fails on all models →
  existing plain overload message.
- Duplicate-patient check on add-patient: case-insensitive normalized match
  (full-name equality OR containment, e.g. "Uzair" vs "Muhammad Uzair") → do
  NOT create; ask the user ("Uzair naam ka patient pehle se hai — NHC-103,
  Muhammad Uzair. Kya yehi wala hai, ya naya patient hai?"). Create only if
  he confirms it is new/different. App-side (action resolver + prompt).
- v2.2.41 IS on his phone (plain overload message + patient thread UI in the
  screenshot confirm it). The 2.2.40 proxy deploy status is STILL unconfirmed.

## 4. STATUS
- v2.2.42 BUILD RUNNING (builder spawned ~18:53). vc44.
- Awaiting his answer: (a) billing/paid-tier steps — yes/no; (b) which Uzair
  record to keep (NHC-103 or NHC-104).

## 5. BUILD RECORD (builder, 2026-11-17)

### Design + implementation
**Parhez fallback** — `src/services/ALGAssistantService.ts`, `algInvokeParhezSearch`:
wraps the grounded `algInvokeAriaProxy` call in try/catch; retries ungrounded
ONLY when the caught error's message is exactly
`ALG_ARIA_ALL_MODELS_BUSY_MESSAGE` (precisely the chain-exhausted-on-retryable
case — non-retryable failures throw their friendly message immediately and must
NOT trigger the retry). The ungrounded retry goes through the full chain again
with NO tools and a new prompt constant `ALG_ARIA_PARHEZ_UNGROUNDED_SYSTEM_PROMPT`
(same structure as the grounded one but "from your own knowledge", never claims
web sources). On success, returns the marking + "\n\n" + text. If the retry
also throws all-models-busy, rethrows (component shows the existing plain
overload message). The empty-output throw ('Aria could not find the parhez')
is not the busy message, so it correctly rethrows without retrying.
- New exported `algAssistantReplyLanguage(userText): 'ur' | 'en'` — Urdu-script
  chars (U+0600–U+06FF) → 'ur'; else Roman Urdu indicator words (whole-word
  token match) → 'ur'; else 'en'. NOTE: 'parhez'/'prhez' are deliberately NOT
  indicators — the doctor uses the word in English sentences too ("What is
  the parhez for kidney stone?"), so the language comes from the sentence's
  grammar words, not the domain word.
- New exported `algParhezUngroundedMark(userText)`: 'ur' → "Internet check
  nahi ho saka (Gemini busy tha), is liye apni maloomat se bata raha hoon —
  doctor verify kar lein."; 'en' → "The internet check could not run (Gemini
  was busy), so this is from my own knowledge — please verify it before using
  it." `algInvokeParhezSearch` still returns a plain string (marking
  prepended inside) so the component is untouched for requirement 1.

**Duplicate guard** — `ALGAssistantService.ts`:
- New exported `algFindSimilarPatientByName(db, name)` — normalize (trim,
  lowercase, collapse whitespace); match on normalized equality OR one name
  containing the other where the shorter normalized name is ≥ 4 chars (so
  "Uzair" matches "Muhammad Uzair" but "Ali" does not match "Khalid"). Best
  match: exact first, else shortest name.
- `ALGAssistantPreview` gains optional `duplicate?: { existingName,
  existingCode, existingId, action }` (carries the original add_patient
  action so the component can re-resolve on confirmation).
- `resolveAddPatient(db, a, opts?: { allowDuplicatePatient?: boolean })`:
  after validation, if not allowed and a similar-name patient exists, return
  `valid: false` with `error` = the question text + the `duplicate` marker.
  The existing name+phone warning stays on the valid path (it now fires on
  the confirmed-new path — a useful second check).
- `algResolveAssistantAction(db, action, opts?)` — opts passed through to
  resolveAddPatient only.
- New exported `algDuplicateConfirmation(text): 'new' | 'same' | 'unclear'` —
  whole-word/phrase matching (new: naya/new/alag/dosra/different/create/bnao/
  'naya patient'/'add kar do'; same: yehi/yahi/wahi/same/purana/old/usi/
  'yehi wala hai'). Same-words take precedence; bare "haan" is 'unclear'.

**Component** — `src/features/ALGAssistant.tsx`: new state `pendingDuplicate:
{ threadId, action, existingName, existingCode } | null` (session state — the
question itself lives in the thread's messages). In `send`, after the user
message is appended and `setSending(true)`, BEFORE the model call: if pending
exists for this thread, run the confirmation matcher — 'new' → clear pending,
`setPreviews([algResolveAssistantAction(db, pending.action,
{ allowDuplicatePatient: true })])`, return early (normal confirm dialog
appears); 'same'/'unclear' → clear pending and proceed with the normal model
call (the model sees the question + answer in history). After the envelope
arrives, resolved previews with `duplicate` are split out — each question is
posted as an assistant chat message, `pendingDuplicate` is set from the first
marker, and the confirm dialog shows only the remaining previews. Cleared in
`clearChat` and `deleteThread` for that thread.

**Prompt** — `src/services/ALGAriaPrompts.ts`: appended to the `add_patient`
bullet in `ALG_ARIA_CHAT_SYSTEM_PROMPT`: "Before adding, check
\"patientMatches\" in the Clinic data: if a patient with the same or a very
similar name is already on file, do NOT return add_patient — ask the doctor
in \"reply\" whether it is the same patient or a new one." + new
`ALG_ARIA_PARHEZ_UNGROUNDED_SYSTEM_PROMPT`.

### Version bump (2.2.41 → 2.2.42, versionCode 43 → 44)
- `package.json` version; `ALG_APP_VERSION`; Android manifest versionCode +
  versionName; `public/sw.js` cache name `nahc-clinic-v2.2.42`; version pins
  in 14 test files (ALGV2219, ALGV2221, ALGV2222, ALGV2223, ALGV2224, ALGV2225,
  ALGV2226, ALGV2227, ALGV2235, ALGV2236, ALGV2237, ALGV2239, ALGV2240,
  ALGV2241). Desktop package stays 2.2.30 (APK-only release).
- LESSON (2026-11-17): the test-file quotes are PLAIN double quotes
  (`versionCode="43"`), not escaped — the `\"` seen in tool output is JSON
  escaping. A sed/perl pattern with `\\"` never matches them. Fixed with
  plain quotes.
- BEHAVIOR CHANGE in an old test: ALGV2235's 'a duplicate name + phone warns
  but still runs' was rewritten for v2.2.42 — same name + phone now BLOCKS
  and asks first; the warning appears only on the confirmed-new path.

### Tests (2026-11-17 ~14:05)
- New file `src/tests/ALGV2242.test.ts` — 28 tests: 8 parhez fallback
  (grounded success unmarked; busy → ungrounded marked with tools off +
  prompt swapped + chain restarted; 429 quota falls back too; both-fail →
  plain overload; 404/rejected-key/empty-output never retry; chat does NOT
  retry); 3 marking (language detection incl. 'Shanghai' whole-word check;
  mark wording UR/EN; ungrounded prompt never claims a web search); 14
  duplicate guard (matcher exact/contained/short-name/no-match/empty;
  resolver block + question + no-create; new-name creates; confirmed-new
  creates; confirmed-new still warns on name+phone; confirmation matcher
  new/same/unclear incl. bare 'haan'; prompt guidance; component wiring;
  no delete action); 3 version pins.
- **Full suite: 1,155/1,155 pass (53 files). tsc clean.** Baseline was
  1,127 + 28 new.

### Headless verification (2026-11-17 ~14:10–14:18)
- Harness copied v2241 → `~/workspace/clinic-software/v2242/` and extended
  with phases P + Q (mocked proxy via CDP Fetch interception; fresh Chrome
  profile per build; auto-accept JS dialogs; bundle freshness asserted).
- **Run 2: 143/143 checks pass** (run 1 was 142/143 — one HARNESS bug: the
  assertion used the substring 'Search the internet for' but the grounded
  prompt says 'from reliable web sources'; the app was correct).
  - P (parhez fallback): chat envelope → grounded search fails on BOTH
    pairs (2× 502 overload) → the SAME request retries UNGROUNDED (no
    tools, ungrounded prompt, chain restarted at pair 1) → the parhez
    arrives WITH the marking ("Internet check nahi ho saka (Gemini busy
    tha), is liye apni maloomat se bata raha hoon — doctor verify kar
    lein.") + the Check karo line → verify → "document bna dy" → Stone
    parhez plan created → downloads as exactly 1 A5 page.
  - Q (duplicate guard): add_patient "Uzair" while Muhammad Uzair (NHC-104)
    is on file → NO dialog, the question appears in the chat ("Uzair naam
    ka patient pehle se hai — NHC-104, Muhammad Uzair. Kya yehi wala hai,
    ya naya patient hai?"), NO new patient, question stored in Main chat
    history; "naya patient hai" → the confirm dialog appears with NO proxy
    call → Save → "Uzair — NHC-105" created + "Done:" message; a second
    add attempt → the question again (now naming NHC-105, the exact
    match) → "yehi wala hai" → the model answers, NO dialog, NO patient,
    exactly 1 proxy call; "Bilal Ahmed" (genuinely new) → normal dialog
    → Save → created.
  - Regressions all pass: diet exactly 1 A5 page (standalone diet-check
    too: diet-dt_diabetes.pdf, 1 page), 12-med Rx 1 page, double-sided
    exactly 2 pages EN+UR, bill rows 10/11/12, A4/A5 picker, threads
    (list, patient chat, Main chat, isolation, delete, FAB last-used,
    profile entry, fill thread), model chain (503→pair 2, 429→pair 2,
    404 no retry), input 8px above nav at 390×844 AND 393×873, desktop
    1366×768, KUB report with sizes, carry-forward, fill, learning,
    full actions, both-models-busy plain message.
- Renders READ: aria-parhez-fallback (marking + parhez + Check karo),
  aria-duplicate-question (the question bubble, no dialog),
  aria-chat-empty, aria-chat-tall, aria-threads-list, aria-patient-chat,
  aria-report, aria-thread-fill, aria-banner-probe.

### REAL BUG FOUND + FIXED during verification (v2.2.42, third fix)
- The aria-duplicate-question render showed the sync-failed banner at the
  top with the carried-file row BELOW the nav pill and the input bar not
  visible. PROBE (`v2242/banner-probe.mjs`): with the banner showing, the
  page was 1013px tall on an 844px viewport and the input bar sat at
  y 895–943 — OFF-SCREEN. After dismissing the banner: input at 726–774,
  8px above the nav (nav top 782).
- ROOT CAUSE (pre-existing, v2.2.39): `.alg-main.alg-main-assistant` was a
  fixed `height: 100dvh`, but the `.alg-sync-err` strip renders ABOVE
  main in the shell (in flow) — so the page grew by the strip's height
  (~169px) and the input slid below the fold. The v2.2.39 comment only
  accounted for the notice INSIDE main.
- FIX: the viewport height now lives on the content column
  (`.alg-content.alg-content-assistant { height: 100dvh; }`, class added
  in ALGLayout on the assistant page only) and main flexes into what is
  left (`height: auto; flex: 1; min-height: 0`). The strip now shrinks
  the chat instead of overflowing it. With no strip, main still gets the
  full 100dvh — unchanged.
- VERIFIED: probe after the fix — banner showing, docH 844 (no page
  scroll), input 726–774, 8px above nav; identical after dismiss.
  `aria-banner-probe.png` read: banner + centred empty state + input
  pinned. 2 more unit tests (source checks). **Full harness re-run
  (run 3) on the fixed build: 143/143, diet 1 A5 page** — no regressions.
- Test total is now **1,157/1,157** (1,127 baseline + 30 new in
  ALGV2242.test.ts). tsc clean.

### Build + delivery (2026-11-17 ~14:19)
- APK ONLY (standing rule — no exe, no function file; the 2.2.40 proxy is
  unchanged). dist → app/src/main/assets synced BEFORE build.sh (minus
  sw.js); staged bundle hash verified against dist.
- `~/workspace/your_files/NAHC-Clinic-2.2.42.apk` — 7,861,382 bytes,
  SHA-256 `646cc869d3ebcbbdfa36011bef3c25d037022a5d35cf31c6a1d787c44684a8ca`.
- aapt2: `com.nahc.clinic` vc44 / 2.2.42. apksigner VERIFIED. Bundle
  `index-C3sHP_ph.js`, SHA prefix `646adf7c3f81eff8` (matches dist —
  no stale bundle). Bundle contains "2.2.42" + "Aria" + the ungrounded
  mark + the duplicate question + `alg-content-assistant`; "AI Assistant"
  ×0; no sw.js; no key leakage (generativelanguage ×0, GEMINI_API_KEY
  ×0, AIza ×0).
- v2.2.42 DELIVERED. Live test pending (only he can test on his phone):
  the parhez fallback against real Gemini overload, the duplicate
  question on his real NHC-103/NHC-104 pair, the input bar with a sync
  banner showing. The 2.2.40 proxy deploy is still UNCONFIRMED — the app
  works against the old function until he deploys it (the fallback and
  the duplicate guard are app-side and work either way, but the proxy's
  model fallback + generic prompts need the 2.2.40 deploy).
