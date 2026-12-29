import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { algEmptyDb } from '../services/ALGMigration';
import {
  ALG_ARIA_ALL_MODELS_BUSY_MESSAGE, ALG_ASSISTANT_CHAT_KEY, ALG_ASSISTANT_LAST_FILE_KEY, ALG_ASSISTANT_MAIN_THREAD_ID,
  ALG_ASSISTANT_THREADS_KEY, algAssistantContext, algAssistantThreadIdForPatient, algAssistantThreadPreview,
  algAssistantThreadTime, algClassifyProxyError, algDeleteAssistantThread, algEnsureAssistantThread,
  algInvokeAssistant, algInvokeParhezSearch, algLoadAssistantThreads, algSaveAssistantThreads, algTouchAssistantThread,
  type ALGAssistantChatEntry, type ALGAssistantClient, type ALGAssistantThreadsState,
} from '../services/ALGAssistantService';
import { algInvokeSmartFill } from '../services/ALGSmartFillService';
import { ALG_ARIA_CHAT_SYSTEM_PROMPT, ALG_ARIA_MODEL_CHAIN } from '../services/ALGAriaPrompts';
import { ALG_APP_VERSION } from '../services/ALGBackupService';
import { ALG_LOCAL_DATA_KEYS } from '../services/ALGStorage';
import { algToday } from '../utils/ALGUtils';
import type { ALGAppointment, ALGBpReading, ALGDb, ALGMedicine, ALGPatient, ALGPrescription, ALGRxItem, ALGSugarReading } from '../types/ALGTypes';

const src = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const today = algToday();
const tomorrow = (() => { const d = new Date(); d.setDate(d.getDate() + 1); return d.toISOString().slice(0, 10); })();

const medOf = (over: Partial<ALGMedicine> = {}): ALGMedicine => ({
  id: 'm1', name: 'Berberis Vulgaris', potency: 'Q', price: 450, form: 'Drops', category: '', active: true, code: 'NAH-104',
  priceVariants: [{ id: 'pv1', form: 'Drops', qty: 10, unit: 'ml', price: 450 }],
  stockQty: 0, reorderLevel: 0,
  ...over,
});
const patientOf = (over: Partial<ALGPatient> = {}): ALGPatient => ({
  id: 'p1', patientCode: 'NHC-104', name: 'Muhammad Uzair', age: '22', gender: 'Male',
  contact: '+92 312 4827974', address: '', dob: '', notes: '', createdAt: '', ...over,
});
const dbOf = (over: Partial<ALGDb> = {}): ALGDb => ({ ...algEmptyDb(), ...over });
const lineOf = (over: Partial<ALGRxItem> = {}): ALGRxItem => ({
  itemType: 'single', name: 'Berberis Vulgaris', code: 'NAH-104', potency: 'Q', dose: '10 Drops',
  freq: '2x daily', timing: '', price: 450, form: 'Drops', qty: 1, unitPrice: 450, ...over,
});
const rxOf = (over: Partial<ALGPrescription> = {}): ALGPrescription => ({
  id: 'rx1', rxNumber: 'RX-00003', patientId: 'p1', date: today, complaint: 'Kidney stone pain',
  diagnosis: 'Renal calculi.', medicines: [lineOf()], consultFee: 500, visitType: 'physical',
  discount: { type: 'flat', value: 0 }, feeWaived: false, hideNames: false, showPrice: true,
  paymentMethod: 'Cash', paymentStatus: 'Unpaid', paidAmount: 0, ...over,
});
const apptOf = (over: Partial<ALGAppointment> = {}): ALGAppointment => ({
  id: 'ap1', patientId: 'p1', name: 'Muhammad Uzair', phone: '+92 312 4827974',
  date: tomorrow, time: '10:30', purpose: 'Follow-up', status: 'scheduled', createdAt: '', ...over,
});
const bpOf = (over: Partial<ALGBpReading> = {}): ALGBpReading => ({
  id: 'bp1', patientId: 'p1', date: today, time: '09:00', slot: 'morning', systolic: 140, diastolic: 90, note: '', createdAt: '', ...over,
});
const sugarOf = (over: Partial<ALGSugarReading> = {}): ALGSugarReading => ({
  id: 'sg1', patientId: 'p1', date: today, time: '08:00', slot: 'Morning', context: 'fasting', value: 180, unit: 'mg/dL', note: '', createdAt: '', ...over,
});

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
const okEnvelope = { text: JSON.stringify({ reply: 'Hi', actions: [] }) };

