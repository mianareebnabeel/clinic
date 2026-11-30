import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { algEmptyDb } from '../services/ALGMigration';
import {
  ALG_PENDING_PATIENT_FILL_KEY, algApplyVisitFillToDraft, algClearPendingPatientFill,
  algLoadPendingPatientFill, algPendingFillMatches, algSavePendingPatientFill, algVisitFillLabel,
  type ALGVisitFill, type ALGVisitFillContext,
} from '../services/ALGSmartFillService';
import { ALG_RX_DRAFT_KEY, algLoadRxDraft, algSaveRxDraft } from '../services/ALGRxDraft';
import { algBlankRx } from '../services/ALGPrescriptionService';
import { ALG_LOCAL_DATA_KEYS } from '../services/ALGStorage';
import { ALG_APP_VERSION } from '../services/ALGBackupService';
import { algNavEquals, type ALGNavState } from '../utils/ALGNavStack';
import { algTabNavigate, algTabStacksInit, algTabTop } from '../utils/ALGTabNav';
import type { ALGDb, ALGPatient, ALGPrescription, ALGRxItem } from '../types/ALGTypes';

const src = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const patientOf = (over: Partial<ALGPatient> = {}): ALGPatient => ({
  id: 'p1', patientCode: 'NHC-101', name: 'Muhammad Uzair', age: '', gender: '',
  contact: '+92 312 4827974', address: '', dob: '', notes: '', createdAt: '', ...over,
});
const lineOf = (over: Partial<ALGRxItem> = {}): ALGRxItem => ({
  itemType: 'single', name: 'Nux Vomica', code: 'NAH-101', potency: '30', dose: '5 Drops',
  freq: '3x daily', timing: 'After meal', price: 450, form: 'Drops', qty: 1, unitPrice: 450, ...over,
});
const rxOf = (over: Partial<ALGPrescription> = {}): ALGPrescription => ({
  id: 'rx_1', rxNumber: 'RX-00003', patientId: 'p1', date: '2026-11-16',
  complaint: 'Old complaint', diagnosis: '', medicines: [lineOf()], consultFee: 500, ...over,
});
const dbOf = (over: Partial<ALGDb> = {}): ALGDb => ({ ...algEmptyDb(), ...over });
const memStorage = () => {
  const data: Record<string, string> = {};
  return {
    data,
    get length() { return Object.keys(data).length; },
    key: (i: number) => Object.keys(data)[i] ?? null,
    clear: () => { for (const k of Object.keys(data)) delete data[k]; },
    getItem: (k: string) => (k in data ? data[k] : null),
    setItem: (k: string, v: string) => { data[k] = v; },
    removeItem: (k: string) => { delete data[k]; },
  };
};
const FILL: ALGVisitFill = {
  complaint: 'Abdominal pain', diagnosis: 'Acute gastritis.', symptoms: 'Burning in the stomach, nausea',
  age: '45', gender: 'Male', vitals: { bp: '140/90', sugar: '180' },
};

describe('v2.2.37 — the fill chip label', () => {
  it('an edit shows its Rx number', () => {
    expect(algVisitFillLabel({ patientId: 'p1', editRxId: 'rx_1', rxNumber: 'RX-00003' })).toBe('Filling visit RX-00003');
  });
  it('a new visit says so', () => {
    expect(algVisitFillLabel({ patientId: 'p1' })).toBe('Filling new visit');
    expect(algVisitFillLabel({})).toBe('Filling new visit');
  });
  it('an edit whose Rx number is missing still says "Filling visit"', () => {
    expect(algVisitFillLabel({ patientId: 'p1', editRxId: 'rx_1' })).toBe('Filling visit');
  });
});

