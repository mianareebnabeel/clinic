import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { algEmptyDb } from '../services/ALGMigration';
import {
  ALG_ARIA_ALL_MODELS_BUSY_MESSAGE, algApplyAssistantActions, algAssistantContext, algAssistantReplyLanguage,
  algDuplicateConfirmation, algFindSimilarPatientByName, algInvokeAssistant, algInvokeParhezSearch,
  algParhezUngroundedMark, algResolveAssistantAction,
  type ALGAssistantClient,
} from '../services/ALGAssistantService';
import {
  ALG_ARIA_CHAT_SYSTEM_PROMPT, ALG_ARIA_PARHEZ_SEARCH_SYSTEM_PROMPT, ALG_ARIA_PARHEZ_UNGROUNDED_SYSTEM_PROMPT,
} from '../services/ALGAriaPrompts';
import { ALG_APP_VERSION } from '../services/ALGBackupService';
import type { ALGDb, ALGPatient } from '../types/ALGTypes';

const src = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');

/** Muhammad Uzair, NHC-103 — the live case (2026-11-17): Aria added "Uzair — NHC-104" beside him. */
const patientOf = (over: Partial<ALGPatient> = {}): ALGPatient => ({
  id: 'p1', patientCode: 'NHC-103', name: 'Muhammad Uzair', age: '21', gender: 'Male',
  contact: '+92 312 4827974', address: '', dob: '', notes: '', createdAt: '', ...over,
});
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
const clientWith = (data: unknown, error: unknown = null, seen: Record<string, unknown>[] = []): ALGAssistantClient => ({
  functions: {
    invoke: async (name: string, opts: { body: Record<string, unknown> }) => {
      seen.push({ name, body: opts.body });
      return { data, error };
    },
  },
});
/** The proxy turns a Gemini 503 into a 502 with Gemini's verbatim overload text — the live failure shape. */
const overload = () => ({
  data: null,
  error: fnErr(502, 'Aria could not answer: This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.'),
});
const bodyOf = (seen: Record<string, unknown>[], i: number) => seen[i].body as Record<string, unknown>;

