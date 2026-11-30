# Pending changes for the next clinic app version (v2.2.26)

User's instruction (2026-11-13 ~18:48, standing workflow): he dictates changes one by one; note them here and build the version ONLY when he says so. Do not build after each item.

v2.2.25 is DELIVERED (2026-11-15 ~17:40, APK only) — nav-glide fix, notes in v2225-pending-notes.md.

## Items (in his words, as he gives them)

## Items (in his words, as he gives them)

1. (2026-11-15 ~17:54) "Nhi smooth ho rhi esko flat krdo or animations khtm krdo" — The nav glide is STILL not smooth on his phone even after v2.2.25. He is DONE with the animated bubble: make the nav bar FLAT and REMOVE the animations. This is a direct build instruction — build v2.2.26 NOW (APK only, versionCode 28). SCOPE: the nav bar only (the rest of the app's animations were not complained about). WHAT "FLAT" MEANS: no raised bubble, no notch, no 3D/floating element — all 5 tabs sit flat in a row in the slim pill (54px, keep the v2.2.24 white-glass pill in light mode / dark-glass in dark mode). Active tab shown FLAT: dark-green icon + bold label + a flat light-green rounded background behind the active tab, switching INSTANTLY (no transition). REMOVE: the bubble element, the notch (translating fill + clip), the --alg-nav-px measurement, all nav transitions/easing. REVERT the v2.2.25 380ms content-mount deferral — with no glide to protect, the deferral is pure lag; tab content mounts IMMEDIATELY on tap again (as in v2.2.24 and earlier). Footprint shrinks (no 46px bubble overhang) — re-measure and reduce the content bottom padding accordingly. KEEP: haptics (not a visual animation; Settings toggle), per-tab stacks, back-button behaviour, the colour scheme, everything else. VERIFY: tests updated (remove/adjust v2.2.25 glide tests; add flat-nav tests: no bubble/notch elements, no transitions on nav, instant content mount); headless screenshots at 390×844 (light + dark) READ and confirmed flat; diet still exactly 1 A5 page; English Rx unchanged. No real-device test possible here — his phone is the real test.

## BUILD — v2.2.26 DELIVERED 2026-11-15 ~18:05 PKT (APK ONLY, versionCode 28)

SHA-256 prefix `8bd613c9e62c`. File: `~/workspace/your_files/NAHC-Clinic-2.2.26.apk` (7.5 MB, com.nahc.clinic, vc28 / versionName 2.2.26, apksigner verified, sw.js absent from APK assets).

What was removed/changed (nav bar ONLY):
- Raised bubble element GONE; notch GONE (translating fill + clip + mask); `--alg-nav-px` measurement machinery GONE (no ResizeObserver/fonts.ready re-measure in ALGLayout); ALL nav transitions/easing GONE — computed transition-duration is 0s on every nav element.
- Flat design: 5 tabs sit flat in a row in the 54px white-glass pill (dark-glass in dark mode), each with icon over label. Active tab: dark-green icon + bold label + flat light-green rounded background (#cfe9d4 light / rgba(58,154,99,.45) dark), switching instantly.
- v2.2.25's 380ms content-mount deferral REVERTED — `shown` state/timer removed from ALGApp; tab content mounts immediately on tap again (Medicines 251–331ms headless, all 1,027 rows rendering; Dashboard 46–78ms).
- Footprint: 85px → **62px** (54px pill + 8px offset, measured headless). Content bottom padding 5.5rem → **4.5rem (72px)** in both ALGTabNav.css and ALGApp.css. At max scroll the last Medicines row sits fully above the bar with a 20px gap — no dead space.
- Kept: haptics (Settings toggle), per-tab stacks, back-button behaviour, scroll-to-top, draft persistence, colour scheme, Large text, Settings Features centre, Urdu Rx.

Files changed: `src/styles/ALGTabNav.css` (rewritten nav section; `.alg-more-*` untouched), `src/styles/ALGApp.css` (padding only), `src/components/ALGLayout.tsx` (measurement + bubble/notch spans removed; labels added), `src/ALGApp.tsx` (deferral block removed; `shown*` → `page/openId/visit`), `src/utils/ALGTabNav.ts` (glide/delay constants + helper removed). Version bumps: ALG_APP_VERSION 2.2.26, AndroidManifest vc28, both package.json files, sw.js cache `nahc-clinic-v2.2.26`.

Verification: **tests 685/685** (baseline 680; ALGV2225 rewritten to 8 removal-assertion tests, new ALGV2226.test.ts with 13 flat-nav tests; ALGV2222/2223/2224 nav sections updated). Headless **21/21 checks** (fresh Chrome profile, 390×844, full 1,027-medicine seed): no bubble/fill/clip in DOM, no transitions, flat highlight light+dark, footprint 62px, instant mount, rapid switches, per-tab stacks + back, 1,027 rows, English + Urdu Rx previews intact. **Diet still exactly 1 A5 page** (MediaBox 419.53 × 595.28 pt). Screenshots READ (dashboard light/dark, medicines, new-visit, Rx EN+UR) — bar is flat, no bubble/notch, active tab flat-highlighted. Verification scripts + screenshots in `~/workspace/clinic-software/v2226/` (cdp.mjs, verify-v2226.mjs, diet-check.mjs, full-seed.json). NOTE: a service restart mid-verification wiped /tmp — server + Chrome were restarted on a fresh profile and the diet check re-run cleanly; the 21/21 verify run had already completed before the restart.

NOT verifiable here: on-device install, the flat bar's look/feel on his OPPO, live two-device Supabase sync (still unverified — needs the clinic auth user + first online login).