describe('v2.2.37 — the fill lands in the open visit\u2019s draft', () => {
  const ctxNew = (over: Partial<ALGVisitFillContext> = {}): ALGVisitFillContext => ({ patientId: 'p1', ...over });
  it('a matching draft: only stated fields change, the rest of the doctor\u2019s typing stays', () => {
    const s = memStorage();
    const input = algBlankRx('p1');
    input.complaint = 'Typed complaint';
    input.items = [lineOf()];
    input.vitals.pulse = '72';
    algSaveRxDraft(s, 'p1', '', input);
    const { filled, patientId } = algApplyVisitFillToDraft(s, dbOf(), ctxNew(), FILL);
    expect(filled).toEqual(['Complaint', 'Symptoms', 'Diagnosis', 'BP', 'Sugar']);
    expect(patientId).toBe('p1');
    const draft = algLoadRxDraft(s)!;
    expect(draft.input.complaint).toBe('Abdominal pain');
    expect(draft.input.diagnosis).toBe('Acute gastritis.');
    expect(draft.input.symptoms).toBe('Burning in the stomach, nausea');
    expect(draft.input.vitals.bp).toBe('140/90');
    expect(draft.input.vitals.sugar).toBe('180');
    expect(draft.input.vitals.pulse).toBe('72'); // unstated vital untouched
    expect(draft.input.items).toHaveLength(1); // the added medicine stays
    expect(draft.patientId).toBe('p1');
    expect(draft.editRxId).toBe('');
  });
  it('the draft\u2019s patient wins over the context\u2019s (picked in the form after opening with none)', () => {
    const s = memStorage();
    const input = algBlankRx('p2');
    input.complaint = 'Typed complaint';
    algSaveRxDraft(s, 'p2', '', input);
    const { patientId } = algApplyVisitFillToDraft(s, dbOf(), { patientId: '' }, FILL);
    expect(patientId).toBe('p2');
    expect(algLoadRxDraft(s)!.patientId).toBe('p2');
  });
  it('no matching draft + an edit: the base is the saved prescription (items kept), the fill merges in', () => {
    const s = memStorage();
    const db = dbOf({ patients: [patientOf()], prescriptions: [rxOf()] });
    const { filled } = algApplyVisitFillToDraft(s, db, { patientId: 'p1', editRxId: 'rx_1', rxNumber: 'RX-00003' }, { complaint: 'New complaint', vitals: { bp: '120/80' } });
    expect(filled).toEqual(['Complaint', 'BP']);
    const draft = algLoadRxDraft(s)!;
    expect(draft.patientId).toBe('p1');
    expect(draft.editRxId).toBe('rx_1');
    expect(draft.input.complaint).toBe('New complaint');
    expect(draft.input.items).toHaveLength(1); // the saved line survives
    expect(draft.input.items[0].name).toBe('Nux Vomica');
    expect(draft.input.vitals.bp).toBe('120/80');
  });
  it('no matching draft + a new visit: a blank base, the fill merges in, the draft is saved', () => {
    const s = memStorage();
    const { filled } = algApplyVisitFillToDraft(s, dbOf(), ctxNew(), { complaint: 'Headache' });
    expect(filled).toEqual(['Complaint']);
    const draft = algLoadRxDraft(s)!;
    expect(draft.input.complaint).toBe('Headache');
    expect(draft.input.patientId).toBe('p1');
    expect(draft.editRxId).toBe('');
  });
  it('an empty fill touches nothing — no draft is created and an existing one is byte-identical', () => {
    const s = memStorage();
    algApplyVisitFillToDraft(s, dbOf(), ctxNew(), {});
    expect(s.data[ALG_RX_DRAFT_KEY]).toBeUndefined();
    const input = algBlankRx('p1');
    input.complaint = 'Typed complaint';
    algSaveRxDraft(s, 'p1', '', input);
    const before = s.data[ALG_RX_DRAFT_KEY];
    const { filled } = algApplyVisitFillToDraft(s, dbOf(), ctxNew(), {});
    expect(filled).toEqual([]);
    expect(s.data[ALG_RX_DRAFT_KEY]).toBe(before);
  });
  it('a stored draft for a DIFFERENT visit is replaced (the single-draft rule, same as the form\u2019s unmount save)', () => {
    const s = memStorage();
    const other = algBlankRx('p9');
    other.complaint = 'Another visit\u2019s complaint';
    algSaveRxDraft(s, 'p9', '', other);
    algApplyVisitFillToDraft(s, dbOf(), ctxNew(), { complaint: 'This visit\u2019s complaint' });
    const draft = algLoadRxDraft(s)!;
    expect(draft.patientId).toBe('p1');
    expect(draft.input.complaint).toBe('This visit\u2019s complaint');
  });
  it('an edit whose prescription is gone falls back to a blank visit instead of crashing', () => {
    const s = memStorage();
    const { filled } = algApplyVisitFillToDraft(s, dbOf(), { patientId: 'p1', editRxId: 'rx_gone' }, { complaint: 'Headache' });
    expect(filled).toEqual(['Complaint']);
    expect(algLoadRxDraft(s)!.input.complaint).toBe('Headache');
  });
});

