# v2.2.38 — pending notes (started 2026-11-17 ~12:41, updated ~12:49)

## 1. LIVE AI TESTS — FAILED 3×, ROOT CAUSE FOUND (2026-11-17 ~12:40–12:49)
Screenshots: `~/workspace/user/files/72232_0_5sz5.jpg` (12:40),
`72234_2_aivc.jpg` (12:46), `72236_3_ysd5.jpg` (12:49).
- Attempt 1 (~12:40): photo + "Extract details" → "Failed to send a request to
  the Edge Function" (FunctionsFetchError — phone's fetch threw; most likely a
  transient network drop).
- Attempt 2 (~12:46): same photo → "The AI took too long to answer. Please try
  again." + native toast "HTTP error 502: https://...". The request REACHED the
  function this time; Gemini took >45s → the function's own 45s abort fired →
  function returns HTTP 502 with the friendly body (geminiError maps 504→502).
- Attempt 3 (~12:49): "Tum kia kia kr skty ho" → "The AI could not answer: This
  model is currently experiencing high demand. Spikes in demand are usually
  temporary. Please try again later." = **Gemini 503 overloaded** on
  `gemini-3.8-flash`. THE SMOKING GUN.
- ROOT CAUSE: the function's fallback (`gemini-3.5-flash-lite`) triggers ONLY on
  404/400 — NOT on 503 (overloaded), 504 (timeout) or 429. An overloaded
  primary = hard failure, even though the lite model (different capacity) would
  answer. THE FIX (function): fall back to FALLBACK_MODEL on 503, 504 AND 429.
  Keep no-retry for 400/401/403 (auth/config — would fail the same way).
- LOGIN CONFIRMED WORKING (~12:46): the 503/timeout errors come from INSIDE the
  function, after JWT verification — so the clinic auth user EXISTS and he IS
  signed in. (The login item pending since 2026-11-12 is RESOLVED.)
- Function IS deployed + reachable (verified by Muse via curl ~12:42: 401
  without auth, OPTIONS 200 with our "ok"); project UP, not paused; CORS fine.

## 2. FIX LIST FOR v2.2.38 (fix version FIRST — Phase 2 after the base works)
a. FUNCTION (needs RE-DEPLOY — deliver updated file): fallback on 503/504/429
   (see §1). Keep 45s per-attempt timeout.
b. APP — photo downscale before send: downscale/compress photos client-side
   (max ~1600px, JPEG ~0.85) before base64 — faster upload + faster Gemini
   processing. Addresses "slow bht h". Keep the 5MB cap check on the ORIGINAL
   file; downscaled payload is what gets sent.
c. APP — error-mapping gap: match 'failed to send a request' in
   `algFriendlyAssistantError`'s network branch → plain-words "Could not reach
   the AI assistant. Check your internet connection and try again." (The
   FunctionsFetchError message contains none of 'failed to fetch'/'network'/
   'fetch', so it showed raw.)
d. NATIVE — kill the raw 502 toast: `MainActivity.java` `onReceivedHttpError`
   (line ~115) toasts EVERY HTTP error incl. API calls ("HTTP error 502: <url>").
   FIX: only toast for main-frame loads (`request.isForMainFrame()`); log
   subresource/XHR errors, never toast them — the web app already shows its own
   friendly message. The app source has NO toast code (grep-verified) — the
   toast is 100% native.
e. UI — chat input bar sits BEHIND the floating bottom nav on his tall phone
   (screenshots 12:46 + 12:49: nav pill covers the input field's bottom edge
   and the send button). FIX: bottom clearance so the input sits fully ABOVE
   the nav pill (same treatment as the v2.2.37 FAB clearance). VERIFY at a TALL
   viewport (his OPPO ~393×873 CSS) — the v2.2.37 headless renders (shorter
   viewport) did NOT catch this.
f. RENAME "AI Assistant" → **"Compounder"** (see §4) + REMOVE the intro
   description paragraph under the name (the "Ask me to add a medicine..."
   text). Rename everywhere (page title, More menu, FAB aria-label, chat
   strings, welcome text, function system prompt "You are the AI assistant"
   line → Compounder wording, no "AI" label).

