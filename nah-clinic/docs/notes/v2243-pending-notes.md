# v2.2.43 — pending notes (started 2026-11-17 ~19:24)

## 1. USER DECISION — OPENROUTER, ADD MUSE SPARK (~19:24)
His words: "Open router krdo mery patient ka data Etna hasas ni h" — do
OpenRouter; his patient data is not that sensitive. (Recorded in MEMORY.md as
his stated position; it authorizes the OpenRouter routing for this task.)
Context: he asked "Meta ai add krlen phir?" (~19:21); Muse verified Meta's
direct API is BLOCKED in Pakistan (Meta's Geographic Use Policy lists Pakistan
as a Restricted Territory) and offered OpenRouter as the route; he approved.

## 2. VERIFIED — meta/muse-spark-1.3 ON OPENROUTER (parent, ~19:24)
Multiple sources (tokenstat, oesnada, artificialwatch, costoftoken — all
checked 16–17 Nov 2026): OpenRouter model ID `meta/muse-spark-1.3`, Standard
tier $1.25/$4.25 per 1M tokens, 1M context, multimodal
(text+image+file+video→text), added 2026-09-02, 2 providers, ~100% uptime.
Contributor variant `meta/muse-spark-1.3-contributor` ($0.10/$0.20) EXISTS —
MUST NEVER BE USED (Meta may train on prompts/completions). Standard only.

## 3. v2.2.43 DESIGN (builder spawned ~19:24, APK + NEW function file)
- Muse via OpenRouter = FINAL fallback in the chain: Gemini pair 1
  (3.8-flash + 3.5-lite) → Gemini pair 2 (3.6-flash + 3.1-lite) → Muse
  (meta/muse-spark-1.3, single attempt). Gemini free stays primary; only
  overflow traffic is paid. Plain overload message only if ALL fail (wording
  updated to cover both providers).
- Applies to chat + smart-fill + the ungrounded parhez retry (same chain).
  GROUNDED parhez search stays Gemini-only (no grounding on OpenRouter).
- Function: routes by model name ("meta/" → OpenRouter
  https://openrouter.ai/api/v1/chat/completions, OpenAI-compatible; else Gemini
  unchanged). Translates: systemPrompt+messages → OpenAI messages; file →
  image_url data URL; JSON mode → response_format json_object; tools dropped
  for OpenRouter. NEW secret OPENROUTER_API_KEY (he adds it himself from
  openrouter.ai/keys — he has had an OpenRouter key since 2026-11-03, stored
  in Muse's Secure Vault as custom.openrouter, which NO tool can read back).
  402 → friendly credits message. Deployed function NAME stays
  `gemini-assistant` (the app invokes that exact name).
- HIS STEPS after delivery: (1) copy OpenRouter key → add OPENROUTER_API_KEY
  secret in Supabase (same place as GEMINI_API_KEY); (2) RE-DEPLOY the new
  function file (one more time — new provider, not a fix); (3) check
  OpenRouter account has credits (fallback-only use = small cost).

## 4. STATUS
- v2.2.43 DELIVERED 2026-11-17 ~19:45 (APK ONLY + function file + guide).
  vc45. See §5 for the full build record.

## 5. BUILD RECORD (v2.2.43, delivered ~19:45)
- APP CHANGES (src/): `ALGAriaPrompts.ts` — new `ALG_ARIA_MUSE_MODEL =
  'meta/muse-spark-1.3'`, `ALG_ARIA_GEMINI_CHAIN` (the two Gemini pairs),
  `ALG_ARIA_MODEL_CHAIN` = [...GEMINI_CHAIN, { model: ALG_ARIA_MUSE_MODEL }]
  with `fallbackModel` now optional (Muse is a single attempt).
  `ALGAssistantService.ts` — busy message reworded to "Aria can't answer
  right now — all of the AI models are busy. Please try again in a little
  while."; classifier exclusion changed from 'gemini rejected' to 'rejected
  the request' + added 'openrouter_api_key' exclusion (a missing-secret
  error must NOT advance the chain); `algInvokeAriaProxy` takes an optional
  `chain` param (default full chain); `algInvokeParhezSearch` passes
  `ALG_ARIA_GEMINI_CHAIN` for the grounded run and the full chain for the
  ungrounded retry. Comments reworded to avoid the words "Contributor" and
  the secret name (so the source-scan tests pass). NO key in the app.
- VERSION BUMP: 2.2.42 → 2.2.43, vc44 → vc45 (package.json,
  `ALG_APP_VERSION`, AndroidManifest, sw.js cache `nahc-clinic-v2.2.43`,
  all test-file version pins; historical "v2.2.42" comments untouched).