describe('v2.2.42 — the parhez fallback: ungrounded, marked, parhez-only', () => {
  it('a grounded parhez that succeeds is returned as-is — no marking, one call, tools on', async () => {
    const seen: Record<string, unknown>[] = [];
    const out = await algInvokeParhezSearch(
      clientWith({ text: 'Foods to eat: daal, sabzi.' }, null, seen),
      'Esk lye kia prhez hona chahye btao mjhy', 'dietary precautions for kidney stone patient',
    );
    expect(out).toBe('Foods to eat: daal, sabzi.');
    expect(out).not.toContain('Internet check');
    expect(seen).toHaveLength(1);
    expect(bodyOf(seen, 0).tools).toEqual([{ google_search: {} }]);
    expect(bodyOf(seen, 0).systemPrompt).toBe(ALG_ARIA_PARHEZ_SEARCH_SYSTEM_PROMPT);
  });

  it('when every model is busy the SAME request retries WITHOUT grounding and the reply is marked', async () => {
    const seen: Record<string, unknown>[] = [];
    const out = await algInvokeParhezSearch(
      queueClient([overload(), overload(), { data: { text: 'Foods to eat: daal, sabzi. Avoid: palak.' }, error: null }], seen),
      'Esk lye kia prhez hona chahye btao mjhy', 'dietary precautions for kidney stone patient',
    );
    expect(out.startsWith(algParhezUngroundedMark('Esk lye kia prhez hona chahye btao mjhy'))).toBe(true);
    expect(out).toContain('Foods to eat: daal, sabzi. Avoid: palak.');
    // Two grounded pairs failed, then the ungrounded retry's first pair answered.
    expect(seen).toHaveLength(3);
    expect(bodyOf(seen, 0).tools).toEqual([{ google_search: {} }]);
    expect(bodyOf(seen, 1).tools).toEqual([{ google_search: {} }]);
    expect(bodyOf(seen, 2).tools).toBeUndefined();
    expect(bodyOf(seen, 2).systemPrompt).toBe(ALG_ARIA_PARHEZ_UNGROUNDED_SYSTEM_PROMPT);
    expect(bodyOf(seen, 2).model).toBe('gemini-3.8-flash');
    expect(String((bodyOf(seen, 2).messages as { text: string }[])[0].text)).toContain('dietary precautions for kidney stone patient');
  });

  it('a 429 quota failure on all models falls back too (not only a 503)', async () => {
    const seen: Record<string, unknown>[] = [];
    const quota = () => ({ data: null, error: fnErr(429, 'Aria is busy right now (quota). Please wait a minute and try again.') });
    const out = await algInvokeParhezSearch(
      queueClient([quota(), quota(), { data: { text: 'Foods to eat: daal.' }, error: null }], seen),
      'What is the parhez for kidney stone?', 'dietary precautions for kidney stone patient',
    );
    expect(out.startsWith(algParhezUngroundedMark('What is the parhez for kidney stone?'))).toBe(true);
    expect(seen).toHaveLength(3);
  });

  it('if the ungrounded retry ALSO fails on all models, the plain overload message is shown', async () => {
    const seen: Record<string, unknown>[] = [];
    // v2.2.43: the grounded search runs the 2 Gemini pairs; the
    // ungrounded retry runs the FULL chain (2 Gemini pairs + Muse) —
    // 5 calls before the plain overload message.
    await expect(algInvokeParhezSearch(
      queueClient([overload(), overload(), overload(), overload(), overload()], seen),
      'Esk lye kia prhez hona chahye', 'dietary precautions for kidney stone patient',
    )).rejects.toThrow(ALG_ARIA_ALL_MODELS_BUSY_MESSAGE);
    expect(seen).toHaveLength(5);
  });

  it('a non-retryable failure does NOT retry — the function is not deployed', async () => {
    const seen: Record<string, unknown>[] = [];
    await expect(algInvokeParhezSearch(
      queueClient([{ data: null, error: fnErr(404, 'Function not found') }], seen),
      'Esk lye kia prhez hona chahye', 'x',
    )).rejects.toThrow('not available right now');
    expect(seen).toHaveLength(1);
  });

  it('a non-retryable failure does NOT retry — the key is rejected', async () => {
    const seen: Record<string, unknown>[] = [];
    await expect(algInvokeParhezSearch(
      queueClient([{ data: null, error: fnErr(502, 'Gemini rejected the request: API key not valid. Please pass a valid API key.') }], seen),
      'Esk lye kia prhez hona chahye', 'x',
    )).rejects.toThrow('AI service rejected the request');
    expect(seen).toHaveLength(1);
  });

  it('an empty grounded answer does NOT retry — it throws the could-not-find message', async () => {
    const seen: Record<string, unknown>[] = [];
    await expect(algInvokeParhezSearch(clientWith({ text: '   ' }, null, seen), 'x', 'y'))
      .rejects.toThrow('could not find the parhez');
    expect(seen).toHaveLength(1);
  });

  it('the fallback is parhez-only: a chat call that fails on all models throws busy with NO extra retry', async () => {
    const seen: Record<string, unknown>[] = [];
    const db = dbOf({ patients: [patientOf()] });
    await expect(algInvokeAssistant(
      queueClient([overload(), overload(), overload()], seen),
      { messages: [{ role: 'user', text: 'hello' }], context: algAssistantContext(db, 'hello') },
    )).rejects.toThrow(ALG_ARIA_ALL_MODELS_BUSY_MESSAGE);
    expect(seen).toHaveLength(3); // the full chain: 2 Gemini pairs + Muse (v2.2.43)
  });
});

describe('v2.2.42 — the ungrounded marking (in the doctor\'s language)', () => {
  it('Roman Urdu, Urdu script and English are detected on whole words', () => {
    expect(algAssistantReplyLanguage('Esk lye kia prhez hona chahye btao mjhy')).toBe('ur');
    expect(algAssistantReplyLanguage('اس کے لیے کیا پرہیز ہونا چاہیے')).toBe('ur');
    expect(algAssistantReplyLanguage('What is the parhez for kidney stone?')).toBe('en');
    expect(algAssistantReplyLanguage('kidney stone diet')).toBe('en');
    // "hai" inside "Shanghai" is not Roman Urdu — whole-word matching only.
    expect(algAssistantReplyLanguage('Shanghai hospital report')).toBe('en');
  });

  it('the mark says the internet check failed and the doctor must verify', () => {
    const ur = algParhezUngroundedMark('Esk lye kia prhez hona chahye');
    expect(ur).toContain('Internet check nahi ho saka');
    expect(ur).toContain('doctor verify kar lein');
    const en = algParhezUngroundedMark('What is the parhez?');
    expect(en).toContain('internet check could not run');
    expect(en).toContain('verify it before using it');
  });

  it('the ungrounded prompt never claims a web search and never suggests medicines', () => {
    expect(ALG_ARIA_PARHEZ_UNGROUNDED_SYSTEM_PROMPT).toContain('own knowledge');
    expect(ALG_ARIA_PARHEZ_UNGROUNDED_SYSTEM_PROMPT).toContain('Do NOT claim to have searched the internet');
    expect(ALG_ARIA_PARHEZ_UNGROUNDED_SYSTEM_PROMPT).not.toContain('google_search');
    expect(ALG_ARIA_PARHEZ_UNGROUNDED_SYSTEM_PROMPT).toContain('never suggest medicines');
    expect(ALG_ARIA_PARHEZ_UNGROUNDED_SYSTEM_PROMPT).not.toBe(ALG_ARIA_PARHEZ_SEARCH_SYSTEM_PROMPT);
  });
});

