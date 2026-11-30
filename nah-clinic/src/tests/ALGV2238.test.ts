import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import {
  ALG_ASSISTANT_IMAGE_QUALITY, ALG_ASSISTANT_MAX_IMAGE_SIDE, ALG_ASSISTANT_OFFLINE_MESSAGE,
  algDownscaleSize, algFriendlyAssistantError,
} from '../services/ALGAssistantService';

const src = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const asset = (p: string) => new URL(p, import.meta.url);

describe('v2.2.38 — photo downscale sizing (the speed fix: full-resolution phone photos are slow to send and slow for Gemini to read)', () => {
  it('a photo already under the cap is untouched', () => {
    expect(algDownscaleSize(800, 600)).toEqual({ width: 800, height: 600 });
    expect(algDownscaleSize(1600, 1200)).toEqual({ width: 1600, height: 1200 });
    expect(algDownscaleSize(1, 1)).toEqual({ width: 1, height: 1 });
  });
  it('a landscape photo caps its longest side at 1600, aspect kept', () => {
    expect(algDownscaleSize(4000, 3000)).toEqual({ width: 1600, height: 1200 });
    expect(algDownscaleSize(4032, 3024)).toEqual({ width: 1600, height: 1200 });
  });
  it('a portrait photo caps its longest side at 1600, aspect kept', () => {
    expect(algDownscaleSize(3000, 4000)).toEqual({ width: 1200, height: 1600 });
  });
  it('a square photo becomes 1600×1600', () => {
    expect(algDownscaleSize(3000, 3000)).toEqual({ width: 1600, height: 1600 });
  });
  it('degenerate sizes never divide by zero', () => {
    expect(algDownscaleSize(0, 0)).toEqual({ width: 0, height: 0 });
    expect(algDownscaleSize(0, 500)).toEqual({ width: 0, height: 500 });
  });
  it('the cap is 1600px and the JPEG quality is 0.85', () => {
    expect(ALG_ASSISTANT_MAX_IMAGE_SIDE).toBe(1600);
    expect(ALG_ASSISTANT_IMAGE_QUALITY).toBe(0.85);
  });
  it('the chat wires the downscale (no raw FileReader left in the component)', () => {
    const page = src('../features/ALGAssistant.tsx');
    expect(page).toContain('algReadAssistantFile');
    expect(page).not.toContain('new FileReader');
    expect(page).toContain('Preparing photo');
  });
});

describe('v2.2.38 — the error-mapping gap (supabase-js says "Failed to send a request to the Edge Function", which contains none of failed-to-fetch/network/fetch)', () => {
  it('"Failed to send a request" maps to the plain-words network message', () => {
    expect(algFriendlyAssistantError(new Error('Failed to send a request to the Edge Function')))
      .toBe('Could not reach Aria. Check your internet connection and try again.');
  });
  it('the old network strings still map the same way', () => {
    expect(algFriendlyAssistantError(new Error('Failed to fetch'))).toBe('Could not reach Aria. Check your internet connection and try again.');
    expect(algFriendlyAssistantError(new Error('Network request failed'))).toBe('Could not reach Aria. Check your internet connection and try again.');
  });
  it('a 404 says Aria is not set up yet', () => {
    expect(algFriendlyAssistantError({ status: 404, message: 'Function not found' }))
      .toBe('Aria is not set up yet — the Edge Function is not deployed. Ask Muse for the setup steps.');
  });
  it('a 401 says the login expired and names Aria', () => {
    expect(algFriendlyAssistantError({ status: 401, message: 'Invalid JWT' }))
      .toBe('Your login has expired. Log out and sign in again, then try Aria.');
  });
  it('a 429 says Aria is busy', () => {
    expect(algFriendlyAssistantError({ status: 429, message: 'Too many requests' }))
      .toBe('Aria is busy right now. Wait a minute and try again.');
  });
  it('an unknown failure falls back to "Aria could not answer"', () => {
    expect(algFriendlyAssistantError(null)).toBe('Aria could not answer. Please try again.');
    expect(algFriendlyAssistantError(undefined)).toBe('Aria could not answer. Please try again.');
  });
  it('the shared offline message names Aria', () => {
    expect(ALG_ASSISTANT_OFFLINE_MESSAGE).toContain('Aria needs internet');
    expect(ALG_ASSISTANT_OFFLINE_MESSAGE).not.toContain('AI assistant');
  });
});

