import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { algEmptyDb } from '../services/ALGMigration';
import {
  ALG_ASSISTANT_FUNCTION, ALG_ASSISTANT_MAX_FILE_BYTES, algApplyAssistantActions, algAssistantContext,
  algAssistantFileError, algFriendlyAssistantError, algInvokeAssistant, algParseAssistantReply,
  algResolveAssistantAction, type ALGAssistantClient,
} from '../services/ALGAssistantService';
import { ALG_APP_VERSION } from '../services/ALGBackupService';
import { algToday } from '../utils/ALGUtils';
import type { ALGDb, ALGMedicine, ALGPatient, ALGPrescription } from '../types/ALGTypes';

const src = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const today = algToday();
const month = today.slice(0, 7);
// Another day in the same month (the 1st, unless today IS the 1st).
const otherDay = today.endsWith('-01') ? `${month}-02` : `${month}-01`;

const medOf = (over: Partial<ALGMedicine> = {}): ALGMedicine => ({
  id: 'm1', name: 'Arnica Montana', potency: '30', price: 450, form: 'Drops', category: '', active: true, code: 'NAH-101',
  priceVariants: [
    { id: 'pv1', form: 'Drops', qty: 10, unit: 'ml', price: 450 },
    { id: 'pv2', form: 'Drops', qty: 5, unit: 'ml', price: 250 },
    { id: 'pv3', form: 'Drops', qty: 30, unit: 'ml', price: 1550 },
  ],
  ...over,
});
const patientOf = (over: Partial<ALGPatient> = {}): ALGPatient => ({
  id: 'p1', patientCode: 'NHC-101', name: 'Muhammad Uzair', age: '22', gender: 'Male',
  contact: '+92 312 4827974', address: '', dob: '', notes: '', createdAt: '', ...over,
});
const rxOf = (over: Partial<ALGPrescription> = {}): ALGPrescription => ({
  id: 'r1', rxNumber: 'RX-00001', patientId: 'p1', date: today, consultFee: 500, medicines: [],
  paidAmount: 0, ...over,
});
const dbOf = (over: Partial<ALGDb> = {}): ALGDb => ({ ...algEmptyDb(), ...over });

describe('v2.2.35 — the assistant context is a compact snapshot, not the whole database', () => {
  it('counts records and totals today + this month', () => {
    const db = dbOf({
      patients: [patientOf()], medicines: [medOf()],
      prescriptions: [rxOf({ medicines: [{ itemType: 'single', price: 450 }] }), rxOf({ id: 'r2', rxNumber: 'RX-00002', date: otherDay, medicines: [{ itemType: 'single', price: 1000 }], paidAmount: 1000 })],
    });
    const ctx = algAssistantContext(db, 'how many patients?');
    expect(ctx.counts.patients).toBe(1);
    expect(ctx.counts.medicines).toBe(1);
    expect(ctx.today.visits).toBe(1);
    expect(ctx.today.billed).toBe(950); // 450 medicines + 500 fee
    expect(ctx.thisMonth.billed).toBe(950 + 1500);
    expect(ctx.thisMonth.paid).toBe(1000);
  });
  it('matches medicines by a word in the question and includes their prices', () => {
    const db = dbOf({ medicines: [medOf(), medOf({ id: 'm2', name: 'Nux Vomica', code: 'NAH-102' })] });
    const ctx = algAssistantContext(db, 'what is the price of arnica?');
    expect(ctx.medicineMatches.map(m => m.code)).toEqual(['NAH-101']);
    expect(ctx.medicineMatches[0].prices).toContain('Rs 450');
  });
  it('matches patients by name or phone digits', () => {
    const db = dbOf({ patients: [patientOf(), patientOf({ id: 'p2', patientCode: 'NHC-102', name: 'Fatima Khan', contact: '0301 4455667' })] });
    expect(algAssistantContext(db, 'find uzair').patientMatches.map(p => p.code)).toEqual(['NHC-101']);
    expect(algAssistantContext(db, 'whose number is 3124827974').patientMatches.map(p => p.code)).toEqual(['NHC-101']);
  });
  it('matches nothing for an empty question (no words worth matching)', () => {
    const db = dbOf({ medicines: [medOf()], patients: [patientOf()] });
    const ctx = algAssistantContext(db, '');
    expect(ctx.medicineMatches).toEqual([]);
    expect(ctx.patientMatches).toEqual([]);
  });
});