describe('v2.2.42 — the duplicate-patient guard', () => {
  it('exact match, case-insensitive and whitespace-normalized', () => {
    const db = dbOf({ patients: [patientOf()] });
    expect(algFindSimilarPatientByName(db, 'muhammad uzair')?.patientCode).toBe('NHC-103');
    expect(algFindSimilarPatientByName(db, '  Muhammad   Uzair ')?.patientCode).toBe('NHC-103');
  });

  it('the live case: "Uzair" matches "Muhammad Uzair"', () => {
    const db = dbOf({ patients: [patientOf()] });
    expect(algFindSimilarPatientByName(db, 'Uzair')?.patientCode).toBe('NHC-103');
  });

  it('contained the other way: "Muhammad Uzair" matches an on-file "Uzair"', () => {
    const db = dbOf({ patients: [patientOf({ name: 'Uzair', patientCode: 'NHC-104' })] });
    expect(algFindSimilarPatientByName(db, 'Muhammad Uzair')?.patientCode).toBe('NHC-104');
  });

  it('a short name does not match by accident — "Ali" is not "Khalid"', () => {
    const db = dbOf({ patients: [patientOf({ name: 'Khalid', patientCode: 'NHC-105' })] });
    expect(algFindSimilarPatientByName(db, 'Ali')).toBeUndefined();
    expect(algFindSimilarPatientByName(db, 'Al')).toBeUndefined();
  });

  it('an exact short name still matches — "Ali" is "Ali"', () => {
    const db = dbOf({ patients: [patientOf({ name: 'Ali', patientCode: 'NHC-106' })] });
    expect(algFindSimilarPatientByName(db, 'Ali')?.patientCode).toBe('NHC-106');
  });

  it('no match and an empty name find nothing', () => {
    const db = dbOf({ patients: [patientOf()] });
    expect(algFindSimilarPatientByName(db, 'Bilal Ahmed')).toBeUndefined();
    expect(algFindSimilarPatientByName(db, '')).toBeUndefined();
    expect(algFindSimilarPatientByName(db, '   ')).toBeUndefined();
  });

  it('add_patient with a similar name is BLOCKED and asks the doctor — nothing is created', () => {
    const db = dbOf({ patients: [patientOf()] });
    const action = { type: 'add_patient' as const, name: 'Uzair', age: '21', gender: 'Male' };
    const preview = algResolveAssistantAction(db, action);
    expect(preview.valid).toBe(false);
    expect(preview.error).toContain('NHC-103');
    expect(preview.error).toContain('Muhammad Uzair');
    expect(preview.error).toContain('naya patient hai');
    expect(preview.duplicate?.existingCode).toBe('NHC-103');
    expect(preview.duplicate?.existingId).toBe('p1');
    expect(preview.duplicate?.action).toEqual(action);
    const { db: next } = algApplyAssistantActions(db, [preview]);
    expect(next.patients).toHaveLength(1);
  });

  it('add_patient with a genuinely new name creates after confirm', () => {
    const db = dbOf({ patients: [patientOf()] });
    const preview = algResolveAssistantAction(db, { type: 'add_patient', name: 'Bilal Ahmed', age: '30', gender: 'Male' });
    expect(preview.valid).toBe(true);
    const { db: next } = algApplyAssistantActions(db, [preview]);
    expect(next.patients).toHaveLength(2);
    expect(next.patients[1].name).toBe('Bilal Ahmed');
    // The code comes from the settings counter (101 in a fresh db),
    // not from max(existing codes) — the seeded NHC-103 does not move it.
    expect(next.patients[1].patientCode).toBe('NHC-101');
  });

  it('after the doctor confirms "naya patient hai", the same action creates', () => {
    const db = dbOf({ patients: [patientOf()] });
    const action = { type: 'add_patient' as const, name: 'Uzair', age: '21', gender: 'Male' };
    const preview = algResolveAssistantAction(db, action, { allowDuplicatePatient: true });
    expect(preview.valid).toBe(true);
    const { db: next } = algApplyAssistantActions(db, [preview]);
    expect(next.patients).toHaveLength(2);
    expect(next.patients[1].name).toBe('Uzair');
  });

  it('the confirmed-new path still warns when the name AND phone both match', () => {
    const db = dbOf({ patients: [patientOf()] });
    const preview = algResolveAssistantAction(
      db,
      { type: 'add_patient', name: 'Muhammad Uzair', contact: '+92 312 4827974' },
      { allowDuplicatePatient: true },
    );
    expect(preview.valid).toBe(true);
    expect(preview.warning).toContain('already on file');
  });

  it('the confirmation matcher: new / same / unclear', () => {
    expect(algDuplicateConfirmation('naya patient hai')).toBe('new');
    expect(algDuplicateConfirmation('haan naya hai')).toBe('new');
    expect(algDuplicateConfirmation('add kar do')).toBe('new');
    expect(algDuplicateConfirmation('alag patient hai')).toBe('new');
    expect(algDuplicateConfirmation('yehi wala hai')).toBe('same');
    expect(algDuplicateConfirmation('wahi hai')).toBe('same');
    expect(algDuplicateConfirmation('same patient hai')).toBe('same');
    // A bare "haan" cannot answer "yehi wala hai, ya naya patient hai?" — unclear.
    expect(algDuplicateConfirmation('haan')).toBe('unclear');
    expect(algDuplicateConfirmation('theek hai')).toBe('unclear');
    expect(algDuplicateConfirmation('')).toBe('unclear');
  });

  it('the chat prompt tells Aria to check before adding a patient', () => {
    expect(ALG_ARIA_CHAT_SYSTEM_PROMPT).toContain('very similar name');
    expect(ALG_ARIA_CHAT_SYSTEM_PROMPT).toContain('do NOT return add_patient');
    expect(ALG_ARIA_CHAT_SYSTEM_PROMPT).toContain('Muhammad Uzair');
  });

  it('the component wires the guard: pending question, intercept, re-run on confirm', () => {
    const tsx = src('../features/ALGAssistant.tsx');
    expect(tsx).toContain('pendingDuplicate');
    expect(tsx).toContain('algDuplicateConfirmation');
    expect(tsx).toContain('allowDuplicatePatient: true');
    expect(tsx).toContain("role: 'assistant', text: question");
  });

  it('no delete action exists — the NHC-103/NHC-104 duplicate is the doctor\'s to resolve, not the app\'s', () => {
    const svc = src('../services/ALGAssistantService.ts');
    expect(svc).not.toContain("'delete_patient'");
    expect(svc).not.toContain('"delete_patient"');
    expect(svc).not.toContain("'delete_medicine'");
  });
});

