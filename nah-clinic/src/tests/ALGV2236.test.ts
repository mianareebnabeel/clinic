import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { algEmptyDb } from '../services/ALGMigration';
import {
  ALG_ASSISTANT_FUNCTION, algAssistantErrorText, algLoadAssistantChat, algParseAssistantReply,
  algSaveAssistantChat, type ALGAssistantChatEntry, type ALGAssistantClient,
} from '../services/ALGAssistantService';
import {
  algApplyPatientFill, algInvokeSmartFill, algMergeVisitFill, algParseVisitFill,
} from '../services/ALGSmartFillService';
import { algBlankRx, algEditRxItem } from '../services/ALGPrescriptionService';
import { ALG_APP_VERSION } from '../services/ALGBackupService';
import type { ALGDb, ALGPatient, ALGRxItem } from '../types/ALGTypes';

const src = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const patientOf = (over: Partial<ALGPatient> = {}): ALGPatient => ({
  id: 'p1', patientCode: 'NHC-101', name: 'Muhammad Uzair', age: '22', gender: 'Male',
  contact: '+92 312 4827974', address: '', dob: '', notes: '', createdAt: '', ...over,
});
const dbOf = (over: Partial<ALGDb> = {}): ALGDb => ({ ...algEmptyDb(), ...over });
const lineOf = (over: Partial<ALGRxItem> = {}): ALGRxItem => ({
  itemType: 'single', name: 'Nux Vomica', code: 'NAH-101', potency: '30', dose: '5 Drops',
  freq: '3x daily', timing: 'After meal', price: 450, form: 'Drops', qty: 1, unitPrice: 450, ...over,
});
const memStorage = () => {
  const data: Record<string, string> = {};
  return {
    data,
    getItem: (k: string) => (k in data ? data[k] : null),
    setItem: (k: string, v: string) => { data[k] = v; },
    removeItem: (k: string) => { delete data[k]; },
  };
};

describe('v2.2.36 — editing a prescription line in place', () => {
  const items = [lineOf(), lineOf({ name: 'Sulphur', code: 'NAH-102', potency: '200' }), lineOf({ name: 'Arnica Montana', code: 'NAH-103' })];
  it('updates dose, frequency and timing on the middle line only, order preserved', () => {
    const next = algEditRxItem(items, 1, { dose: '7 Drops', freq: '2x daily', timing: 'Before meal' });
    expect(next.map(i => i.code)).toEqual(['NAH-101', 'NAH-102', 'NAH-103']);
    expect(next[1]).toMatchObject({ dose: '7 Drops', freq: '2x daily', timing: 'Before meal', potency: '200', name: 'Sulphur' });
    expect(next[0]).toEqual(items[0]);
    expect(next[2]).toEqual(items[2]);
    expect(next).not.toBe(items);
  });
  it('a quantity change re-prices the line (qty × unit)', () => {
    const next = algEditRxItem(items, 0, { qty: 3 });
    expect(next[0]).toMatchObject({ qty: 3, unitPrice: 450, price: 1350 });
  });
  it('potency changes on a drops line; size changes on a syrup line; an empty size clears it', () => {
    const drops = algEditRxItem(items, 0, { potency: '200' });
    expect(drops[0].potency).toBe('200');
    const syrup = [lineOf({ name: 'Ashoka Syrup', form: 'Syrup', potency: '', size: '120ml' })];
    expect(algEditRxItem(syrup, 0, { size: '240ml' })[0].size).toBe('240ml');
    expect(algEditRxItem(syrup, 0, { size: '' })[0].size).toBeUndefined();
  });
  it('an old line without qty/unit reads as 1 × the line price when the quantity changes', () => {
    const old = [{ itemType: 'single' as const, name: 'Old Remedy', code: 'NAH-999', dose: '5 Drops', freq: '3x daily', price: 600 }];
    const next = algEditRxItem(old, 0, { qty: 2 });
    expect(next[0]).toMatchObject({ qty: 2, unitPrice: 600, price: 1200 });
  });
  it('an out-of-range index returns the list unchanged', () => {
    expect(algEditRxItem(items, 9, { dose: 'x' })).toBe(items);
    expect(algEditRxItem(items, -1, { dose: 'x' })).toBe(items);
  });
  it('a quantity below 1 is clamped to 1', () => {
    expect(algEditRxItem(items, 0, { qty: 0 })[0]).toMatchObject({ qty: 1, price: 450 });
  });
});