## 3. REPORT EXTRACTED BY MUSE IN CHAT (app could not — see §1)
KUB ultrasound, UZAIR, 21YRS/MALE, 14-09-26, Dr. M. Awais Iqbal (radiologist).
Right kidney: mild dilatation of pelvi-calyceal system + distal ureter; 7mm
calculus in distal ureter near VUJ; solitary 10mm calculus at lower pole;
parenchyma normal. Left kidney: normal; three calculi, largest 8mm at upper
pole; no mass/hydronephrosis; ureter not visualized. Bladder distended, no
calculus/mass. No free fluid, no lymphadenopathy. IMPRESSION: calculus in right
distal ureter (near VUJ) with mild proximal obstruction; bilateral renal calculi
at lower pole; clinical correlation required. Extraction only — no
diagnosis/treatment (doctor decides). Matches patient Muhammad Uzair (kidney
stone, RX-00003).

## 4. NAME — "Aria" (user's own choice, 2026-11-17 ~13:06)
"Munshi" was REJECTED by him ~12:47 ("Munshi ni psnd pgl ho kia"); Muse then
suggested "Compounder" — but he named it himself: **"Aria"**. He also asked for:
a cute logo + avatar, ANIMATED like Muse's avatar, the AI to work exactly like
Muse does, and its UI to be exactly like Muse's ("same to same").
- AVATAR: generated 2026-11-17 ~13:0x — cute soft-3D character, young woman,
  dark hair in a bun, dark green sweater, typing on a laptop, light-green
  background. Static: `~/workspace/clinic-software/v2238/aria-avatar.png`
  (512px). ANIMATED: `aria-avatar-animated.webp` (28-frame gentle Ken Burns
  loop, 512px) — VIDEO GENERATION IS NOT AVAILABLE for his account/region
  (media.generate_video → 403, lasting restriction, do NOT retry or route
  around it); the animated WebP is the substitute — it loops natively in an
  <img> tag, no <video> element needed. Builder brief updated by follow-up.
- UI LIKE MUSE'S: avatar + "Aria" in the chat header (animated), avatar next to
  her messages, avatar in the FAB (circular, green ring; sparkle fallback),
  clean assistant-chat look. "Work like Muse" = the Phase 2 full-coverage scope
  (§5) — v2.2.39+, AFTER v2.2.38 works live.

## 5. PHASE 2 — AFTER v2.2.38 WORKS (requested ~12:41, clarified ~12:45)
"AI sary Kam kr sky Sirf selective ni" — the listed items are EXAMPLES ONLY; the
AI must cover ALL app features, everything possible, like Muse does.
a. Save-as-template by chat ("es medicine ko as a template save kro").
b. Parhez from the internet + verify + diet-plan-style document (needs a
   function update: Gemini Google Search grounding — no extra key → re-deploy).
c. Learning: his own Rx history → chat recommendations (suggestions only).
d. Full coverage: patients, visits/Rx, medicines, inventory, appointments,
   finance, diet plans, BP/sugar reports, Q&A, documents. Every write still
   confirm-before-save. HONEST BOUNDARY (told to him): inside the app
   everything; non-clinic work outside the app (posters, messages, building
   software) stays with Muse.

## 6. STATUS
- v2.2.37 on-device install CONFIRMED (screenshots show the new pill input +
  Clear chat + FAB hidden on the assistant page).
- **v2.2.38 DELIVERED 2026-11-17 ~13:30 (APK ONLY)** — §2a–f + §4 avatar/UI
  all built. See §7 for the full build record. **His steps: install the APK,
  RE-DEPLOY the updated function file (secret stays), then test Aria live**
  (chat Q&A, photo report, smart-fill, add medicine). Do NOT claim the AI
  works on-device until he confirms it.