describe('v2.2.38 — the rename: no user-visible "AI Assistant" anywhere', () => {
  it('the chat page says Aria (title, placeholder, thinking, labels) and never "AI Assistant"', () => {
    const page = src('../features/ALGAssistant.tsx');
    // v2.2.41: the header names the THREAD — Main chat shows "Aria", a
    // patient thread shows the patient's name.
    expect(page).toContain('<h1>{threadTitle}</h1>');
    expect(page).toContain("activeThread.id === ALG_ASSISTANT_MAIN_THREAD_ID ? 'Aria'");
    expect(page).toContain('Ask Aria…');
    expect(page).toContain('Offline — Aria unavailable');
    expect(page).toContain('Message Aria');
    expect(page).toContain('Aria is thinking');
    expect(page).toContain('what Aria will add or change');
    expect(page).toContain('Aria could not find');
    expect(page).toContain('Aria needs internet');
    expect(page).not.toContain('AI Assistant');
    expect(page).not.toContain('Ask the assistant');
    expect(page).not.toContain('Assistant is thinking');
    expect(page).not.toContain('The assistant needs internet');
    expect(page).not.toContain('the assistant will add or change');
  });
  it('the intro description under the name is gone', () => {
    const page = src('../features/ALGAssistant.tsx');
    expect(page).not.toContain('Ask me to add a medicine, change a price, add a patient');
    expect(page).not.toContain('I always show you what I will save before saving it');
  });
  it('the service carries no old "The AI" user-facing strings', () => {
    const svc = src('../services/ALGAssistantService.ts');
    expect(svc).not.toContain('The AI assistant needs internet');
    expect(svc).not.toContain('Could not reach the AI assistant');
    expect(svc).not.toContain('The AI is busy right now');
    expect(svc).not.toContain('The assistant could not answer');
    expect(svc).not.toContain('The assistant gave an answer');
    expect(svc).not.toContain('The assistant gave an empty answer');
  });
  it('the menus say Aria, never "AI Assistant"', () => {
    expect(src('../components/ALGLayout.tsx')).not.toContain('AI Assistant');
    expect(src('../features/ALGMore.tsx')).not.toContain('AI Assistant');
  });
});

describe('v2.2.39 — Aria\'s avatar is GONE (the portrait "didn\'t look right" — a plain chat icon replaces it everywhere; the sparkle went in v2.2.46)', () => {
  it('the avatar files are deleted from public/', () => {
    expect(existsSync(asset('../../public/aria-avatar.png'))).toBe(false);
    expect(existsSync(asset('../../public/aria-avatar-animated.webp'))).toBe(false);
  });
  it('the chat page references no avatar image and no avatar class', () => {
    const page = src('../features/ALGAssistant.tsx');
    expect(page).not.toContain('aria-avatar');
    expect(page).not.toContain('alg-aria-avatar');
    expect(page).not.toContain('alg-assistant-msg-avatar');
    expect(page).toContain('alg-aria-icon');
    expect(page).toContain('alg-assistant-msg-icon');
    expect(page).toContain('alg-assistant-empty-icon');
  });
  it('the nav tab shows the plain chat icon only, with no image (v2.2.46 — the FAB is gone)', () => {
    // The floating button is deleted; Aria is a bottom-nav tab with the
    // plain chat-bubble icon — no image, no sparkle anywhere.
    expect(existsSync(asset('../components/ALGAssistantFab.tsx'))).toBe(false);
    const layout = src('../components/ALGLayout.tsx');
    expect(layout).toContain("id: 'assistant'");
    expect(layout).toContain("icon: 'assistant'");
    expect(layout).not.toContain('aria-avatar');
    expect(src('../components/ALGIcons.tsx')).not.toContain('sparkle:');
  });
  it('the CSS has the icon classes and the full-height chat layout (no sticky input, no avatar classes)', () => {
    const css = src('../styles/ALGAssistant.css');
    expect(css).not.toContain('.alg-aria-avatar');
    expect(css).not.toContain('.alg-assistant-msg-avatar');
    expect(css).not.toContain('.alg-assistant-fab-img');
    expect(css).toContain('.alg-aria-icon');
    expect(css).toContain('.alg-assistant-msg-icon');
    expect(css).toContain('.alg-assistant-empty-icon');
    expect(css).toContain('.alg-assistant-row');
    // The chat fills the viewport (main is 100dvh) and the input sits
    // at the bottom by layout — the v2.2.38 sticky rule is gone, and
    // the 70px + safe-area clearance moved to the section padding.
    expect(css).toContain('.alg-main.alg-main-assistant');
    expect(css).toContain('height: 100dvh');
    expect(css).toContain('padding-bottom: calc(70px + env(safe-area-inset-bottom, 0px))');
    expect(css).not.toContain('position: sticky');
  });
});