describe('v2.2.36 — smart-fill parser: the function output becomes visit fields, nothing invented', () => {
  // The language handling (Roman Urdu / Urdu script / English) lives in
  // the Edge Function's parse prompt — these tests cover the app side:
  // the JSON the function returns for each kind of input.
  it('a Roman Urdu condition → English fields (complaint, diagnosis, vitals, age, gender)', () => {
    const r = algParseVisitFill({
      complaint: 'Abdominal pain', diagnosis: 'Acute gastritis.', symptoms: 'Burning in the stomach, nausea',
      age: '45', gender: 'Male', vitals: { bp: '140/90', pulse: '88' },
    });
    expect(r).toEqual({ fill: {
      complaint: 'Abdominal pain', diagnosis: 'Acute gastritis.', symptoms: 'Burning in the stomach, nausea',
      age: '45', gender: 'Male', vitals: { bp: '140/90', pulse: '88' },
    } });
  });
  it('an Urdu-script condition → the same English shape', () => {
    const r = algParseVisitFill({ complaint: 'Fever and cough', diagnosis: 'Viral upper respiratory tract infection.', vitals: { temp: '101.2' } });
    expect(r).toEqual({ fill: { complaint: 'Fever and cough', diagnosis: 'Viral upper respiratory tract infection.', vitals: { temp: '101.2' } } });
  });
  it('missing fields stay absent — nothing is filled in', () => {
    const r = algParseVisitFill({ complaint: 'Headache' });
    expect(r).toEqual({ fill: { complaint: 'Headache' } });
  });
  it('units are stripped from vitals', () => {
    const r = algParseVisitFill({ vitals: { bp: '120/80 mmHg', temp: '99.1 °F', sugar: '180 mg/dL', weight: '72 kg', spo2: '98%', pulse: '72 bpm' } });
    expect(r).toEqual({ fill: { vitals: { bp: '120/80', temp: '99.1', sugar: '180', weight: '72', spo2: '98', pulse: '72' } } });
  });
  it('bad values are dropped field by field, the rest of the fill still lands', () => {
    const r = algParseVisitFill({
      complaint: 'Back pain', age: 'two hundred', gender: 'unknown',
      vitals: { bp: 'high', pulse: 'abc', temp: '200', sugar: '180' },
    });
    expect(r).toEqual({ fill: { complaint: 'Back pain', vitals: { sugar: '180' } } });
  });
  it('an age outside 1–120 is dropped; "45 years" is accepted', () => {
    expect(algParseVisitFill({ age: '0' })).toEqual({ fill: {} });
    expect(algParseVisitFill({ age: '121' })).toEqual({ fill: {} });
    expect(algParseVisitFill({ age: '45 years' })).toEqual({ fill: { age: '45' } });
  });
  it('gender normalises case-insensitively (including Roman Urdu words)', () => {
    expect(algParseVisitFill({ gender: 'female' })).toEqual({ fill: { gender: 'Female' } });
    expect(algParseVisitFill({ gender: 'aurat' })).toEqual({ fill: { gender: 'Female' } });
    expect(algParseVisitFill({ gender: 'mard' })).toEqual({ fill: { gender: 'Male' } });
  });
  it('wrong types and unknown fields are ignored, never crash', () => {
    const r = algParseVisitFill({ complaint: 42, diagnosis: ['x'], vitals: 'none', inventedField: 'nope', age: null });
    expect(r).toEqual({ fill: {} });
  });
  it('a JSON string is tolerated; garbage is an error', () => {
    expect(algParseVisitFill('{"complaint": "Cough"}')).toEqual({ fill: { complaint: 'Cough' } });
    expect(algParseVisitFill('no json here at all')).toEqual({ error: 'Aria gave an answer I could not use. Please try again.' });
    expect(algParseVisitFill(null)).toEqual({ error: 'Aria gave an answer I could not use. Please try again.' });
    expect(algParseVisitFill([1, 2])).toEqual({ error: 'Aria gave an answer I could not use. Please try again.' });
  });
});

