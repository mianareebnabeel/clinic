import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { algEmptyDb } from '../services/ALGMigration';
import {
  ALG_ARIA_ALL_MODELS_BUSY_MESSAGE, algAssistantContext, algClassifyProxyError,
  algInvokeAssistant, algInvokeParhezSearch, algParhezUngroundedMark,
  type ALGAssistantClient,
} from '../services/ALGAssistantService';
import {
  ALG_ARIA_GEMINI_CHAIN, ALG_ARIA_MODEL_CHAIN, ALG_ARIA_MUSE_MODEL,
} from '../services/ALGAriaPrompts';
import { algInvokeSmartFill } from '../services/ALGSmartFillService';
import { ALG_APP_VERSION } from '../services/ALGBackupService';
import type { ALGDb } from '../types/ALGTypes';

const src = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');

const dbOf = (over: Partial<ALGDb> = {}): ALGDb => ({ ...algEmptyDb(), ...over });

/** A supabase-js FunctionsHttpError shaped like the real one: a status + the raw Response as `context`. */
const fnErr = (status: number, bodyError: string) => ({
  status,
  message: 'Edge Function returned a non-2xx status code',
  context: { status, json: async () => ({ error: bodyError }) },
});
/** A mock client that answers from a queue — one response per proxy call, so the chain's attempts are observable. */
const queueClient = (responses: { data: unknown; error: unknown }[], seen: Record<string, unknown>[] = []): ALGAssistantClient => ({
  functions: {
    invoke: async (name: string, opts: { body: Record<string, unknown> }) => {
      seen.push({ name, body: opts.body });
      const next = responses.shift();
      if (!next) throw new Error('no more mocked responses');
      return next;
    },
  },
});
/** The proxy turns a provider 503 into a 502 carrying the overload text — the live failure shape. */
const overload = () => ({
  data: null,
  error: fnErr(502, 'Aria could not answer: This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.'),
});
const bodyOf = (seen: Record<string, unknown>[], i: number) => seen[i].body as Record<string, unknown>;
const okEnvelope = { text: JSON.stringify({ reply: 'Hi', actions: [] }) };