describe('v2.2.41 — the model chain: four models, two pairs', () => {
  it('the chain is two Flash/Lite pairs in order — the 2.2.40 pair first, so existing behaviour is unchanged — then Muse via OpenRouter (v2.2.43)', () => {
    expect(ALG_ARIA_MODEL_CHAIN).toEqual([
      { model: 'gemini-3.8-flash', fallbackModel: 'gemini-3.5-flash-lite' },
      { model: 'gemini-3.6-flash', fallbackModel: 'gemini-3.1-flash-lite' },
      { model: 'meta/muse-spark-1.3' },
    ]);
    const all = ALG_ARIA_MODEL_CHAIN.flatMap(p => [p.model, p.fallbackModel].filter((m): m is string => typeof m === 'string'));
    expect(new Set(all).size).toBe(5);
    expect(all.filter(m => m.startsWith('gemini-')).every(m => !m.includes('2.5') && !m.includes('3.7'))).toBe(true); // no deprecated models
  });
  it('a healthy first pair answers in one call', async () => {
    const seen: Record<string, unknown>[] = [];
    const out = await algInvokeAssistant(queueClient([{ data: okEnvelope, error: null }], seen), {
      messages: [{ role: 'user', text: 'hi' }], context: algAssistantContext(dbOf(), 'hi'),
    });
    expect(out.reply).toBe('Hi');
    expect(seen).toHaveLength(1);
    const body = seen[0].body as Record<string, unknown>;
    expect(body.model).toBe('gemini-3.8-flash');
    expect(body.fallbackModel).toBe('gemini-3.5-flash-lite');
  });
  it('a 503 overload on pair 1 advances to pair 2 and the answer arrives', async () => {
    const seen: Record<string, unknown>[] = [];
    const out = await algInvokeAssistant(queueClient([
      { data: null, error: fnErr(502, 'Aria could not answer: This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.') },
      { data: okEnvelope, error: null },
    ], seen), {
      messages: [{ role: 'user', text: 'hi' }], context: algAssistantContext(dbOf(), 'hi'),
    });
    expect(out.reply).toBe('Hi');
    expect(seen).toHaveLength(2);
    expect((seen[0].body as Record<string, unknown>).model).toBe('gemini-3.8-flash');
    expect((seen[1].body as Record<string, unknown>).model).toBe('gemini-3.6-flash');
    expect((seen[1].body as Record<string, unknown>).fallbackModel).toBe('gemini-3.1-flash-lite');
  });
  it('a 429 advances too (the next pair has its own quota pool)', async () => {
    const seen: Record<string, unknown>[] = [];
    const out = await algInvokeAssistant(queueClient([
      { data: null, error: fnErr(429, 'Aria is busy right now (quota). Please wait a minute and try again.') },
      { data: okEnvelope, error: null },
    ], seen), {
      messages: [{ role: 'user', text: 'hi' }], context: algAssistantContext(dbOf(), 'hi'),
    });
    expect(out.reply).toBe('Hi');
    expect(seen).toHaveLength(2);
  });
  it('a timeout advances too', async () => {
    const seen: Record<string, unknown>[] = [];
    const out = await algInvokeAssistant(queueClient([
      { data: null, error: fnErr(502, 'Aria took too long to answer. Please try again.') },
      { data: okEnvelope, error: null },
    ], seen), {
      messages: [{ role: 'user', text: 'hi' }], context: algAssistantContext(dbOf(), 'hi'),
    });
    expect(out.reply).toBe('Hi');
    expect(seen).toHaveLength(2);
  });
  it('a retired model name (404 inside a 502) advances too', async () => {
    const seen: Record<string, unknown>[] = [];
    const out = await algInvokeAssistant(queueClient([
      { data: null, error: fnErr(502, 'Aria could not answer: models/gemini-3.8-flash is not found for API version v1beta.') },
      { data: okEnvelope, error: null },
    ], seen), {
      messages: [{ role: 'user', text: 'hi' }], context: algAssistantContext(dbOf(), 'hi'),
    });
    expect(out.reply).toBe('Hi');
    expect(seen).toHaveLength(2);
  });
  it('when ALL pairs fail, the plain-words overload message shows — never Gemini\u2019s raw text', async () => {
    const seen: Record<string, unknown>[] = [];
    const overload = { data: null, error: fnErr(502, 'Aria could not answer: This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.') };
    await expect(algInvokeAssistant(queueClient([overload, { ...overload }, { ...overload }], seen), {
      messages: [{ role: 'user', text: 'hi' }], context: algAssistantContext(dbOf(), 'hi'),
    })).rejects.toThrow(ALG_ARIA_ALL_MODELS_BUSY_MESSAGE);
    expect(seen).toHaveLength(3); // capped at the chain length — a single message never hangs on retries
    expect(ALG_ARIA_ALL_MODELS_BUSY_MESSAGE).not.toContain('high demand');
  });
  it('a 404 (function missing) does NOT retry — it is not a model failure', async () => {
    const seen: Record<string, unknown>[] = [];
    await expect(algInvokeAssistant(queueClient([
      { data: null, error: fnErr(404, 'Function not found') },
      { data: okEnvelope, error: null },
    ], seen), {
      messages: [{ role: 'user', text: 'hi' }], context: algAssistantContext(dbOf(), 'hi'),
    })).rejects.toThrow('not available right now');
    expect(seen).toHaveLength(1);
  });
  it('a 401 (login expired) does NOT retry', async () => {
    const seen: Record<string, unknown>[] = [];
    await expect(algInvokeAssistant(queueClient([
      { data: null, error: fnErr(401, 'Invalid JWT') },
      { data: okEnvelope, error: null },
    ], seen), {
      messages: [{ role: 'user', text: 'hi' }], context: algAssistantContext(dbOf(), 'hi'),
    })).rejects.toThrow('login has expired');
    expect(seen).toHaveLength(1);
  });
  it('a Gemini rejection (400/401/403) does NOT retry — the same payload would fail on any model', async () => {
    const seen: Record<string, unknown>[] = [];
    await expect(algInvokeAssistant(queueClient([
      { data: null, error: fnErr(502, 'Gemini rejected the request: API key not valid. Please pass a valid API key.') },
      { data: okEnvelope, error: null },
    ], seen), {
      messages: [{ role: 'user', text: 'hi' }], context: algAssistantContext(dbOf(), 'hi'),
    })).rejects.toThrow('AI service rejected the request');
    expect(seen).toHaveLength(1);
  });
  it('a missing API-key secret does NOT retry and names the secret', async () => {
    const seen: Record<string, unknown>[] = [];
    await expect(algInvokeAssistant(queueClient([
      { data: null, error: fnErr(500, 'GEMINI_API_KEY is not set on this function. Add it in Edge Functions → Secrets.') },
      { data: okEnvelope, error: null },
    ], seen), {
      messages: [{ role: 'user', text: 'hi' }], context: algAssistantContext(dbOf(), 'hi'),
    })).rejects.toThrow('contact the clinic owner to finish the setup');
    expect(seen).toHaveLength(1);
  });
  it('a network failure does NOT retry — the phone cannot reach Supabase at all', async () => {
    const seen: Record<string, unknown>[] = [];
    const net: ALGAssistantClient = {
      functions: {
        invoke: async (name: string, opts: { body: Record<string, unknown> }) => {
          seen.push({ name, body: opts.body });
          throw new Error('Failed to send a request to the Edge Function');
        },
      },
    };
    await expect(algInvokeAssistant(net, {
      messages: [{ role: 'user', text: 'hi' }], context: algAssistantContext(dbOf(), 'hi'),
    })).rejects.toThrow('internet connection');
    expect(seen).toHaveLength(1);
  });
  it('the chain covers smart-fill too (a 503 on pair 1, then the fill lands)', async () => {
    const seen: Record<string, unknown>[] = [];
    const fill = await algInvokeSmartFill(queueClient([
      { data: null, error: fnErr(502, 'Aria could not answer: This model is currently experiencing high demand.') },
      { data: { text: JSON.stringify({ complaint: 'Cough' }) }, error: null },
    ], seen), 'khansi hai');
    expect(fill).toEqual({ complaint: 'Cough' });
    expect(seen).toHaveLength(2);
    expect((seen[1].body as Record<string, unknown>).model).toBe('gemini-3.6-flash');
  });
  it('the chain covers the parhez search too', async () => {
    const seen: Record<string, unknown>[] = [];
    const answer = await algInvokeParhezSearch(queueClient([
      { data: null, error: fnErr(502, 'Aria could not answer: This model is currently experiencing high demand.') },
      { data: { text: 'Avoid cold drinks.' }, error: null },
    ], seen), 'parhez', 'parhez');
    expect(answer).toBe('Avoid cold drinks.');
    expect(seen).toHaveLength(2);
  });
});

