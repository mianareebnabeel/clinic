# v2.2.40 — pending notes (started 2026-11-17 ~14:41)

## 1. USER ASK (replying to the 2.2.39 function file, ~14:41)
"Yar es ai MN asa open code lgao k har trha ka document read krly har trha ka
task krly puri app ko integrate kr sky mjhy har bar edge function change krna
pr rha h" — put OPEN code in the AI so it reads EVERY kind of document, does
EVERY kind of task, integrates the WHOLE app; he is tired of re-deploying the
Edge Function every time. This is the Phase 2 ask (§5 of v2238 notes) PLUS the
no-more-redeploys requirement. NOTE: he may not have deployed 2.2.39 yet — told
him to SKIP it; the 2.2.40 proxy file supersedes it.

## 2. THE FIX — GENERIC PROXY (ends the re-deploys)
- The Edge Function becomes a THIN GENERIC PROXY: no modes, no prompts, no
  document-type logic. It accepts { model?, fallbackModel?, systemPrompt,
  messages, file?, generationConfig?, tools? } and ONLY calls Gemini (45s
  timeout, fallback on 404/429/503/504), forwarding generationConfig + tools
  (for Google Search grounding). Defaults gemini-3.8-flash /
  gemini-3.5-flash-lite. No allowlist (fully open — his key, his login, single
  user). CORS + error mapping kept.
- THE APP OWNS ALL PROMPTS (new ALGAriaPrompts.ts or in ALGAssistantService):
  chat, parse-visit, report prompts move from the function into the app. The
  app builds the full request; the function just forwards it. The old `mode`
  parameter goes away; the app does envelope extraction/validation.
- PROMISE TO THE USER: after this ONE last re-deploy, AI behavior changes come
  via APK only — the function never needs touching again (barring rare Gemini
  API infrastructure changes).

## 3. GENERIC DOCUMENT READING
ONE prompt: identify the document type itself, extract everything relevant to
what it actually is — lab (values+ranges+flags+impression), imaging (findings+
measurements+impression), other doctors' prescriptions, medicine lists, price
lists, discharge summaries, ECG, anything else — structured by content, never
forced into a type. NO hardcoded document types. "No printed range" is
lab-only, and narrative findings/impression are still extracted alongside.