describe('v2.2.42 — version pins', () => {
  it('the app version constant is 2.2.45', () => { expect(ALG_APP_VERSION).toBe('2.2.55'); });
  it('package.json and the manifest agree on 2.2.45 / versionCode 46', () => {
    expect(JSON.parse(src('../../package.json')).version).toBe('2.2.55');
    const xml = src('../../../nahc-android/app/src/main/AndroidManifest.xml');
    expect(xml).toContain('android:versionCode="57"');
    expect(xml).toContain('android:versionName="2.2.55"');
  });
  it('the service-worker cache name is bumped to v2.2.42', () => {
    expect(src('../../public/sw.js')).toContain('nahc-clinic-v2.2.55');
  });
});

describe('v2.2.42 — the sync strip no longer pushes Aria\'s input off-screen', () => {
  it('the layout gives the content column the assistant class on the Aria page only', () => {
    const layout = src('../components/ALGLayout.tsx');
    expect(layout).toContain("page === 'assistant' ? 'alg-content alg-content-assistant' : 'alg-content'");
  });

  it('the viewport height lives on the content column and main flexes into what is left', () => {
    const css = src('../styles/ALGAssistant.css');
    expect(css).toContain('.alg-content.alg-content-assistant { height: 100dvh; }');
    // main must NOT be a fixed 100dvh any more — with the strip in
    // flow above it, a fixed 100dvh made the page 169px too tall and
    // the input bar slid below the fold (headless probe, 2026-11-17).
    const mainRule = css.split('.alg-main.alg-main-assistant')[1].split('}')[0];
    expect(mainRule).toContain('flex: 1');
    expect(mainRule).toContain('min-height: 0');
    expect(mainRule).not.toContain('100dvh');
  });
});