describe('v2.2.41 — the error classifier: one body read, message + retryability together', () => {
  it('a 429 is retryable and still says busy', async () => {
    const c = await algClassifyProxyError(fnErr(429, 'Aria is busy right now (quota). Please wait a minute and try again.'));
    expect(c.retryable).toBe(true);
    expect(c.message).toContain('busy right now');
  });
  it('a 502 overload is retryable', async () => {
    const c = await algClassifyProxyError(fnErr(502, 'Aria could not answer: This model is currently experiencing high demand.'));
    expect(c.retryable).toBe(true);
  });
  it('a 502 rejection is not retryable', async () => {
    const c = await algClassifyProxyError(fnErr(502, 'Gemini rejected the request: bad key.'));
    expect(c.retryable).toBe(false);
  });
  it('a 404 is not retryable and says not available', async () => {
    const c = await algClassifyProxyError(fnErr(404, 'Function not found'));
    expect(c.retryable).toBe(false);
    expect(c.message).toContain('not available right now');
  });
  it('the function body is read exactly once', async () => {
    let reads = 0;
    const err = {
      status: 502, message: 'Edge Function returned a non-2xx status code',
      context: { status: 502, json: async () => { reads += 1; return { error: 'Aria could not answer: boom.' }; } },
    };
    const c = await algClassifyProxyError(err);
    expect(reads).toBe(1);
    expect(c.message).toContain('boom');
  });
});