- UNIT TESTS: **1180/1180 (54 files; 1157 baseline + 23 new in
  `src/tests/ALGV2243.test.ts`)**; tsc clean. New tests: chain order incl.
  Muse last (single, no fallbackModel); Gemini-only chain; Contributor
  never in chain; Muse answers after both Gemini pairs busy (chat + photo
  + smart-fill); all-fail incl. Muse → plain message (exact new wording,
  names no provider); OpenRouter 402 → credits message (classifier +
  chain); missing OPENROUTER_API_KEY → friendly secret error; OpenRouter
  rejection non-retryable (classifier + chain); OpenRouter 429/503
  retryable; grounded parhez never sent to OpenRouter; ungrounded retry
  uses the full chain (Muse answers as 5th call); source-scan tests (no
  openrouter.ai endpoint, no secret names, no AIza/generativelanguage, no
  'contributor', model id exactly once — scan strips comments first, since
  doc comments name the secrets only to say they must NOT be there);
  version pins. Fixes during the run: unused `patientOf` helper (TS6133)
  removed; source-scan 'AIza' false positive fixed by stripping comments.
  Existing tests updated: ALGV2241 (chain toEqual now 3 steps; all-fail
  now 3 overloads / seen 3), ALGV2242 (ungrounded-both-fail now 5
  overloads / seen 5; parhez-only chat test now 3 overloads / seen 3),
  ALGV2236 line 227 (busy-message wording).