describe('v2.2.37 — age/gender wait for the register form when no patient is selected', () => {
  it('round-trips age + gender with the visit identity', () => {
    const s = memStorage();
    algSavePendingPatientFill(s, { patientId: '', editRxId: '', age: '45', gender: 'Male' });
    expect(algLoadPendingPatientFill(s)).toEqual({ patientId: '', editRxId: '', age: '45', gender: 'Male' });
  });
  it('saving with neither age nor gender stores nothing', () => {
    const s = memStorage();
    algSavePendingPatientFill(s, { patientId: '', editRxId: '' });
    expect(s.data[ALG_PENDING_PATIENT_FILL_KEY]).toBeUndefined();
  });
  it('malformed or foreign data loads as nothing, never a crash', () => {
    const s = memStorage();
    s.setItem(ALG_PENDING_PATIENT_FILL_KEY, 'not json{{{');
    expect(algLoadPendingPatientFill(s)).toBeNull();
    s.setItem(ALG_PENDING_PATIENT_FILL_KEY, JSON.stringify({ age: 42, gender: 'unknown' }));
    expect(algLoadPendingPatientFill(s)).toBeNull();
    s.setItem(ALG_PENDING_PATIENT_FILL_KEY, JSON.stringify([{ age: '45' }]));
    expect(algLoadPendingPatientFill(s)).toBeNull();
  });
  it('matches only the visit it belongs to', () => {
    const p = { patientId: '', editRxId: '', age: '45' };
    expect(algPendingFillMatches(p, undefined, undefined)).toBe(true);
    expect(algPendingFillMatches(p, 'p1', undefined)).toBe(false);
    expect(algPendingFillMatches({ patientId: 'p1', editRxId: 'rx_1', age: '45' }, 'p1', 'rx_1')).toBe(true);
    expect(algPendingFillMatches({ patientId: 'p1', editRxId: 'rx_1', age: '45' }, 'p1', 'rx_2')).toBe(false);
    expect(algPendingFillMatches(null, undefined, undefined)).toBe(false);
  });
  it('clear removes the stored key, and logout clears it with the rest of the local data', () => {
    const s = memStorage();
    algSavePendingPatientFill(s, { patientId: '', editRxId: '', age: '45' });
    algClearPendingPatientFill(s);
    expect(s.data[ALG_PENDING_PATIENT_FILL_KEY]).toBeUndefined();
    expect(ALG_LOCAL_DATA_KEYS).toContain(ALG_PENDING_PATIENT_FILL_KEY);
  });
});