describe('v2.2.38 — the native toast only fires for main-frame loads (no more raw "HTTP error 502: <url>" over Aria\'s message)', () => {
  it('both WebView error handlers gate their toast on isForMainFrame', () => {
    const java = src('../../../nahc-android/app/src/main/java/com/nahc/clinic/MainActivity.java');
    const gated = java.split('if (request != null && request.isForMainFrame()) showToast(msg);').length - 1;
    expect(gated).toBe(2);
    // The errors are still logged — only the toast is gated.
    expect(java).toContain('Log.e(TAG, msg);');
  });
  it('the intentional toasts (port change, download, back press) are untouched', () => {
    const java = src('../../../nahc-android/app/src/main/java/com/nahc/clinic/MainActivity.java');
    expect(java).toContain('Clinic app opened on a different connection');
    expect(java).toContain('Press back again to exit');
    expect(java).toContain('Saved to Downloads: ');
  });
});

describe('v2.2.38 — the Edge Function falls back on overload (the live failure of 2026-11-17)', () => {
  // The BEHAVIOUR is covered by v2235/smoke-test.mjs (30/30: 503/504/
  // 429 on the primary retry the fallback; 400/401 do not). These
  // pins keep the source shape the smoke test relies on from drifting.
  const fn = src('../../../v2235/gemini-assistant/index.ts');
  it('the fallback triggers on 404, 429, 503 and 504 — and NOT on 400', () => {
    expect(fn).toContain('return status === 404 || status === 429 || status === 503 || status === 504;');
    expect(fn).not.toContain('result.status === 404 || result.status === 400');
    expect(fn).toContain('shouldFallback(result.status)');
  });
  it('the system prompt introduces Aria by name — and it lives in the APP now (v2.2.40), not the function', () => {
    expect(src('../services/ALGAriaPrompts.ts')).toContain('You are Aria, the clinical AI assistant for Dr. Muhammad Nabeel Ashraf at Naseem Ashraf Homeopathic Clinic');
    expect(fn).not.toContain('You are Aria');
  });
  it('every user-facing error string says Aria, never "The AI"', () => {
    expect(fn).toContain('Aria took too long to answer');
    expect(fn).toContain('Aria is busy right now');
    expect(fn).toContain('Aria could not answer');
    expect(fn).not.toContain('The AI took too long');
    expect(fn).not.toContain('The AI is busy');
    expect(fn).not.toContain('The AI could not answer');
    expect(fn).not.toContain('The AI gave an answer');
    // v2.2.40: the unusable-answer string lives in the APP now (the app parses the envelope).
    expect(src('../services/ALGAssistantService.ts')).toContain('Aria gave an answer I could not use');
  });
  it('the 45s per-attempt timeout is kept', () => {
    expect(fn).toContain('Deno.env.get("GEMINI_TIMEOUT_MS") ?? "45000"');
  });
});