describe('v2.2.41 — threads: storage, migration, create/switch/delete', () => {
  const memStorage = (initial: Record<string, string> = {}) => {
    const store: Record<string, string> = { ...initial };
    return {
      store,
      getItem: (k: string) => (k in store ? store[k] : null),
      setItem: (k: string, v: string) => { store[k] = v; },
      removeItem: (k: string) => { delete store[k]; },
    };
  };
  const entry = (text: string, role: 'user' | 'assistant' = 'user'): ALGAssistantChatEntry => ({ role, text });
  const file = { name: 'report.jpg', mimeType: 'image/jpeg', data: 'aGVsbG8=' };

  it('a fresh load gives Main chat only, last-used Main chat', () => {
    const s = memStorage();
    const state = algLoadAssistantThreads(s);
    expect(state.threads).toHaveLength(1);
    expect(state.threads[0].id).toBe(ALG_ASSISTANT_MAIN_THREAD_ID);
    expect(state.threads[0].messages).toEqual([]);
    expect(state.threads[0].lastFile).toBeNull();
    expect(state.lastUsedId).toBe(ALG_ASSISTANT_MAIN_THREAD_ID);
  });
  it('the old single chat migrates into Main chat — history preserved, old keys removed', () => {
    const s = memStorage({
      [ALG_ASSISTANT_CHAT_KEY]: JSON.stringify([entry('hello'), entry('Hi', 'assistant')]),
      [ALG_ASSISTANT_LAST_FILE_KEY]: JSON.stringify(file),
    });
    const state = algLoadAssistantThreads(s);
    expect(state.threads).toHaveLength(1);
    expect(state.threads[0].messages).toEqual([entry('hello'), entry('Hi', 'assistant')]);
    expect(state.threads[0].lastFile).toEqual(file);
    expect(s.store[ALG_ASSISTANT_CHAT_KEY]).toBeUndefined();
    expect(s.store[ALG_ASSISTANT_LAST_FILE_KEY]).toBeUndefined();
    // And the migrated record is persisted under the threads key.
    expect(JSON.parse(s.store[ALG_ASSISTANT_THREADS_KEY]).threads[0].messages).toHaveLength(2);
  });
  it('migration with only the old chat (no file) still works', () => {
    const s = memStorage({ [ALG_ASSISTANT_CHAT_KEY]: JSON.stringify([entry('hello')]) });
    const state = algLoadAssistantThreads(s);
    expect(state.threads[0].messages).toEqual([entry('hello')]);
    expect(state.threads[0].lastFile).toBeNull();
  });
  it('a corrupt threads record falls back to migration instead of throwing', () => {
    const s = memStorage({
      [ALG_ASSISTANT_THREADS_KEY]: '{not json',
      [ALG_ASSISTANT_CHAT_KEY]: JSON.stringify([entry('hello')]),
    });
    const state = algLoadAssistantThreads(s);
    expect(state.threads[0].messages).toEqual([entry('hello')]);
  });
  it('an existing threads record is used as-is (no re-migration)', () => {
    const existing: ALGAssistantThreadsState = {
      threads: [
        { id: 'main', messages: [entry('main chat')], lastFile: null, updatedAt: 100 },
        { id: 'patient:p1', patientId: 'p1', messages: [entry('uzair chat')], lastFile: null, updatedAt: 200 },
      ],
      lastUsedId: 'patient:p1',
    };
    const s = memStorage({ [ALG_ASSISTANT_THREADS_KEY]: JSON.stringify(existing) });
    const state = algLoadAssistantThreads(s);
    expect(state).toEqual(existing);
  });
  it('a record without Main chat gets one added first', () => {
    const s = memStorage({
      [ALG_ASSISTANT_THREADS_KEY]: JSON.stringify({
        threads: [{ id: 'patient:p1', patientId: 'p1', messages: [], lastFile: null, updatedAt: 1 }],
        lastUsedId: 'patient:p1',
      }),
    });
    const state = algLoadAssistantThreads(s);
    expect(state.threads[0].id).toBe('main');
    expect(state.threads).toHaveLength(2);
  });
  it('ensure creates a patient thread (deterministic id) and re-ensure finds the same one', () => {
    const s = memStorage();
    let state = algLoadAssistantThreads(s);
    expect(algAssistantThreadIdForPatient('p1')).toBe('patient:p1');
    const first = algEnsureAssistantThread(state, 'p1', 1000);
    state = first.state;
    expect(first.thread.id).toBe('patient:p1');
    expect(first.thread.patientId).toBe('p1');
    expect(state.threads).toHaveLength(2);
    const second = algEnsureAssistantThread(state, 'p1', 2000);
    expect(second.state).toBe(state); // no duplicate
    expect(second.thread).toBe(first.thread);
    const main = algEnsureAssistantThread(state, undefined, 3000);
    expect(main.thread.id).toBe('main');
    expect(main.state).toBe(state);
  });
  it('touch updates one thread only, stamps it, marks it last-used, and caps messages at 50', () => {
    const s = memStorage();
    let state = algLoadAssistantThreads(s);
    state = algEnsureAssistantThread(state, 'p1', 1000).state;
    const many = Array.from({ length: 60 }, (_, i) => entry(`m${i}`));
    const next = algTouchAssistantThread(state, 'patient:p1', { messages: many, lastFile: file }, 5000);
    const uzair = next.threads.find(t => t.id === 'patient:p1')!;
    expect(uzair.messages).toHaveLength(50);
    expect(uzair.messages[0].text).toBe('m10'); // the oldest 10 dropped
    expect(uzair.lastFile).toEqual(file);
    expect(uzair.updatedAt).toBe(5000);
    expect(next.lastUsedId).toBe('patient:p1');
    // Main chat untouched.
    expect(next.threads.find(t => t.id === 'main')!.messages).toEqual([]);
    expect(next.threads.find(t => t.id === 'main')!.updatedAt).not.toBe(5000);
  });
  it('delete removes a patient thread and falls back last-used to Main chat; Main chat cannot be deleted', () => {
    const s = memStorage();
    let state = algLoadAssistantThreads(s);
    state = algEnsureAssistantThread(state, 'p1', 1000).state;
    state = algTouchAssistantThread(state, 'patient:p1', { messages: [entry('x')] }, 2000);
    expect(state.lastUsedId).toBe('patient:p1');
    const after = algDeleteAssistantThread(state, 'patient:p1');
    expect(after.threads).toHaveLength(1);
    expect(after.threads[0].id).toBe('main');
    expect(after.lastUsedId).toBe('main');
    expect(algDeleteAssistantThread(after, 'main')).toBe(after);
    expect(algDeleteAssistantThread(after, 'patient:nope')).toBe(after);
  });
  it('a save/load round-trip preserves every thread', () => {
    const s = memStorage();
    let state = algLoadAssistantThreads(s);
    state = algEnsureAssistantThread(state, 'p1', 1000).state;
    state = algTouchAssistantThread(state, 'patient:p1', { messages: [entry('uzair'), entry('reply', 'assistant')], lastFile: file }, 2000);
    state = algTouchAssistantThread(state, 'main', { messages: [entry('main')] }, 3000);
    algSaveAssistantThreads(s, state);
    expect(algLoadAssistantThreads(s)).toEqual(state);
  });
  it('on quota overflow the save sheds file data — messages always persist', () => {
    const big = { name: 'big.jpg', mimeType: 'image/jpeg', data: 'x'.repeat(1500) };
    const state: ALGAssistantThreadsState = {
      threads: [
        { id: 'main', messages: [entry('main msg')], lastFile: big, updatedAt: 100 },
        { id: 'patient:p1', patientId: 'p1', messages: [entry('uzair msg')], lastFile: big, updatedAt: 200 },
      ],
      lastUsedId: 'patient:p1',
    };
    // A store that refuses values over 2,200 chars: the full save
    // (~3,400 chars) fails, the last-used-only save (~1,850) fits.
    const store: Record<string, string> = {};
    const quota = {
      getItem: (k: string) => (k in store ? store[k] : null),
      setItem: (k: string, v: string) => { if (v.length > 2200) throw new Error('QuotaExceededError'); store[k] = v; },
      removeItem: (k: string) => { delete store[k]; },
    };
    algSaveAssistantThreads(quota, state);
    const loaded = algLoadAssistantThreads(quota);
    expect(loaded.threads.find(t => t.id === 'main')!.messages).toEqual([entry('main msg')]);
    expect(loaded.threads.find(t => t.id === 'patient:p1')!.messages).toEqual([entry('uzair msg')]);
    expect(loaded.threads.find(t => t.id === 'patient:p1')!.lastFile).toEqual(big); // the last-used thread keeps its file
    expect(loaded.threads.find(t => t.id === 'main')!.lastFile).toBeNull(); // the other thread's file was shed
  });
  it('when even the slim save fails, messages still persist with no file data', () => {
    const big = { name: 'big.jpg', mimeType: 'image/jpeg', data: 'x'.repeat(2000) };
    const state: ALGAssistantThreadsState = {
      threads: [{ id: 'main', messages: [entry('main msg')], lastFile: big, updatedAt: 100 }],
      lastUsedId: 'main',
    };
    const store: Record<string, string> = {};
    const quota = {
      getItem: (k: string) => (k in store ? store[k] : null),
      setItem: (k: string, v: string) => { if (v.length > 500) throw new Error('QuotaExceededError'); store[k] = v; },
      removeItem: (k: string) => { delete store[k]; },
    };
    algSaveAssistantThreads(quota, state);
    const loaded = algLoadAssistantThreads(quota);
    expect(loaded.threads[0].messages).toEqual([entry('main msg')]);
    expect(loaded.threads[0].lastFile).toBeNull();
  });
  it('the preview is the last message on one line, truncated; empty threads say so', () => {
    const main: ALGAssistantThreadsState['threads'][number] = { id: 'main', messages: [], lastFile: null, updatedAt: 1 };
    expect(algAssistantThreadPreview(main)).toBe('No messages yet');
    const long = { ...main, messages: [entry('a '.repeat(40) + 'tail')] };
    const preview = algAssistantThreadPreview(long);
    expect(preview.length).toBeLessThanOrEqual(60);
    expect(preview.endsWith('…')).toBe(true);
    const twoLine = { ...main, messages: [entry('line one\nline two')] };
    expect(algAssistantThreadPreview(twoLine)).toBe('line one line two');
  });
  it('the time is a clock time today, a date this year, a dated year otherwise', () => {
    const now = new Date(2026, 10, 17, 16, 0).getTime(); // 17 Nov 2026, 4:00 PM local
    expect(algAssistantThreadTime(new Date(2026, 10, 17, 15, 17).getTime(), now)).toBe('3:17 PM');
    expect(algAssistantThreadTime(new Date(2026, 10, 12, 9, 0).getTime(), now)).toBe('12 Nov');
    expect(algAssistantThreadTime(new Date(2025, 4, 3, 9, 0).getTime(), now)).toBe('3 May 2025');
  });
  it('logout clears the threads record (and the old keys stay listed too)', () => {
    expect(ALG_LOCAL_DATA_KEYS).toContain(ALG_ASSISTANT_THREADS_KEY);
    expect(ALG_LOCAL_DATA_KEYS).toContain(ALG_ASSISTANT_CHAT_KEY);
    expect(ALG_LOCAL_DATA_KEYS).toContain(ALG_ASSISTANT_LAST_FILE_KEY);
  });
});