describe('v2.2.36 — smart-fill merge: only the stated fields change', () => {
  it('fills every stated field and names them', () => {
    const input = algBlankRx('p1');
    const { input: next, filled } = algMergeVisitFill(input, {
      complaint: 'Abdominal pain', diagnosis: 'Acute gastritis.', symptoms: 'Nausea', history: '3 days',
      vitals: { bp: '140/90', sugar: '180' },
    });
    expect(next.complaint).toBe('Abdominal pain');
    expect(next.diagnosis).toBe('Acute gastritis.');
    expect(next.symptoms).toBe('Nausea');
    expect(next.history).toBe('3 days');
    expect(next.vitals.bp).toBe('140/90');
    expect(next.vitals.sugar).toBe('180');
    expect(next.vitals.pulse).toBe('');
    expect(filled).toEqual(['Complaint', 'Symptoms', 'History', 'Diagnosis', 'BP', 'Sugar']);
  });
  it('an empty fill changes nothing and names nothing', () => {
    const input = algBlankRx('p1');
    input.complaint = 'Kept';
    const { input: next, filled } = algMergeVisitFill(input, {});
    expect(next.complaint).toBe('Kept');
    expect(filled).toEqual([]);
  });
  it('a partial fill overwrites only its own fields', () => {
    const input = algBlankRx('p1');
    input.complaint = 'Old complaint';
    input.diagnosis = 'Old diagnosis.';
    const { input: next } = algMergeVisitFill(input, { diagnosis: 'New diagnosis.' });
    expect(next.complaint).toBe('Old complaint');
    expect(next.diagnosis).toBe('New diagnosis.');
  });
});

describe('v2.2.36 — smart-fill patient fields: fill empty ones only, never overwrite', () => {
  it('fills empty age and gender on the selected patient', () => {
    const db = dbOf({ patients: [patientOf({ age: '', gender: '' })] });
    const r = algApplyPatientFill(db, 'p1', { age: '45', gender: 'Female' });
    expect(r.applied).toEqual(['Age', 'Gender']);
    expect(r.skipped).toEqual([]);
    expect(r.db.patients[0]).toMatchObject({ age: '45', gender: 'Female', name: 'Muhammad Uzair' });
  });
  it('a set field is skipped, not overwritten — and the other field still fills', () => {
    const db = dbOf({ patients: [patientOf({ age: '22', gender: '' })] });
    const r = algApplyPatientFill(db, 'p1', { age: '45', gender: 'Female' });
    expect(r.applied).toEqual(['Gender']);
    expect(r.skipped).toEqual(['Age (already set)']);
    expect(r.db.patients[0].age).toBe('22');
    expect(r.db.patients[0].gender).toBe('Female');
  });
  it('the same value again is a no-op (no applied, no skipped, same db)', () => {
    const db = dbOf({ patients: [patientOf()] });
    const r = algApplyPatientFill(db, 'p1', { age: '22', gender: 'Male' });
    expect(r.applied).toEqual([]);
    expect(r.skipped).toEqual([]);
    expect(r.db).toBe(db);
  });
  it('no patient selected is a no-op', () => {
    const db = dbOf({ patients: [patientOf()] });
    const r = algApplyPatientFill(db, '', { age: '45' });
    expect(r.db).toBe(db);
    expect(r.applied).toEqual([]);
  });
});