describe('v2.2.37 — the fill context travels with the navigation entry', () => {
  const fillA: ALGVisitFillContext = { patientId: 'p1', editRxId: 'rx_1', rxNumber: 'RX-00003' };
  const fillB: ALGVisitFillContext = { patientId: 'p1', editRxId: 'rx_2', rxNumber: 'RX-00004' };
  it('same context is the same screen; a different visit is a different screen', () => {
    const a: ALGNavState = { page: 'assistant', assistantFill: fillA };
    expect(algNavEquals(a, { page: 'assistant', assistantFill: { ...fillA } })).toBe(true);
    expect(algNavEquals(a, { page: 'assistant', assistantFill: fillB })).toBe(false);
  });
  it('a fill entry and a general-chat entry are different screens', () => {
    expect(algNavEquals({ page: 'assistant', assistantFill: fillA }, { page: 'assistant' })).toBe(false);
    expect(algNavEquals({ page: 'assistant' }, { page: 'assistant' })).toBe(true);
  });
  it('an EMPTY fill context (new visit, no patient yet) is still fill mode, not general chat', () => {
    // Caught by the v2.2.37 headless run: the More tab already had a
    // general assistant entry on top, and the dedupe swallowed the new
    // visit's all-undefined context — the fill chip never appeared.
    const empty: ALGVisitFillContext = { patientId: undefined, editRxId: undefined, rxNumber: undefined };
    expect(algNavEquals({ page: 'assistant', assistantFill: empty }, { page: 'assistant' })).toBe(false);
    expect(algNavEquals({ page: 'assistant', assistantFill: {} }, { page: 'assistant' })).toBe(false);
    expect(algNavEquals({ page: 'assistant', assistantFill: empty }, { page: 'assistant', assistantFill: {} })).toBe(true);
  });
  it('opening with a fill context pushes even over a general assistant entry (and back again)', () => {
    const general = algTabNavigate(algTabStacksInit(), { page: 'assistant' });
    // v2.2.46: the assistant tab's root IS the assistant page, so opening
    // it plainly is a no-op — nothing is pushed.
    expect(general.stacks.assistant).toHaveLength(1);
    const filled = algTabNavigate(general.stacks, { page: 'assistant', assistantFill: { patientId: undefined } });
    expect(filled.stacks.assistant).toHaveLength(2); // root + fill
    expect(algTabTop(filled.stacks, 'assistant').assistantFill).toEqual({ patientId: undefined });
    const backToGeneral = algTabNavigate(filled.stacks, { page: 'assistant' });
    expect(backToGeneral.stacks.assistant).toHaveLength(3);
    expect(algTabTop(backToGeneral.stacks, 'assistant').assistantFill).toBeUndefined();
  });
  it('opening the assistant with a context pushes it onto the assistant tab, context intact', () => {
    const next = algTabNavigate(algTabStacksInit(), { page: 'assistant', assistantFill: fillA });
    expect(next.activeTab).toBe('assistant');
    expect(algTabTop(next.stacks, 'assistant')).toEqual({ page: 'assistant', assistantFill: fillA });
  });
  it('opening the same fill context twice pushes once (dedupe); a different context pushes again', () => {
    const once = algTabNavigate(algTabStacksInit(), { page: 'assistant', assistantFill: fillA });
    const twice = algTabNavigate(once.stacks, { page: 'assistant', assistantFill: { ...fillA } });
    expect(twice.stacks).toBe(once.stacks);
    const other = algTabNavigate(once.stacks, { page: 'assistant', assistantFill: fillB });
    expect(other.stacks.assistant).toHaveLength(3); // root + fill A + fill B
  });
});