describe('v2.2.43 — the chain: Muse via OpenRouter is the final step', () => {
  it('the chain is two Gemini pairs, then Muse last — a single attempt with no fallback pair', () => {
    expect(ALG_ARIA_MODEL_CHAIN).toEqual([
      { model: 'gemini-3.8-flash', fallbackModel: 'gemini-3.5-flash-lite' },
      { model: 'gemini-3.6-flash', fallbackModel: 'gemini-3.1-flash-lite' },
      { model: 'meta/muse-spark-1.3' },
    ]);
    expect(ALG_ARIA_MUSE_MODEL).toBe('meta/muse-spark-1.3');
    // Gemini free stays primary: the paid model is LAST, never first.
    expect(ALG_ARIA_MODEL_CHAIN[0].model).toBe('gemini-3.8-flash');
    expect(ALG_ARIA_MODEL_CHAIN[ALG_ARIA_MODEL_CHAIN.length - 1].model).toBe('meta/muse-spark-1.3');
    expect(ALG_ARIA_MODEL_CHAIN[ALG_ARIA_MODEL_CHAIN.length - 1].fallbackModel).toBeUndefined();
  });
  it('the Gemini-only chain is exactly the two Gemini pairs (the grounded parhez search uses it)', () => {
    expect(ALG_ARIA_GEMINI_CHAIN).toEqual([
      { model: 'gemini-3.8-flash', fallbackModel: 'gemini-3.5-flash-lite' },
      { model: 'gemini-3.6-flash', fallbackModel: 'gemini-3.1-flash-lite' },
    ]);
    expect(ALG_ARIA_GEMINI_CHAIN.every(p => p.model.startsWith('gemini-'))).toBe(true);
  });
  it('the Contributor variant is NEVER in the chain — Standard tier only (Meta may train on Contributor prompts)', () => {
    const all = ALG_ARIA_MODEL_CHAIN.flatMap(p => [p.model, p.fallbackModel].filter((m): m is string => typeof m === 'string'));
    expect(all).not.toContain('meta/muse-spark-1.3-contributor');
    expect(all.some(m => m.toLowerCase().includes('contributor'))).toBe(false);
    expect(all.filter(m => m === 'meta/muse-spark-1.3')).toHaveLength(1);
  });
  it('a chat where both Gemini pairs are busy is answered by Muse (the third call carries meta/muse-spark-1.3)', async () => {
    const seen: Record<string, unknown>[] = [];
    const out = await algInvokeAssistant(queueClient([
      overload(), overload(),
      { data: okEnvelope, error: null },
    ], seen), {
      messages: [{ role: 'user', text: 'hi' }], context: algAssistantContext(dbOf(), 'hi'),
    });
    expect(out.reply).toBe('Hi');
    expect(seen).toHaveLength(3);
    expect(bodyOf(seen, 0).model).toBe('gemini-3.8-flash');
    expect(bodyOf(seen, 1).model).toBe('gemini-3.6-flash');
    expect(bodyOf(seen, 2).model).toBe('meta/muse-spark-1.3');
    expect(bodyOf(seen, 2).fallbackModel).toBeUndefined(); // single attempt — no fallback pair
    expect(bodyOf(seen, 2).generationConfig).toEqual({ temperature: 0.2, responseMimeType: 'application/json' });
  });
  it('a photo question reaches Muse with the file attached (the function translates it to image_url)', async () => {
    const seen: Record<string, unknown>[] = [];
    const file = { name: 'kub.jpg', mimeType: 'image/jpeg', data: 'aGVsbG8=' };
    const out = await algInvokeAssistant(queueClient([
      overload(), overload(),
      { data: { text: JSON.stringify({ reply: 'KUB Ultrasound — 7 mm calculus.', actions: [], report: { detected: true, unreadable: false, title: 'KUB Ultrasound', findings: [], allNormal: false, noRange: [], notes: ['Right kidney: 7 mm calculus in the distal ureter near the VUJ'], impression: 'Calculus.' } }) }, error: null },
    ], seen), {
      messages: [{ role: 'user', text: 'Read this report' }], context: algAssistantContext(dbOf(), 'report'), file,
    });
    expect(out.report?.notes).toContain('Right kidney: 7 mm calculus in the distal ureter near the VUJ');
    expect(bodyOf(seen, 2).model).toBe('meta/muse-spark-1.3');
    expect(bodyOf(seen, 2).file).toEqual(file);
  });
  it('when ALL fail — Gemini pairs AND Muse — the plain message shows, naming no provider', async () => {
    const seen: Record<string, unknown>[] = [];
    await expect(algInvokeAssistant(queueClient([overload(), overload(), overload()], seen), {
      messages: [{ role: 'user', text: 'hi' }], context: algAssistantContext(dbOf(), 'hi'),
    })).rejects.toThrow(ALG_ARIA_ALL_MODELS_BUSY_MESSAGE);
    expect(seen).toHaveLength(3); // capped at the chain length
    expect(ALG_ARIA_ALL_MODELS_BUSY_MESSAGE).toBe('Aria can\u2019t answer right now — all of the AI models are busy. Please try again in a little while.');
    expect(ALG_ARIA_ALL_MODELS_BUSY_MESSAGE).not.toContain('Gemini');
    expect(ALG_ARIA_ALL_MODELS_BUSY_MESSAGE).not.toContain('high demand');
  });
  it('the chain covers smart-fill too — Muse fills the form when both Gemini pairs are busy', async () => {
    const seen: Record<string, unknown>[] = [];
    const fill = await algInvokeSmartFill(queueClient([
      overload(), overload(),
      { data: { text: JSON.stringify({ complaint: 'Cough' }) }, error: null },
    ], seen), 'khansi hai');
    expect(fill).toEqual({ complaint: 'Cough' });
    expect(seen).toHaveLength(3);
    expect(bodyOf(seen, 2).model).toBe('meta/muse-spark-1.3');
  });
});

