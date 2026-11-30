# Pending changes for the next clinic app version (v2.2.35) — Gemini AI assistant inside the app

v2.2.34 IN BUILD (A4/A5 print choice, vc36, APK only) — do NOT start
v2.2.35 until v2.2.34 is delivered (same codebase, parallel builders
would conflict).

Requested by the user in THIS chat 2026-11-17 ~06:39 (two messages):
"Esmy Gemini b add krdo Jo sab Kuch kr sky ek click py document upload
krny py read b kr sky Medicine btany py add krdy prices set krdy sab
Kuch kr sky or API key Jo h apk k Ander Hoge device MN ni Usk elawa
tum mjhy bta do Gemini sai rhy ga es Kam klye ya koi or" + "Or Jo Jo
features hn app MN sary run kr sky" (and it should be able to run ALL
the features in the app).

## Recommendation (given to him 2026-11-17)
- GEMINI IS THE RIGHT CHOICE: reads documents/photos/PDFs natively
  (multimodal), function calling for app actions, fast + cheap Flash
  models, good Urdu, generous free tier. OpenAI/Claude cost more for
  the same job; on-device models are too weak for document reading +
  reliable function calling.
- KEY — HONEST FLAG: a key "inside the APK" is NOT hidden — an APK is
  a zip, anyone with the file can extract the key from the bundle.
  His real requirement (key NOT on the device) is best met by a
  **Supabase Edge Function proxy**: the Gemini key lives as an Edge
  Function secret on Supabase's server (HE sets it himself in the
  Dashboard — Edge Functions → Secrets; I never see it), the app
  calls the function (supabase.functions.invoke, the app already
  uses supabase-js), the key never touches the device or the APK,
  and the app just works with no key entry. VERIFIED 2026-11-17:
  Supabase Dashboard supports "Deploy a new function → Via Editor"
  (paste code, Deploy) + Secrets in the Dashboard, no CLI needed
  (supabase.com/docs/guides/functions/quickstart-dashboard).
  Function keeps JWT verification ON (app passes the clinic user's
  Supabase Auth session token) — so AI needs the clinic auth user
  to exist + be logged in (same dependency as live sync, still
  pending on his side).
  - If he insists on the embedded-key path instead: use a SEPARATE
    restricted key (Gemini API only + quota/spending cap). NOTE:
    embedding is NOT possible via Secure Vault (no tool reads a
    stored value back) — the mechanics would need resolving with him.
- AI NEEDS INTERNET (the rest of the app keeps working offline).
- GUARDRAIL: the AI asks for confirmation before ANY data change
  (add medicine, change price, etc.) so a misread never writes bad
  data. No deletes without explicit confirmation.
- COST: Gemini free tier likely covers clinic usage; pay-as-you-go
  after that is pennies per day for Flash.

## Scope — PHASE 1 (proposed, awaiting his confirmation)
In-app AI assistant (chat UI) via the Edge Function proxy:
1. Document upload (photo/PDF) → Gemini reads it → extracts
   structured data → PREVIEW → confirm → save.
2. Add medicine by telling it (name/form/price) → confirm → save.
3. Set/change prices → confirm → save.
4. Add patient → confirm → save.
5. Answer questions about the app/data (read-only).
PHASE 2 (later): extend tool coverage to ALL remaining features
(visits/Rx, inventory, appointments, finance, diet plans, reports).
Model: Gemini Flash (check current model names at build time —
gemini-2.5-flash was retired before; the voiceover space moved to
gemini-3.8-flash).

## Status
CONFIRMED by the user 2026-11-17 ~06:42 ("Ok done") — proxy approach
+ Phase 1 scope. Build starts AFTER v2.2.34 is delivered (same
codebase, parallel builders would conflict).
His Supabase steps (after build): paste the Edge Function code into
Dashboard → Edge Functions → Via Editor → Deploy; add GEMINI_API_KEY
in Edge Functions → Secrets; create the clinic auth user if not done.

## Build record — v2.2.35 DELIVERED 2026-11-17 ~07:00 (900/900 tests, vc37, APK ONLY)
- File: `~/workspace/your_files/NAHC-Clinic-2.2.35.apk` (7,836,806 B,
  SHA-256 8254b4bc698d11e5…). aapt2: com.nahc.clinic, vc37, 2.2.35;
  apksigner verify OK (v3); bundle index-Dw0muZFw.js, "2.2.35" ×1,
  "gemini-assistant" ×1, "generativelanguage" ×0, "GEMINI_API_KEY" ×0,
  no sw.js in assets.
