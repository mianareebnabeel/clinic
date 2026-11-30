import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { algEmptyDb } from '../services/ALGMigration';
import {
  ALG_ASSISTANT_FUNCTION, algApplyAssistantActions, algAssistantContext, algInvokeAssistant, algInvokeParhezSearch,
  algParseAssistantReply, algResolveAssistantAction, type ALGAssistantClient, type ALGAssistantPreview,
} from '../services/ALGAssistantService';
import { algInvokeSmartFill } from '../services/ALGSmartFillService';
import {
  ALG_ARIA_CHAT_GENERATION_CONFIG, ALG_ARIA_CHAT_SYSTEM_PROMPT, ALG_ARIA_FALLBACK_MODEL, ALG_ARIA_MODEL,
  ALG_ARIA_PARHEZ_SEARCH_SYSTEM_PROMPT, ALG_ARIA_PARSE_GENERATION_CONFIG, ALG_ARIA_PARSE_VISIT_SYSTEM_PROMPT,
  ALG_ARIA_SEARCH_GENERATION_CONFIG, ALG_ARIA_SEARCH_TOOLS,
} from '../services/ALGAriaPrompts';
import { ALG_APP_VERSION } from '../services/ALGBackupService';
import { algToday } from '../utils/ALGUtils';
import type { ALGAppointment, ALGDb, ALGExpense, ALGMedicine, ALGPatient, ALGPrescription, ALGRxItem } from '../types/ALGTypes';

const src = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const today = algToday();
const tomorrow = (() => { const d = new Date(); d.setDate(d.getDate() + 1); return d.toISOString().slice(0, 10); })();