describe('v2.2.43 — OpenRouter failures: credits, missing secret, rejection', () => {
  it('a 402 on the Muse step throws the credits message immediately — no further retry is possible', async () => {
    const seen: Record<string, unknown>[] = [];
    await expect(algInvokeAssistant(queueClient([
      overload(), overload(),
      { data: null, error: fnErr(402, 'Aria\u2019s OpenRouter credits are finished. Add credits at openrouter.ai to use Muse again.') },
    ], seen), {
      messages: [{ role: 'user', text: 'hi' }], context: algAssistantContext(dbOf(), 'hi'),
    })).rejects.toThrow('AI credits are finished');
    expect(seen).toHaveLength(3);
  });
  it('the classifier treats a 402 as non-retryable', async () => {
    const c = await algClassifyProxyError(fnErr(402, 'Aria\u2019s OpenRouter credits are finished. Add credits at openrouter.ai to use Muse again.'));
    expect(c.retryable).toBe(false);
    expect(c.message).toContain('AI credits are finished');
  });
  it('a missing OPENROUTER_API_KEY secret does NOT retry and names the secret', async () => {
    const seen: Record<string, unknown>[] = [];
    await expect(algInvokeAssistant(queueClient([
      overload(), overload(),
      { data: null, error: fnErr(500, 'OPENROUTER_API_KEY is not set on this function. Add it in Edge Functions → Secrets.') },
    ], seen), {
      messages: [{ role: 'user', text: 'hi' }], context: algAssistantContext(dbOf(), 'hi'),
    })).rejects.toThrow('contact the clinic owner to finish the setup');
    expect(seen).toHaveLength(3);
  });
  it('an OpenRouter rejection (400/401/403) does NOT retry — the same payload would fail on any model', async () => {
    const seen: Record<string, unknown>[] = [];
    await expect(algInvokeAssistant(queueClient([
      overload(), overload(),
      { data: null, error: fnErr(502, 'OpenRouter rejected the request: No auth credentials found.') },
      { data: okEnvelope, error: null },
    ], seen), {
      messages: [{ role: 'user', text: 'hi' }], context: algAssistantContext(dbOf(), 'hi'),
    })).rejects.toThrow('AI service rejected the request');
    expect(seen).toHaveLength(3);
  });
  it('the classifier treats an OpenRouter rejection as non-retryable (and a Gemini one still is too)', async () => {
    const c1 = await algClassifyProxyError(fnErr(502, 'OpenRouter rejected the request: bad key.'));
    expect(c1.retryable).toBe(false);
    const c2 = await algClassifyProxyError(fnErr(502, 'Gemini rejected the request: bad key.'));
    expect(c2.retryable).toBe(false);
  });
  it('an OpenRouter 429/503 IS retryable (the next model has its own quota pool)', async () => {
    const c1 = await algClassifyProxyError(fnErr(429, 'Aria is busy right now (quota). Please wait a minute and try again.'));
    expect(c1.retryable).toBe(true);
    const c2 = await algClassifyProxyError(fnErr(502, 'Aria could not answer: OpenRouter is overloaded.'));
    expect(c2.retryable).toBe(true);
  });
});