- Phase 1 assistant (`ALGAssistantService.ts` + `ALGAssistant.tsx` +
  `ALGAssistant.css`, page 'assistant' under More + sidebar, icon
  'assistant'/'attach'/'send' in ALGIcons): chat UI with suggestion
  chips, photo/PDF attach (5 MB cap), offline banner + disabled send
  when offline, thinking indicator. Actions: add medicine, set price,
  add patient, document read, read-only Q&A (compact context snapshot:
  counts, today/month totals, top-10 medicine/patient matches).
- CONFIRM RULE (absolute): the AI never writes. Every action is
  resolved against the LIVE db (algResolveAssistantAction) and shown
  in a preview dialog; only "Save changes" writes, via the existing
  validated services (algSaveMedicine / algAddPatient). Unresolvable
  actions (unknown/ambiguous medicine, missing size, missing syrup
  price, duplicate, invalid age) show their error and never run — the
  dialog then offers Close, not Save. No delete action exists.
- ARCHITECTURE: the app calls ONLY `supabase.functions.invoke(
  'gemini-assistant')` — no Gemini endpoint, key or model name in the
  app (pinned by a source-scan test + a bundle grep). JWT verification
  stays ON (the clinic user's session token is sent automatically),
  so the assistant needs the clinic login (same dependency as sync).
- EDGE FUNCTION `v2235/gemini-assistant/index.ts` (single file, no
  imports) + `DEPLOY.md` (exact Dashboard steps). Model
  `gemini-3.8-flash` (VERIFIED stable, Nov 2026 — gemini-2.5-flash is
  deprecated and routes to 3.5-flash-lite from Dec 1, 2026), fallback
  `gemini-3.5-flash-lite` on 404/400 only; responseMimeType JSON;
  tolerant envelope extraction; CORS preflight handled; friendly
  error mapping (429 → quota, missing key → 500 naming the secret).
- Tests: 900/900 pass (857 baseline + 43 new in ALGV2235.test.ts:
  context, parser, resolver ×3 action types, apply ordering, file
  limits, invoke with mock client, friendly errors, no-key source
  scan, version pins, nav wiring), tsc clean. Version pins updated
  across ALGV2219/2221–2227 (incl. android:versionCode="37" in the
  assertions, which the first sed missed); ALGV2234's historical
  "v2.2.34 (item 1)" references untouched. BUG CAUGHT: algNextSingle-
  Code MUTATES the counter — the apply step reads the code back from
  the saved record instead of calling it first (would have burned a
  code and reported the wrong one).
- Edge Function smoke test (`v2235/smoke-test.mjs`, esbuild +
  stubbed Deno/fetch): 13/13 — happy path, model fallback, 429 not
  retried, missing key, file inlineData, 400/OPTIONS, unparseable
  output. LIVE END-TO-END TEST NOT POSSIBLE HERE (no API key — he
  sets the secret himself); he tests live after deploying.
- Headless verification (fresh Chrome profile, bundle confirmed
  `index-Dw0muZFw.js`, log `v2235/verify-run3.log`): **27/27 checks
  passed.** The function is mocked via CDP Fetch interception
  (cdp.mjs gained a setFetchHandler hook — no production code
  changes). Harness lessons: (a) the browser sends a CORS OPTIONS
  preflight before the POST — the mock must answer 204 + CORS
  headers or supabase-js fails with "Failed to send a request to
  the Edge Function"; (b) the thinking indicator is itself an
  .alg-assistant-msg, so reply waits must check it cleared.
  Diet still exactly 1 A5 page (`diet-run1.log` PASS).
  Renders READ: asst-empty, asst-confirm-med (dialog + preview +
  Cancel/Save change), asst-chat (bubbles, attachment line, result).
- His on-device confirmations still needed: install-over + data
  intact; deploy the Edge Function + set GEMINI_API_KEY per DEPLOY.md
  (key from Google AI Studio); create the clinic auth user if not
  done; then live test — Q&A, add medicine, set price, document
  read, offline banner.
- KNOWN LIMIT (Phase 1, by design): chat history is per-visit to the
  page (leaving clears it); persisting it needs a db + sync change.
  Phase 2 (later): tool coverage for visits/Rx, inventory,
  appointments, finance, diet plans, reports.