## 7. BUILD RECORD — v2.2.38 (2.2.38, versionCode 40)
### What changed
- FUNCTION (`v2235/gemini-assistant/index.ts`, now 18,641 bytes): new
  `shouldFallback(status)` — the fallback model (`gemini-3.5-flash-lite`)
  now retries on 404, 429, 503 AND 504 in BOTH modes (chat + parse-visit);
  400 is NO LONGER retried (a bad request would fail identically). System
  prompt: "You are Aria, the assistant inside the Naseem Ashraf
  Homeopathic Clinic app…". All user-facing error strings reworded to
  Aria. 45s per-attempt timeout kept. `DEPLOY.md` gained a v2.2.38
  update section (re-deploy needed; secret stays). Delivery copies:
  `~/workspace/your_files/NAHC-Gemini-Assistant-Edge-Function-2.2.38.ts`
  (SHA-256 `2c493e05ea8913c87cd5531ad18d71be644e14b59ade410bcc769a4927cede95`)
  + `NAHC-Gemini-Assistant-Setup-Guide-2.2.38.md` (5,271 bytes).
- APP — photo downscale: `algReadAssistantFile` in ALGAssistantService.ts
  (pure `algDownscaleSize`, max 1600px longest side, JPEG 0.85 via
  canvas). The 5MB cap is still checked on the ORIGINAL file; PDFs sent
  untouched; any downscale failure falls back to the original data.
  `onPickFile` is async with a "Preparing photo…" state (send disabled
  while preparing).
- APP — error mapping: `algFriendlyAssistantError` matches 'failed to
  send a request' in the network branch → "Could not reach Aria. Check
  your internet connection and try again." All strings reworded to Aria
  (404/401/429/offline/parse errors, smart-fill errors).
- NATIVE — toast fix: `MainActivity.java` `onReceivedError` +
  `onReceivedHttpError` now log always and toast ONLY when
  `request.isForMainFrame()` — the raw "HTTP error 502: <url>" toast over
  API calls is gone. Port-change/download/back-press toasts untouched.
- UI — input bar: `.alg-assistant-input` is `position: sticky; bottom:
  calc(70px + safe-area)` on mobile (nav pill top edge is 62px + inset,
  so 70px leaves an 8px gap), with the app's frosted glass background so
  messages don't show through while it is stuck. Desktop unchanged.
- RENAME: "AI Assistant" → "Aria" everywhere user-visible (page title,
  More menu, sidebar, FAB aria-label, placeholder "Ask Aria…", offline/
  timeout/error strings, function prompt + errors). The intro
  description paragraph under the name is REMOVED. Code identifiers
  (`ALGAssistant*`) stay. Bundle contains "AI Assistant" ×0.
- AVATAR + Muse-like chat: animated WebP (654,136 bytes) in the chat
  header beside "Aria" (56px circle, green ring; falls back to the
  static PNG, then to no image); static PNG (316,215 bytes) next to
  Aria's messages (32px circles) and in the FAB (56px, dark-green ring,
  sparkle fallback if the image fails). Both files add ~970 KB to the
  APK. Avatars copied to `nah-clinic/public/` (Vite serves from dist
  root, referenced as `./aria-avatar*.png/webp` like the logo).
- Version pins bumped everywhere (2.2.38 / vc40), incl. sw.js cache
  `nahc-clinic-v2.2.38` and the version-pin tests in 10 test files.

### Verification
- Unit tests **1013/1013** (985 baseline + 28 new in ALGV2238.test.ts:
  downscale sizing 7, error mapping 7, rename strings 4, avatar wiring
  4, native toast gate 2, function fallback pins 4). tsc clean.
- Edge Function smoke tests **30/30** (`v2235/smoke-test.mjs`, updated
  in place): 429/503 on the primary retry the fallback; 429/503 on BOTH
  fail friendly; 400/401 NOT retried (1 call); hung primary retries
  the fallback then 502 "took too long"; parse-visit 503 retries;
  system prompt + errors say Aria.