describe('v2.2.35 — the reply parser accepts the envelope and drops anything unusable', () => {
  it('passes a valid envelope through', () => {
    const r = algParseAssistantReply({ reply: 'Done.', actions: [{ type: 'add_patient', name: 'Ali' }] });
    expect(r).toEqual({ envelope: { reply: 'Done.', actions: [{ type: 'add_patient', name: 'Ali' }] } });
  });
  it('extracts JSON embedded in raw model text', () => {
    const r = algParseAssistantReply('Here you go:\n{"reply": "Added.", "actions": []}\nHope that helps.');
    expect(r).toEqual({ envelope: { reply: 'Added.', actions: [] } });
  });
  it('rejects garbage and non-objects with a friendly error', () => {
    expect(algParseAssistantReply('no json here')).toEqual({ error: 'Aria gave an answer I could not use. Please ask again.' });
    expect(algParseAssistantReply(null)).toEqual({ error: 'Aria gave an answer I could not use. Please ask again.' });
    expect(algParseAssistantReply({ actions: [] })).toEqual({ error: 'Aria gave an empty answer. Please ask again.' });
  });
  it('drops unknown action types (the model can only ever trigger the three Phase 1 actions)', () => {
    const r = algParseAssistantReply({ reply: 'x', actions: [{ type: 'delete_patient', id: 'p1' }, { type: 'add_patient', name: 'Ali' }] });
    expect(r).toEqual({ envelope: { reply: 'x', actions: [{ type: 'add_patient', name: 'Ali' }] } });
  });
  it('drops actions missing their required fields', () => {
    const r = algParseAssistantReply({
      reply: 'x',
      actions: [
        { type: 'add_medicine' },
        { type: 'set_price', medicineName: 'Arnica' },
        { type: 'set_price', medicineName: 'Arnica', price: 0 },
        { type: 'add_patient', name: 'Ali' },
      ],
    });
    expect(r).toEqual({ envelope: { reply: 'x', actions: [{ type: 'add_patient', name: 'Ali' }] } });
  });
  it('coerces a string price to a number', () => {
    const r = algParseAssistantReply({ reply: 'x', actions: [{ type: 'set_price', medicineName: 'Arnica', price: '500' }] });
    expect(r).toEqual({ envelope: { reply: 'x', actions: [{ type: 'set_price', medicineName: 'Arnica', price: 500 }] } });
  });
});

describe('v2.2.35 — resolving add_medicine: valid, defaults, and the blocks', () => {
  it('resolves a priced medicine and applies it with the next code', () => {
    const db = dbOf();
    const p = algResolveAssistantAction(db, { type: 'add_medicine', name: 'Belladonna', form: 'Drops', potency: '30', price: 450 });
    expect(p.valid).toBe(true);
    expect(p.title).toBe('Add medicine');
    expect(p.lines[0]).toContain('Belladonna');
    const { db: next, results } = algApplyAssistantActions(db, [p]);
    const added = next.medicines.find(m => m.name === 'Belladonna');
    expect(added).toBeTruthy();
    expect(added!.code).toMatch(/^NAH-\d+$/);
    expect(added!.priceVariants).toEqual([{ id: expect.any(String), form: 'Drops', qty: 10, unit: 'ml', price: 450 }]);
    expect(results[0]).toContain(added!.code);
  });
  it('a Drops medicine without a price gets the standard rates', () => {
    const db = dbOf();
    const p = algResolveAssistantAction(db, { type: 'add_medicine', name: 'Belladonna', form: 'Drops' });
    expect(p.valid).toBe(true);
    expect(p.lines.join(' ')).toContain('Rs 450');
    expect(p.lines.join(' ')).toContain('Rs 1550');
  });
  it('a Syrup without a price is invalid — syrups have no standard price', () => {
    const db = dbOf();
    const p = algResolveAssistantAction(db, { type: 'add_medicine', name: 'Alfalfa', form: 'Syrup', size: '120ml' });
    expect(p.valid).toBe(false);
    expect(p.error).toContain('no standard price');
  });
  it('a duplicate name in the same form is invalid', () => {
    const db = dbOf({ medicines: [medOf()] });
    const p = algResolveAssistantAction(db, { type: 'add_medicine', name: 'Arnica Montana', form: 'Drops', price: 450 });
    expect(p.valid).toBe(false);
    expect(p.error).toContain('already exists');
  });
  it('resolving never writes — the input db is untouched', () => {
    const db = dbOf();
    const snap = JSON.stringify(db);
    algResolveAssistantAction(db, { type: 'add_medicine', name: 'Belladonna', form: 'Drops', price: 450 });
    expect(JSON.stringify(db)).toBe(snap);
  });
});