describe('v2.2.41 — the patient-scoped snapshot', () => {
  const db = dbOf({
    patients: [patientOf(), patientOf({ id: 'p2', patientCode: 'NHC-105', name: 'Fatima Khan', age: '30', gender: 'Female' })],
    medicines: [medOf()],
    prescriptions: [
      rxOf(),
      rxOf({ id: 'rx2', rxNumber: 'RX-00004', date: today, diagnosis: 'Follow-up visit.', medicines: [lineOf({ name: 'Nux Vomica', code: 'NAH-112' })] }),
      rxOf({ id: 'rx3', rxNumber: 'RX-00005', patientId: 'p2', diagnosis: 'Headache.', medicines: [lineOf({ name: 'Belladonna', code: 'NAH-120' })] }),
    ],
    bpReadings: [bpOf(), bpOf({ id: 'bp2', patientId: 'p2', systolic: 120, diastolic: 80 })],
    sugarReadings: [sugarOf()],
    appointments: [apptOf(), apptOf({ id: 'ap2', patientId: 'p2', date: tomorrow, purpose: 'Check-up' })],
  });
  it('a patient chat carries that patient\u2019s visits, medicines, readings and appointments', () => {
    const ctx = algAssistantContext(db, 'is ki baqi chezen fill kro', 'p1');
    expect(ctx.patient).toBeDefined();
    expect(ctx.patient!.code).toBe('NHC-104');
    expect(ctx.patient!.name).toBe('Muhammad Uzair');
    expect(ctx.patient!.visits.map(v => v.rxNumber)).toEqual(['RX-00004', 'RX-00003']);
    expect(ctx.patient!.visits[1].diagnosis).toBe('Renal calculi.');
    expect(ctx.patient!.visits[1].medicines).toEqual(['Berberis Vulgaris']);
    expect(ctx.patient!.medicines.find(m => m.code === 'NAH-104')?.times).toBe(1);
    expect(ctx.patient!.readings.bp).toContain('140/90');
    expect(ctx.patient!.readings.sugar).toContain('180 mg/dL');
    expect(ctx.patient!.appointments).toHaveLength(1);
    expect(ctx.patient!.appointments[0].purpose).toBe('Follow-up');
  });
  it('the scoped patient is in the learning history even when the question names nobody', () => {
    const ctx = algAssistantContext(db, 'is ki baqi chezen fill kro', 'p1');
    const entry = ctx.rxHistory.byPatient.find(p => p.patientCode === 'NHC-104');
    expect(entry).toBeDefined();
    expect(entry!.medicines.map(m => m.name)).toContain('Berberis Vulgaris');
  });
  it('Main chat has no patient section; an unknown patient id is graceful', () => {
    expect(algAssistantContext(db, 'hello').patient).toBeUndefined();
    expect(algAssistantContext(db, 'hello', 'p-nope').patient).toBeUndefined();
  });
  it('the chat prompt tells Aria a patient chat is about THAT patient', () => {
    expect(ALG_ARIA_CHAT_SYSTEM_PROMPT).toContain('PATIENT CHAT');
    expect(ALG_ARIA_CHAT_SYSTEM_PROMPT).toContain('is ki baqi chezen');
  });
});