- Headless **48/48** (`v2238/verify-v2238.mjs`, run 1, fresh Chrome
  profile, bundle `index-DkTnzee7.js` asserted fresh, Large text ON,
  long seeded chat): rename + avatars (header WebP loaded 512px,
  6 message avatars, FAB portrait, no "AI Assistant" in visible text,
  intro gone, "Ask Aria…" placeholder); input + send fully above the
  nav at 390×844 AND 393×873 (page top/bottom/mid, chat scrolled);
  fill-chip flow (Roman Urdu → parse-visit → confirm → Back to visit →
  fields filled, symptoms intact, nothing saved); 502 error bubble
  shows "Aria took too long to answer"; downscale live (3000×2000
  2.1 MB photo → function received 611,476 base64 chars = 21% of the
  original 2,863,972, mime image/jpeg); desktop FAB 24px + avatar +
  nav hidden; regressions (12-med Rx 1 A5 page, double-sided exactly
  2 pages EN+UR, bill rows 10/11/12, A4 1 page, bundle no key leakage).
- Sticky A/B probe (`v2238/probe-sticky-ab.mjs`, 393×873): with the
  sticky rule DISABLED the input sits at top 852 / bottom 916 at
  scroll 0 — INSIDE the nav zone (811–865), overlapping at scroll 0,
  40 and 80 (the live bug, reproduced). With the fix it pins at
  739–803, clear + reachable. **Fix proven, not just measured.**
- Diet: exactly **1 A5 page** (`diet-check.mjs`, diet-dt_diabetes.pdf).
- Renders READ: aria-header (avatar + Aria + message avatars + input
  above nav), aria-input-tall (393×873, input clear), aria-fab
  (portrait FAB above nav), aria-fab-desktop (sidebar "Aria", FAB
  bottom-right). Cosmetic note: the sticky input bar's frosted glass
  is translucent, so message text shows faintly through its 8px
  padding band while stuck — same glass as the top bar/nav, not a
  defect; the input field itself is opaque.
- Harness notes: `/tmp/v2237-launcher.html` was gone — recreated as
  `/tmp/v2238-launcher.html` (redirect to 127.0.0.1:8471) and the
  copied `v2238/cdp.mjs` points at it. Chrome launch needs the Hatch
  WebGL flags (see v2233 notes). `pkill` cleanup self-matched the
  builder shell again — kill by port PID instead.

### Deliverables
- `~/workspace/your_files/NAHC-Clinic-2.2.38.apk` — 8,815,896 bytes,
  SHA-256 `6400a3dbc6ce27359453ef5766263b9035f6184c126cac6f5867de4170083406`.
  aapt2: `com.nahc.clinic` vc40 / 2.2.38. apksigner VERIFIED (v3, 1
  signer). Bundle `index-DkTnzee7.js` ("2.2.38" ×1, "Aria" ×9,
  avatar refs; "AI Assistant" ×0, generativelanguage ×0,
  GEMINI_API_KEY ×0, AIza ×0). CSS `index-BKoyGzz4.css` (avatar
  classes + sticky). Avatar assets present in the APK; no sw.js; dex
  contains the `isForMainFrame` toast gate.
- Function + guide copies (above). **He must RE-DEPLOY the function
  file for the fallback fix + Aria wording; the secret stays.**
- Work files: `~/workspace/clinic-software/v2238/` (verify-v2238.mjs,
  verify-run1.log, probe-sticky-ab.mjs + .log, diet-check.mjs +
  diet-run1.log, cdp.mjs, test-photo.jpg, renders, print PDFs).

### Still NOT verified (needs him, on his phone)
- Live AI end-to-end (the whole point of this version): chat Q&A,
  photo report read, smart-fill, add medicine / set price — needs the
  re-deployed function + his network. The 503-overload path can only
  be proven live (the smoke test proves the retry logic, not Gemini's
  live capacity).
- The raw 502 toast is gone (native gate is in the dex, but only his
  phone can show a toast — or its absence).
- Input-bar clearance on his actual phone (headless proves the
  geometry at his viewport; the WebView + keyboard could still differ).
- Install-over + data intact (as always).