describe('v2.2.35 — resolving set_price: the right medicine, the right size', () => {
  it('changes one variant price and leaves the others alone', () => {
    const db = dbOf({ medicines: [medOf()] });
    const p = algResolveAssistantAction(db, { type: 'set_price', medicineName: 'Arnica Montana', size: '10ml', price: 500 });
    expect(p.valid).toBe(true);
    expect(p.lines.join(' ')).toContain('Rs 450 → Rs 500');
    const { db: next } = algApplyAssistantActions(db, [p]);
    const m = next.medicines[0];
    expect(m.priceVariants.find(v => v.qty === 10)?.price).toBe(500);
    expect(m.priceVariants.find(v => v.qty === 5)?.price).toBe(250);
    expect(m.priceVariants.find(v => v.qty === 30)?.price).toBe(1550);
  });
  it('a medicine that is not on file is invalid', () => {
    const db = dbOf({ medicines: [medOf()] });
    const p = algResolveAssistantAction(db, { type: 'set_price', medicineName: 'No Such Remedy', price: 500 });
    expect(p.valid).toBe(false);
    expect(p.error).toContain('No medicine called');
  });
  it('an ambiguous name is invalid — guessing would change the wrong price', () => {
    const db = dbOf({ medicines: [medOf(), medOf({ id: 'm2', name: 'Arnica Montana', form: 'Syrup', code: 'NAH-102', priceVariants: [{ id: 'pv9', form: 'Syrup', qty: 1, unit: 'bottle', price: 400 }] })] });
    const p = algResolveAssistantAction(db, { type: 'set_price', medicineName: 'Arnica Montana', price: 500 });
    expect(p.valid).toBe(false);
    expect(p.error).toContain('More than one medicine');
  });
  it('no size with several variants is invalid — it asks which size', () => {
    const db = dbOf({ medicines: [medOf()] });
    const p = algResolveAssistantAction(db, { type: 'set_price', medicineName: 'Arnica Montana', price: 500 });
    expect(p.valid).toBe(false);
    expect(p.error).toContain('Which size should change?');
  });
  it('a size the medicine does not have is invalid', () => {
    const db = dbOf({ medicines: [medOf()] });
    const p = algResolveAssistantAction(db, { type: 'set_price', medicineName: 'Arnica Montana', size: '60ml', price: 500 });
    expect(p.valid).toBe(false);
    expect(p.error).toContain('no "60ml" size');
  });
  it('a single-variant medicine needs no size', () => {
    const db = dbOf({ medicines: [medOf({ priceVariants: [{ id: 'pv1', form: 'Drops', qty: 10, unit: 'ml', price: 450 }] })] });
    const p = algResolveAssistantAction(db, { type: 'set_price', medicineName: 'Arnica Montana', price: 500 });
    expect(p.valid).toBe(true);
  });
});