describe('v2.2.43 — the grounded parhez search never reaches Muse; the ungrounded retry uses the full chain', () => {
  it('the grounded search fails on the Gemini pairs only — Muse never sees a grounded request', async () => {
    const seen: Record<string, unknown>[] = [];
    const out = await algInvokeParhezSearch(
      queueClient([overload(), overload(), { data: { text: 'Foods to eat: daal, sabzi.' }, error: null }], seen),
      'Esk lye kia prhez hona chahye btao mjhy', 'dietary precautions for kidney stone patient',
    );
    expect(out.startsWith(algParhezUngroundedMark('Esk lye kia prhez hona chahye btao mjhy'))).toBe(true);
    expect(seen).toHaveLength(3);
    // The two grounded calls are Gemini-only, tools on.
    expect(bodyOf(seen, 0).tools).toEqual([{ google_search: {} }]);
    expect(bodyOf(seen, 0).model).toBe('gemini-3.8-flash');
    expect(bodyOf(seen, 1).tools).toEqual([{ google_search: {} }]);
    expect(bodyOf(seen, 1).model).toBe('gemini-3.6-flash');
    // No grounded call ever carried the Muse model.
    expect(seen.filter(s => (s.body as Record<string, unknown>).tools !== undefined).every(s => String((s.body as Record<string, unknown>).model).startsWith('gemini-'))).toBe(true);
    // The ungrounded retry restarts the full chain at pair 1.
    expect(bodyOf(seen, 2).tools).toBeUndefined();
    expect(bodyOf(seen, 2).model).toBe('gemini-3.8-flash');
  });
  it('the ungrounded retry goes through the FULL chain — Muse answers when both Gemini pairs are busy', async () => {
    const seen: Record<string, unknown>[] = [];
    const out = await algInvokeParhezSearch(
      queueClient([
        overload(), overload(), // grounded: both Gemini pairs busy
        overload(), overload(), // ungrounded: both Gemini pairs busy again
        { data: { text: 'Foods to eat: daal, sabzi. Avoid: palak.' }, error: null }, // Muse answers
      ], seen),
      'Esk lye kia prhez hona chahye btao mjhy', 'dietary precautions for kidney stone patient',
    );
    expect(out.startsWith(algParhezUngroundedMark('Esk lye kia prhez hona chahye btao mjhy'))).toBe(true);
    expect(out).toContain('Foods to eat: daal, sabzi. Avoid: palak.');
    expect(seen).toHaveLength(5);
    expect(bodyOf(seen, 4).model).toBe('meta/muse-spark-1.3');
    expect(bodyOf(seen, 4).tools).toBeUndefined();
  });
  it('the ungrounded retry failing on ALL models (incl. Muse) shows the plain overload message', async () => {
    const seen: Record<string, unknown>[] = [];
    await expect(algInvokeParhezSearch(
      queueClient([overload(), overload(), overload(), overload(), overload()], seen),
      'Esk lye kia prhez hona chahye', 'dietary precautions for kidney stone patient',
    )).rejects.toThrow(ALG_ARIA_ALL_MODELS_BUSY_MESSAGE);
    expect(seen).toHaveLength(5);
  });
});

describe('v2.2.43 — no secrets, no endpoints, no Contributor tier anywhere in the app', () => {
  // Comments name the secrets only to say they must NOT be here ("the
  // AIza token (still pinned by test)") — strip them so the scan pins
  // the actual code. The parent's delivery check greps the built
  // bundle too, where no comment survives.
  const stripComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1');
  const appSrc = () => stripComments(
    src('../services/ALGAriaPrompts.ts') + src('../services/ALGAssistantService.ts') + src('../services/ALGSmartFillService.ts') + src('../features/ALGAssistant.tsx'),
  );
  it('the OpenRouter endpoint is NOT in the app — only the function calls it', () => {
    expect(appSrc()).not.toContain('openrouter.ai');
  });
  it('no API-key secret name is in the app — the keys live only in function secrets', () => {
    expect(appSrc()).not.toContain('OPENROUTER_API_KEY');
    expect(appSrc()).not.toContain('GEMINI_API_KEY');
    expect(appSrc()).not.toContain('AIza');
    expect(appSrc()).not.toContain('generativelanguage');
  });
  it('the Contributor tier is never named in the app', () => {
    expect(appSrc().toLowerCase()).not.toContain('contributor');
  });
  it('the Muse model id appears exactly once in the app (the chain constant)', () => {
    const hits = appSrc().split('meta/muse-spark-1.3').length - 1;
    expect(hits).toBe(1);
  });
});

describe('v2.2.43 — version pins', () => {
  it('the app version constant is 2.2.45', () => { expect(ALG_APP_VERSION).toBe('2.2.55'); });
  it('package.json and the manifest agree on 2.2.45 / versionCode 46', () => {
    expect(JSON.parse(src('../../package.json')).version).toBe('2.2.55');
    const xml = src('../../../nahc-android/app/src/main/AndroidManifest.xml');
    expect(xml).toContain('android:versionCode="57"');
    expect(xml).toContain('android:versionName="2.2.55"');
  });
  it('the service-worker cache name is bumped to v2.2.43', () => {
    expect(src('../../public/sw.js')).toContain('nahc-clinic-v2.2.55');
  });
});