describe('v2.2.36 — smart-fill invoke: the parse-visit call and its friendly failures', () => {
  const clientWith = (data: unknown, error: unknown = null, seen: Record<string, unknown>[] = []): ALGAssistantClient => ({
    functions: {
      invoke: async (name: string, opts: { body: Record<string, unknown> }) => {
        seen.push({ name, body: opts.body });
        return { data, error };
      },
    },
  });
  it('calls the same function through the generic proxy with the parse prompt and the trimmed text', async () => {
    const seen: Record<string, unknown>[] = [];
    const fill = await algInvokeSmartFill(clientWith({ complaint: 'Cough' }, null, seen), '  khansi hai  ');
    expect(fill).toEqual({ complaint: 'Cough' });
    expect(seen).toHaveLength(1);
    expect(seen[0].name).toBe('gemini-assistant');
    const body = seen[0].body as Record<string, unknown>;
    expect(body.model).toBe('gemini-3.8-flash');
    expect(body.fallbackModel).toBe('gemini-3.5-flash-lite');
    expect(body.systemPrompt).toContain('You are Aria, the clinical AI assistant for Dr. Muhammad Nabeel Ashraf at Naseem Ashraf Homeopathic Clinic');
    expect(body.messages).toEqual([{ role: 'user', text: 'khansi hai' }]);
    expect(body.generationConfig).toEqual({ temperature: 0.1, responseMimeType: 'application/json' });
    expect(ALG_ASSISTANT_FUNCTION).toBe('gemini-assistant');
  });
  it('empty text is refused before any call', async () => {
    const seen: Record<string, unknown>[] = [];
    await expect(algInvokeSmartFill(clientWith({}, null, seen), '   ')).rejects.toThrow('Type the patient\u2019s condition first.');
    expect(seen).toEqual([]);
  });
  it('a 404 says Aria is not available; a 401 says the login expired', async () => {
    await expect(algInvokeSmartFill(clientWith(null, { status: 404, message: 'Function not found' }), 'x')).rejects.toThrow('not available right now');
    await expect(algInvokeSmartFill(clientWith(null, { status: 401, message: 'Invalid JWT' }), 'x')).rejects.toThrow('login has expired');
  });
  // v2.2.41: a 429 now ADVANCES the model chain (the next pair has its
  // own quota pool) — so a 429 that persists across the whole chain
  // says all models are busy, not "busy right now". The friendly 429
  // mapping itself survives in algFriendlyAssistantError (ALGV2238)
  // and still shows when a single attempt's message is surfaced.
  it('a 429 that persists across the whole chain says all models are busy', async () => {
    await expect(algInvokeSmartFill(clientWith(null, { status: 429, message: 'quota' }), 'x')).rejects.toThrow('all of the AI models are busy');
  });
  it('the function’s own error body is surfaced (a missing key names the secret)', async () => {
    const err = {
      status: 500, message: 'Edge Function returned a non-2xx status code',
      context: { status: 500, json: async () => ({ error: 'GEMINI_API_KEY is not set on this function. Add it in Edge Functions → Secrets.' }) },
    };
    await expect(algInvokeSmartFill(clientWith(null, err), 'x')).rejects.toThrow('contact the clinic owner to finish the setup');
  });
  it('a network failure says to check the internet; a malformed reply is a friendly error', async () => {
    const net: ALGAssistantClient = { functions: { invoke: async () => { throw new Error('Failed to fetch'); } } };
    await expect(algInvokeSmartFill(net, 'x')).rejects.toThrow('internet connection');
    await expect(algInvokeSmartFill(clientWith('garbage, no json'), 'x')).rejects.toThrow('could not use');
  });
});

describe('v2.2.36 — the function’s error body, read once and translated', () => {
  it('a body error wins over the wrapper message', async () => {
    const err = { status: 500, message: 'Edge Function returned a non-2xx status code', context: { status: 500, json: async () => ({ error: 'Aria took too long to answer. Please try again.' }) } };
    expect(await algAssistantErrorText(err)).toBe('Aria took too long to answer. Please try again.');
  });
  it('an unreadable body falls back to the wrapper message', async () => {
    const err = { status: 404, message: 'Function not found', context: { status: 404, json: async () => { throw new Error('body gone'); } } };
    expect(await algAssistantErrorText(err)).toContain('not available right now');
  });
  it('no context at all falls back to the plain translation', async () => {
    expect(await algAssistantErrorText({ status: 401, message: 'Invalid JWT' })).toContain('login has expired');
    expect(await algAssistantErrorText(null)).toBe('Aria could not answer. Please try again.');
  });
});

