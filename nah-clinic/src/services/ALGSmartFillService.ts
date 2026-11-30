import type { ALGDb } from '../types/ALGTypes';
import { algBlankRx, ALG_DEFAULT_CONSULT_FEE, algRxToInput, type ALGRxInput } from './ALGPrescriptionService';
import { algInvokeAriaProxy, type ALGAssistantClient } from './ALGAssistantService';
import { ALG_ARIA_PARSE_GENERATION_CONFIG, ALG_ARIA_PARSE_VISIT_SYSTEM_PROMPT } from './ALGAriaPrompts';
import { algUpdatePatient, type ALGPatientInput } from './ALGPatientService';
import { algDraftMatches, algLoadRxDraft, algSaveRxDraft } from './ALGRxDraft';
import { algNum } from '../utils/ALGUtils';

/**
 * AI smart-fill for the visit form (v2.2.36, item 2; v2.2.37: the
 * condition is typed in the assistant CHAT, not an inline box — the
 * floating button opens the chat with the visit as context, and the
 * fill lands in the visit's draft via algApplyVisitFillToDraft).
 *
 * The doctor types (or pastes) the patient's condition in Roman Urdu /
 * Hinglish, Urdu script or English, and the Edge Function parses it
 * into English visit fields — complaint, diagnosis, symptoms, history,
 * age, gender, vitals. The app then fills the form (algMergeVisitFill)
 * and reports what was filled. The form IS the review step: the doctor
 * sees every filled field, can edit any of it, and nothing is saved
 * until the visit itself is saved.
 *
 * NEVER INVENT: the function is instructed to fill only what the text
 * states, and this parser drops anything malformed (a bad age, an
 * unknown gender, a vital that does not look like a value) instead of
 * guessing. Age and gender live on the PATIENT, not the visit form, so
 * they are applied by algApplyPatientFill — only into EMPTY patient
 * fields, never overwriting what is already there.
 *
 * Same architecture as the chat assistant (v2.2.40): the app sends the
 * parse prompt itself to the generic proxy (ALG_ARIA_PARSE_VISIT_SYSTEM_PROMPT),
 * the key stays on the server, and errors go through the same friendly
 * translation. No endpoint or key anywhere in this file; the model
 * names live in ALGAriaPrompts.ts by design (public identifiers, not
 * secrets).
 */

export type ALGVisitFillVitals = Partial<{ bp: string; pulse: string; temp: string; weight: string; spo2: string; sugar: string }>;

export interface ALGVisitFill {
  complaint?: string;
  diagnosis?: string;
  symptoms?: string;
  history?: string;
  /** Plain digits, 1–120. */
  age?: string;
  gender?: 'Male' | 'Female' | 'Other';
  vitals?: ALGVisitFillVitals;
}

const cleanText = (v: unknown, max = 2000): string | undefined => {
  // Strings only — a wrong type is dropped, never coerced (a number is
  // not a complaint, and an array is not a diagnosis).
  if (typeof v !== 'string') return undefined;
  const s = v.trim();
  if (!s) return undefined;
  return s.slice(0, max);
};

/** An age the form can hold: plain digits, 1–120. Anything else is dropped, never guessed. */
function parseAge(v: unknown): string | undefined {
  const s = String(v ?? '').trim();
  const m = /^(\d{1,3})\s*(years?|yrs?|saal)?$/i.exec(s);
  if (!m) return undefined;
  const n = parseInt(m[1], 10);
  if (n < 1 || n > 120) return undefined;
  return String(n);
}

function parseGender(v: unknown): ALGVisitFill['gender'] {
  const s = String(v ?? '').trim().toLowerCase();
  if (s === 'male' || s === 'm' || s === 'mard' || s === 'aadmi') return 'Male';
  if (s === 'female' || s === 'f' || s === 'aurat' || s === 'khatoon') return 'Female';
  if (s === 'other') return 'Other';
  return undefined;
}