describe('v2.2.35 — resolving add_patient: valid, validated, duplicate-warned', () => {
  it('applies with the next NHC code and names it in the result', () => {
    const db = dbOf();
    const p = algResolveAssistantAction(db, { type: 'add_patient', name: 'Ali Raza', age: '42', gender: 'Male', contact: '0300 1112233' });
    expect(p.valid).toBe(true);
    const { db: next, results } = algApplyAssistantActions(db, [p]);
    const added = next.patients.find(x => x.name === 'Ali Raza');
    expect(added).toBeTruthy();
    expect(added!.patientCode).toMatch(/^NHC-\d+$/);
    expect(results[0]).toContain(added!.patientCode);
  });
  it('an invalid age is invalid', () => {
    const db = dbOf();
    const p = algResolveAssistantAction(db, { type: 'add_patient', name: 'Ali Raza', age: '200' });
    expect(p.valid).toBe(false);
    expect(p.error).toContain('120');
  });
  it('a duplicate name + phone now BLOCKS and asks first (v2.2.42 changed the warning into a question)', () => {
    const db = dbOf({ patients: [patientOf()] });
    // v2.2.35–v2.2.41: this warned but still ran. v2.2.42: the same
    // name asks the doctor first (the live NHC-103/NHC-104 duplicate)
    // — the warning only appears after he confirms it is a new patient.
    const blocked = algResolveAssistantAction(db, { type: 'add_patient', name: 'Muhammad Uzair', contact: '+92 312 4827974' });
    expect(blocked.valid).toBe(false);
    expect(blocked.error).toContain('naya patient hai');
    expect(blocked.duplicate?.existingCode).toBe('NHC-101');
    const confirmed = algResolveAssistantAction(
      db, { type: 'add_patient', name: 'Muhammad Uzair', contact: '+92 312 4827974' }, { allowDuplicatePatient: true },
    );
    expect(confirmed.valid).toBe(true);
    expect(confirmed.warning).toContain('already on file');
    expect(confirmed.warning).toContain('NHC-101');
  });
});

describe('v2.2.35 — applying: valid actions run in order, invalid ones never run', () => {
  it('applies several valid actions with sequential codes and skips the invalid one', () => {
    const db = dbOf({ medicines: [medOf()] });
    const previews = [
      algResolveAssistantAction(db, { type: 'add_medicine', name: 'Belladonna', form: 'Drops', price: 450 }),
      algResolveAssistantAction(db, { type: 'set_price', medicineName: 'No Such Remedy', price: 500 }),
      algResolveAssistantAction(db, { type: 'add_patient', name: 'Ali Raza', age: '42' }),
    ];
    const { db: next, results } = algApplyAssistantActions(db, previews);
    expect(next.medicines.some(m => m.name === 'Belladonna')).toBe(true);
    expect(next.patients.some(p => p.name === 'Ali Raza')).toBe(true);
    expect(results).toHaveLength(2);
  });
  it('all-invalid previews change nothing', () => {
    const db = dbOf({ medicines: [medOf()] });
    const previews = [algResolveAssistantAction(db, { type: 'set_price', medicineName: 'No Such Remedy', price: 500 })];
    const { db: next, results } = algApplyAssistantActions(db, previews);
    expect(JSON.stringify(next)).toBe(JSON.stringify(db));
    expect(results).toEqual([]);
  });
});

describe('v2.2.35 — document upload limits', () => {
  it('rejects non-image, non-PDF files', () => {
    expect(algAssistantFileError({ size: 1000, type: 'text/plain' })).toBe('Only photos and PDF documents can be read.');
  });
  it('rejects files over 5 MB', () => {
    expect(algAssistantFileError({ size: ALG_ASSISTANT_MAX_FILE_BYTES + 1, type: 'image/jpeg' })).toContain('over 5 MB');
  });
  it('accepts a photo and a PDF under the limit', () => {
    expect(algAssistantFileError({ size: 1000, type: 'image/jpeg' })).toBeUndefined();
    expect(algAssistantFileError({ size: 1000, type: 'application/pdf' })).toBeUndefined();
  });
});