describe('v2.2.36 — medical report reading: the parser takes the structured findings', () => {
  const base = { reply: 'This is a Complete Blood Count report — 2 values are outside their printed ranges.', actions: [] };
  it('abnormal findings parse with value, printed range and high/low flag', () => {
    const r = algParseAssistantReply({
      ...base,
      report: {
        detected: true, unreadable: false, title: 'Complete Blood Count',
        findings: [
          { test: 'Hemoglobin', value: '9.8 g/dL', range: '13–17 g/dL', flag: 'low' },
          { test: 'WBC', value: '14.2', range: '4–11', flag: 'high' },
        ],
        allNormal: false, noRange: ['ESR'], impression: 'Mild anemia noted.',
      },
    });
    expect('envelope' in r && r.envelope.report).toEqual({
      detected: true, unreadable: false, title: 'Complete Blood Count',
      findings: [
        { test: 'Hemoglobin', value: '9.8 g/dL', range: '13–17 g/dL', flag: 'low' },
        { test: 'WBC', value: '14.2', range: '4–11', flag: 'high' },
      ],
      allNormal: false, noRange: ['ESR'], impression: 'Mild anemia noted.', notes: [],
    });
  });
  it('an all-normal report parses with no findings', () => {
    const r = algParseAssistantReply({ ...base, reply: 'All values are within their printed ranges.', report: { detected: true, unreadable: false, title: 'Lipid Profile', findings: [], allNormal: true, noRange: [] } });
    expect('envelope' in r && r.envelope.report).toEqual({ detected: true, unreadable: false, title: 'Lipid Profile', findings: [], allNormal: true, noRange: [], notes: [] });
  });
  it('an unreadable report parses (the reply asks for a clearer photo)', () => {
    const r = algParseAssistantReply({ reply: 'I could not read this photo clearly.', actions: [], report: { detected: true, unreadable: true, findings: [], allNormal: false, noRange: [] } });
    expect('envelope' in r && r.envelope.report?.unreadable).toBe(true);
  });
  it('a malformed report is dropped — the reply still shows, just without a report block', () => {
    const r = algParseAssistantReply({ ...base, report: 'not an object' });
    expect('envelope' in r && r.envelope.report).toBeUndefined();
    expect('envelope' in r && r.envelope.reply).toContain('Complete Blood Count');
  });
  it('bad findings are dropped one by one (bad flag, missing range, empty test)', () => {
    const r = algParseAssistantReply({
      ...base,
      report: {
        detected: true, unreadable: false, findings: [
          { test: 'Hemoglobin', value: '9.8', range: '13–17', flag: 'low' },
          { test: 'WBC', value: '14.2', range: '4–11', flag: 'critical' },
          { test: 'Platelets', value: '90', flag: 'low' },
          { test: '', value: '1', range: '2–3', flag: 'low' },
        ],
        allNormal: false, noRange: [],
      },
    });
    expect('envelope' in r && r.envelope.report?.findings).toEqual([{ test: 'Hemoglobin', value: '9.8', range: '13–17', flag: 'low' }]);
  });
  it('a report the model did not detect (detected false) is ignored; unknown fields are ignored', () => {
    const r = algParseAssistantReply({ ...base, report: { detected: false, unreadable: false, findings: [], allNormal: false, noRange: [], diagnosis: 'invented', treatment: 'invented' } });
    expect('envelope' in r && r.envelope.report).toBeUndefined();
  });
  it('a medicine-list reply has no report block (existing behaviour unchanged)', () => {
    const r = algParseAssistantReply({ reply: 'Found it.', actions: [{ type: 'add_medicine', name: 'Belladonna', price: 450 }] });
    expect('envelope' in r && r.envelope.report).toBeUndefined();
    expect('envelope' in r && r.envelope.actions).toHaveLength(1);
  });
});

describe('v2.2.36 — chat history persists locally per-device (never synced)', () => {
  const entry = (over: Partial<ALGAssistantChatEntry> = {}): ALGAssistantChatEntry => ({ role: 'assistant', text: 'Hello.', ...over });
  it('round-trips messages, including file names and report blocks', () => {
    const s = memStorage();
    const report = { detected: true, unreadable: false, title: 'CBC', findings: [{ test: 'Hb', value: '9.8', range: '13–17', flag: 'low' as const }], allNormal: false, noRange: [], notes: [] as string[] };
    algSaveAssistantChat(s, [entry({ role: 'user', text: 'Read this', fileName: 'report.png' }), entry({ text: 'Found 1 low value.', report })]);
    const loaded = algLoadAssistantChat(s);
    expect(loaded).toHaveLength(2);
    expect(loaded[0].fileName).toBe('report.png');
    expect(loaded[1].report?.findings).toEqual([{ test: 'Hb', value: '9.8', range: '13–17', flag: 'low' }]);
  });
  it('corrupt or foreign data loads as an empty chat, never a crash', () => {
    const s = memStorage();
    s.setItem('nahClinicAssistantChat_v1', 'not json{{{');
    expect(algLoadAssistantChat(s)).toEqual([]);
    s.setItem('nahClinicAssistantChat_v1', '{"role":"user"}');
    expect(algLoadAssistantChat(s)).toEqual([]);
    s.setItem('nahClinicAssistantChat_v1', JSON.stringify([{ role: 'system', text: 'x' }, { role: 'user', text: '' }, entry()]));
    expect(algLoadAssistantChat(s)).toEqual([entry()]);
  });
  it('keeps only the newest 50 messages', () => {
    const s = memStorage();
    const many = Array.from({ length: 60 }, (_, i) => entry({ text: `m${i}` }));
    algSaveAssistantChat(s, many);
    const loaded = algLoadAssistantChat(s);
    expect(loaded).toHaveLength(50);
    expect(loaded[0].text).toBe('m10');
    expect(loaded[49].text).toBe('m59');
  });
  it('saving an empty chat removes the stored key', () => {
    const s = memStorage();
    algSaveAssistantChat(s, [entry()]);
    expect('nahClinicAssistantChat_v1' in s.data).toBe(true);
    algSaveAssistantChat(s, []);
    expect('nahClinicAssistantChat_v1' in s.data).toBe(false);
  });
});