/** One vital, cleaned to the plain value the form holds (units stripped). Returns undefined when it does not look like a value. */
function parseVital(key: keyof NonNullable<ALGVisitFill['vitals']>, v: unknown): string | undefined {
  const s = String(v ?? '').trim().replace(/\s*(mmhg|bpm|°f|°c|kg|%|mg\/dl|mg\/l)\s*$/i, '').trim();
  if (!s || s.length > 24) return undefined;
  if (key === 'bp') return /^\d{2,3}\/\d{2,3}$/.test(s) ? s : undefined;
  if (!/^\d+(\.\d+)?$/.test(s)) return undefined;
  const n = algNum(s);
  if (key === 'pulse' && (n < 20 || n > 300)) return undefined;
  if (key === 'temp' && (n < 90 || n > 110)) return undefined;
  if (key === 'weight' && (n < 1 || n > 500)) return undefined;
  if (key === 'spo2' && (n < 50 || n > 100)) return undefined;
  if (key === 'sugar' && (n < 20 || n > 1500)) return undefined;
  return s;
}

const VITAL_KEYS = ['bp', 'pulse', 'temp', 'weight', 'spo2', 'sugar'] as const;

/**
 * The parse-visit response, parsed defensively: wrong types and bad
 * values are dropped field by field (the rest of the fill still lands),
 * and a wholly unusable response is an error, never a crash. Unknown
 * fields are ignored — the model can only ever fill the listed fields.
 */