describe('v2.2.35 — the function call: success, and friendly failures', () => {
  const clientWith = (data: unknown, error: unknown = null): ALGAssistantClient => ({
    functions: { invoke: async () => ({ data, error }) },
  });
  const payload = { messages: [{ role: 'user' as const, text: 'hi' }], context: algAssistantContext(dbOf(), 'hi') };
  it('returns the envelope on success and calls the gemini-assistant function', async () => {
    let called = '';
    const client: ALGAssistantClient = { functions: { invoke: async (name: string) => { called = name; return { data: { reply: 'Hello.', actions: [] }, error: null }; } } };
    await expect(algInvokeAssistant(client, payload)).resolves.toEqual({ reply: 'Hello.', actions: [] });
    expect(called).toBe(ALG_ASSISTANT_FUNCTION);
  });
  it('a 404 means the function is not deployed yet', async () => {
    await expect(algInvokeAssistant(clientWith(null, { status: 404, message: 'Function not found' }), payload))
      .rejects.toThrow('not available right now');
  });
  it('a 401 means the login expired', async () => {
    await expect(algInvokeAssistant(clientWith(null, { status: 401, message: 'Invalid JWT' }), payload))
      .rejects.toThrow('login has expired');
  });
  it('a network failure means no internet', async () => {
    const client: ALGAssistantClient = { functions: { invoke: async () => { throw new Error('Failed to fetch'); } } };
    await expect(algInvokeAssistant(client, payload)).rejects.toThrow('internet connection');
  });
  it('a quota error says Aria is busy', () => {
    expect(algFriendlyAssistantError({ status: 429, message: 'Too many requests' })).toContain('busy');
  });
});

describe('v2.2.35 — no API key anywhere in the app (the key lives in the Edge Function)', () => {
  const readTree = (dir: string): string[] => {
    const out: string[] = [];
    for (const e of readdirSync(new URL(dir, import.meta.url), { withFileTypes: true })) {
      if (e.isDirectory()) out.push(...readTree(`${dir}${e.name}/`));
      else if (/\.(ts|tsx)$/.test(e.name)) out.push(src(`${dir}${e.name}`));
    }
    return out;
  };
  it('no Gemini endpoint and no API key string in the app source', () => {
    const files = [...readTree('../services/'), ...readTree('../features/'), ...readTree('../components/'), ...readTree('../utils/')];
    expect(files.length).toBeGreaterThan(10);
    for (const f of files) {
      expect(f).not.toContain('generativelanguage');
      expect(f).not.toContain('GEMINI_API_KEY');
      // v2.2.41: model NAMES (gemini-3.8-flash etc.) live in the app by
      // design (ALGAriaPrompts.ts) — public identifiers, not secrets —
      // so a model change is an APK change, not a function change. The
      // endpoint and the key are still forbidden here.
    }
  });
  it('the assistant calls only the named Edge Function', () => {
    expect(ALG_ASSISTANT_FUNCTION).toBe('gemini-assistant');
    expect(src('../services/ALGAssistantService.ts')).toContain('functions.invoke');
  });
});

describe('v2.2.35 — version pins (bumped to 2.2.41 by v2.2.41)', () => {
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

describe('v2.2.35 — the assistant page is wired into the navigation', () => {
  it('the layout knows the assistant page and lists it in the sidebar', () => {
    const layout = src('../components/ALGLayout.tsx');
    expect(layout).toContain("'assistant'");
    expect(layout).toContain("label: 'Aria'");
  });
  it('the More screen lists Aria', () => {
    expect(src('../features/ALGMore.tsx')).toContain("label: 'Aria'");
  });
  it('the app renders the assistant page', () => {
    const app = src('../ALGApp.tsx');
    // v2.2.55 (D17): Aria is lazy-loaded.
    expect(app).toContain("const ALGAssistant = lazy(() => import('./features/ALGAssistant'))");
    expect(app).toContain("page === 'assistant'");
  });
});