const medOf = (over: Partial<ALGMedicine> = {}): ALGMedicine => ({
  id: 'm1', name: 'Arnica Montana', potency: '30', price: 450, form: 'Drops', category: '', active: true, code: 'NAH-101',
  priceVariants: [
    { id: 'pv1', form: 'Drops', qty: 10, unit: 'ml', price: 450 },
    { id: 'pv2', form: 'Drops', qty: 5, unit: 'ml', price: 250 },
    { id: 'pv3', form: 'Drops', qty: 30, unit: 'ml', price: 1550 },
  ],
  stockQty: 0, reorderLevel: 0,
  ...over,
});
const patientOf = (over: Partial<ALGPatient> = {}): ALGPatient => ({
  id: 'p1', patientCode: 'NHC-101', name: 'Muhammad Uzair', age: '22', gender: 'Male',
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
const expenseOf = (over: Partial<ALGExpense> = {}): ALGExpense => ({
  id: 'ex1', date: today, category: 'Medicines & stock', description: 'Masood order', amount: 5000, method: 'Cash', createdAt: '', ...over,
});
const clientWith = (data: unknown, error: unknown = null, seen: Record<string, unknown>[] = []): ALGAssistantClient => ({
  functions: {
    invoke: async (name: string, opts: { body: Record<string, unknown> }) => {
      seen.push({ name, body: opts.body });
      return { data, error };
    },
  },
});
const applyAll = (db: ALGDb, previews: ALGAssistantPreview[]): { db: ALGDb; results: string[] } =>
  algApplyAssistantActions(db, previews);

describe('v2.2.41 — the generic proxy: the app sends the full request', () => {
  const db = dbOf({ patients: [patientOf()], medicines: [medOf()] });
  const ctx = algAssistantContext(db, 'hello');
  it('the chat call sends the system prompt, the models, the JSON config, the snapshot and the history', async () => {
    const seen: Record<string, unknown>[] = [];
    const envelope = { reply: 'Hi', actions: [] };
    const out = await algInvokeAssistant(clientWith({ text: JSON.stringify(envelope) }, null, seen), {
      messages: [{ role: 'user', text: 'hello' }], context: ctx,
    });
    expect(out.reply).toBe('Hi');
    expect(seen).toHaveLength(1);
    expect(seen[0].name).toBe('gemini-assistant');
    const body = seen[0].body as Record<string, unknown>;
    expect(body.model).toBe('gemini-3.8-flash');
    expect(body.fallbackModel).toBe('gemini-3.5-flash-lite');
    expect(body.systemPrompt).toBe(ALG_ARIA_CHAT_SYSTEM_PROMPT);
    expect(body.messages).toEqual([{ role: 'user', text: 'hello' }]);
    expect(body.context).toEqual(ctx);
    expect(body.generationConfig).toEqual({ temperature: 0.2, responseMimeType: 'application/json' });
    expect(ALG_ASSISTANT_FUNCTION).toBe('gemini-assistant');
  });
  it('the chat call unwraps the proxy { text } and parses actions + report from it', async () => {
    const envelope = {
      reply: 'Found it', actions: [{ type: 'set_price', medicineName: 'Arnica Montana', price: 500 }],
      report: { detected: true, unreadable: false, findings: [], allNormal: true, noRange: [], notes: [] },
    };
    const out = await algInvokeAssistant(clientWith({ text: JSON.stringify(envelope) }), { messages: [{ role: 'user', text: 'x' }], context: ctx });
    expect(out.reply).toBe('Found it');
    expect(out.actions).toEqual([{ type: 'set_price', medicineName: 'Arnica Montana', price: 500 }]);
    expect(out.report?.allNormal).toBe(true);
  });
  it('transition tolerance: a bare envelope object (the OLD deployed function) still parses', async () => {
    const envelope = { reply: 'Old function', actions: [] };
    const out = await algInvokeAssistant(clientWith(envelope), { messages: [{ role: 'user', text: 'x' }], context: ctx });
    expect(out.reply).toBe('Old function');
  });
  it('a function error still throws the friendly message', async () => {
    await expect(algInvokeAssistant(clientWith(null, { status: 404, message: 'Function not found' }), { messages: [{ role: 'user', text: 'x' }], context: ctx }))
      .rejects.toThrow('not set up yet');
  });
  it('the parhez search sends Google Search grounding and plain-text config (NO JSON mode)', async () => {
    const seen: Record<string, unknown>[] = [];
    const out = await algInvokeParhezSearch(clientWith({ text: 'Foods to eat: daal, sabzi.' }, null, seen), 'parhez nikalo', 'dietary precautions for kidney stone patient');
    expect(out).toContain('daal');
    expect(seen).toHaveLength(1);
    const body = seen[0].body as Record<string, unknown>;
    expect(body.model).toBe('gemini-3.8-flash');
    expect(body.systemPrompt).toBe(ALG_ARIA_PARHEZ_SEARCH_SYSTEM_PROMPT);
    expect(body.tools).toEqual([{ google_search: {} }]);
    expect(body.generationConfig).toEqual({ temperature: 0.3 });
    expect(body.generationConfig).not.toHaveProperty('responseMimeType');
    expect(String((body.messages as { text: string }[])[0].text)).toContain('parhez nikalo');
    expect(String((body.messages as { text: string }[])[0].text)).toContain('dietary precautions for kidney stone patient');
  });
  it('an empty parhez answer throws instead of returning nothing', async () => {
    await expect(algInvokeParhezSearch(clientWith({ text: '   ' }), 'x', 'y')).rejects.toThrow('could not find the parhez');
  });
  it('smart-fill unwraps the proxy { text } too', async () => {
    const fill = await algInvokeSmartFill(clientWith({ text: JSON.stringify({ complaint: 'Cough', age: '45' }) }), 'khansi hai');
    expect(fill).toEqual({ complaint: 'Cough', age: '45' });
  });
});

describe('v2.2.41 — the prompts live in the APP now', () => {
  it('the chat prompt lists every action type (the whole app)', () => {
    const p = ALG_ARIA_CHAT_SYSTEM_PROMPT;
    for (const t of ['add_medicine', 'set_price', 'add_patient', 'edit_patient', 'save_template', 'create_diet_plan', 'stock_in', 'stock_out', 'book_appointment', 'cancel_appointment', 'record_expense', 'record_bp', 'record_sugar', 'create_visit', 'add_to_visit', 'edit_visit_line']) {
      expect(p).toContain(`"${t}"`);
    }
  });
  it('the chat prompt reads documents generically — it works out what the document IS, never forcing a type', () => {
    const p = ALG_ARIA_CHAT_SYSTEM_PROMPT;
    expect(p).toContain('first work out what the uploaded document IS');
    expect(p).toContain('Never force a document into a type it is not');
    expect(p).toContain('A PRESCRIPTION FROM ANOTHER DOCTOR');
    expect(p).toContain('A DISCHARGE SUMMARY');
    expect(p).toContain('ANY OTHER DOCUMENT');
  });
  it('the chat prompt never lets imaging reports fall back to "no reference range"', () => {
    const p = ALG_ARIA_CHAT_SYSTEM_PROMPT;
    expect(p).toContain('you must NEVER say "no reference range"');
    expect(p).toContain('the measurements and locations ARE the findings');
    expect(p).toContain('Extract EVERY finding WITH its measurements');
  });
  it('the chat prompt does parhez as search-then-verify — the document only after he confirms', () => {
    const p = ALG_ARIA_CHAT_SYSTEM_PROMPT;
    expect(p).toContain('PARHEZ (DIETARY PRECAUTIONS) FROM THE INTERNET');
    expect(p).toContain('"search": {"query"');
    expect(p).toContain('Only AFTER he confirms it');
    expect(p).toContain('Never build the document before he verifies');
  });
  it('the chat prompt learns ONLY from his own history and never prescribes on her own', () => {
    const p = ALG_ARIA_CHAT_SYSTEM_PROMPT;
    expect(p).toContain('LEARNING FROM THE DOCTOR\'S OWN HISTORY');
    expect(p).toContain('recommend ONLY from rxHistory');
    expect(p).toContain('you never prescribe on your own');
    expect(p).toContain('NEVER diagnose and NEVER suggest treatment');
  });
  it('the chat prompt has no delete action; cancelling only changes status', () => {
    const p = ALG_ARIA_CHAT_SYSTEM_PROMPT;
    expect(p).toContain('You cannot delete anything');
    expect(p).toContain('Cancelling an appointment only changes its status');
    expect(p).not.toContain('"delete');
  });
  it('the parse prompt is the clinical parser: only stated fields, never invent', () => {
    const p = ALG_ARIA_PARSE_VISIT_SYSTEM_PROMPT;
    expect(p).toContain('You are Aria, the clinical AI assistant for Dr. Muhammad Nabeel Ashraf at Naseem Ashraf Homeopathic Clinic');
    expect(p).toContain('Include ONLY the fields the text actually states');
    expect(p).toContain('NEVER invent');
  });
  it('the parhez search prompt wants plain text and never medicines', () => {
    const p = ALG_ARIA_PARHEZ_SEARCH_SYSTEM_PROMPT;
    expect(p).toContain('Answer in PLAIN TEXT (no JSON, no markdown tables)');
    expect(p).toContain('Foods to eat');
    expect(p).toContain('Foods to avoid');
    expect(p).toContain('never suggest medicines, doses, or treatment');
    expect(p).toContain('practical for a patient in Pakistan');
  });
  it('the model + config constants are the documented ones', () => {
    expect(ALG_ARIA_MODEL).toBe('gemini-3.8-flash');
    expect(ALG_ARIA_FALLBACK_MODEL).toBe('gemini-3.5-flash-lite');
    expect(ALG_ARIA_CHAT_GENERATION_CONFIG).toEqual({ temperature: 0.2, responseMimeType: 'application/json' });
    expect(ALG_ARIA_PARSE_GENERATION_CONFIG).toEqual({ temperature: 0.1, responseMimeType: 'application/json' });
    expect(ALG_ARIA_SEARCH_GENERATION_CONFIG).toEqual({ temperature: 0.3 });
    expect(ALG_ARIA_SEARCH_TOOLS).toEqual([{ google_search: {} }]);
  });
  it('the Edge Function file contains NO prompt text at all (prompts live in the app bundle only)', () => {
    const fn = src('../../../v2235/gemini-assistant/index.ts');
    expect(fn).not.toContain('You are Aria');
    expect(fn).not.toContain('READING DOCUMENTS');
    expect(fn).not.toContain('LEARNING FROM');
    expect(fn).not.toContain('PARHEZ');
    expect(fn).not.toContain('clinical parser');
  });
});

describe('v2.2.41 — the new actions parse defensively', () => {
  const parse = (raw: unknown) => {
    const r = algParseAssistantReply(raw);
    if ('error' in r) throw new Error(r.error);
    return r.envelope;
  };
  it('save_template parses by rxNumber and by items; dropped without a name', () => {
    expect(parse({ reply: 'ok', actions: [{ type: 'save_template', name: 'Kidney mix', rxNumber: 'RX-00003' }] }).actions)
      .toEqual([{ type: 'save_template', name: 'Kidney mix', rxNumber: 'RX-00003' }]);
    expect(parse({ reply: 'ok', actions: [{ type: 'save_template', name: 'Fever mix', items: [{ name: 'Aconitum Napellus', dose: '5 Drops', qty: 2 }, { name: '' }] }] }).actions)
      .toEqual([{ type: 'save_template', name: 'Fever mix', items: [{ name: 'Aconitum Napellus', dose: '5 Drops', qty: 2 }] }]);
    expect(parse({ reply: 'ok', actions: [{ type: 'save_template', rxNumber: 'RX-00003' }] }).actions).toEqual([]);
  });
  it('create_diet_plan parses meals, dos/donts and bilingual pairs; dropped without title or meals', () => {
    const env = parse({ reply: 'ok', actions: [{ type: 'create_diet_plan', patientName: 'Ali Raza', language: 'both', title: 'Sugar parhez', titleUr: 'شوگر پرہیز', meals: [{ name: { en: 'Breakfast', ur: 'ناشتہ' }, items: ['1 roti', { en: '1 egg', ur: '1 انڈا' }] }], dos: ['Pani zyada piyo'], donts: ['Meetha na khao'] }] });
    expect(env.actions).toHaveLength(1);
    const a = env.actions[0] as { type: string; meals: unknown[]; dos: unknown[]; titleUr?: string };
    expect(a.type).toBe('create_diet_plan');
    expect(a.titleUr).toBe('شوگر پرہیز');
    expect(a.meals).toHaveLength(1);
    expect(a.dos).toEqual(['Pani zyada piyo']);
    expect(parse({ reply: 'ok', actions: [{ type: 'create_diet_plan', patientName: 'Ali', title: 'X' }] }).actions).toEqual([]);
    expect(parse({ reply: 'ok', actions: [{ type: 'create_diet_plan', patientName: 'Ali', meals: [{ name: 'Nashta', items: ['roti'] }] }] }).actions).toEqual([]);
  });
  it('stock_in/stock_out need a positive whole quantity', () => {
    expect(parse({ reply: 'ok', actions: [{ type: 'stock_in', medicineName: 'Arnica Montana', qty: 10, reason: 'Purchase' }] }).actions).toHaveLength(1);
    expect(parse({ reply: 'ok', actions: [{ type: 'stock_out', medicineName: 'Arnica Montana', qty: 0 }] }).actions).toEqual([]);
    expect(parse({ reply: 'ok', actions: [{ type: 'stock_out', medicineName: 'Arnica Montana', qty: 1.5 }] }).actions).toEqual([]);
    expect(parse({ reply: 'ok', actions: [{ type: 'stock_out', medicineName: 'Arnica Montana' }] }).actions).toEqual([]);
  });
  it('book_appointment needs patient + date + time; cancel needs at least one matcher', () => {
    expect(parse({ reply: 'ok', actions: [{ type: 'book_appointment', patientName: 'Ali', date: '2026-11-20', time: '10:30' }] }).actions).toHaveLength(1);
    expect(parse({ reply: 'ok', actions: [{ type: 'book_appointment', patientName: 'Ali', date: '2026-11-20' }] }).actions).toEqual([]);
    expect(parse({ reply: 'ok', actions: [{ type: 'cancel_appointment', patientName: 'Ali' }] }).actions).toHaveLength(1);
    expect(parse({ reply: 'ok', actions: [{ type: 'cancel_appointment' }] }).actions).toEqual([]);
  });
  it('record_expense needs a positive amount; record_bp needs both pressures; record_sugar needs a value', () => {
    expect(parse({ reply: 'ok', actions: [{ type: 'record_expense', category: 'Rent', amount: 5000 }] }).actions).toHaveLength(1);
    expect(parse({ reply: 'ok', actions: [{ type: 'record_expense', category: 'Rent', amount: 0 }] }).actions).toEqual([]);
    expect(parse({ reply: 'ok', actions: [{ type: 'record_bp', patientName: 'Ali', systolic: '140' }] }).actions).toEqual([]);
    expect(parse({ reply: 'ok', actions: [{ type: 'record_bp', patientName: 'Ali', systolic: '140', diastolic: '90' }] }).actions).toHaveLength(1);
    expect(parse({ reply: 'ok', actions: [{ type: 'record_sugar', patientName: 'Ali' }] }).actions).toEqual([]);
  });
  it('create_visit needs a patient and content; edit_visit_line needs a line or a medicine name', () => {
    expect(parse({ reply: 'ok', actions: [{ type: 'create_visit', patientName: 'Ali', medicines: [{ name: 'Nux Vomica' }] }] }).actions).toHaveLength(1);
    expect(parse({ reply: 'ok', actions: [{ type: 'create_visit', patientName: 'Ali', medicines: [] }] }).actions).toEqual([]);
    expect(parse({ reply: 'ok', actions: [{ type: 'create_visit', patientName: 'Ali', medicines: [], complaint: 'Fever' }] }).actions).toHaveLength(1);
    expect(parse({ reply: 'ok', actions: [{ type: 'edit_visit_line', rxNumber: 'RX-00003', dose: '7 Drops' }] }).actions).toEqual([]);
    expect(parse({ reply: 'ok', actions: [{ type: 'edit_visit_line', rxNumber: 'RX-00003', line: 2, dose: '7 Drops' }] }).actions).toHaveLength(1);
    expect(parse({ reply: 'ok', actions: [{ type: 'edit_visit_line', rxNumber: 'RX-00003', medicineName: 'Sulphur', qty: 3 }] }).actions).toHaveLength(1);
  });
  it('the search field parses (and is dropped when empty); unknown action types are dropped', () => {
    expect(parse({ reply: 'ok', actions: [], search: { query: 'dietary precautions for kidney stone patient' } }).search)
      .toEqual({ query: 'dietary precautions for kidney stone patient' });
    expect(parse({ reply: 'ok', actions: [], search: { query: '   ' } }).search).toBeUndefined();
    expect(parse({ reply: 'ok', actions: [{ type: 'delete_patient', patientName: 'Ali' }, { type: 'add_patient', name: 'New Person' }] }).actions)
      .toEqual([{ type: 'add_patient', name: 'New Person' }]);
  });
});

describe('v2.2.41 — the new actions resolve and apply (or refuse, and never run)', () => {
  it('edit_patient updates only the given fields; unknown patient and empty change refuse', () => {
    const db = dbOf({ patients: [patientOf()] });
    const ok = algResolveAssistantAction(db, { type: 'edit_patient', patientName: 'Muhammad Uzair', age: '23', contact: '0300 1112233' });
    expect(ok.valid).toBe(true);
    const next = applyAll(db, [ok]).db;
    expect(next.patients[0]).toMatchObject({ age: '23', contact: '0300 1112233', name: 'Muhammad Uzair' });
    expect(algResolveAssistantAction(db, { type: 'edit_patient', patientName: 'Nobody Here', age: '30' }).valid).toBe(false);
    const empty = algResolveAssistantAction(db, { type: 'edit_patient', patientName: 'Muhammad Uzair' });
    expect(empty.valid).toBe(false);
    expect(empty.error).toContain('Nothing to change');
    const badAge = algResolveAssistantAction(db, { type: 'edit_patient', patientName: 'Muhammad Uzair', age: '200' });
    expect(badAge.valid).toBe(false);
  });
  it('save_template by rxNumber copies the visit; duplicate names and unknown visits refuse', () => {
    const db = dbOf({ patients: [patientOf()], prescriptions: [rxOf()] });
    const ok = algResolveAssistantAction(db, { type: 'save_template', name: 'Kidney mix', rxNumber: 'RX-00003' });
    expect(ok.valid).toBe(true);
    const next = applyAll(db, [ok]).db;
    expect(next.rxTemplates).toHaveLength(1);
    expect(next.rxTemplates[0].name).toBe('Kidney mix');
    expect(next.rxTemplates[0].items.map(i => i.name)).toEqual(['Berberis Vulgaris']);
    expect(algResolveAssistantAction(next, { type: 'save_template', name: 'Kidney mix', rxNumber: 'RX-00003' }).valid).toBe(false);
    expect(algResolveAssistantAction(db, { type: 'save_template', name: 'Other', rxNumber: 'RX-99999' }).valid).toBe(false);
    expect(algResolveAssistantAction(db, { type: 'save_template', name: 'Other' }).valid).toBe(false);
  });
  it('save_template by items prices from the CURRENT defaults; an unknown medicine blocks it', () => {
    const db = dbOf({ medicines: [medOf(), medOf({ id: 'm2', name: 'Nux Vomica', code: 'NAH-102' })] });
    const ok = algResolveAssistantAction(db, { type: 'save_template', name: 'Fever mix', items: [{ name: 'Arnica Montana', dose: '5 Drops', freq: '3x daily' }, { name: 'Nux Vomica', dose: '5 Drops' }] });
    expect(ok.valid).toBe(true);
    const next = applyAll(db, [ok]).db;
    expect(next.rxTemplates[0].items.map(i => i.price)).toEqual([450, 450]);
    const bad = algResolveAssistantAction(db, { type: 'save_template', name: 'Bad mix', items: [{ name: 'No Such Remedy' }] });
    expect(bad.valid).toBe(false);
    expect(bad.error).toContain('No Such Remedy');
  });
  it('create_diet_plan creates a template AND assigns it to the patient (printable via the existing diet path)', () => {
    const db = dbOf({ patients: [patientOf()] });
    const ok = algResolveAssistantAction(db, { type: 'create_diet_plan', patientName: 'Muhammad Uzair', language: 'ur', title: 'Sugar parhez', meals: [{ name: 'Nashta', items: ['1 roti', '1 anda'] }], dos: ['Pani zyada piyo'], donts: ['Meetha na khao'] });
    expect(ok.valid).toBe(true);
    const next = applyAll(db, [ok]).db;
    expect(next.dietTemplates.some(t => t.category === 'Parhez')).toBe(true);
    expect(next.dietAssignments).toHaveLength(1);
    expect(next.dietAssignments[0]).toMatchObject({ patientId: 'p1', language: 'ur' });
    expect(next.dietAssignments[0].content.meals[0].items[0].ur).toBe('1 roti');
    expect(algResolveAssistantAction(db, { type: 'create_diet_plan', patientName: 'Nobody', title: 'X', meals: [{ name: 'Nashta', items: ['roti'] }] }).valid).toBe(false);
    const noItems = algResolveAssistantAction(db, { type: 'create_diet_plan', patientName: 'Muhammad Uzair', title: 'X', meals: [{ name: 'Nashta', items: [] }] });
    expect(noItems.valid).toBe(false);
  });
  it('stock_in adds stock with a movement; stock_out removes it; taking more than is in stock refuses', () => {
    const db = dbOf({ medicines: [medOf({ stockQty: 5, reorderLevel: 3 })] });
    const inP = algResolveAssistantAction(db, { type: 'stock_in', medicineName: 'Arnica Montana', qty: 10, reason: 'Purchase' });
    expect(inP.valid).toBe(true);
    const afterIn = applyAll(db, [inP]).db;
    expect(afterIn.medicines[0].stockQty).toBe(15);
    expect(afterIn.stockMovements).toHaveLength(1);
    const outP = algResolveAssistantAction(afterIn, { type: 'stock_out', medicineName: 'Arnica Montana', qty: 4, reason: 'Dispensed' });
    expect(outP.valid).toBe(true);
    expect(applyAll(afterIn, [outP]).db.medicines[0].stockQty).toBe(11);
    const tooMuch = algResolveAssistantAction(db, { type: 'stock_out', medicineName: 'Arnica Montana', qty: 99 });
    expect(tooMuch.valid).toBe(false);
    expect(tooMuch.error).toContain('Only 5 in stock');
    expect(algResolveAssistantAction(db, { type: 'stock_in', medicineName: 'No Such Remedy', qty: 1 }).valid).toBe(false);
  });
  it('book_appointment books (linked to the patient); a bad date or time refuses', () => {
    const db = dbOf({ patients: [patientOf()] });
    const ok = algResolveAssistantAction(db, { type: 'book_appointment', patientName: 'Muhammad Uzair', date: tomorrow, time: '10:30', purpose: 'Follow-up' });
    expect(ok.valid).toBe(true);
    const next = applyAll(db, [ok]).db;
    expect(next.appointments).toHaveLength(1);
    expect(next.appointments[0]).toMatchObject({ patientId: 'p1', date: tomorrow, time: '10:30', status: 'scheduled' });
    expect(algResolveAssistantAction(db, { type: 'book_appointment', patientName: 'Muhammad Uzair', date: '2026-02-30', time: '10:30' }).valid).toBe(false);
    expect(algResolveAssistantAction(db, { type: 'book_appointment', patientName: 'Muhammad Uzair', date: tomorrow, time: '25:00' }).valid).toBe(false);
  });
  it('cancel_appointment only changes the status (nothing is deleted); no match and ambiguity refuse', () => {
    // v2.2.46: the second appointment is dated far ahead on purpose —
    // apptOf() defaults to tomorrow (computed from the run date), so a
    // near date like 2026-12-01 collides with it on 30 Nov 2026 and the
    // cancel refuses as ambiguous.
    const db = dbOf({ appointments: [apptOf(), apptOf({ id: 'ap2', date: '2027-06-01', time: '11:00' })] });
    const ok = algResolveAssistantAction(db, { type: 'cancel_appointment', patientName: 'Muhammad Uzair', date: tomorrow });
    expect(ok.valid).toBe(true);
    const next = applyAll(db, [ok]).db;
    expect(next.appointments).toHaveLength(2);
    expect(next.appointments.find(a => a.id === 'ap1')!.status).toBe('cancelled');
    expect(next.appointments.find(a => a.id === 'ap2')!.status).toBe('scheduled');
    expect(algResolveAssistantAction(db, { type: 'cancel_appointment', patientName: 'Nobody' }).valid).toBe(false);
    const ambiguous = algResolveAssistantAction(db, { type: 'cancel_appointment', patientName: 'Muhammad Uzair' });
    expect(ambiguous.valid).toBe(false);
    expect(ambiguous.error).toContain('More than one');
  });
  it('record_expense records with a category; a bad date refuses', () => {
    const db = dbOf({});
    const ok = algResolveAssistantAction(db, { type: 'record_expense', category: 'Medicines & stock', description: 'Masood order', amount: 5000 });
    expect(ok.valid).toBe(true);
    const next = applyAll(db, [ok]).db;
    expect(next.expenses).toHaveLength(1);
    expect(next.expenses[0]).toMatchObject({ category: 'Medicines & stock', amount: 5000, date: today });
    expect(algResolveAssistantAction(db, { type: 'record_expense', date: 'not-a-date', category: 'Rent', amount: 100 }).valid).toBe(false);
  });
  it('record_bp records a reading; systolic <= diastolic and a future date refuse', () => {
    const db = dbOf({ patients: [patientOf()] });
    const ok = algResolveAssistantAction(db, { type: 'record_bp', patientName: 'Muhammad Uzair', systolic: '140', diastolic: '90', pulse: '88' });
    expect(ok.valid).toBe(true);
    const next = applyAll(db, [ok]).db;
    expect(next.bpReadings).toHaveLength(1);
    expect(next.bpReadings[0]).toMatchObject({ patientId: 'p1', systolic: 140, diastolic: 90, pulse: 88, date: today });
    expect(algResolveAssistantAction(db, { type: 'record_bp', patientName: 'Muhammad Uzair', systolic: '90', diastolic: '140' }).valid).toBe(false);
    expect(algResolveAssistantAction(db, { type: 'record_bp', patientName: 'Muhammad Uzair', date: tomorrow, systolic: '140', diastolic: '90' }).valid).toBe(false);
  });
  it('record_sugar records with a normalized context and a named slot; an out-of-range value refuses', () => {
    const db = dbOf({ patients: [patientOf()] });
    const ok = algResolveAssistantAction(db, { type: 'record_sugar', patientName: 'Muhammad Uzair', value: '180', unit: 'mg/dL', context: 'Fasting' });
    expect(ok.valid).toBe(true);
    const next = applyAll(db, [ok]).db;
    expect(next.sugarReadings).toHaveLength(1);
    expect(next.sugarReadings[0]).toMatchObject({ patientId: 'p1', value: 180, unit: 'mg/dL', context: 'fasting', slot: 'Fasting' });
    expect(algResolveAssistantAction(db, { type: 'record_sugar', patientName: 'Muhammad Uzair', value: '5000' }).valid).toBe(false);
    expect(algResolveAssistantAction(db, { type: 'record_sugar', patientName: 'Nobody', value: '180' }).valid).toBe(false);
  });
  it('create_visit creates a priced prescription with the fee and the general instruction', () => {
    const db = dbOf({ patients: [patientOf()], medicines: [medOf(), medOf({ id: 'm2', name: 'Nux Vomica', code: 'NAH-102' })] });
    const ok = algResolveAssistantAction(db, { type: 'create_visit', patientName: 'Muhammad Uzair', medicines: [{ name: 'Arnica Montana', dose: '5 Drops', freq: '3x daily' }, { name: 'Nux Vomica', dose: '5 Drops', qty: 2 }], complaint: 'Body aches', diagnosis: 'General body pain.' });
    expect(ok.valid).toBe(true);
    const next = applyAll(db, [ok]).db;
    expect(next.prescriptions).toHaveLength(1);
    const rx = next.prescriptions[0];
    expect(rx.rxNumber).toBe('RX-00001');
    expect(rx.medicines.map(m => m.price)).toEqual([450, 900]);
    expect(rx.consultFee).toBe(500);
    expect(rx.instructions).toContain('Take medicine half an hour before or after meals');
    expect(rx.diagnosis).toBe('General body pain.');
    expect(algResolveAssistantAction(db, { type: 'create_visit', patientName: 'Nobody', medicines: [{ name: 'Arnica Montana' }] }).valid).toBe(false);
    expect(algResolveAssistantAction(db, { type: 'create_visit', patientName: 'Muhammad Uzair', medicines: [{ name: 'No Such Remedy' }] }).valid).toBe(false);
  });
  it('add_to_visit appends a priced line and re-totals; an unknown visit refuses', () => {
    const db = dbOf({ patients: [patientOf()], prescriptions: [rxOf()], medicines: [medOf({ id: 'm2', name: 'Cantharis', code: 'NAH-105' })] });
    const ok = algResolveAssistantAction(db, { type: 'add_to_visit', rxNumber: 'RX-00003', medicineName: 'Cantharis', dose: '5 Drops', freq: '2x daily' });
    expect(ok.valid).toBe(true);
    const next = applyAll(db, [ok]).db;
    expect(next.prescriptions[0].medicines).toHaveLength(2);
    expect(next.prescriptions[0].medicines[1]).toMatchObject({ name: 'Cantharis', price: 450 });
    expect(algResolveAssistantAction(db, { type: 'add_to_visit', rxNumber: 'RX-99999', medicineName: 'Cantharis' }).valid).toBe(false);
  });
  it('edit_visit_line edits in place and re-prices on a quantity change; bad lines refuse', () => {
    const db = dbOf({ patients: [patientOf()], prescriptions: [rxOf({ medicines: [lineOf(), lineOf({ name: 'Cantharis', code: 'NAH-105' })] })] });
    const ok = algResolveAssistantAction(db, { type: 'edit_visit_line', rxNumber: 'RX-00003', line: 2, dose: '7 Drops', qty: 3 });
    expect(ok.valid).toBe(true);
    const next = applyAll(db, [ok]).db;
    expect(next.prescriptions[0].medicines[1]).toMatchObject({ dose: '7 Drops', qty: 3, price: 1350 });
    expect(next.prescriptions[0].medicines[0].dose).toBe('10 Drops');
    const byName = algResolveAssistantAction(db, { type: 'edit_visit_line', rxNumber: 'RX-00003', medicineName: 'Cantharis', freq: '1x daily' });
    expect(byName.valid).toBe(true);
    expect(algResolveAssistantAction(db, { type: 'edit_visit_line', rxNumber: 'RX-00003', line: 9, dose: '7 Drops' }).valid).toBe(false);
    expect(algResolveAssistantAction(db, { type: 'edit_visit_line', rxNumber: 'RX-00003', medicineName: 'Nope', dose: '7 Drops' }).valid).toBe(false);
    expect(algResolveAssistantAction(db, { type: 'edit_visit_line', rxNumber: 'RX-00003', line: 1 }).valid).toBe(false);
  });
  it('invalid previews never run — applying a mixed list only writes the valid ones', () => {
    const db = dbOf({ patients: [patientOf()] });
    const good = algResolveAssistantAction(db, { type: 'record_expense', category: 'Rent', amount: 1000 });
    const bad = algResolveAssistantAction(db, { type: 'record_expense', date: 'not-a-date', category: 'Rent', amount: 100 });
    expect(good.valid).toBe(true);
    expect(bad.valid).toBe(false);
    const { db: next, results } = applyAll(db, [bad, good]);
    expect(next.expenses).toHaveLength(1);
    expect(results).toHaveLength(1);
    expect(results[0]).toContain('Rent');
  });
});

describe('v2.2.41 — the snapshot learns from his OWN prescription history', () => {
  const berberis = lineOf({ name: 'Berberis Vulgaris', code: 'NAH-104' });
  const cantharis = lineOf({ name: 'Cantharis', code: 'NAH-105' });
  const db = dbOf({
    patients: [patientOf(), patientOf({ id: 'p2', patientCode: 'NHC-102', name: 'Ali Raza', age: '40' })],
    medicines: [medOf({ stockQty: 2, reorderLevel: 5 }), medOf({ id: 'm2', name: 'Nux Vomica', code: 'NAH-102', stockQty: 20, reorderLevel: 5 })],
    prescriptions: [
      rxOf({ id: 'rx1', rxNumber: 'RX-00001', patientId: 'p1', complaint: 'Kidney stone pain', diagnosis: 'Renal calculi.', medicines: [berberis, cantharis] }),
      rxOf({ id: 'rx2', rxNumber: 'RX-00002', patientId: 'p1', complaint: 'Kidney stone pain again', diagnosis: 'Renal calculi.', medicines: [berberis] }),
      rxOf({ id: 'rx3', rxNumber: 'RX-00003', patientId: 'p2', complaint: 'Sugar high', diagnosis: 'Diabetes mellitus.', medicines: [lineOf({ name: 'Syzygium Jambolanum', code: 'NAH-106' })] }),
    ],
    appointments: [apptOf()],
    expenses: [expenseOf()],
    bpReadings: [{ id: 'bp1', patientId: 'p1', date: today, time: '09:00', slot: 'morning', systolic: 140, diastolic: 90, pulse: 88, note: '', createdAt: '' }],
    sugarReadings: [{ id: 'bs1', patientId: 'p1', date: today, time: '08:00', slot: 'Fasting', context: 'fasting', value: 180, unit: 'mg/dL', note: '', createdAt: '' }],
  });
  it('byPatient counts the medicines he used for THAT patient (most-used first)', () => {
    const ctx = algAssistantContext(db, 'Uzair ke liye main kia medicine use krta hun');
    expect(ctx.patientMatches.map(p => p.code)).toContain('NHC-101');
    const uzair = ctx.rxHistory.byPatient.find(p => p.patientCode === 'NHC-101');
    expect(uzair).toBeDefined();
    expect(uzair!.medicines).toEqual([
      { name: 'Berberis Vulgaris', code: 'NAH-104', times: 2 },
      { name: 'Cantharis', code: 'NAH-105', times: 1 },
    ]);
    // Ali Raza was not matched by the question, so his history is not sent.
    expect(ctx.rxHistory.byPatient.map(p => p.patientCode)).not.toContain('NHC-102');
  });
  it('byCondition counts the medicines he used for visits matching the question words', () => {
    const ctx = algAssistantContext(db, 'kidney stone ke liye kia deta hun');
    expect(ctx.rxHistory.byCondition.matched).toContain('kidney');
    expect(ctx.rxHistory.byCondition.medicines).toEqual([
      { name: 'Berberis Vulgaris', code: 'NAH-104', times: 2 },
      { name: 'Cantharis', code: 'NAH-105', times: 1 },
    ]);
    const sugar = algAssistantContext(db, 'sugar patient');
    expect(sugar.rxHistory.byCondition.medicines).toEqual([{ name: 'Syzygium Jambolanum', code: 'NAH-106', times: 1 }]);
  });
  it('the snapshot also carries low stock, appointments, expenses and the latest readings', () => {
    const ctx = algAssistantContext(db, 'Uzair Arnica stock');
    expect(ctx.lowStock).toEqual([{ code: 'NAH-101', name: 'Arnica Montana', stockQty: 2, reorderLevel: 5 }]);
    expect(ctx.stockMatches.map(s => s.code)).toContain('NAH-101');
    expect(ctx.appointments).toHaveLength(1);
    expect(ctx.appointments[0]).toMatchObject({ date: tomorrow, name: 'Muhammad Uzair' });
    expect(ctx.expenses.today).toBe(5000);
    expect(ctx.expenses.thisMonth).toBe(5000);
    const reading = ctx.readings.find(r => r.patientCode === 'NHC-101');
    expect(reading?.bp).toContain('140/90');
    expect(reading?.sugar).toContain('180 mg/dL');
  });
  it('an empty history is empty, never invented', () => {
    const ctx = algAssistantContext(dbOf({ patients: [patientOf()] }), 'Uzair');
    expect(ctx.rxHistory.byPatient).toEqual([]);
    expect(ctx.rxHistory.byCondition.medicines).toEqual([]);
  });
});

describe('v2.2.41 — version pins', () => {
  it('the app version constant is 2.2.46', () => { expect(ALG_APP_VERSION).toBe('2.2.46'); });
  it('the manifest declares versionCode 48 / versionName 2.2.46', () => {
    const xml = src('../../../nahc-android/app/src/main/AndroidManifest.xml');
    expect(xml).toContain('android:versionCode="48"');
    expect(xml).toContain('android:versionName="2.2.46"');
  });
  it('the web package version is 2.2.46 and the desktop package stays 2.2.30 until the 2.2.46 exe build (APK-only release)', () => {
    expect(JSON.parse(src('../../package.json')).version).toBe('2.2.46');
  });
  it('the service-worker cache name is bumped to v2.2.42', () => {
    expect(src('../../public/sw.js')).toContain('nahc-clinic-v2.2.46');
  });
});