describe('v2.2.37 — the inline box is gone, the FAB + chat fill are wired in', () => {
  it('New Visit carries no smart-fill box (the condition is typed in the chat now)', () => {
    const f = src('../features/ALGNewVisit.tsx');
    expect(f).not.toContain('Patient condition');
    expect(f).not.toContain('Fill with AI');
    expect(f).not.toContain('alg-smartfill');
    expect(f).not.toContain('fillWithAI');
    expect(f).not.toContain('algInvokeSmartFill');
    expect(f).toContain('algLoadPendingPatientFill'); // the waiting age/gender still pre-fill the register form
  });
  it('the visit CSS carries no smart-fill rules', () => {
    expect(src('../styles/ALGVisit.css')).not.toContain('alg-smartfill');
  });
  it('the shell opens the assistant through its docked tab — no floating button any more (v2.2.46)', () => {
    const app = src('../ALGApp.tsx');
    expect(app).not.toContain('ALGAssistantFab');
    expect(app).toContain('openAssistant');
    expect(app).toContain('assistantFill');
    expect(app).toContain('backToVisit');
    expect(app).toContain('visitContext={assistantVisit}');
    // The tab itself lives in the layout's tab list.
    expect(src('../components/ALGLayout.tsx')).toContain("id: 'assistant'");
    expect(src('../components/ALGLayout.tsx')).toContain("icon: 'assistant'");
  });
  it('no floating button component any more — Aria lives in the bottom nav with the plain chat icon (v2.2.46)', () => {
    const layout = src('../components/ALGLayout.tsx');
    expect(layout).toContain("id: 'assistant'");
    expect(layout).toContain("icon: 'assistant'");
    // The sparkle icon definition is gone (only a comment mentions the word
    // now); no component renders a sparkle any more.
    expect(src('../components/ALGIcons.tsx')).not.toContain('sparkle:');
    expect(src('../features/ALGAssistant.tsx')).not.toContain('sparkle');
  });
  it('the assistant page shows the fill chip, fills from the chat, and offers the way back', () => {
    const f = src('../features/ALGAssistant.tsx');
    expect(f).toContain('alg-assistant-fillchip');
    expect(f).toContain('algVisitFillLabel');
    expect(f).toContain('sendFill');
    expect(f).toContain('algInvokeSmartFill');
    expect(f).toContain('algApplyVisitFillToDraft');
    expect(f).toContain('Back to visit');
    expect(f).toContain('Leave fill mode');
    expect(f).toContain('Done — the visit form is filled');
  });
  it('no FAB styles any more; the fill chip + back styles remain, on the primary colour (v2.2.46)', () => {
    const css = src('../styles/ALGAssistant.css');
    // The .alg-assistant-fab rule is gone (only a comment mentions it now);
    // the chip and back styles stay, on the single primary accent.
    expect(css).not.toContain('.alg-assistant-fab {');
    expect(css).toContain('.alg-assistant-fillchip');
    expect(css).toContain('.alg-assistant-back');
    expect(css).toContain('var(--alg-primary)');
  });
  it('content padding is back to the nav bar alone (mobile 4.5rem, desktop 2rem)', () => {
    expect(src('../styles/ALGTabNav.css')).toContain('padding-bottom: calc(4.5rem + env(safe-area-inset-bottom, 0px))');
    expect(src('../styles/ALGApp.css')).toContain('calc(4.5rem + env(safe-area-inset-bottom, 0px))');
    expect(src('../styles/ALGApp.css')).toContain('.alg-main { padding: 1.4rem 1.6rem 2rem;');
  });
  it('the smart-fill service still sends the parse prompt through the generic proxy and carries no key', () => {
    const f = src('../services/ALGSmartFillService.ts');
    expect(f).toContain('ALG_ARIA_PARSE_VISIT_SYSTEM_PROMPT');
    expect(f).toContain('algInvokeAriaProxy');
    expect(f).not.toContain("mode: 'parse-visit'");
    expect(f).not.toContain('generativelanguage');
    expect(f).not.toContain('GEMINI_API_KEY');
  });
  // v2.2.41: the proxy is UNCHANGED in this version (no function file) —
  // the app's version moved on, the function file still says v2.2.40.
  it('the Edge Function file is the v2.2.40 generic proxy (the last re-deploy)', () => {
    const fn = src('../../../v2235/gemini-assistant/index.ts');
    expect(fn).toContain('v2.2.40');
    expect(fn).not.toContain('parse-visit');
  });
});

describe('v2.2.37 — version pins', () => {
  it('the app version constant is 2.2.46', () => { expect(ALG_APP_VERSION).toBe('2.2.46'); });
  it('the manifest declares versionCode 48 / versionName 2.2.46', () => {
    const xml = src('../../../nahc-android/app/src/main/AndroidManifest.xml');
    expect(xml).toContain('android:versionCode="48"');
    expect(xml).toContain('android:versionName="2.2.46"');
  });
  it('the web package version is 2.2.46 and the desktop package stays 2.2.30 (APK-only release)', () => {
    expect(JSON.parse(src('../../package.json')).version).toBe('2.2.46');
    expect(JSON.parse(src('../../../nah-clinic-desktop/package.json')).version).toBe('2.2.30');
  });
  it('the service-worker cache name is bumped to v2.2.42', () => {
    expect(src('../../public/sw.js')).toContain('nahc-clinic-v2.2.46');
  });
});