describe('v2.2.41 — the wiring: nav entry, profile button, thread UI', () => {
  it('the nav state carries the patient thread (deduped like the fill context)', () => {
    const nav = src('../utils/ALGNavStack.ts');
    expect(nav).toContain('assistantPatientId');
  });
  it('the shell passes the patient thread into the assistant', () => {
    const app = src('../ALGApp.tsx');
    expect(app).toContain('assistantPatientId');
    expect(app).toContain('patientThreadId={assistantPatient}');
  });
  it('the FAB reads the visit patient from the draft too (a patient picked in the form still opens their thread)', () => {
    const app = src('../ALGApp.tsx');
    expect(app).toContain('algLoadRxDraft');
    expect(app).toContain('algDraftMatches');
    expect(app).toContain('visit.patientId ?? draftPatient');
  });
  it('the patient profile offers a chat with Aria', () => {
    const profile = src('../features/ALGPatientProfile.tsx');
    expect(profile).toContain('Chat with Aria');
    expect(profile).toContain('onChatWithAria');
  });
  it('the assistant renders the thread list, the picker and the Chats button', () => {
    const comp = src('../features/ALGAssistant.tsx');
    expect(comp).toContain('algLoadAssistantThreads');
    expect(comp).toContain('Main chat');
    expect(comp).toContain('New chat');
    expect(comp).toContain('alg-aria-chats');
    expect(comp).toContain('alg-thread-row');
  });
  it('the thread styles exist (list rows, picker, header title)', () => {
    const css = src('../styles/ALGAssistant.css');
    expect(css).toContain('.alg-thread-row');
    expect(css).toContain('.alg-thread-picker-search');
    expect(css).toContain('.alg-aria-title');
  });
  it('the app version constant is 2.2.45', () => { expect(ALG_APP_VERSION).toBe('2.2.55'); });
  it('package.json and the manifest agree on 2.2.45 / versionCode 46', () => {
    expect(JSON.parse(src('../../package.json')).version).toBe('2.2.55');
    const xml = src('../../../nahc-android/app/src/main/AndroidManifest.xml');
    expect(xml).toContain('android:versionCode="57"');
    expect(xml).toContain('android:versionName="2.2.55"');
  });
});