export function algParseVisitFill(data: unknown): { fill: ALGVisitFill } | { error: string } {
  let obj: unknown = data;
  if (typeof obj === 'string') {
    const start = obj.indexOf('{');
    const end = obj.lastIndexOf('}');
    if (start < 0 || end <= start) return { error: 'Aria gave an answer I could not use. Please try again.' };
    try { obj = JSON.parse(obj.slice(start, end + 1)); } catch { return { error: 'Aria gave an answer I could not use. Please try again.' }; }
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return { error: 'Aria gave an answer I could not use. Please try again.' };
  const o = obj as Record<string, unknown>;
  const fill: ALGVisitFill = {};
  const complaint = cleanText(o.complaint);
  if (complaint) fill.complaint = complaint;
  const diagnosis = cleanText(o.diagnosis);
  if (diagnosis) fill.diagnosis = diagnosis;
  const symptoms = cleanText(o.symptoms);
  if (symptoms) fill.symptoms = symptoms;
  const history = cleanText(o.history);
  if (history) fill.history = history;
  const age = parseAge(o.age);
  if (age) fill.age = age;
  const gender = parseGender(o.gender);
  if (gender) fill.gender = gender;
  if (o.vitals && typeof o.vitals === 'object' && !Array.isArray(o.vitals)) {
    const v = o.vitals as Record<string, unknown>;
    const vitals: ALGVisitFillVitals = {};
    for (const k of VITAL_KEYS) {
      const val = parseVital(k, v[k]);
      if (val) vitals[k] = val;
    }
    if (Object.keys(vitals).length > 0) fill.vitals = vitals;
  }
  return { fill };
}

/**
 * Fills (overwrites) the visit form fields from a parsed result. Only
 * the fields the AI actually filled change — everything else stays as
 * the doctor left it. Age and gender are NOT form fields; they are
 * handled by algApplyPatientFill.
 */
export function algMergeVisitFill(input: ALGRxInput, fill: ALGVisitFill): { input: ALGRxInput; filled: string[] } {
  const next: ALGRxInput = { ...input, vitals: { ...input.vitals } };
  const filled: string[] = [];
  if (fill.complaint !== undefined) { next.complaint = fill.complaint; filled.push('Complaint'); }
  if (fill.symptoms !== undefined) { next.symptoms = fill.symptoms; filled.push('Symptoms'); }
  if (fill.history !== undefined) { next.history = fill.history; filled.push('History'); }
  if (fill.diagnosis !== undefined) { next.diagnosis = fill.diagnosis; filled.push('Diagnosis'); }
  if (fill.vitals) {
    for (const k of VITAL_KEYS) {
      if (fill.vitals[k] !== undefined) {
        next.vitals[k] = fill.vitals[k] as string;
        filled.push({ bp: 'BP', pulse: 'Pulse', temp: 'Temp', weight: 'Weight', spo2: 'SpO2', sugar: 'Sugar' }[k]);
      }
    }
  }
  return { input: next, filled };
}

/**
 * Applies the parsed age/gender to the selected patient — ONLY into
 * EMPTY fields, never overwriting what is already there (an overwrite
 * would be a silent data change the visit form cannot show for review).
 * `applied` names what was filled, `skipped` names what was already set
 * (the UI tells the doctor both). No patient selected: a no-op — the
 * caller holds the values for the register-patient form instead.
 */
export function algApplyPatientFill(db: ALGDb, patientId: string, fill: ALGVisitFill): { db: ALGDb; applied: string[]; skipped: string[] } {
  const patient = db.patients.find(p => p.id === patientId);
  if (!patient || (fill.age === undefined && fill.gender === undefined)) return { db, applied: [], skipped: [] };
  const applied: string[] = [];
  const skipped: string[] = [];
  const next: ALGPatientInput = {
    name: patient.name, age: patient.age, gender: patient.gender, contact: patient.contact,
    address: patient.address, dob: patient.dob, notes: patient.notes,
    ...(patient.heightCm !== undefined ? { heightCm: patient.heightCm } : {}),
  };
  if (fill.age !== undefined) {
    if (!String(patient.age || '').trim()) { next.age = fill.age; applied.push('Age'); }
    else if (String(patient.age).trim() !== fill.age) skipped.push('Age (already set)');
  }
  if (fill.gender !== undefined) {
    if (!String(patient.gender || '').trim()) { next.gender = fill.gender; applied.push('Gender'); }
    else if (String(patient.gender).trim() !== fill.gender) skipped.push('Gender (already set)');
  }
  if (applied.length === 0) return { db, applied, skipped };
  return { db: algUpdatePatient(db, patient.id, next), applied, skipped };
}

/**
 * The visit a smart-fill belongs to (v2.2.37): the assistant is opened
 * from the visit form via the floating button, and the fill lands in
 * THAT visit's draft. `rxNumber` is display only (the chip reads
 * "Filling visit RX-00003"); the draft is matched on patient/editRx.
 */
export interface ALGVisitFillContext {
  patientId?: string;
  editRxId?: string;
  rxNumber?: string;
}

/** The chip the assistant shows while it is filling a visit. */
export function algVisitFillLabel(ctx: ALGVisitFillContext): string {
  if (ctx.rxNumber) return `Filling visit ${ctx.rxNumber}`;
  if (ctx.editRxId) return 'Filling visit';
  return 'Filling new visit';
}

/**
 * Applies a parsed fill to the OPEN visit's draft (v2.2.37): the visit
 * form is unmounted while the user is in the chat, so the draft in
 * localStorage is the only channel back to it — the form restores the
 * filled draft when the user returns. The base is the stored draft
 * when it belongs to this visit (it holds the doctor's latest typing —
 * the form saves it synchronously on unmount); otherwise the saved
 * prescription for an edit, or a blank visit for a new one. Only the
 * fields the AI actually filled change (algMergeVisitFill), and an
 * empty fill touches nothing — the draft is left exactly as it was.
 * Returns the filled labels plus the patient the fill belongs to: the
 * DRAFT's patient wins over the context's, because the doctor may have
 * picked a patient in the form after opening it with none.
 *
 * Single-draft caveat (pre-existing, same as the form's own unmount
 * save): the draft key holds ONE visit, so a stored draft for a
 * DIFFERENT visit is replaced by this visit's filled draft. The
 * unmount save already does exactly that on leaving any visit, so
 * this helper stays consistent with it rather than inventing a
 * second draft slot.
 */
export function algApplyVisitFillToDraft(
  storage: Storage, db: ALGDb, ctx: ALGVisitFillContext, fill: ALGVisitFill,
): { filled: string[]; patientId: string } {
  const draft = algLoadRxDraft(storage);
  const matches = algDraftMatches(draft, ctx.patientId, ctx.editRxId);
  const patientId = (matches ? draft!.patientId : '') || ctx.patientId || '';
  let base: ALGRxInput;
  if (matches) base = draft!.input;
  else if (ctx.editRxId) {
    const rx = db.prescriptions.find(r => r.id === ctx.editRxId);
    base = rx ? algRxToInput(db, rx) : algBlankRx(patientId, db.settings?.defaultConsultFee ?? ALG_DEFAULT_CONSULT_FEE);
  } else {
    base = algBlankRx(patientId, db.settings?.defaultConsultFee ?? ALG_DEFAULT_CONSULT_FEE);
  }
  const { input, filled } = algMergeVisitFill(base, fill);
  if (filled.length > 0) algSaveRxDraft(storage, patientId, ctx.editRxId ?? '', input);
  return { filled, patientId };
}

/**
 * Age/gender with no patient selected yet (v2.2.37): the v2.2.36 inline
 * box held them in form state for the register-patient form; the chat
 * has no form to hold them in, so they wait in localStorage instead —
 * the visit form consumes them on its next mount (only for the visit
 * they belong to) and pre-fills the register form with them. The key
 * holds patient data, so logout clears it (ALG_LOCAL_DATA_KEYS).
 */
export const ALG_PENDING_PATIENT_FILL_KEY = 'nahClinicPendingPatientFill_v1';

export interface ALGPendingPatientFill { patientId: string; editRxId: string; age?: string; gender?: string }

export function algSavePendingPatientFill(storage: Pick<Storage, 'setItem'>, fill: ALGPendingPatientFill): void {
  try {
    if (fill.age === undefined && fill.gender === undefined) return;
    storage.setItem(ALG_PENDING_PATIENT_FILL_KEY, JSON.stringify(fill));
  } catch { /* best-effort: the fill still lands in the visit form */ }
}

export function algLoadPendingPatientFill(storage: Pick<Storage, 'getItem'>): ALGPendingPatientFill | null {
  try {
    const raw = storage.getItem(ALG_PENDING_PATIENT_FILL_KEY);
    if (!raw) return null;
    const o: unknown = JSON.parse(raw);
    if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
    const r = o as Record<string, unknown>;
    const age = typeof r.age === 'string' && r.age ? r.age : undefined;
    const gender = r.gender === 'Male' || r.gender === 'Female' || r.gender === 'Other' ? r.gender : undefined;
    if (age === undefined && gender === undefined) return null;
    return {
      patientId: typeof r.patientId === 'string' ? r.patientId : '',
      editRxId: typeof r.editRxId === 'string' ? r.editRxId : '',
      ...(age ? { age } : {}),
      ...(gender ? { gender } : {}),
    };
  } catch {
    return null;
  }
}

export function algClearPendingPatientFill(storage: Pick<Storage, 'removeItem'>): void {
  try { storage.removeItem(ALG_PENDING_PATIENT_FILL_KEY); } catch { /* already gone */ }
}

/** True when the waiting fill belongs to the visit being opened (same patient for a new visit, same prescription for an edit). */
export function algPendingFillMatches(pending: ALGPendingPatientFill | null, patientId?: string, editRxId?: string): boolean {
  if (!pending) return false;
  return pending.patientId === (patientId ?? '') && pending.editRxId === (editRxId ?? '');
}

/** One round trip to the proxy with the parse-visit prompt. Throws a friendly Error on any failure — the UI shows it in the chat. */
export async function algInvokeSmartFill(client: ALGAssistantClient, text: string): Promise<ALGVisitFill> {
  const trimmed = String(text ?? '').trim();
  if (!trimmed) throw new Error('Type the patient\u2019s condition first.');
  const data = await algInvokeAriaProxy(client, {
    systemPrompt: ALG_ARIA_PARSE_VISIT_SYSTEM_PROMPT,
    messages: [{ role: 'user', text: trimmed }],
    generationConfig: ALG_ARIA_PARSE_GENERATION_CONFIG,
  });
  const parsed = algParseVisitFill(data);
  if ('error' in parsed) throw new Error(parsed.error);
  return parsed.fill;
}