## 4. PHASE 2 — FULL COVERAGE (every write confirm-before-save; NO delete; NO
treatment suggestions — Aria never prescribes on her own)
- Save-as-template by chat (current visit's Rx or named medicine+dose).
- Parhez from the web (Google Search grounding via proxy) → SHOW + VERIFY →
  on his yes, diet-plan document (same A5 one-page design) via a
  create-diet-plan chat action.
- Learning: per-patient / per-diagnosis medicine frequencies from HIS local Rx
  history in the snapshot; chat recommendations from HIS history only,
  suggestions only, he decides.
- Full actions: patients (add/find/edit), visits/Rx, medicines, inventory
  (stock in/out, check stock, low-stock), appointments (book/list/cancel),
  finance (expense/income, daily register, totals), diet plans (EN/Urdu),
  BP/sugar reports, Q&A. Unknown requests ask a clarifying question.

## 5. STATUS
- v2.2.40 DELIVERED 2026-11-17 ~15:xx (APK ONLY). See §6 for the build record.
- v2.2.39 deploy: SKIP — superseded by 2.2.40.

## 6. BUILD RECORD (delivered 2026-11-17)
- **Unit tests: 1,080/1,080** (51 files) — 1,034 baseline + 46 new in
  `src/tests/ALGV2240.test.ts` (proxy request building, prompt contents,
  new-action parse + resolve/apply + refusal, learning snapshot, parhez
  flow state, transition tolerance, version pins). tsc clean.
- **Function smoke tests: 31/31** (`v2235/smoke-test.mjs`, rewritten for
  the proxy): forwarding of systemPrompt/messages/file/generationConfig/
  tools; fallback on 404/429/503/504 with the app-specified fallback
  model; defaults when the app sends no model; error mapping; CORS.
- **Headless: 89/89** (`v2240/verify-v2240.mjs`, run 2, FRESH Chrome
  profile, mocked proxy returning `{ text }`): full-screen chat UI
  intact (empty state centred, input pinned 8px above nav at 390×844
  AND 393×873, FAB 56px); KUB carry-forward intact; fill from chat
  intact; proxy body asserted (full system prompt 11,471 chars, model
  gemini-3.8-flash, fallback gemini-3.5-flash-lite, JSON config,
  snapshot, NO mode field); CBC lab report (LOW/HIGH badges + ranges +
  no-range line); price list → 2 set_price actions → confirmed → prices
  changed; other-doctor prescription listed, NO dialog, nothing saved;
  save-template RX-00007 → 7-item template saved; parhez search call
  forwards google_search tools + plain-text config (no JSON mode) →
  shown for verify → "document bna dy" → diet plan assigned (ur) →
  the CREATED plan downloads as exactly 1 A5 page; learning snapshot
  carries HIS history (Berberis ×2 for Uzair); stock-in +10, appointment
  booked, expense recorded — each only after "Save change". Regressions
  hold: diet exactly 1 A5 page (standalone diet-check PASS too), 12-med
  Rx 1 page, double-sided exactly 2 pages EN+UR, bill rows 10/11/12,
  A4 single = 1 A4 page. Run 1 was 88/89 — the one failure was a
  harness MediaBox string check (float noise `419.5299999999999727`),
  fixed with the ±1 tolerance used elsewhere; no app change.
- Renders read: aria-chat-empty, aria-chat-tall, aria-fab-icon,
  aria-report — all as designed.
- **APK**: `~/workspace/your_files/NAHC-Clinic-2.2.40.apk`, 7,857,286
  bytes, SHA-256 `9c07df577a030650b2fa03ce5ec2c02238c9a50e3c457e1499264e0e2ceebb82`,
  aapt2 com.nahc.clinic vc42 / 2.2.40, apksigner VERIFIED, bundle
  `index-Dgh3uQqC.js` (contains "2.2.40", "Aria" ×36, "clinical
  parser", "google_search", "gemini-3.8-flash"; "AI Assistant" ×0,
  generativelanguage ×0, GEMINI_API_KEY ×0, AIza ×0, aria-avatar ×0),
  no sw.js.
- **Function**: `~/workspace/your_files/NAHC-Gemini-Assistant-Edge-Function-2.2.40.ts`,
  11,663 bytes (canonical `v2235/gemini-assistant/index.ts`, identical
  copy), "You are Aria" ×0 — prompts live in the app bundle only.
  Guide: `NAHC-Gemini-Assistant-Setup-Guide-2.2.40.md` (7,428 bytes;
  secret stays, no re-add). **He must RE-DEPLOY this once — the LAST one.**
- **Build gotcha (record for future versions)**: `nahc-android/build.sh`
  packages the STAGED copy at `app/src/main/assets` — it does NOT copy
  from `../nah-clinic/dist`. The first v2.2.40 build shipped the STALE
  v2.2.39 bundle (`index-hSTWtj3p.js`, caught by the bundle-marker
  check before delivery). ALWAYS sync dist → assets (minus sw.js)
  before running build.sh.
- Design decisions (carried): the app sends model names explicitly
  (model switch = APK change); transition tolerance — the app unwraps
  `{ text }` but still parses a bare envelope object, so chat keeps
  working against the OLD deployed function until he re-deploys;
  parhez search is a separate envelope `search` field (not an action —
  no confirm dialog, it is not a write); chat-built visits/templates
  price via `algApplyRxTemplate` (never hand-rolled); diet plans go
  through `algSaveTemplate` + `algAssignDiet` (existing print path);
  NO income-entry action (no income service exists — income is visit
  payments, Q&A from the snapshot); the 2.2.39 full-screen chat UI is
  unchanged (4 suggestion chips left as-is).
- LIVE TEST PENDING (only he can do it, after the re-deploy): real
  Gemini answers through the proxy, the parhez search live (Google
  Search grounding), learning recommendations on his real history, the
  new actions on his phone. Do NOT claim any of it works on-device
  until he confirms.