- EDGE FUNCTION (canonical: `~/workspace/clinic-software/v2243/
  gemini-assistant/index.ts`, 20,361 bytes, SHA-256
  `348183405988374a36785814388952c7f69c9d95b22c3fbdeba68692c3bdb168`):
  the 2.2.40 proxy + OpenRouter routing (`callOpenRouter`,
  `openRouterError`, `buildOpenRouterBody`, provider-specific key check,
  `geminiTimeoutMs` renamed to `callTimeoutMs` reading the same
  `GEMINI_TIMEOUT_MS` env var). Routes "meta/" → OpenRouter, else Gemini
  unchanged. Translates: systemPrompt+messages → OpenAI messages array;
  file → image_url data URL (images) / `file` part with file_data (PDFs,
  OpenRouter's PDF format); JSON mode → response_format json_object;
  temperature forwarded; tools NEVER forwarded. Errors: missing
  OPENROUTER_API_KEY → friendly 500 naming the secret; 402 → friendly
  credits message (HTTP 402, non-retryable); 429 → 429, 503/504/timeout
  → 502 (retryable); 400/401/403 → 502 "OpenRouter rejected the
  request:..." (app treats as non-retryable). Provider-specific key
  check: a meta/ request needs only OPENROUTER_API_KEY; a Gemini
  request needs only GEMINI_API_KEY. "contributor" ×0 in the file (a
  header comment naming it was reworded during the smoke run).
- FUNCTION SMOKE: **64/64** (`v2243/smoke-test.mjs`, extends the v2235
  harness: fetch stub routes by URL to separate Gemini/OpenRouter canned
  scripts; both secrets stubbed). All v2.2.40 Gemini tests carried over +
  OpenRouter tests: routing, OpenAI messages, image_url for photos, file
  part for PDFs, tools dropped, roles, 402 → credits message, 429/503
  mapping, 401 → rejected, missing OPENROUTER_API_KEY, provider-specific
  key checks both ways, hung call timeout single attempt, empty answer,
  content-parts joining, JSON default, no Contributor variant in the
  file, "meta/" prefix routing.
- WEB BUILD: `npm run build` OK; fresh bundle `index-CG42NKqE.js`
  (1,489.85 kB). Bundle greps (dist): "2.2.43" ×1, "meta/muse-spark-1.3"
  ×1, "all of the AI models are busy" ×1, "all of Gemini" ×0,
  "muse-spark-1.3-contributor" ×0, openrouter.ai ×0, OPENROUTER_API_KEY
  ×0, generativelanguage ×0, AIza ×0. NOTE: bare "contributor" appears
  ×3 in the bundle — ALL from a third-party BSD license header (Adobe
  Systems, in the PDF/font library) + DOMPurify's copyright line; NOT
  the model variant. Harness pins the full model id, not the bare word.
- HEADLESS: **152/152 run 1** (`v2243/verify-v2243.mjs`, fresh Chrome
  profile, bundle freshness asserted: loaded index-CG42NKqE.js = dist;
  mocked proxy). Phases A–Q carried over from v2.2.42 (143 checks) +
  phase F updated (all-models-busy now 3 calls, new wording, chain
  models incl. Muse) + bundle pins (no OpenRouter endpoint/secret,
  Contributor variant ×0) + NEW phase R (5 checks): both Gemini pairs
  503 → Muse answers (3 calls, third meta/muse-spark-1.3,
  fallbackModel undefined); photo question → the Muse request carries
  the attached file (old-report.jpg, image/jpeg); parhez — exactly 6
  proxy calls (chat + 2 grounded + 3 ungrounded, Muse last), grounded
  attempts Gemini-only with tools (Muse never sees grounding),
  ungrounded retry runs the FULL chain (pair 1, pair 2, Muse, no tools,
  ungrounded prompt), parhez arrives WITH the marking + Check karo.
  Phase R uses TEXT-based waits (Main chat is near its 50-message cap
  by then — the N.3 pattern). Regressions hold: diet exactly 1 A5 page
  (standalone `diet-check.mjs` PASS too: 1 page, MediaBox A5), 12-med
  Rx 1 page, double-sided exactly 2 pages EN+UR, bill rows 10/11/12,
  A4/A5 picker, threads, duplicate guard, input 8px above nav at both
  viewports. Renders READ: aria-muse-fallback (Muse answer after Gemini
  busy, carry-forward row, input pinned), aria-muse-parhez (marking +
  parhez + Check karo), aria-chat-empty (centered, 4 chips), aria-chat-
  tall (input pinned), aria-threads-list (Main chat + preview), aria-
  patient-chat ("Muham…" + NHC-104, scoped Berberis answer), aria-report
  (KUB findings + impression; sync banner + input pinned), aria-duplicate-
  question (question bubble; banner + input pinned). The "Sync failed"
  strip in the report/duplicate renders is the sandbox being offline to
  Supabase, not an app bug.
- APK: `~/workspace/your_files/NAHC-Clinic-2.2.43.apk`, **7,861,382
  bytes, SHA-256
  `d5ce153511205e94df90cd4238c660df3e4e91ab098c530e282e1a7359be0d99`**.
  aapt2: com.nahc.clinic **vc45 / 2.2.43**; apksigner VERIFIED v3, 1
  signer. Bundle `index-CG42NKqE.js` ONLY in the APK (stale v2.2.42
  bundle ABSENT; SHA-256 of the APK bundle =
  `8fda5c62091eab016426e8644707a624f29430f19ad72cc6dc692848deb7aab4`,
  identical to dist). Markers: "2.2.43" ×1, "Aria" ×40, "AI Assistant"
  ×0, "meta/muse-spark-1.3" ×1, "muse-spark-1.3-contributor" ×0,
  generativelanguage ×0, GEMINI_API_KEY ×0, AIza ×0, OPENROUTER_API_KEY
  ×0, openrouter.ai ×0, "Filling visit" ×2, "Main chat" ×1. No sw.js.
  BUILD NOTE: staged assets still held the v2.2.42 bundle before the
  build — synced dist → assets (minus sw.js) FIRST, per the AGENTS.md
  lesson; bundle hash verified after.
- FUNCTION FILE (delivery copy):
  `~/workspace/your_files/NAHC-Gemini-Assistant-Edge-Function-2.2.43.ts`
  (20,361 bytes, same SHA-256 as canonical above). GUIDE:
  `~/workspace/your_files/NAHC-Gemini-Assistant-Setup-Guide-2.2.43.md`
  (10,336 bytes) — new v2.2.43 section with the THREE steps: (1) add
  OPENROUTER_API_KEY secret (from openrouter.ai/keys — he already has a
  key from 2026-11-03), (2) re-deploy the function file, (3) check
  OpenRouter credits (Standard $1.25/$4.25 per 1M tokens; fallback-only
  = small cost). Troubleshooting table extended (OPENROUTER_API_KEY +
  credits rows). Notes the 2.2.43 file INCLUDES the 2.2.40 proxy — one
  deploy covers both if he never deployed 2.2.40.
- HIS STEPS after delivery: (1) add OPENROUTER_API_KEY secret; (2)
  RE-DEPLOY the 2.2.43 function file (one more time — new provider, not
  a fix); (3) check OpenRouter credits. Without the secret/credits,
  Aria still works on Gemini exactly as before — only the Muse fallback
  is unavailable.
- LIVE TEST PENDING: the Muse fallback against REAL OpenRouter/Gemini
  capacity (all verification here used MOCKED providers — no live key
  exists in this environment); the parhez search live; the new actions
  on his phone. The 2.2.40 proxy deploy is STILL unconfirmed — the
  2.2.43 file supersedes it, so one re-deploy covers everything.
- KNOWN LIMIT (carried): gemini-3.1-flash-lite may be retired from 7
  May 2027 — if so the chain just ends one model early; a future
  version can swap it.