describe('v2.2.36 — dialogs stay in the viewport on scrolled pages (item 3)', () => {
  it('the page-in animation leaves no transform on the screen afterwards (fill backwards, not both)', () => {
    // `both` kept translateY(0) on the section forever, which made it
    // the containing block for position:fixed dialogs — on a scrolled
    // long page every dialog centred in the page, not the viewport.
    const css = src('../styles/ALGAnimate.css');
    expect(css).toContain('alg-page-in .18s ease backwards');
    expect(css).not.toContain('alg-page-in .18s ease both');
  });
  it('a tall dialog scrolls inside itself instead of clipping its buttons', () => {
    const css = src('../styles/ALGApp.css');
    expect(css).toContain('max-height: calc(100dvh - 2rem)');
    expect(css).toContain('overflow-y: auto');
  });
});

describe('v2.2.36 — version pins (bumped to 2.2.41 by v2.2.41)', () => {
  it('the app version constant is 2.2.45', () => { expect(ALG_APP_VERSION).toBe('2.2.55'); });
  it('the manifest declares versionCode 46 / versionName 2.2.45', () => {
    const xml = src('../../../nahc-android/app/src/main/AndroidManifest.xml');
    expect(xml).toContain('android:versionCode="57"');
    expect(xml).toContain('android:versionName="2.2.55"');
  });
  it('the web package version is 2.2.45 and the desktop package stays 2.2.30 until the 2.2.45 exe build (APK-only release)', () => {
    expect(JSON.parse(src('../../package.json')).version).toBe('2.2.55');
    expect(JSON.parse(src('../../../nah-clinic-desktop/package.json')).version).toBe('2.2.55');
  });
  it('the service-worker cache name is bumped to v2.2.42', () => {
    expect(src('../../public/sw.js')).toContain('nahc-clinic-v2.2.55');
  });
});

describe('v2.2.36 — the new UI is wired in', () => {
  it('New Visit has the line editor (the smart-fill box moved to the assistant chat in v2.2.37)', () => {
    const f = src('../features/ALGNewVisit.tsx');
    expect(f).toContain('Edit medicine');
    expect(f).toContain('algEditRxItem');
    // The inline box is gone — the condition is typed in the chat now.
    expect(f).not.toContain('Patient condition');
    expect(f).not.toContain('Fill with AI');
    expect(f).not.toContain('algInvokeSmartFill');
    expect(f).not.toContain('alg-smartfill');
  });
  it('the assistant page persists its chat, clears it, and renders report findings', () => {
    const f = src('../features/ALGAssistant.tsx');
    // v2.2.41: the chat lives in THREADS now (Main chat + one per patient) — the loaders/savers moved with it.
    expect(f).toContain('algLoadAssistantThreads');
    expect(f).toContain('algSaveAssistantThreads');
    expect(f).toContain('Clear chat');
    expect(f).toContain('ALGAssistantReportView');
  });
  it('the smart-fill service sends the parse prompt through the generic proxy and carries no key', () => {
    const f = src('../services/ALGSmartFillService.ts');
    expect(f).toContain('ALG_ARIA_PARSE_VISIT_SYSTEM_PROMPT');
    expect(f).toContain('algInvokeAriaProxy');
    expect(f).not.toContain("mode: 'parse-visit'");
    expect(f).not.toContain('generativelanguage');
    expect(f).not.toContain('GEMINI_API_KEY');
  });
  // v2.2.41: the proxy is UNCHANGED in this version (no function file) —
  // the app's version moved on, the function file still says v2.2.40.
  it('the Edge Function (canonical file) is the v2.2.40 generic proxy — no modes, no prompts', () => {
    const fn = src('../../../v2235/gemini-assistant/index.ts');
    expect(fn).toContain('v2.2.40');
    expect(fn).toContain('systemPrompt');
    expect(fn).toContain('shouldFallback');
    expect(fn).toContain('GEMINI_TIMEOUT_MS');
    expect(fn).toContain('gemini-3.8-flash');
    expect(fn).not.toContain('parse-visit');
    expect(fn).not.toContain('You are Aria');
  });
});
