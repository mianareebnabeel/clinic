import type { ALGDb, ALGDietContent, ALGMedicine, ALGPriceVariant, ALGRxItem, ALGRxTemplateItem } from '../types/ALGTypes';
import { algAddPatient, algFindDuplicatePatients, algUpdatePatient, algValidatePatient, type ALGPatientInput } from './ALGPatientService';
import { ALG_DOSE_DEFAULTS, ALG_RX_GENERAL_INSTRUCTIONS, algDefaultSingleVariants, algSaveMedicine, algValidateMedicine, type ALGMedicineInput } from './ALGMedicineService';
import { algRxBilled } from './ALGMigration';
import { algGenId, algNum, algToday } from '../utils/ALGUtils';
import { algApplyRxTemplate, algSaveRxTemplate } from './ALGRxTemplateService';
import { algAssignDiet, algCleanContent, algSaveTemplate, algValidateContent } from './ALGDietService';
import { ALG_STOCK_REASONS, algLowStockItems, algRecordMovement, algStockItems } from './ALGInventoryService';
import { algSaveAppt, algSetApptStatus, algValidateAppt } from './ALGAppointmentService';
import { ALG_EXPENSE_CATEGORIES, algSaveExpense, algValidateExpense } from './ALGExpenseService';
import { ALG_SUGAR_CONTEXTS, algSaveBp, algSaveSugar, algSlotForTime, algValidateBp, algValidateSugar } from './ALGMonitoringService';
import { ALG_DEFAULT_CONSULT_FEE, algBlankRx, algEditRxItem, algInputTotal, algRxToInput, algSaveRx, algValidateRx } from './ALGPrescriptionService';
import {
  ALG_ARIA_CHAT_GENERATION_CONFIG, ALG_ARIA_CHAT_SYSTEM_PROMPT, ALG_ARIA_GEMINI_CHAIN, ALG_ARIA_MODEL_CHAIN,
  ALG_ARIA_PARHEZ_SEARCH_SYSTEM_PROMPT, ALG_ARIA_PARHEZ_UNGROUNDED_SYSTEM_PROMPT, ALG_ARIA_SEARCH_GENERATION_CONFIG, ALG_ARIA_SEARCH_TOOLS,
} from './ALGAriaPrompts';

/**
 * Aria (v2.2.35, Phase 1; renamed from "AI Assistant" in v2.2.38;
 * v2.2.40: full Phase 2 — the whole app, and the app owns all prompts;
 * v2.2.42: the ungrounded parhez fallback + the duplicate-patient
 * guard on add_patient).
 *
 * ARCHITECTURE — the Gemini API key is NEVER in this app. The app talks
 * to a Supabase Edge Function (`gemini-assistant`) via supabase-js
 * `functions.invoke`; the function is a THIN GENERIC PROXY (v2.2.40):
 * it holds the key as a server-side secret (set by the clinic owner in
 * the Supabase Dashboard) and forwards whatever the app sends to
 * Gemini — system prompt, messages, file, generation config, tools —
 * and returns the raw model text. The function keeps JWT verification
 * ON, so the call carries the clinic user's Supabase Auth session —
 * Aria only works while signed in. There is no Gemini API endpoint, no
 * API key and no AIza token anywhere in this app (tests pin that). The
 * model NAMES are in the app by design (ALGAriaPrompts.ts) — public
 * identifiers, not secrets — so a model change is an APK change, not a
 * function change. The Edge Function source lives at
 * ~/workspace/clinic-software/v2235/gemini-assistant/.
 *
 * HOW IT WORKS — Aria never writes data itself. It returns a JSON
 * envelope { reply, actions[], report?, search? }; the app VALIDATES
 * every action against the live database (algResolveAssistantAction),
 * shows a PREVIEW, and only writes when the user taps Confirm
 * (algApplyAssistantActions). A misread can never write bad data: an
 * unresolvable action is shown with its error and simply does not run.
 * There is no delete action at all. Everything here is pure except
 * algInvokeAssistant / algInvokeParhezSearch, whose Supabase client is
 * injected so tests (and the headless harness) can pass a mock.
 */

/** The Edge Function the app calls. The function name is the only Gemini-related string in the app. */
export const ALG_ASSISTANT_FUNCTION = 'gemini-assistant';
/** The one offline message every AI path shows (chat and smart-fill share it, so the wording never drifts). */
export const ALG_ASSISTANT_OFFLINE_MESSAGE = 'Aria needs internet. Your clinic data is still here and works offline — connect and try again.';
/**
 * What Aria says when EVERY model in the chain failed (v2.2.41): plain
 * words, never Gemini's raw "This model is currently experiencing high
 * demand..." text (seen live 2026-11-17 — both models busy at once).
 * v2.2.43: the chain ends on Muse via OpenRouter, so the wording
 * covers BOTH providers — it never names Gemini.
 */
export const ALG_ARIA_ALL_MODELS_BUSY_MESSAGE = 'Aria can\u2019t answer right now — all of the AI models are busy. Please try again in a little while.';
/** Largest document the assistant accepts (Gemini inline data allows 20 MB, but phone uploads stay small). */
export const ALG_ASSISTANT_MAX_FILE_BYTES = 5 * 1024 * 1024;
/** How much chat history is sent with each request (keeps the call small and fast). */
export const ALG_ASSISTANT_MAX_HISTORY = 10;

export interface ALGAssistantChatMessage { role: 'user' | 'assistant'; text: string }
export interface ALGAssistantFile { name: string; mimeType: string; /** Base64, no data: prefix. */ data: string }

/** One visible chat bubble (v2.2.36: moved here from the component so the persisted history shares the shape). */
export interface ALGAssistantChatEntry { role: 'user' | 'assistant'; text: string; fileName?: string; error?: boolean; report?: ALGAssistantReport }

/**
 * One abnormal value from a medical report (v2.2.36, item 4): the value
 * and the range are BOTH printed on the paper — the flag compares the
 * two. A value with no printed range can never be flagged, so it never
 * appears here (it lands in `noRange` instead).
 */
export interface ALGAssistantReportFinding { test: string; value: string; range: string; flag: 'high' | 'low' }

/**
 * A medical/lab report the assistant read (v2.2.36, item 4). The AI
 * identifies the issues; it never diagnoses and never suggests
 * treatment — the doctor decides. `findings` are abnormal values only;
 * `allNormal` says every read value was within its printed range.
 */
export interface ALGAssistantReport {
  detected: boolean;
  /** The photo was too blurry to read — the reply asks for a clearer photo. */
  unreadable: boolean;
  title?: string;
  findings: ALGAssistantReportFinding[];
  allNormal: boolean;
  /** Tests read, but with no printed reference range — no flag possible. */
  noRange: string[];
  /**
   * Narrative findings from an IMAGING report (v2.2.39): one short line
   * each, WITH measurements — e.g. "Right kidney: 7 mm calculus in the
   * distal ureter near the VUJ". An ultrasound/X-ray has no reference
   * ranges to flag against, so its findings live here, not in `findings`
   * or `noRange`. Lab reports leave this empty.
   */
  notes: string[];
  /** The report's own written findings/impression, as printed. */
  impression?: string;
}

/** One medicine line the model named (a template item, a visit line, or a line to add) — dose/frequency/timing as the doctor dictated them. */
export interface ALGAssistantMedicineLine { name: string; dose?: string; freq?: string; timing?: string; qty?: number; potency?: string; size?: string; form?: string }

/** One bilingual text in a diet plan: a plain string (in the plan's language) or both languages. */
export type ALGAssistantBilingualText = string | { en?: string; ur?: string };

/**
 * The action types Aria can return (v2.2.35: three; v2.2.40: the full
 * Phase 2 set — the whole app). Anything else the model returns is
 * dropped by the parser. There is NO delete action: cancelling an
 * appointment only changes its status, and nothing else is ever removed.
 */
export type ALGAssistantAction =
  | { type: 'add_medicine'; name: string; form?: string; potency?: string; size?: string; price?: number }
  | { type: 'set_price'; medicineName: string; form?: string; size?: string; price: number }
  | { type: 'add_patient'; name: string; age?: string; gender?: string; contact?: string; address?: string; dob?: string }
  | { type: 'edit_patient'; patientName: string; name?: string; age?: string; gender?: string; contact?: string; address?: string; dob?: string; notes?: string }
  | { type: 'save_template'; name: string; rxNumber?: string; items?: ALGAssistantMedicineLine[]; instructions?: string }
  | { type: 'create_diet_plan'; patientName: string; language?: string; title: string; titleUr?: string; meals: { name: ALGAssistantBilingualText; time?: string; items: ALGAssistantBilingualText[] }[]; dos?: ALGAssistantBilingualText[]; donts?: ALGAssistantBilingualText[]; notes?: ALGAssistantBilingualText }
  | { type: 'stock_in'; medicineName: string; form?: string; qty: number; reason?: string; note?: string }
  | { type: 'stock_out'; medicineName: string; form?: string; qty: number; reason?: string; note?: string }
  | { type: 'book_appointment'; patientName: string; date: string; time: string; purpose?: string; phone?: string }
  | { type: 'cancel_appointment'; patientName?: string; date?: string; time?: string }
  | { type: 'record_expense'; date?: string; category: string; description?: string; amount: number; method?: string }
  | { type: 'record_bp'; patientName: string; date?: string; time?: string; systolic: string; diastolic: string; pulse?: string; note?: string }
  | { type: 'record_sugar'; patientName: string; value: string; unit?: string; context?: string; date?: string; time?: string; note?: string }
  | { type: 'create_visit'; patientName: string; medicines: ALGAssistantMedicineLine[]; complaint?: string; diagnosis?: string; instructions?: string }
  | { type: 'add_to_visit'; rxNumber: string; medicineName: string; dose?: string; freq?: string; timing?: string; qty?: number; potency?: string; size?: string; form?: string }
  | { type: 'edit_visit_line'; rxNumber: string; line?: number; medicineName?: string; dose?: string; freq?: string; timing?: string; qty?: number; potency?: string; size?: string };

export interface ALGAssistantEnvelope {
  reply: string;
  actions: ALGAssistantAction[];
  report?: ALGAssistantReport;
  /** A parhez web search (v2.2.40): NOT a data action — the app runs the grounded search and shows the result for the doctor to verify. */
  search?: { query: string };
}

/** One action, resolved against the live db and ready to preview. `apply` is only ever called after the user confirms. */
export interface ALGAssistantPreview {
  kind: ALGAssistantAction['type'];
  title: string;
  /** The exact values that will be saved, in plain words. */
  lines: string[];
  /** A non-blocking note (e.g. a possible duplicate patient). */
  warning?: string;
  /**
   * v2.2.42 — a DUPLICATE block on add_patient: a patient with the
   * same or a very similar name is already on file, so the action is
   * invalid and the app asks the doctor instead (the question is the
   * `error` text). Carries the original action so the UI can re-run
   * it with { allowDuplicatePatient: true } when he confirms it is a
   * new patient. Absent on every other preview.
   */
  duplicate?: {
    existingName: string; existingCode: string; existingId: string;
    action: Extract<ALGAssistantAction, { type: 'add_patient' }>;
  };
  /** True when the action can run. False = shown with `error`, never runs. */
  valid: boolean;
  error?: string;
  /** Applies the action to a db and returns the new db + a one-line result (names the assigned code). */
  apply: (db: ALGDb) => { db: ALGDb; summary: string };
}

/** The compact clinic snapshot sent with each request, so the AI can answer questions without the whole database. */
export interface ALGAssistantContext {
  counts: { patients: number; medicines: number; compounds: number; prescriptions: number };
  today: { date: string; visits: number; billed: number; paid: number };
  thisMonth: { billed: number; paid: number };
  /** Medicines whose name matches a word in the question (at most 10), with their prices. */
  medicineMatches: { code: string; name: string; form: string; potency: string; prices: string }[];
  /** Patients whose name or phone matches a word in the question (at most 10). */
  patientMatches: { code: string; name: string; age: string; contact: string }[];
  /** v2.2.40 — items at or below their reorder level (at most 10), so Aria can answer "what is low on stock". */
  lowStock: { code: string; name: string; stockQty: number; reorderLevel: number }[];
  /** v2.2.40 — stock levels for medicines matching a word in the question (at most 10). */
  stockMatches: { code: string; name: string; stockQty: number }[];
  /** v2.2.40 — upcoming appointments (today onwards, at most 10, earliest first). */
  appointments: { date: string; time: string; name: string; purpose: string; status: string }[];
  /** v2.2.40 — expenses recorded today and this month. */
  expenses: { today: number; thisMonth: number };
  /** v2.2.40 — the latest BP/sugar reading for each matched patient (so "sugar kaisa chal raha hai" has an answer). */
  readings: { patientCode: string; name: string; bp?: string; sugar?: string }[];
  /**
   * v2.2.40 — LEARNING: the medicines the doctor HIMSELF used, counted
   * from his own saved prescriptions. byPatient covers the matched
   * patients; byCondition covers visits whose diagnosis/complaint
   * matches a word in the question. Aria recommends ONLY from here —
   * never a medicine he has not used for that patient/condition — and
   * only as a suggestion; he decides.
   */
  rxHistory: {
    byPatient: { patientCode: string; name: string; medicines: { name: string; code: string; times: number }[] }[];
    byCondition: { matched: string[]; medicines: { name: string; code: string; times: number }[] };
  };
  /**
   * v2.2.41 — PATIENT CHAT: when the conversation is about ONE patient
   * (a patient thread), their whole picture rides along — so "is ki
   * baqi chezen fill kro" has their visits, medicines and readings in
   * context without the doctor naming them again. Absent in Main chat.
   */
  patient?: {
    code: string; name: string; age: string; gender: string; contact: string;
    /** Their latest visits, newest first (at most 10). */
    visits: { rxNumber: string; date: string; diagnosis: string; complaint: string; medicines: string[] }[];
    /** Every medicine the doctor used for them, counted (top 8). */
    medicines: { name: string; code: string; times: number }[];
    /** Their latest BP / sugar readings. */
    readings: { bp?: string; sugar?: string };
    /** Their upcoming appointments (at most 5). */
    appointments: { date: string; time: string; purpose: string; status: string }[];
  };
}

const clean = (v: unknown): string => String(v ?? '').trim();
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Words worth matching on: 3+ letters, so "the" and "Rs" never match half the list. */
function algQueryWords(query: string): string[] {
  return [...new Set(String(query || '').toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length >= 3))];
}

/** The medicines used in a set of prescriptions, counted (top 8, most-used first) — the learning input (v2.2.40). Counted by name+code so the same remedy in different potencies still counts as one medicine. */
function algRxHistoryMedicines(rxs: { medicines: { name?: string; code?: string }[] }[]): { name: string; code: string; times: number }[] {
  const counts = new Map<string, { name: string; code: string; times: number }>();
  for (const rx of rxs) {
    for (const item of rx.medicines ?? []) {
      const name = String(item.name ?? '').trim();
      if (!name) continue;
      const key = `${name.toLowerCase()}|${String(item.code ?? '').trim().toLowerCase()}`;
      const prev = counts.get(key);
      if (prev) prev.times += 1;
      else counts.set(key, { name, code: String(item.code ?? '').trim(), times: 1 });
    }
  }
  return [...counts.values()].sort((a, b) => b.times - a.times || a.name.localeCompare(b.name)).slice(0, 8);
}

export function algAssistantContext(db: ALGDb, query: string, patientId?: string): ALGAssistantContext {
  const today = algToday();
  const month = today.slice(0, 7);
  const todaysRx = db.prescriptions.filter(r => r.date === today);
  const monthRx = db.prescriptions.filter(r => r.date.startsWith(month));
  const words = algQueryWords(query);
  const medicineMatches = words.length === 0 ? [] : db.medicines
    .filter(m => words.some(w => m.name.toLowerCase().includes(w)))
    .slice(0, 10)
    .map(m => ({
      code: m.code, name: m.name, form: String(m.form || ''), potency: String(m.potency || ''),
      prices: (m.priceVariants ?? []).map(v => `${v.qty} ${v.unit} ${v.form}: Rs ${Math.round(algNum(v.price))}`).join(', ') || `Rs ${Math.round(algNum(m.price))}`,
    }));
  const digits = String(query || '').replace(/\D/g, '');
  const patientMatches = words.length === 0 && digits.length < 4 ? [] : db.patients
    .filter(p => words.some(w => p.name.toLowerCase().includes(w)) || (digits.length >= 4 && p.contact.replace(/\D/g, '').includes(digits)))
    .slice(0, 10)
    .map(p => ({ code: p.patientCode, name: p.name, age: String(p.age || ''), contact: String(p.contact || '') }));
  // v2.2.40 — the rest of the app, in snapshot form.
  const lowStock = algLowStockItems(db).slice(0, 10).map(i => ({ code: i.code, name: i.name, stockQty: i.stockQty, reorderLevel: i.reorderLevel }));
  const stockMatches = words.length === 0 ? [] : algStockItems(db)
    .filter(i => words.some(w => i.name.toLowerCase().includes(w)))
    .slice(0, 10)
    .map(i => ({ code: i.code, name: i.name, stockQty: i.stockQty }));
  const appointments = (db.appointments ?? [])
    .filter(a => a.date >= today && a.status !== 'cancelled' && a.status !== 'no-show')
    .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))
    .slice(0, 10)
    .map(a => ({ date: a.date, time: a.time, name: a.name, purpose: a.purpose, status: a.status }));
  const expensesToday = (db.expenses ?? []).filter(e => e.date === today).reduce((s, e) => s + algNum(e.amount), 0);
  const expensesMonth = (db.expenses ?? []).filter(e => e.date.startsWith(month)).reduce((s, e) => s + algNum(e.amount), 0);
  const matchedIds = new Set(patientMatches.map(p => db.patients.find(x => x.patientCode === p.code)?.id).filter(Boolean) as string[]);
  // v2.2.41 — a patient chat always has ITS patient in context, even
  // when the question never names them ("is ki baqi chezen fill kro").
  const scoped = patientId ? db.patients.find(p => p.id === patientId) : undefined;
  if (scoped) matchedIds.add(scoped.id);
  const readings = [...matchedIds].slice(0, 5).map(pid => {
    const p = db.patients.find(x => x.id === pid)!;
    const bp = (db.bpReadings ?? []).filter(r => r.patientId === pid).sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time))[0];
    const sugar = (db.sugarReadings ?? []).filter(r => r.patientId === pid).sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time))[0];
    return {
      patientCode: p.patientCode, name: p.name,
      ...(bp ? { bp: `${bp.systolic}/${bp.diastolic} (${bp.date})` } : {}),
      ...(sugar ? { sugar: `${sugar.value} ${sugar.unit} (${sugar.context}, ${sugar.date})` } : {}),
    };
  });
  const byPatient = [...matchedIds].slice(0, 3).map(pid => {
    const p = db.patients.find(x => x.id === pid)!;
    return { patientCode: p.patientCode, name: p.name, medicines: algRxHistoryMedicines(db.prescriptions.filter(r => r.patientId === pid)) };
  }).filter(x => x.medicines.length > 0);
  const conditionRxs = words.length === 0 ? [] : db.prescriptions.filter(r =>
    words.some(w => `${r.diagnosis ?? ''} ${r.complaint ?? ''}`.toLowerCase().includes(w)));
  const byCondition = { matched: words.filter(w => conditionRxs.some(r => `${r.diagnosis ?? ''} ${r.complaint ?? ''}`.toLowerCase().includes(w))), medicines: algRxHistoryMedicines(conditionRxs) };
  // v2.2.41 — the patient chat's own section: their visits (newest
  // first), every medicine used for them, their latest readings and
  // their upcoming appointments. Absent in Main chat.
  const patientSection = scoped ? (() => {
    const theirRxs = db.prescriptions.filter(r => r.patientId === scoped.id)
      .sort((a, b) => b.date.localeCompare(a.date) || b.rxNumber.localeCompare(a.rxNumber));
    const latestBp = (db.bpReadings ?? []).filter(r => r.patientId === scoped.id)
      .sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time))[0];
    const latestSugar = (db.sugarReadings ?? []).filter(r => r.patientId === scoped.id)
      .sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time))[0];
    return {
      code: scoped.patientCode, name: scoped.name, age: String(scoped.age || ''), gender: String(scoped.gender || ''), contact: String(scoped.contact || ''),
      visits: theirRxs.slice(0, 10).map(r => ({
        rxNumber: r.rxNumber, date: r.date, diagnosis: String(r.diagnosis ?? ''), complaint: String(r.complaint ?? ''),
        medicines: (r.medicines ?? []).map(m => String(m.name ?? '')).filter(Boolean),
      })),
      medicines: algRxHistoryMedicines(theirRxs),
      readings: {
        ...(latestBp ? { bp: `${latestBp.systolic}/${latestBp.diastolic} (${latestBp.date})` } : {}),
        ...(latestSugar ? { sugar: `${latestSugar.value} ${latestSugar.unit} (${latestSugar.context}, ${latestSugar.date})` } : {}),
      },
      appointments: (db.appointments ?? [])
        .filter(a => a.patientId === scoped.id && a.date >= today && a.status !== 'cancelled' && a.status !== 'no-show')
        .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))
        .slice(0, 5)
        .map(a => ({ date: a.date, time: a.time, purpose: a.purpose, status: a.status })),
    };
  })() : undefined;
  return {
    counts: { patients: db.patients.length, medicines: db.medicines.length, compounds: db.compounds.length, prescriptions: db.prescriptions.length },
    today: { date: today, visits: todaysRx.length, billed: todaysRx.reduce((s, r) => s + algRxBilled(r), 0), paid: todaysRx.reduce((s, r) => s + algNum(r.paidAmount), 0) },
    thisMonth: { billed: monthRx.reduce((s, r) => s + algRxBilled(r), 0), paid: monthRx.reduce((s, r) => s + algNum(r.paidAmount), 0) },
    medicineMatches,
    patientMatches,
    lowStock,
    stockMatches,
    appointments,
    expenses: { today: expensesToday, thisMonth: expensesMonth },
    readings,
    rxHistory: { byPatient, byCondition },
    ...(patientSection ? { patient: patientSection } : {}),
  };
}

/**
 * A report block, validated field by field (v2.2.36, item 4): bad
 * findings are dropped (the rest still show), unknown fields ignored.
 * Returns undefined when the document is not a report at all — the
 * reply still shows, just without a report block.
 */
export function algValidateAssistantReport(v: unknown): ALGAssistantReport | undefined {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined;
  const o = v as Record<string, unknown>;
  if (o.detected !== true) return undefined;
  const findings: ALGAssistantReportFinding[] = [];
  if (Array.isArray(o.findings)) {
    for (const f of o.findings.slice(0, 30)) {
      if (!f || typeof f !== 'object') continue;
      const fr = f as Record<string, unknown>;
      const test = clean(fr.test).slice(0, 80);
      const value = clean(fr.value).slice(0, 40);
      const range = clean(fr.range).slice(0, 60);
      const flag = fr.flag;
      if (!test || !value || !range || (flag !== 'high' && flag !== 'low')) continue;
      findings.push({ test, value, range, flag });
    }
  }
  const noRange: string[] = [];
  if (Array.isArray(o.noRange)) {
    for (const n of o.noRange.slice(0, 20)) {
      const s = clean(n).slice(0, 80);
      if (s) noRange.push(s);
    }
  }
  // v2.2.39: imaging findings — one short line each, measurements
  // included. Bad entries are dropped like bad findings.
  const notes: string[] = [];
  if (Array.isArray(o.notes)) {
    for (const n of o.notes.slice(0, 20)) {
      const s = clean(n).slice(0, 200);
      if (s) notes.push(s);
    }
  }
  const title = clean(o.title).slice(0, 120) || undefined;
  const impression = clean(o.impression).slice(0, 1000) || undefined;
  return {
    detected: true,
    unreadable: o.unreadable === true,
    ...(title ? { title } : {}),
    findings,
    allNormal: o.allNormal === true,
    noRange,
    notes,
    ...(impression ? { impression } : {}),
  };
}

/** One medicine line the model named — requires a name; dose/frequency/timing/quantity/potency/size are optional and cleaned. */
function parseMedicineLine(v: unknown): ALGAssistantMedicineLine | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const o = v as Record<string, unknown>;
  const name = clean(o.name).slice(0, 120);
  if (!name) return undefined;
  const qty = algNum(o.qty);
  return {
    name,
    ...(clean(o.dose) ? { dose: clean(o.dose).slice(0, 60) } : {}),
    ...(clean(o.freq) ? { freq: clean(o.freq).slice(0, 60) } : {}),
    ...(clean(o.timing) ? { timing: clean(o.timing).slice(0, 60) } : {}),
    ...(qty > 0 && Number.isInteger(qty) ? { qty } : {}),
    ...(clean(o.potency) ? { potency: clean(o.potency).slice(0, 20) } : {}),
    ...(clean(o.size) ? { size: clean(o.size).slice(0, 20) } : {}),
    ...(clean(o.form) ? { form: clean(o.form).slice(0, 20) } : {}),
  };
}

/** One bilingual diet text: a plain string, or an {en, ur} pair. Anything else is dropped. */
function parseBilingual(v: unknown): ALGAssistantBilingualText | undefined {
  if (typeof v === 'string') {
    const s = v.trim().slice(0, 300);
    return s ? s : undefined;
  }
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    const en = clean(o.en).slice(0, 300);
    const ur = clean(o.ur).slice(0, 300);
    if (en || ur) return { ...(en ? { en } : {}), ...(ur ? { ur } : {}) };
  }
  return undefined;
}

function parseDietMeals(v: unknown): { name: ALGAssistantBilingualText; time?: string; items: ALGAssistantBilingualText[] }[] {
  if (!Array.isArray(v)) return [];
  const out: { name: ALGAssistantBilingualText; time?: string; items: ALGAssistantBilingualText[] }[] = [];
  for (const m of v.slice(0, 10)) {
    if (!m || typeof m !== 'object') continue;
    const o = m as Record<string, unknown>;
    const name = parseBilingual(o.name);
    if (!name) continue;
    const items: ALGAssistantBilingualText[] = [];
    if (Array.isArray(o.items)) {
      for (const it of o.items.slice(0, 20)) {
        const t = parseBilingual(it);
        if (t !== undefined) items.push(t);
      }
    }
    out.push({ name, ...(clean(o.time) ? { time: clean(o.time).slice(0, 20) } : {}), items });
  }
  return out;
}

/** The JSON envelope, parsed defensively: the Edge Function already returns structured data, but a bad response must never crash the chat. */

/**
 * F9 output guard: Aria must not diagnose or direct treatment. When a
 * reply slips into that phrasing, a plain note is appended so the doctor
 * reads it as information to check, never as an instruction. Legitimate
 * summaries (visits, prices, counts) do not match and pass untouched.
 */
export function algGuardAriaReply(reply: string): string {
  const directive = /\b(you have|the patient has|diagnosis is|diagnosed with|i prescribe|prescribe|take \d|should take|start taking|stop taking|treatment is|you must take)\b/i;
  if (!directive.test(reply)) return reply;
  return `${reply}\n\nNote: Aria does not diagnose or prescribe. Please check this against your own clinical judgement before acting.`;
}

export function algParseAssistantReply(data: unknown): { envelope: ALGAssistantEnvelope } | { error: string } {
  let obj: unknown = data;
  if (typeof obj === 'string') {
    // Defensive path: the function returned raw model text instead of JSON.
    const start = obj.indexOf('{');
    const end = obj.lastIndexOf('}');
    if (start < 0 || end <= start) return { error: 'Aria gave an answer I could not use. Please ask again.' };
    try { obj = JSON.parse(obj.slice(start, end + 1)); } catch { return { error: 'Aria gave an answer I could not use. Please ask again.' }; }
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return { error: 'Aria gave an answer I could not use. Please ask again.' };
  const o = obj as Record<string, unknown>;
  const reply = algGuardAriaReply(clean(o.reply).slice(0, 8000));
  if (!reply) return { error: 'Aria gave an empty answer. Please ask again.' };
  // F11: hard caps — a runaway reply can never propose hundreds of writes.
  const rawActions = Array.isArray(o.actions) ? o.actions.slice(0, 20) : [];
  const actions: ALGAssistantAction[] = [];
  for (const a of rawActions) {
    if (!a || typeof a !== 'object') continue;
    const r = a as Record<string, unknown>;
    const t = r.type;
    if (t === 'add_medicine') {
      const name = clean(r.name);
      if (!name) continue;
      const price = algNum(r.price);
      actions.push({
        type: 'add_medicine', name,
        form: clean(r.form) || undefined,
        potency: clean(r.potency) || undefined,
        size: clean(r.size) || undefined,
        ...(price > 0 ? { price } : {}),
      });
    } else if (t === 'set_price') {
      const medicineName = clean(r.medicineName);
      const price = algNum(r.price);
      if (!medicineName || price <= 0) continue;
      actions.push({
        type: 'set_price', medicineName, price,
        form: clean(r.form) || undefined,
        size: clean(r.size) || undefined,
      });
    } else if (t === 'add_patient') {
      const name = clean(r.name);
      if (!name) continue;
      actions.push({
        type: 'add_patient', name,
        age: clean(r.age) || undefined,
        gender: clean(r.gender) || undefined,
        contact: clean(r.contact) || undefined,
        address: clean(r.address) || undefined,
        dob: clean(r.dob) || undefined,
      });
    } else if (t === 'edit_patient') {
      const patientName = clean(r.patientName);
      if (!patientName) continue;
      actions.push({
        type: 'edit_patient', patientName,
        name: clean(r.name) || undefined,
        age: clean(r.age) || undefined,
        gender: clean(r.gender) || undefined,
        contact: clean(r.contact) || undefined,
        address: clean(r.address) || undefined,
        dob: clean(r.dob) || undefined,
        notes: clean(r.notes) || undefined,
      });
    } else if (t === 'save_template') {
      const name = clean(r.name).slice(0, 120);
      if (!name) continue;
      const items = Array.isArray(r.items) ? r.items.slice(0, 50).map(parseMedicineLine).filter((x): x is ALGAssistantMedicineLine => x !== undefined) : [];
      actions.push({
        type: 'save_template', name,
        rxNumber: clean(r.rxNumber) || undefined,
        ...(items.length > 0 ? { items } : {}),
        instructions: clean(r.instructions) || undefined,
      });
    } else if (t === 'create_diet_plan') {
      const patientName = clean(r.patientName);
      const title = clean(r.title).slice(0, 120);
      if (!patientName || !title) continue;
      const meals = parseDietMeals(r.meals);
      if (meals.length === 0) continue;
      const dos = Array.isArray(r.dos) ? r.dos.slice(0, 20).map(parseBilingual).filter((x): x is ALGAssistantBilingualText => x !== undefined) : [];
      const donts = Array.isArray(r.donts) ? r.donts.slice(0, 20).map(parseBilingual).filter((x): x is ALGAssistantBilingualText => x !== undefined) : [];
      actions.push({
        type: 'create_diet_plan', patientName, title, meals,
        language: clean(r.language) || undefined,
        titleUr: clean(r.titleUr) || undefined,
        ...(dos.length > 0 ? { dos } : {}),
        ...(donts.length > 0 ? { donts } : {}),
        ...(parseBilingual(r.notes) !== undefined ? { notes: parseBilingual(r.notes) } : {}),
      });
    } else if (t === 'stock_in' || t === 'stock_out') {
      const medicineName = clean(r.medicineName);
      const qty = algNum(r.qty);
      if (!medicineName || qty <= 0 || !Number.isInteger(qty)) continue;
      actions.push({
        type: t, medicineName, qty,
        form: clean(r.form) || undefined,
        reason: clean(r.reason) || undefined,
        note: clean(r.note) || undefined,
      });
    } else if (t === 'book_appointment') {
      const patientName = clean(r.patientName);
      const date = clean(r.date);
      const time = clean(r.time);
      if (!patientName || !date || !time) continue;
      actions.push({
        type: 'book_appointment', patientName, date, time,
        purpose: clean(r.purpose) || undefined,
        phone: clean(r.phone) || undefined,
      });
    } else if (t === 'cancel_appointment') {
      const patientName = clean(r.patientName) || undefined;
      const date = clean(r.date) || undefined;
      const time = clean(r.time) || undefined;
      if (!patientName && !date && !time) continue;
      actions.push({ type: 'cancel_appointment', ...(patientName ? { patientName } : {}), ...(date ? { date } : {}), ...(time ? { time } : {}) });
    } else if (t === 'record_expense') {
      const category = clean(r.category);
      const amount = algNum(r.amount);
      if (!category || amount <= 0) continue;
      actions.push({
        type: 'record_expense', category, amount,
        date: clean(r.date) || undefined,
        description: clean(r.description) || undefined,
        method: clean(r.method) || undefined,
      });
    } else if (t === 'record_bp') {
      const patientName = clean(r.patientName);
      const systolic = clean(r.systolic);
      const diastolic = clean(r.diastolic);
      if (!patientName || !systolic || !diastolic) continue;
      actions.push({
        type: 'record_bp', patientName, systolic, diastolic,
        date: clean(r.date) || undefined,
        time: clean(r.time) || undefined,
        pulse: clean(r.pulse) || undefined,
        note: clean(r.note) || undefined,
      });
    } else if (t === 'record_sugar') {
      const patientName = clean(r.patientName);
      const value = clean(r.value);
      if (!patientName || !value) continue;
      actions.push({
        type: 'record_sugar', patientName, value,
        unit: clean(r.unit) || undefined,
        context: clean(r.context) || undefined,
        date: clean(r.date) || undefined,
        time: clean(r.time) || undefined,
        note: clean(r.note) || undefined,
      });
    } else if (t === 'create_visit') {
      const patientName = clean(r.patientName);
      if (!patientName) continue;
      const medicines = Array.isArray(r.medicines) ? r.medicines.slice(0, 50).map(parseMedicineLine).filter((x): x is ALGAssistantMedicineLine => x !== undefined) : [];
      if (medicines.length === 0 && !clean(r.complaint) && !clean(r.diagnosis)) continue;
      actions.push({
        type: 'create_visit', patientName, medicines,
        complaint: clean(r.complaint) || undefined,
        diagnosis: clean(r.diagnosis) || undefined,
        instructions: clean(r.instructions) || undefined,
      });
    } else if (t === 'add_to_visit') {
      const rxNumber = clean(r.rxNumber);
      const medicineName = clean(r.medicineName);
      if (!rxNumber || !medicineName) continue;
      const qty = algNum(r.qty);
      actions.push({
        type: 'add_to_visit', rxNumber, medicineName,
        dose: clean(r.dose) || undefined,
        freq: clean(r.freq) || undefined,
        timing: clean(r.timing) || undefined,
        ...(qty > 0 && Number.isInteger(qty) ? { qty } : {}),
        potency: clean(r.potency) || undefined,
        size: clean(r.size) || undefined,
        form: clean(r.form) || undefined,
      });
    } else if (t === 'edit_visit_line') {
      const rxNumber = clean(r.rxNumber);
      if (!rxNumber) continue;
      const line = algNum(r.line);
      const medicineName = clean(r.medicineName) || undefined;
      if ((!line || !Number.isInteger(line) || line < 1) && !medicineName) continue;
      const qty = algNum(r.qty);
      actions.push({
        type: 'edit_visit_line', rxNumber,
        ...(line && Number.isInteger(line) && line >= 1 ? { line } : {}),
        ...(medicineName ? { medicineName } : {}),
        dose: clean(r.dose) || undefined,
        freq: clean(r.freq) || undefined,
        timing: clean(r.timing) || undefined,
        ...(qty > 0 && Number.isInteger(qty) ? { qty } : {}),
        potency: clean(r.potency) || undefined,
        size: clean(r.size) || undefined,
      });
    }
    // Unknown action types are dropped — the model can only ever trigger the actions above.
  }
  const report = algValidateAssistantReport(o.report);
  // v2.2.40 — a parhez web search: not a data action, so it rides
  // outside `actions` (the app runs it and shows the result for the
  // doctor to verify; nothing is saved from it).
  let search: { query: string } | undefined;
  if (o.search && typeof o.search === 'object') {
    const q = clean((o.search as Record<string, unknown>).query).slice(0, 300);
    if (q) search = { query: q };
  }
  return { envelope: { reply, actions, ...(report ? { report } : {}), ...(search ? { search } : {}) } };
}

/** The variant label a price change shows, e.g. "10 ml Drops". */
function algVariantLabel(v: ALGPriceVariant): string {
  return `${v.qty} ${v.unit} ${v.form}`.trim();
}

/** The single price variant for a medicine added with one stated price (the form decides the size). */
function algSinglePriceVariant(form: string, price: number): ALGPriceVariant {
  if (form === 'Tablet') return { id: algGenId('pv'), form: 'Tablet', qty: '15/21', unit: 'tablets', price };
  if (form === 'Syrup') return { id: algGenId('pv'), form: 'Syrup', qty: 1, unit: 'bottle', price };
  if (form === 'Powder') return { id: algGenId('pv'), form: 'Powder', qty: 1, unit: 'unit', price };
  return { id: algGenId('pv'), form: 'Drops', qty: 10, unit: 'ml', price };
}

function resolveAddMedicine(db: ALGDb, a: Extract<ALGAssistantAction, { type: 'add_medicine' }>): ALGAssistantPreview {
  const form = a.form && ['Drops', 'Syrup', 'Tablet', 'Powder'].includes(a.form) ? a.form : 'Drops';
  const potency = form === 'Syrup' ? '' : (a.potency ?? '');
  const size = form === 'Syrup' ? (a.size ?? '') : '';
  // No price given: Drops/Tablets fall back to the clinic's standard rates;
  // Syrup and Powder have NO standard price, so the action cannot run
  // without one — the preview says so, and the user replies with a price.
  let variants: ALGPriceVariant[];
  if (a.price !== undefined) variants = [algSinglePriceVariant(form, a.price)];
  else if (form === 'Drops') variants = algDefaultSingleVariants();
  else if (form === 'Tablet') variants = [{ id: algGenId('pv'), form: 'Tablet', qty: '15/21', unit: 'tablets', price: 200 }];
  else {
    return {
      kind: 'add_medicine', title: 'Add medicine', valid: false,
      lines: [`${a.name} · ${form}`],
      error: `No price was given, and there is no standard price for a ${form.toLowerCase()}. Reply with the price to add it.`,
      apply: db0 => ({ db: db0, summary: '' }),
    };
  }
  const input: ALGMedicineInput = { name: a.name, potency, form, category: '', active: true, priceVariants: variants, size };
  const err = algValidateMedicine(db, input);
  if (err) {
    return {
      kind: 'add_medicine', title: 'Add medicine', valid: false,
      lines: [`${a.name} · ${form}${potency ? ` · ${potency}` : ''}${size ? ` · ${size}` : ''}`],
      error: err, apply: db0 => ({ db: db0, summary: '' }),
    };
  }
  return {
    kind: 'add_medicine', title: 'Add medicine', valid: true,
    lines: [
      `${a.name} · ${form}${potency ? ` · potency ${potency}` : ''}${size ? ` · size ${size}` : ''}`,
      ...variants.map(v => `${algVariantLabel(v)} — Rs ${Math.round(algNum(v.price))}`),
    ],
    apply: (db0: ALGDb) => {
      // algSaveMedicine hands out the code (algNextSingleCode MUTATES the
      // counter, so the code is read back from the saved record — calling
      // it here first would burn a code and report the wrong one).
      const next = algSaveMedicine(db0, input);
      const added = next.medicines.find(m => !db0.medicines.some(x => x.id === m.id));
      return { db: next, summary: `Added ${a.name} (${form}) — ${added?.code ?? ''}` };
    },
  };
}

/** Finds the medicine a price change means: exact name first, then a unique substring match. Ambiguity blocks the action — guessing would change the wrong price. */
function findMedicineForPrice(db: ALGDb, name: string, form?: string): { medicine?: ALGMedicine; error?: string } {
  const pool = form ? db.medicines.filter(m => same(String(m.form || ''), form)) : db.medicines;
  const exact = pool.filter(m => same(m.name, name));
  if (exact.length === 1) return { medicine: exact[0] };
  if (exact.length > 1) return { error: `More than one medicine is called "${name}"${form ? ` (${form})` : ''} — say which one (code or potency).` };
  const partial = pool.filter(m => m.name.toLowerCase().includes(name.toLowerCase()));
  if (partial.length === 1) return { medicine: partial[0] };
  if (partial.length > 1) return { error: `"${name}" matches ${partial.length} medicines (${partial.slice(0, 3).map(m => `${m.name} ${m.code}`).join(', ')}) — say which one.` };
  return { error: `No medicine called "${name}"${form ? ` (${form})` : ''} is on file.` };
}

/** Matches a stated size ("10ml", "30 ml", "15/21") to one of the medicine's price variants. */
function findVariantForSize(m: ALGMedicine, size?: string): { variant?: ALGPriceVariant; error?: string } {
  const list = m.priceVariants ?? [];
  if (!size) {
    if (list.length === 1) return { variant: list[0] };
    if (list.length === 0) return { error: `${m.name} has no price sizes on file.` };
    return { error: `${m.name} has ${list.length} sizes (${list.map(algVariantLabel).join(', ')}). Which size should change?` };
  }
  const want = size.toLowerCase().replace(/\s+/g, '');
  const match = list.find(v => `${v.qty}${v.unit}`.toLowerCase().replace(/\s+/g, '') === want
    || `${v.qty} ${v.unit}`.toLowerCase() === size.toLowerCase()
    || String(v.qty).toLowerCase() === want);
  if (match) return { variant: match };
  return { error: `${m.name} has no "${size}" size (it has ${list.map(algVariantLabel).join(', ') || 'none'}).` };
}

function resolveSetPrice(db: ALGDb, a: Extract<ALGAssistantAction, { type: 'set_price' }>): ALGAssistantPreview {
  const { medicine, error } = findMedicineForPrice(db, a.medicineName, a.form);
  if (!medicine) {
    return { kind: 'set_price', title: 'Change price', valid: false, lines: [`${a.medicineName} — Rs ${Math.round(a.price)}`], error, apply: db0 => ({ db: db0, summary: '' }) };
  }
  const { variant, error: vError } = findVariantForSize(medicine, a.size);
  if (!variant) {
    return { kind: 'set_price', title: 'Change price', valid: false, lines: [`${medicine.name} (${medicine.code}) — Rs ${Math.round(a.price)}`], error: vError, apply: db0 => ({ db: db0, summary: '' }) };
  }
  const oldPrice = Math.round(algNum(variant.price));
  return {
    kind: 'set_price', title: 'Change price', valid: true,
    lines: [`${medicine.name} (${medicine.code})`, `${algVariantLabel(variant)}: Rs ${oldPrice} → Rs ${Math.round(a.price)}`],
    apply: (db0: ALGDb) => {
      const current = db0.medicines.find(m => m.id === medicine.id);
      if (!current) return { db: db0, summary: '' };
      const variants = (current.priceVariants ?? []).map(v => (v.id === variant.id ? { ...v, price: a.price } : v));
      const input: ALGMedicineInput = {
        name: current.name, potency: current.potency, form: current.form, category: current.category,
        active: current.active, priceVariants: variants, size: current.size,
        ...(current.perTabletPrice !== undefined ? { perTabletPrice: current.perTabletPrice } : {}),
      };
      return { db: algSaveMedicine(db0, input, current.id), summary: `${medicine.name} (${algVariantLabel(variant)}) is now Rs ${Math.round(a.price)}` };
    },
  };
}

/**
 * A patient already on file whose name is the same as, or very similar
 * to, the given name (v2.2.42 — the duplicate guard: live 2026-11-17
 * Aria created "Uzair — NHC-104" while "Muhammad Uzair — NHC-103"
 * already existed). Case-insensitive, whitespace-normalized; matches
 * on full-name equality OR one name containing the other. The shorter
 * name must be at least 4 characters, so a short name cannot match by
 * accident ("Ali" inside "Khalid" is not a duplicate). Best match
 * first: an exact match wins; otherwise the shortest name (the
 * closest). The existing algFindDuplicatePatients (same name AND same
 * phone) is narrower — it only ever warns, and it needs a phone; this
 * one needs only a name, and it BLOCKS until the doctor answers.
 */
export function algFindSimilarPatientByName(db: ALGDb, name: string): ALGDb['patients'][number] | undefined {
  const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
  const q = norm(name);
  if (!q) return undefined;
  const exact = db.patients.find(p => norm(p.name) === q);
  if (exact) return exact;
  if (q.length < 4) return undefined;
  const contained = db.patients
    .filter(p => {
      const n = norm(p.name);
      return n.length >= 4 && (n.includes(q) || q.includes(n));
    })
    .sort((a, b) => a.name.length - b.name.length);
  return contained[0];
}

/**
 * What the doctor means when he answers a duplicate question (v2.2.42):
 * "new" = a new/different patient — create it; "same" = the one already
 * on file — do not create; "unclear" = anything else (a bare "haan"
 * cannot answer "yehi wala hai, ya naya patient hai?" — the model
 * then handles the message with the question in its history). Roman
 * Urdu, Urdu script and English, matched on whole words so "naya" in
 * "naya patient hai" counts but "nayaab" does not.
 */
export function algDuplicateConfirmation(text: string): 'new' | 'same' | 'unclear' {
  const t = String(text ?? '').toLowerCase();
  const words = new Set(t.replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean));
  const has = (...ws: string[]) => ws.some(w => words.has(w));
  const hasPhrase = (...ps: string[]) => ps.some(p => t.includes(p));
  if (has('yehi', 'yahi', 'wahi', 'wohi', 'same', 'purana', 'old', 'usi', 'ussi') || hasPhrase('yehi wala', 'yehi hai', 'wahi hai', 'same hai', 'same patient', 'yehi patient'))
    return 'same';
  if (has('naya', 'new', 'alag', 'dosra', 'doosra', 'dusra', 'different', 'create', 'bnao', 'banado', 'banadyn') || hasPhrase('naya hai', 'naya patient', 'bna do', 'bana do', 'add kar', 'add karo', 'new patient'))
    return 'new';
  return 'unclear';
}

function resolveAddPatient(db: ALGDb, a: Extract<ALGAssistantAction, { type: 'add_patient' }>, opts?: { allowDuplicatePatient?: boolean }): ALGAssistantPreview {
  const input: ALGPatientInput = {
    name: a.name, age: a.age ?? '', gender: a.gender ?? '', contact: a.contact ?? '',
    address: a.address ?? '', dob: a.dob ?? '', notes: '',
  };
  const errors = algValidatePatient(input);
  const firstError = Object.values(errors)[0];
  if (firstError) {
    return { kind: 'add_patient', title: 'Add patient', valid: false, lines: [a.name], error: firstError, apply: db0 => ({ db: db0, summary: '' }) };
  }
  // v2.2.42 — a patient with the same or a very similar name is
  // already on file: do NOT create a second one. The action is
  // invalid and the UI asks the doctor (the question is the error
  // text); only his "naya patient hai" re-runs it with the override.
  // The existing NHC-103/NHC-104 duplicate is his to resolve — the
  // app never merges or deletes anything.
  if (!opts?.allowDuplicatePatient) {
    const similar = algFindSimilarPatientByName(db, a.name);
    if (similar) {
      return {
        kind: 'add_patient', title: 'Add patient', valid: false, lines: [a.name],
        error: `${a.name} naam ka patient pehle se hai — ${similar.patientCode}, ${similar.name}. Kya yehi wala hai, ya naya patient hai?`,
        duplicate: { existingName: similar.name, existingCode: similar.patientCode, existingId: similar.id, action: a },
        apply: db0 => ({ db: db0, summary: '' }),
      };
    }
  }
  const dupes = algFindDuplicatePatients(db, input);
  const lines = [a.name];
  if (a.age) lines.push(`Age ${a.age}`);
  if (a.gender) lines.push(a.gender);
  if (a.contact) lines.push(a.contact);
  if (a.address) lines.push(a.address);
  if (a.dob) lines.push(`Born ${a.dob}`);
  return {
    kind: 'add_patient', title: 'Add patient', valid: true, lines,
    warning: dupes.length > 0 ? `A patient with this name and phone is already on file (${dupes[0].patientCode}).` : undefined,
    apply: (db0: ALGDb) => {
      const { db: next, patient } = algAddPatient(db0, input);
      return { db: next, summary: `Added ${patient.name} — ${patient.patientCode}` };
    },
  };
}

/** The no-op apply for an invalid preview — it never runs (algApplyAssistantActions skips invalid previews), but the type requires the field. */
const noApply = (db0: ALGDb): { db: ALGDb; summary: string } => ({ db: db0, summary: '' });

/** Finds a patient by name (exact first, then unique substring). Ambiguity blocks — the preview names the matches so the doctor can pick. */
function findPatientByName(db: ALGDb, name: string): { patient?: ALGDb['patients'][number]; error?: string } {
  const q = name.trim().toLowerCase();
  const exact = db.patients.find(p => p.name.trim().toLowerCase() === q);
  if (exact) return { patient: exact };
  const matches = db.patients.filter(p => p.name.toLowerCase().includes(q));
  if (matches.length === 1) return { patient: matches[0] };
  if (matches.length === 0) return { error: `No patient named "${name}".` };
  return { error: `More than one patient matches "${name}": ${matches.map(p => p.name).join(', ')}. Please say which one.` };
}

/** Finds a medicine (single first, then combination) by name — exact, then unique substring. Used by the stock and visit actions. */
function findMedicineOrCompound(db: ALGDb, name: string): { itemType: 'single' | 'compound'; id: string; code: string; name: string } | { error: string } {
  const q = name.trim().toLowerCase();
  const exactSingle = db.medicines.find(m => m.name.trim().toLowerCase() === q);
  if (exactSingle) return { itemType: 'single', id: exactSingle.id, code: exactSingle.code, name: exactSingle.name };
  const exactCombo = db.compounds.find(c => c.name.trim().toLowerCase() === q);
  if (exactCombo) return { itemType: 'compound', id: exactCombo.id, code: exactCombo.code, name: exactCombo.name };
  const singles = db.medicines.filter(m => m.name.toLowerCase().includes(q));
  const combos = db.compounds.filter(c => c.name.toLowerCase().includes(q));
  const all = [...singles.map(m => ({ itemType: 'single' as const, id: m.id, code: m.code, name: m.name })), ...combos.map(c => ({ itemType: 'compound' as const, id: c.id, code: c.code, name: c.name }))];
  if (all.length === 1) return all[0];
  if (all.length === 0) return { error: `No medicine named "${name}".` };
  return { error: `More than one medicine matches "${name}": ${all.slice(0, 5).map(x => x.name).join(', ')}. Please say which one.` };
}

/**
 * Prices named medicine lines from the CURRENT defaults via the template
 * path (algApplyRxTemplate): a chat-built visit/template prices exactly
 * like a template applied by hand — tablets per tablet, bottles per
 * variant, quantities included. Lines without a stated dose get the
 * form default (5 Drops, 1 Tablet, 1 Tea Spoon, 1 Powder) like the
 * builder does. A line that cannot be found blocks the whole action.
 */
function algRxItemsFromLines(db: ALGDb, lines: ALGAssistantMedicineLine[]): { items?: ALGRxItem[]; error?: string } {
  const templateItems: ALGRxTemplateItem[] = [];
  for (const line of lines) {
    const found = findMedicineOrCompound(db, line.name);
    if ('error' in found) return { error: found.error };
    const form = line.form || (found.itemType === 'compound' ? 'Bottle' : 'Drops');
    templateItems.push({
      itemType: found.itemType, name: found.name, code: found.code,
      potency: line.potency ?? '',
      dose: line.dose || ALG_DOSE_DEFAULTS[form] || '5 Drops',
      freq: line.freq ?? '', timing: line.timing ?? '',
      price: 0, // re-priced by algApplyRxTemplate from the current defaults
      size: line.size ?? '', form, qty: line.qty ?? 1, unitPrice: undefined,
    });
  }
  try {
    const items = algApplyRxTemplate(db, { id: '', name: '', items: templateItems, createdAt: '', updatedAt: '' });
    return { items };
  } catch (e) {
    return { error: e instanceof Error ? e.message : 'Could not price the medicines.' };
  }
}

/** A real YYYY-MM-DD date (not just the shape — 2026-02-30 is not a date). */
function algIsValidDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** A 24-hour HH:MM time. */
function algIsValidTime(s: string): boolean {
  const m = /^(\d{2}):(\d{2})$/.exec(s);
  if (!m) return false;
  return Number(m[1]) <= 23 && Number(m[2]) <= 59;
}

/** The current time as HH:MM — BP/sugar validators require a time, so a reading without one gets "now". */
function algNowTime(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** Turns a bilingual chat text into an ALGBilingual for the diet plan's language. A plain string goes into the plan language (both languages when 'both'); an {en, ur} pair keeps both. */
function algBilingualForLanguage(t: ALGAssistantBilingualText, language: 'en' | 'ur' | 'both'): { en: string; ur: string } {
  if (typeof t === 'string') {
    return language === 'ur' ? { en: '', ur: t } : language === 'en' ? { en: t, ur: '' } : { en: t, ur: t };
  }
  return { en: t.en ?? '', ur: t.ur ?? '' };
}

function resolveEditPatient(db: ALGDb, a: Extract<ALGAssistantAction, { type: 'edit_patient' }>): ALGAssistantPreview {
  const found = findPatientByName(db, a.patientName);
  if ('error' in found) return { kind: 'edit_patient', title: 'Edit patient', lines: [], valid: false, error: found.error, apply: noApply };
  const patient = found.patient!;
  const patch: Partial<ALGPatientInput> = {};
  if (a.name) patch.name = a.name;
  if (a.age !== undefined) patch.age = a.age;
  if (a.gender !== undefined) patch.gender = a.gender;
  if (a.contact !== undefined) patch.contact = a.contact;
  if (a.address !== undefined) patch.address = a.address;
  if (a.dob !== undefined) patch.dob = a.dob;
  if (a.notes !== undefined) patch.notes = a.notes;
  if (Object.keys(patch).length === 0) return { kind: 'edit_patient', title: 'Edit patient', lines: [], valid: false, error: 'Nothing to change — no new details were given.', apply: noApply };
  const next: ALGPatientInput = { name: patient.name, age: patient.age, gender: patient.gender, contact: patient.contact, address: patient.address, dob: patient.dob, notes: patient.notes, heightCm: patient.heightCm, ...patch };
  const errors = algValidatePatient(next);
  if (Object.keys(errors).length) return { kind: 'edit_patient', title: 'Edit patient', lines: [], valid: false, error: Object.values(errors)[0], apply: noApply };
  const lines = Object.entries(patch).map(([k, v]) => `${k === 'name' ? 'Name' : k === 'age' ? 'Age' : k === 'gender' ? 'Gender' : k === 'contact' ? 'Contact' : k === 'address' ? 'Address' : k === 'dob' ? 'Date of birth' : 'Notes'}: ${String(v)}`);
  return {
    kind: 'edit_patient', title: `Edit patient ${patient.name}`,
    lines: [`Patient: ${patient.name} (${patient.patientCode})`, ...lines],
    valid: true,
    apply: d => ({ db: algUpdatePatient(d, patient.id, next), summary: `Updated ${next.name} — ${patient.patientCode}` }),
  };
}

function resolveSaveTemplate(db: ALGDb, a: Extract<ALGAssistantAction, { type: 'save_template' }>): ALGAssistantPreview {
  const title = `Save template "${a.name}"`;
  if (db.rxTemplates.some(t => t.name.trim().toLowerCase() === a.name.trim().toLowerCase())) {
    return { kind: 'save_template', title, lines: [], valid: false, error: `A template named "${a.name}" already exists.`, apply: noApply };
  }
  let items: ALGRxItem[];
  let instructions = a.instructions ?? '';
  if (a.rxNumber) {
    const rx = db.prescriptions.find(r => r.rxNumber.toUpperCase() === a.rxNumber!.toUpperCase());
    if (!rx) return { kind: 'save_template', title, lines: [], valid: false, error: `No prescription ${a.rxNumber}.`, apply: noApply };
    items = rx.medicines.map(m => ({ ...m }));
    if (!instructions) instructions = rx.instructions ?? '';
    if (items.length === 0) return { kind: 'save_template', title, lines: [], valid: false, error: `Prescription ${a.rxNumber} has no medicines to save.`, apply: noApply };
  } else if (a.items && a.items.length > 0) {
    const priced = algRxItemsFromLines(db, a.items);
    if ('error' in priced) return { kind: 'save_template', title, lines: [], valid: false, error: priced.error, apply: noApply };
    items = priced.items!;
  } else {
    return { kind: 'save_template', title, lines: [], valid: false, error: 'Give a prescription number or the medicines to save as a template.', apply: noApply };
  }
  return {
    kind: 'save_template', title,
    lines: items.map(m => `${m.name}${m.dose ? ` — ${m.dose}` : ''}${m.freq ? `, ${m.freq}` : ''}`),
    valid: true,
    apply: d => ({ db: algSaveRxTemplate(d, a.name, items, instructions), summary: `Saved template "${a.name}"` }),
  };
}

function resolveCreateDietPlan(db: ALGDb, a: Extract<ALGAssistantAction, { type: 'create_diet_plan' }>): ALGAssistantPreview {
  const title = `Create diet plan for ${a.patientName}`;
  const found = findPatientByName(db, a.patientName);
  if ('error' in found) return { kind: 'create_diet_plan', title, lines: [], valid: false, error: found.error, apply: noApply };
  const patient = found.patient!;
  const language: 'en' | 'ur' | 'both' = a.language === 'ur' ? 'ur' : a.language === 'both' ? 'both' : 'en';
  const content: ALGDietContent = {
    title: a.titleUr && language !== 'en' ? { en: a.title, ur: a.titleUr } : algBilingualForLanguage(a.title, language),
    meals: a.meals.map(m => ({
      id: algGenId('meal'), name: algBilingualForLanguage(m.name, language),
      time: m.time ?? '', items: m.items.map(t => algBilingualForLanguage(t, language)),
    })),
    dos: (a.dos ?? []).map(t => algBilingualForLanguage(t, language)),
    donts: (a.donts ?? []).map(t => algBilingualForLanguage(t, language)),
    notes: a.notes ? algBilingualForLanguage(a.notes, language) : { en: '', ur: '' },
  };
  const cleaned = algCleanContent(content);
  const contentError = algValidateContent(cleaned);
  if (contentError) return { kind: 'create_diet_plan', title, lines: [], valid: false, error: contentError, apply: noApply };
  const lines = [
    `Patient: ${patient.name} (${patient.patientCode})`,
    `Plan: ${a.title}`,
    `Language: ${language === 'both' ? 'English + Urdu' : language === 'ur' ? 'Urdu' : 'English'}`,
    ...cleaned.meals.map(m => `${m.name.en || m.name.ur}${m.items.length > 0 ? ` — ${m.items.map(i => i.en || i.ur).join('; ')}` : ''}`),
  ];
  return {
    kind: 'create_diet_plan', title, lines, valid: true,
    apply: d => {
      const saved = algSaveTemplate(d, { ...cleaned, category: 'Parhez' });
      const assigned = algAssignDiet(saved.db, patient.id, saved.template.id, language);
      return { db: assigned.db, summary: `Created diet plan "${a.title}" for ${patient.name}` };
    },
  };
}

function resolveStock(db: ALGDb, a: Extract<ALGAssistantAction, { type: 'stock_in' | 'stock_out' }>): ALGAssistantPreview {
  const direction = a.type === 'stock_in' ? 'in' : 'out';
  const title = a.type === 'stock_in' ? `Stock in — ${a.medicineName}` : `Stock out — ${a.medicineName}`;
  const found = findMedicineOrCompound(db, a.medicineName);
  if ('error' in found) return { kind: a.type, title, lines: [], valid: false, error: found.error, apply: noApply };
  const current = algStockItems(db).find(i => i.id === found.id && i.itemType === found.itemType);
  const currentQty = current?.stockQty ?? 0;
  if (direction === 'out' && a.qty > currentQty) {
    return { kind: a.type, title, lines: [], valid: false, error: `Only ${currentQty} in stock for ${found.name} — cannot take ${a.qty} out.`, apply: noApply };
  }
  const reason = ALG_STOCK_REASONS.includes(a.reason ?? '') ? a.reason! : 'Other';
  return {
    kind: a.type, title,
    lines: [
      `${found.name} (${found.code})`,
      `${direction === 'in' ? 'Add' : 'Remove'}: ${a.qty} (now ${currentQty} → ${direction === 'in' ? currentQty + a.qty : currentQty - a.qty})`,
      `Reason: ${reason}`,
      ...(a.note ? [`Note: ${a.note}`] : []),
    ],
    valid: true,
    apply: d => ({ db: algRecordMovement(d, { itemType: found.itemType, itemId: found.id, direction, qty: a.qty, date: algToday(), reason, note: a.note ?? '' }), summary: `${direction === 'in' ? 'Added' : 'Removed'} ${a.qty} × ${found.name} (${direction === 'in' ? currentQty + a.qty : currentQty - a.qty} in stock)` }),
  };
}

function resolveBookAppointment(db: ALGDb, a: Extract<ALGAssistantAction, { type: 'book_appointment' }>): ALGAssistantPreview {
  const title = `Book appointment for ${a.patientName}`;
  if (!algIsValidDate(a.date)) return { kind: 'book_appointment', title, lines: [], valid: false, error: `That date does not look right: "${a.date}". Use a date like ${algToday()}.`, apply: noApply };
  if (!algIsValidTime(a.time)) return { kind: 'book_appointment', title, lines: [], valid: false, error: `That time does not look right: "${a.time}". Use a 24-hour time like 11:30.`, apply: noApply };
  const found = findPatientByName(db, a.patientName);
  const patientId = 'patient' in found && found.patient ? found.patient.id : '';
  const phone = a.phone ?? ('patient' in found && found.patient ? found.patient.contact : '');
  const input = { patientId, name: a.patientName, phone: phone ?? '', date: a.date, time: a.time, purpose: a.purpose ?? '' };
  const errors = algValidateAppt(db, input);
  if (Object.keys(errors).length) return { kind: 'book_appointment', title, lines: [], valid: false, error: Object.values(errors)[0], apply: noApply };
  return {
    kind: 'book_appointment', title,
    lines: [`Patient: ${a.patientName}`, `Date: ${a.date}`, `Time: ${a.time}`, ...(a.purpose ? [`Purpose: ${a.purpose}`] : [])],
    valid: true,
    apply: d => ({ db: algSaveAppt(d, input), summary: `Booked appointment for ${a.patientName} — ${a.date} ${a.time}` }),
  };
}

function resolveCancelAppointment(db: ALGDb, a: Extract<ALGAssistantAction, { type: 'cancel_appointment' }>): ALGAssistantPreview {
  const title = 'Cancel appointment';
  let matches = (db.appointments ?? []).filter(x => x.status === 'scheduled' || x.status === 'checked-in');
  if (a.patientName) {
    const q = a.patientName.trim().toLowerCase();
    matches = matches.filter(x => x.name.toLowerCase().includes(q));
  }
  if (a.date) matches = matches.filter(x => x.date === a.date);
  if (a.time) matches = matches.filter(x => x.time === a.time);
  if (matches.length === 0) return { kind: 'cancel_appointment', title, lines: [], valid: false, error: 'No upcoming appointment matches that.', apply: noApply };
  if (matches.length > 1) {
    return {
      kind: 'cancel_appointment', title, lines: [], valid: false,
      error: `More than one appointment matches: ${matches.slice(0, 5).map(m => `${m.name} ${m.date} ${m.time}`).join('; ')}. Please say which one.`,
      apply: noApply,
    };
  }
  const appt = matches[0];
  return {
    kind: 'cancel_appointment', title,
    lines: [`Patient: ${appt.name}`, `Date: ${appt.date}`, `Time: ${appt.time}`, ...(appt.purpose ? [`Purpose: ${appt.purpose}`] : [])],
    valid: true,
    apply: d => ({ db: algSetApptStatus(d, appt.id, 'cancelled'), summary: `Cancelled the appointment for ${appt.name} — ${appt.date} ${appt.time}` }),
  };
}

function resolveRecordExpense(_db: ALGDb, a: Extract<ALGAssistantAction, { type: 'record_expense' }>): ALGAssistantPreview {
  const title = 'Record expense';
  const date = a.date ?? algToday();
  if (!algIsValidDate(date)) return { kind: 'record_expense', title, lines: [], valid: false, error: `That date does not look right: "${date}".`, apply: noApply };
  const category = ALG_EXPENSE_CATEGORIES.includes(a.category) ? a.category : 'Other';
  const input = { date, category, description: a.description ?? '', amount: String(a.amount), method: a.method ?? 'Cash' };
  const errors = algValidateExpense(input);
  if (Object.keys(errors).length) return { kind: 'record_expense', title, lines: [], valid: false, error: Object.values(errors)[0], apply: noApply };
  return {
    kind: 'record_expense', title,
    lines: [`${category} — Rs ${Math.round(a.amount)}`, `Date: ${date}`, ...(a.description ? [`Note: ${a.description}`] : [])],
    valid: true,
    apply: d => ({ db: algSaveExpense(d, input), summary: `Recorded expense: ${category} — Rs ${Math.round(a.amount)}` }),
  };
}

function resolveRecordBp(db: ALGDb, a: Extract<ALGAssistantAction, { type: 'record_bp' }>): ALGAssistantPreview {
  const title = `Record BP for ${a.patientName}`;
  const found = findPatientByName(db, a.patientName);
  if ('error' in found) return { kind: 'record_bp', title, lines: [], valid: false, error: found.error, apply: noApply };
  const patient = found.patient!;
  const date = a.date ?? algToday();
  const time = a.time ?? algNowTime();
  if (!algIsValidDate(date)) return { kind: 'record_bp', title, lines: [], valid: false, error: `That date does not look right: "${date}".`, apply: noApply };
  if (!algIsValidTime(time)) return { kind: 'record_bp', title, lines: [], valid: false, error: `That time does not look right: "${time}". Use a 24-hour time like 11:30.`, apply: noApply };
  const input = {
    date, time, slot: algSlotForTime(time),
    systolic: a.systolic, diastolic: a.diastolic, pulse: a.pulse ?? '', note: a.note ?? '',
  };
  const errors = algValidateBp(input);
  if (Object.keys(errors).length) return { kind: 'record_bp', title, lines: [], valid: false, error: Object.values(errors)[0], apply: noApply };
  return {
    kind: 'record_bp', title,
    lines: [`Patient: ${patient.name} (${patient.patientCode})`, `BP: ${a.systolic}/${a.diastolic}${a.pulse ? `, pulse ${a.pulse}` : ''}`, `Date: ${date}${time ? ` ${time}` : ''}`],
    valid: true,
    apply: d => ({ db: algSaveBp(d, patient.id, input), summary: `Recorded BP ${a.systolic}/${a.diastolic} for ${patient.name}` }),
  };
}

function resolveRecordSugar(db: ALGDb, a: Extract<ALGAssistantAction, { type: 'record_sugar' }>): ALGAssistantPreview {
  const title = `Record sugar for ${a.patientName}`;
  const found = findPatientByName(db, a.patientName);
  if ('error' in found) return { kind: 'record_sugar', title, lines: [], valid: false, error: found.error, apply: noApply };
  const patient = found.patient!;
  const date = a.date ?? algToday();
  const time = a.time ?? algNowTime();
  if (!algIsValidDate(date)) return { kind: 'record_sugar', title, lines: [], valid: false, error: `That date does not look right: "${date}".`, apply: noApply };
  if (!algIsValidTime(time)) return { kind: 'record_sugar', title, lines: [], valid: false, error: `That time does not look right: "${time}". Use a 24-hour time like 11:30.`, apply: noApply };
  const unit: 'mg/dL' | 'mmol/L' = a.unit === 'mmol/L' ? 'mmol/L' : 'mg/dL';
  const context = (a.context ?? '').trim().toLowerCase();
  const ctx = (ALG_SUGAR_CONTEXTS as string[]).includes(context) ? (context as (typeof ALG_SUGAR_CONTEXTS)[number]) : 'random';
  // The slot is a NAMED time slot (from the clinic's sugarSlots list), not the context: map the context to the closest slot.
  const slotByContext: Record<string, string> = { fasting: 'Fasting', 'before meal': 'Before lunch', 'after meal': 'After lunch', bedtime: 'Bedtime', random: 'Fasting' };
  const slot = db.sugarSlots?.find(s => s.toLowerCase() === (slotByContext[ctx] ?? '').toLowerCase()) ?? db.sugarSlots?.[0] ?? 'Fasting';
  const input = { date, time, slot, context: ctx, value: a.value, unit, note: a.note ?? '' };
  const errors = algValidateSugar(input);
  if (Object.keys(errors).length) return { kind: 'record_sugar', title, lines: [], valid: false, error: Object.values(errors)[0], apply: noApply };
  return {
    kind: 'record_sugar', title,
    lines: [`Patient: ${patient.name} (${patient.patientCode})`, `Sugar: ${a.value} ${unit} (${ctx})`, `Date: ${date}${time ? ` ${time}` : ''}`],
    valid: true,
    apply: d => ({ db: algSaveSugar(d, patient.id, input), summary: `Recorded sugar ${a.value} ${unit} (${ctx}) for ${patient.name}` }),
  };
}

function resolveCreateVisit(db: ALGDb, a: Extract<ALGAssistantAction, { type: 'create_visit' }>): ALGAssistantPreview {
  const title = `Create visit for ${a.patientName}`;
  const found = findPatientByName(db, a.patientName);
  if ('error' in found) return { kind: 'create_visit', title, lines: [], valid: false, error: found.error, apply: noApply };
  const patient = found.patient!;
  const priced = a.medicines.length > 0 ? algRxItemsFromLines(db, a.medicines) : { items: [] as ALGRxItem[] };
  if ('error' in priced) return { kind: 'create_visit', title, lines: [], valid: false, error: priced.error, apply: noApply };
  const fee = Math.round(algNum(db.settings?.defaultConsultFee ?? ALG_DEFAULT_CONSULT_FEE));
  const input = {
    ...algBlankRx(patient.id, fee),
    items: priced.items!,
    complaint: a.complaint ?? '',
    diagnosis: a.diagnosis ?? '',
    instructions: a.instructions || ALG_RX_GENERAL_INSTRUCTIONS,
  };
  const errors = algValidateRx(db, input);
  if (Object.keys(errors).length) return { kind: 'create_visit', title, lines: [], valid: false, error: Object.values(errors)[0], apply: noApply };
  const total = algInputTotal(input);
  return {
    kind: 'create_visit', title,
    lines: [
      `Patient: ${patient.name} (${patient.patientCode})`,
      ...priced.items!.map(m => `${m.name}${m.dose ? ` — ${m.dose}` : ''} — Rs ${Math.round(algNum(m.price))}`),
      ...(a.diagnosis ? [`Diagnosis: ${a.diagnosis}`] : []),
      `Total (incl. fee Rs ${fee}): Rs ${total}`,
    ],
    valid: true,
    apply: d => {
      const saved = algSaveRx(d, input);
      return { db: saved.db, summary: `Created visit ${saved.rx.rxNumber} for ${patient.name} — Rs ${total}` };
    },
  };
}

function resolveAddToVisit(db: ALGDb, a: Extract<ALGAssistantAction, { type: 'add_to_visit' }>): ALGAssistantPreview {
  const title = `Add medicine to ${a.rxNumber}`;
  const rx = db.prescriptions.find(r => r.rxNumber.toUpperCase() === a.rxNumber.toUpperCase());
  if (!rx) return { kind: 'add_to_visit', title, lines: [], valid: false, error: `No prescription ${a.rxNumber}.`, apply: noApply };
  const priced = algRxItemsFromLines(db, [{ name: a.medicineName, dose: a.dose, freq: a.freq, timing: a.timing, qty: a.qty, potency: a.potency, size: a.size, form: a.form }]);
  if ('error' in priced) return { kind: 'add_to_visit', title, lines: [], valid: false, error: priced.error, apply: noApply };
  const line = priced.items![0];
  const input = { ...algRxToInput(db, rx), items: [...rx.medicines, line] };
  const errors = algValidateRx(db, input, rx.id);
  if (Object.keys(errors).length) return { kind: 'add_to_visit', title, lines: [], valid: false, error: Object.values(errors)[0], apply: noApply };
  return {
    kind: 'add_to_visit', title,
    lines: [`${line.name}${line.dose ? ` — ${line.dose}` : ''}${line.freq ? `, ${line.freq}` : ''} — Rs ${Math.round(algNum(line.price))}`, `New total: Rs ${algInputTotal(input)}`],
    valid: true,
    apply: d => {
      const saved = algSaveRx(d, input, rx.id);
      return { db: saved.db, summary: `Added ${line.name} to ${rx.rxNumber}` };
    },
  };
}

function resolveEditVisitLine(db: ALGDb, a: Extract<ALGAssistantAction, { type: 'edit_visit_line' }>): ALGAssistantPreview {
  const title = `Edit line on ${a.rxNumber}`;
  const rx = db.prescriptions.find(r => r.rxNumber.toUpperCase() === a.rxNumber.toUpperCase());
  if (!rx) return { kind: 'edit_visit_line', title, lines: [], valid: false, error: `No prescription ${a.rxNumber}.`, apply: noApply };
  let index = -1;
  if (a.line !== undefined) {
    if (a.line < 1 || a.line > rx.medicines.length) return { kind: 'edit_visit_line', title, lines: [], valid: false, error: `Prescription ${a.rxNumber} has ${rx.medicines.length} line${rx.medicines.length === 1 ? '' : 's'} — there is no line ${a.line}.`, apply: noApply };
    index = a.line - 1;
  } else if (a.medicineName) {
    const q = a.medicineName.trim().toLowerCase();
    const matches = rx.medicines.map((m, i) => ({ m, i })).filter(x => (x.m.name ?? '').toLowerCase().includes(q));
    if (matches.length === 0) return { kind: 'edit_visit_line', title, lines: [], valid: false, error: `No line on ${a.rxNumber} matches "${a.medicineName}".`, apply: noApply };
    if (matches.length > 1) return { kind: 'edit_visit_line', title, lines: [], valid: false, error: `More than one line on ${a.rxNumber} matches "${a.medicineName}" — say the line number.`, apply: noApply };
    index = matches[0].i;
  }
  const patch: Record<string, unknown> = {};
  if (a.dose !== undefined) patch.dose = a.dose;
  if (a.freq !== undefined) patch.freq = a.freq;
  if (a.timing !== undefined) patch.timing = a.timing;
  if (a.qty !== undefined) patch.qty = a.qty;
  if (a.potency !== undefined) patch.potency = a.potency;
  if (a.size !== undefined) patch.size = a.size;
  if (Object.keys(patch).length === 0) return { kind: 'edit_visit_line', title, lines: [], valid: false, error: 'Nothing to change — no new dose, frequency or quantity was given.', apply: noApply };
  const old = rx.medicines[index];
  const items = algEditRxItem(rx.medicines, index, patch);
  const updated = items[index];
  const input = { ...algRxToInput(db, rx), items };
  const errors = algValidateRx(db, input, rx.id);
  if (Object.keys(errors).length) return { kind: 'edit_visit_line', title, lines: [], valid: false, error: Object.values(errors)[0], apply: noApply };
  const changes = Object.entries(patch).map(([k, v]) => `${k}: ${String(old[k as keyof ALGRxItem] ?? '')} → ${String(v)}`);
  return {
    kind: 'edit_visit_line', title,
    lines: [`${old.name} (line ${index + 1})`, ...changes, `Line total: Rs ${Math.round(algNum(updated.price))}`],
    valid: true,
    apply: d => {
      const saved = algSaveRx(d, input, rx.id);
      return { db: saved.db, summary: `Updated line ${index + 1} on ${rx.rxNumber} (${old.name})` };
    },
  };
}

/**
 * Resolves one action against the live db. Pure: it never writes — the
 * returned `apply` is only called after the user confirms the preview.
 * `allowDuplicatePatient` (v2.2.42) re-runs a duplicate-blocked
 * add_patient after the doctor confirmed it is a new patient.
 */
export function algResolveAssistantAction(db: ALGDb, action: ALGAssistantAction, opts?: { allowDuplicatePatient?: boolean }): ALGAssistantPreview {
  if (action.type === 'add_medicine') return resolveAddMedicine(db, action);
  if (action.type === 'set_price') return resolveSetPrice(db, action);
  if (action.type === 'add_patient') return resolveAddPatient(db, action, opts);
  if (action.type === 'edit_patient') return resolveEditPatient(db, action);
  if (action.type === 'save_template') return resolveSaveTemplate(db, action);
  if (action.type === 'create_diet_plan') return resolveCreateDietPlan(db, action);
  if (action.type === 'stock_in' || action.type === 'stock_out') return resolveStock(db, action);
  if (action.type === 'book_appointment') return resolveBookAppointment(db, action);
  if (action.type === 'cancel_appointment') return resolveCancelAppointment(db, action);
  if (action.type === 'record_expense') return resolveRecordExpense(db, action);
  if (action.type === 'record_bp') return resolveRecordBp(db, action);
  if (action.type === 'record_sugar') return resolveRecordSugar(db, action);
  if (action.type === 'create_visit') return resolveCreateVisit(db, action);
  if (action.type === 'add_to_visit') return resolveAddToVisit(db, action);
  return resolveEditVisitLine(db, action);
}

/** Applies the VALID previews in order (each sees the db the previous one produced, so codes stay sequential). Invalid previews are skipped, never run. */
export function algApplyAssistantActions(db: ALGDb, previews: ALGAssistantPreview[]): { db: ALGDb; results: string[] } {
  let next = db;
  const results: string[] = [];
  for (const p of previews) {
    if (!p.valid) continue;
    const r = p.apply(next);
    next = r.db;
    if (r.summary) results.push(r.summary);
  }
  return { db: next, results };
}

/** A document the user attached: only images and PDFs, and at most 5 MB. */
export function algAssistantFileError(file: { size: number; type: string }): string | undefined {
  if (!file.type.startsWith('image/') && file.type !== 'application/pdf') return 'Only photos and PDF documents can be read.';
  if (file.size > ALG_ASSISTANT_MAX_FILE_BYTES) return 'That file is over 5 MB — take a smaller photo or a shorter PDF.';
  return undefined;
}

/** Longest side a photo is downscaled to before sending (v2.2.38, first step of the v2.2.44 ladder): a full-resolution phone photo is megabytes of base64 — slow to upload and slow for Gemini to read. 1600px keeps report text legible at a fraction of the size. */
export const ALG_ASSISTANT_MAX_IMAGE_SIDE = 1600;
/** JPEG quality for the downscaled photo (first step of the v2.2.44 ladder). */
export const ALG_ASSISTANT_IMAGE_QUALITY = 0.85;
/**
 * Payload target for a downscaled photo (v2.2.44): the proxy call stays
 * fast and small. The ladder below stops as soon as a step lands at or
 * under this size.
 */
export const ALG_ASSISTANT_IMAGE_TARGET_BYTES = 250 * 1024;
/** Floor: never downscale below 1024px on the longest side — dense report text must stay legible. */
export const ALG_ASSISTANT_IMAGE_MIN_SIDE = 1024;
/**
 * Compression steps, best quality first (v2.2.44): a fixed 1024px would
 * hurt dense report text, so the pipeline tries the gentlest step first
 * and only steps down while the result is still over the 250 KB target.
 */
export const ALG_ASSISTANT_IMAGE_STEPS: { maxSide: number; quality: number }[] = [
  { maxSide: ALG_ASSISTANT_MAX_IMAGE_SIDE, quality: ALG_ASSISTANT_IMAGE_QUALITY },
  { maxSide: 1280, quality: 0.8 },
  { maxSide: ALG_ASSISTANT_IMAGE_MIN_SIDE, quality: 0.75 },
];

/**
 * Picks the compression step for a list of encoded sizes (pure,
 * unit-tested): the FIRST step whose encoded size is at or under the
 * target; when NONE is, the LAST step (never below 1024px). `sizes`
 * is parallel to ALG_ASSISTANT_IMAGE_STEPS. The canvas pipeline below
 * applies the same rule incrementally — it encodes one step at a time
 * and stops at the first that lands under the target, so a photo that
 * fits at step 1 is never re-encoded.
 */
export function algPickCompressionStep(sizes: number[], targetBytes: number = ALG_ASSISTANT_IMAGE_TARGET_BYTES): number {
  if (!sizes.length) return 0;
  for (let i = 0; i < sizes.length; i++) if (sizes[i] <= targetBytes) return i;
  return sizes.length - 1;
}

/** Target size for a downscale: the longest side capped, aspect kept. Pure (unit-tested); the canvas pipeline below uses it. */
export function algDownscaleSize(width: number, height: number, maxSide: number = ALG_ASSISTANT_MAX_IMAGE_SIDE): { width: number; height: number } {
  if (!width || !height || Math.max(width, height) <= maxSide) return { width, height };
  const scale = maxSide / Math.max(width, height);
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/**
 * Reads an attached file into the base64 payload Aria sends (v2.2.38,
 * size-targeted in v2.2.44). Photos are compressed on a ladder —
 * 1600px/0.85, then 1280px/0.80, then 1024px/0.75 — stopping at the
 * first step that lands at or under 250 KB, so a large photo is
 * guaranteed a small payload while a small photo keeps full quality.
 * A photo already at/under 1600px AND 250 KB is sent untouched. PDFs
 * are sent untouched (no image to compress). Any failure in the
 * compression path falls back to the original file data — a photo that
 * cannot be compressed still sends. The 5 MB cap
 * (algAssistantFileError) is always checked on the ORIGINAL file,
 * before this runs. Browser-only: it uses Image + canvas.
 */
export async function algReadAssistantFile(file: File): Promise<ALGAssistantFile> {
  const readAsDataUrl = (f: Blob): Promise<string> => new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result || ''));
    r.onerror = () => reject(new Error('read failed'));
    r.readAsDataURL(f);
  });
  const toFile = (dataUrl: string, mimeType: string): ALGAssistantFile => ({
    name: file.name, mimeType, data: dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl,
  });
  if (!file.type.startsWith('image/')) {
    return toFile(await readAsDataUrl(file), file.type);
  }
  try {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const im = new Image();
        im.onload = () => resolve(im);
        im.onerror = () => reject(new Error('decode failed'));
        im.src = url;
      });
      const naturalW = img.naturalWidth || img.width;
      const naturalH = img.naturalHeight || img.height;
      // Small photo already under the target: keep the original (full quality).
      if (Math.max(naturalW, naturalH) <= ALG_ASSISTANT_MAX_IMAGE_SIDE && file.size <= ALG_ASSISTANT_IMAGE_TARGET_BYTES) {
        return toFile(await readAsDataUrl(file), file.type);
      }
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      if (!ctx) return toFile(await readAsDataUrl(file), file.type);
      let lastBlob: Blob | null = null;
      for (const step of ALG_ASSISTANT_IMAGE_STEPS) {
        const { width, height } = algDownscaleSize(naturalW, naturalH, step.maxSide);
        canvas.width = width;
        canvas.height = height;
        ctx.drawImage(img, 0, 0, width, height);
        const blob = await new Promise<Blob | null>(res => canvas.toBlob(res, 'image/jpeg', step.quality));
        if (!blob) continue;
        lastBlob = blob;
        if (blob.size <= ALG_ASSISTANT_IMAGE_TARGET_BYTES) break;
      }
      if (!lastBlob) return toFile(await readAsDataUrl(file), file.type);
      return toFile(await readAsDataUrl(lastBlob), 'image/jpeg');
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch {
    return toFile(await readAsDataUrl(file), file.type);
  }
}

export type ALGAssistantRequest = {
  messages: ALGAssistantChatMessage[];
  context: ALGAssistantContext;
  file?: ALGAssistantFile;
};

/** The smallest slice of the Supabase client the assistant needs — injected so tests pass a mock. The body is `Record<string, unknown>` (what supabase-js accepts for a JSON body), and the request is a `type`, not an `interface`, so it carries an implicit index signature for it. */
export interface ALGAssistantClient {
  functions: { invoke: (name: string, opts: { body: Record<string, unknown> }) => Promise<{ data: unknown; error: unknown }> };
}

/** Supabase function errors are technical; translate the common ones into plain words. */
export function algFriendlyAssistantError(error: unknown): string {
  const e = error as { message?: string; status?: number; context?: { status?: number } } | null;
  const status = typeof e?.status === 'number' ? e.status : typeof e?.context?.status === 'number' ? e.context.status : undefined;
  const m = String(e?.message ?? error ?? '').toLowerCase();
  if (status === 404 || m.includes('function not found') || m.includes('404')) return 'Aria is not available right now. Please contact the clinic owner, or try again later.';
  if (status === 401 || m.includes('jwt') || m.includes('not authenticated') || m.includes('invalid token')) return 'Your login has expired. Log out and sign in again, then try Aria.';
  if (status === 429 || m.includes('429') || m.includes('too many requests') || m.includes('quota')) return 'Aria is busy right now. Wait a minute and try again.';
  // v2.2.38: supabase-js's FunctionsFetchError says "Failed to send a
  // request to the Edge Function" — it contains none of 'failed to
  // fetch'/'network'/'fetch', so it used to fall through and show raw
  // (seen live 2026-11-17). It is a network failure like the rest.
  if (m.includes('failed to fetch') || m.includes('failed to send a request') || m.includes('network') || m.includes('fetch')) return 'Could not reach Aria. Check your internet connection and try again.';
  // Owner-actionable failures in plain words — provider names, secret
  // names and raw provider text never reach the screen (D25/F10).
  if (status === 402 || m.includes('credits are finished') || m.includes('insufficient credits')) return 'Aria\u2019s AI credits are finished. Please contact the clinic owner to top up.';
  if (m.includes('_api_key') || m.includes('is not set on this function')) return 'Aria is not available right now. Please contact the clinic owner to finish the setup.';
  if (m.includes('rejected the request') || m.includes('api key not valid') || m.includes('no auth credentials')) return 'Aria could not answer because the AI service rejected the request. Please contact the clinic owner.';
  // The proxy's own already-friendly sentences pass through; anything
  // carrying provider or internal detail does not.
  const rawText = String(e?.message ?? '').trim();
  if (/^Aria\b/.test(rawText) && rawText.length <= 300
    && !/gemini|openrouter|api_key|edge function|supabase|model/i.test(rawText)) return rawText;
  return 'Aria could not answer. Please try again.';
}

/**
 * A proxy failure, classified (v2.2.41): the friendly message to show
 * AND whether another model is worth trying. The function's own error
 * body is read ONCE here (a Response body cannot be read twice) — the
 * classification and the message both come from that single read.
 *
 * Retryable = a MODEL-side failure: 429 (rate-limited — the next
 * model has its own quota pool) or 502 (the proxy's status for every
 * provider failure: 503 overload, 504 timeout, a retired model name,
 * an empty answer, a provider server error). NOT retryable: a rejection
 * (400/401/403 — the same payload would fail the same way on any
 * model; the proxy says "rejected the request" for BOTH providers),
 * a missing API-key secret, a missing function (404), an expired
 * login (401), OpenRouter out of credits (402 — the doctor has to top
 * up; no model helps), or a network failure (the phone cannot reach
 * Supabase at all — no model helps). The gateway 404 for a missing
 * function is status 404, while a retired MODEL name arrives as 502
 * (the proxy's generic branch) — the status tells them apart.
 */
export async function algClassifyProxyError(error: unknown): Promise<{ retryable: boolean; message: string }> {
  const e = error as { message?: string; status?: number; context?: { status?: number; json?: unknown } } | null;
  const status = typeof e?.status === 'number' ? e.status : typeof e?.context?.status === 'number' ? e.context.status : undefined;
  let raw = String(e?.message ?? error ?? '');
  const ctx = e?.context;
  if (ctx && typeof ctx.json === 'function') {
    try {
      const body = (await (ctx.json as () => Promise<unknown>)()) as { error?: unknown } | null;
      if (typeof body?.error === 'string' && body.error.trim()) raw = body.error.trim();
    } catch { /* the body was already read or is not JSON — keep the wrapper message */ }
  }
  const message = algFriendlyAssistantError({ message: raw, ...(status !== undefined ? { status } : {}) });
  const m = raw.toLowerCase();
  const retryable = (status === 429 || status === 502)
    && !m.includes('rejected the request')
    && !m.includes('gemini_api_key')
    && !m.includes('openrouter_api_key')
    && !m.includes('not set');
  return { retryable, message };
}

/**
 * The Edge Function's own error message, when it sent one (v2.2.36, item 3
 * angle 5): supabase-js wraps a non-2xx call in an error whose `context`
 * is the raw Response — and the function body names the problem (e.g. the
 * missing API-key secret), which the generic wrapper message hides.
 * The body is read once here; anything unreadable falls back to the
 * plain-words translation. Never a raw dump: the function only ever sends
 * its own friendly error strings.
 */
export async function algAssistantErrorText(error: unknown): Promise<string> {
  return (await algClassifyProxyError(error)).message;
}

/** The request the app sends to the generic proxy (v2.2.40): the app owns the prompt, the models, the config and the tools — the function only forwards them to Gemini. */
export type ALGAriaProxyBody = {
  model?: string;
  fallbackModel?: string;
  systemPrompt: string;
  messages: { role: 'user' | 'assistant' | 'model'; text: string }[];
  context?: unknown;
  file?: ALGAssistantFile;
  generationConfig?: Record<string, unknown>;
  tools?: unknown[];
};

/**
 * ONE proxy attempt (v2.2.41): invokes the generic Edge Function proxy
 * with the given model pair and returns the model's raw text — or the
 * classified failure, so the chain can decide whether to try the next
 * pair. The proxy returns { text }; the tolerance below also accepts
 * a bare string or a bare object, so the app keeps working against the
 * OLD deployed function (which returned the envelope directly) until
 * the clinic re-deploys the proxy — the parse step then unwraps it.
 */
export async function algInvokeAriaProxyOnce(client: ALGAssistantClient, body: ALGAriaProxyBody): Promise<{ ok: true; text: unknown } | { ok: false; failure: { retryable: boolean; message: string } }> {
  let res: { data: unknown; error: unknown };
  try {
    res = await client.functions.invoke(ALG_ASSISTANT_FUNCTION, { body: body as unknown as Record<string, unknown> });
  } catch (e) {
    return { ok: false, failure: await algClassifyProxyError(e) };
  }
  if (res.error) return { ok: false, failure: await algClassifyProxyError(res.error) };
  const data = res.data as { text?: unknown } | null;
  if (data && typeof data === 'object' && !Array.isArray(data) && typeof (data as { text?: unknown }).text === 'string') {
    return { ok: true, text: (data as { text: string }).text };
  }
  return { ok: true, text: res.data };
}

/**
 * The proxy call with the MODEL CHAIN (v2.2.41, extended in v2.2.43):
 * one pair per attempt, at most `chain.length` proxy calls per user
 * message — a single message can never hang on retries. A retryable
 * failure (overload, quota, timeout, retired model) advances to the
 * next step; a non-retryable failure (login, not-deployed, rejection,
 * network, OpenRouter out of credits) throws immediately. When every
 * step fails on a retryable error, the plain-words overload message
 * is thrown — never a provider's raw "high demand" text. The thinking
 * indicator in the UI covers the whole call, retries included.
 * `chain` defaults to the full chain (Gemini pairs, then Muse via
 * OpenRouter); the GROUNDED parhez search passes the Gemini-only
 * chain — Google Search grounding does not exist on OpenRouter.
 */
export async function algInvokeAriaProxy(client: ALGAssistantClient, body: ALGAriaProxyBody, chain: { model: string; fallbackModel?: string }[] = ALG_ARIA_MODEL_CHAIN): Promise<unknown> {
  for (const pair of chain) {
    const attempt = await algInvokeAriaProxyOnce(client, { ...body, model: pair.model, fallbackModel: pair.fallbackModel });
    if (attempt.ok) return attempt.text;
    if (!attempt.failure.retryable) throw new Error(attempt.failure.message);
  }
  throw new Error(ALG_ARIA_ALL_MODELS_BUSY_MESSAGE);
}

/** One chat round trip: builds the full proxy request (Aria's prompt + history + snapshot + file) and parses the envelope. Throws a friendly Error on any failure — the UI shows it in the chat. */
export async function algInvokeAssistant(client: ALGAssistantClient, payload: ALGAssistantRequest): Promise<ALGAssistantEnvelope> {
  const body: ALGAriaProxyBody = {
    systemPrompt: ALG_ARIA_CHAT_SYSTEM_PROMPT,
    messages: payload.messages.map(m => ({ role: m.role, text: m.text })),
    context: payload.context,
    ...(payload.file ? { file: payload.file } : {}),
    generationConfig: ALG_ARIA_CHAT_GENERATION_CONFIG,
  };
  const text = await algInvokeAriaProxy(client, body);
  const parsed = algParseAssistantReply(text);
  if ('error' in parsed) throw new Error(parsed.error);
  return parsed.envelope;
}

/**
 * The language the doctor wrote in (v2.2.42): 'ur' for Urdu script or
 * Roman Urdu, 'en' otherwise — the same rule the parhez prompts use
 * ("Urdu script if he wrote Roman Urdu or Urdu; English if he wrote
 * English"). Roman Urdu is detected on whole words, so "hai" counts
 * but "hai" inside "Shanghai" does not.
 */
export function algAssistantReplyLanguage(userText: string): 'ur' | 'en' {
  const t = String(userText ?? '');
  if (/[\u0600-\u06FF]/.test(t)) return 'ur';
  const words = new Set(t.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean));
  const romanUrdu = ['kya', 'kia', 'hai', 'hain', 'ho', 'kro', 'karo', 'btao', 'batao', 'mjhy', 'mujhe', 'mera', 'meri', 'iska', 'iski', 'uska', 'uski', 'yeh', 'woh', 'ye', 'wo', 'nikal', 'nikalo', 'chahye', 'chahiye', 'esk', 'usko', 'isko', 'theek', 'bnao', 'bna', 'bana', 'kr', 'krna', 'krny', 'kesa', 'kaisa', 'konsa', 'kahan', 'kidhar', 'ab', 'bhi', 'aur', 'ka', 'ki', 'ke', 'se', 'mein', 'ne', 'ko', 'sy', 'per', 'liye', 'wala', 'wali', 'walay'];
  // NOTE: 'parhez'/'prhez' are deliberately NOT indicators — the
  // doctor uses the word in English sentences too ("What is the
  // parhez for kidney stone?"), so the language comes from the
  // sentence's grammar words, not the domain word.
  return romanUrdu.some(w => words.has(w)) ? 'ur' : 'en';
}

/**
 * The marking on an UNGROUNDED parhez answer (v2.2.42): the internet
 * check could not run, so the doctor must know this came from Aria's
 * own knowledge — the verify step before any document is the safety
 * net. In the doctor's language (see algAssistantReplyLanguage).
 */
export function algParhezUngroundedMark(userText: string): string {
  return algAssistantReplyLanguage(userText) === 'ur'
    ? 'Internet check nahi ho saka (Gemini busy tha), is liye apni maloomat se bata raha hoon — doctor verify kar lein.'
    : 'The internet check could not run (Gemini was busy), so this is from my own knowledge — please verify it before using it.';
}

/**
 * A parhez web search (v2.2.40): a SEPARATE proxy call with Google Search
 * grounding (tools) and plain-text output — no JSON mode, because a
 * grounded answer is text. The doctor's own words ride along so Aria
 * answers in his language. Returns the plain-text parhez list.
 *
 * v2.2.42 FALLBACK: when the grounded search fails on EVERY model
 * (overload/timeout — the chain exhausted, so the error is exactly
 * the all-models-busy message), the SAME request runs again WITHOUT
 * grounding and the reply is marked clearly (algParhezUngroundedMark)
 * — the parhez still arrives instead of failing. The verify-then-
 * document flow is unchanged: he still verifies before any document
 * is made. Any OTHER failure (login, not-deployed, rejection,
 * network) is thrown as before — no model helps there, so no retry.
 * If the ungrounded retry ALSO fails on all models, the plain
 * overload message is thrown, exactly as before.
 *
 * v2.2.43: the GROUNDED search runs on the Gemini-only chain —
 * Google Search grounding does not exist on OpenRouter, so Muse must
 * never receive a grounded request. The UNGROUNDED retry runs the
 * FULL chain (Gemini pairs, then Muse) — it is a plain knowledge
 * question any model can answer.
 */
export async function algInvokeParhezSearch(client: ALGAssistantClient, userText: string, query: string): Promise<string> {
  const run = async (grounded: boolean): Promise<string> => {
    const text = await algInvokeAriaProxy(client, {
      systemPrompt: grounded ? ALG_ARIA_PARHEZ_SEARCH_SYSTEM_PROMPT : ALG_ARIA_PARHEZ_UNGROUNDED_SYSTEM_PROMPT,
      messages: [{ role: 'user', text: `Doctor's request (his own words): "${userText}"\nSearch for: ${query}` }],
      generationConfig: ALG_ARIA_SEARCH_GENERATION_CONFIG,
      ...(grounded ? { tools: ALG_ARIA_SEARCH_TOOLS } : {}),
    }, grounded ? ALG_ARIA_GEMINI_CHAIN : ALG_ARIA_MODEL_CHAIN);
    const out = typeof text === 'string' ? text.trim() : '';
    if (!out) throw new Error('Aria could not find the parhez. Please try again.');
    return out;
  };
  try {
    return await run(true);
  } catch (e) {
    if ((e as Error).message !== ALG_ARIA_ALL_MODELS_BUSY_MESSAGE) throw e;
    const ungrounded = await run(false);
    return `${algParhezUngroundedMark(userText)}\n\n${ungrounded}`;
  }
}

/**
 * Chat history storage (v2.2.36, item 3 angle 12): the chat lives in
 * localStorage on THIS device only — it is never synced (no db change),
 * so leaving the page no longer clears it. Only the visible bubbles are
 * stored (no file data, just the file name), capped at the newest 50.
 * Corrupt or foreign data loads as an empty chat, never a crash.
 */
export const ALG_ASSISTANT_CHAT_KEY = 'nahClinicAssistantChat_v1';
export const ALG_ASSISTANT_CHAT_MAX = 50;
/** One stored bubble, validated (shared by the single-chat loader and the threads loader — v2.2.41). Bad entries are dropped, never a crash. */
export function algValidateAssistantChatEntries(parsed: unknown): ALGAssistantChatEntry[] {
  if (!Array.isArray(parsed)) return [];
  const out: ALGAssistantChatEntry[] = [];
  for (const e of parsed) {
    if (!e || typeof e !== 'object') continue;
    const r = (e as Record<string, unknown>).role;
    const t = (e as Record<string, unknown>).text;
    if ((r !== 'user' && r !== 'assistant') || typeof t !== 'string' || !t) continue;
    const f = (e as Record<string, unknown>).fileName;
    const report = algValidateAssistantReport((e as Record<string, unknown>).report);
    out.push({ role: r, text: t, ...(typeof f === 'string' && f ? { fileName: f } : {}), ...((e as Record<string, unknown>).error === true ? { error: true as const } : {}), ...(report ? { report } : {}) });
  }
  return out.slice(-ALG_ASSISTANT_CHAT_MAX);
}
export function algLoadAssistantChat(storage: Pick<Storage, 'getItem'>): ALGAssistantChatEntry[] {
  try {
    const raw = storage.getItem(ALG_ASSISTANT_CHAT_KEY);
    if (!raw) return [];
    return algValidateAssistantChatEntries(JSON.parse(raw));
  } catch {
    return [];
  }
}
export function algSaveAssistantChat(storage: Pick<Storage, 'setItem' | 'removeItem'>, messages: ALGAssistantChatEntry[]): void {
  try {
    if (messages.length === 0) { storage.removeItem(ALG_ASSISTANT_CHAT_KEY); return; }
    storage.setItem(ALG_ASSISTANT_CHAT_KEY, JSON.stringify(messages.slice(-ALG_ASSISTANT_CHAT_MAX)));
  } catch {
    // Storage full or unavailable: the chat still works in memory.
  }
}

/**
 * The most recent document Aria read (v2.2.39): a follow-up question
 * ("ab Urdu mein batao") still sees the report — the file rides along
 * with later requests until the chat is cleared or a new file replaces
 * it. Only the DOWNSCALED data is ever kept (algReadAssistantFile
 * already downscaled it), so it is never re-downscaled. It is
 * persisted only while it fits (a downscaled photo is at most ~250 KB
 * of bytes, ~334K chars of base64 since v2.2.44); a big PDF stays in
 * memory only — the saver removes the key instead of failing, and the
 * try/catch keeps a full store from breaking the chat.
 */
export const ALG_ASSISTANT_LAST_FILE_KEY = 'nahClinicAssistantLastFile_v1';
export const ALG_ASSISTANT_LAST_FILE_MAX_CHARS = 1_500_000;
/** One stored file, validated (shared by the single-file loader and the threads loader — v2.2.41). */
export function algValidateAssistantFile(parsed: unknown): ALGAssistantFile | null {
  if (!parsed || typeof parsed !== 'object') return null;
  const o = parsed as Record<string, unknown>;
  if (typeof o.name !== 'string' || !o.name || typeof o.mimeType !== 'string' || !o.mimeType || typeof o.data !== 'string' || !o.data) return null;
  return { name: o.name, mimeType: o.mimeType, data: o.data };
}
export function algLoadAssistantLastFile(storage: Pick<Storage, 'getItem'>): ALGAssistantFile | null {
  try {
    const raw = storage.getItem(ALG_ASSISTANT_LAST_FILE_KEY);
    if (!raw) return null;
    return algValidateAssistantFile(JSON.parse(raw));
  } catch {
    return null;
  }
}
export function algSaveAssistantLastFile(storage: Pick<Storage, 'setItem' | 'removeItem'>, file: ALGAssistantFile | null): void {
  try {
    if (!file || file.data.length > ALG_ASSISTANT_LAST_FILE_MAX_CHARS) { storage.removeItem(ALG_ASSISTANT_LAST_FILE_KEY); return; }
    storage.setItem(ALG_ASSISTANT_LAST_FILE_KEY, JSON.stringify(file));
  } catch {
    // Storage full or unavailable: the file still works in memory.
  }
}

/**
 * CHAT THREADS (v2.2.41) — Main chat + one chat per patient, like the
 * Muse app's sidebar. Every thread keeps its OWN message history
 * (localStorage, this device only, cap 50 each, never synced), its OWN
 * carried document, and its own fill context; switching threads
 * preserves each thread's state exactly. The whole record lives under
 * ONE key (so a save is atomic — no half-written thread list), and the
 * FAB opens the last-used thread (lastUsedId, Main chat when none).
 *
 * MIGRATION: the pre-2.2.41 single chat (nahClinicAssistantChat_v1 +
 * nahClinicAssistantLastFile_v1) moves into Main chat on first load —
 * the user's existing history is preserved, never wiped — and the old
 * keys are removed after a successful migration.
 */
export const ALG_ASSISTANT_THREADS_KEY = 'nahClinicAssistantThreads_v1';
export const ALG_ASSISTANT_MAIN_THREAD_ID = 'main';

export interface ALGAssistantThread {
  id: string;
  /** Undefined for Main chat. */
  patientId?: string;
  messages: ALGAssistantChatEntry[];
  /** The document carried forward in THIS thread (v2.2.39, now per-thread). */
  lastFile: ALGAssistantFile | null;
  /** ms epoch of the last message — orders the list (newest first) and dates the preview. */
  updatedAt: number;
}

export interface ALGAssistantThreadsState {
  /** Main chat is always first; patient threads follow (the list view sorts by updatedAt). */
  threads: ALGAssistantThread[];
  lastUsedId: string;
}

/** One thread per patient — deterministic, so re-opening a patient's chat finds the same thread. */
export function algAssistantThreadIdForPatient(patientId: string): string {
  return `patient:${patientId}`;
}

function algBlankThreadsState(now = Date.now()): ALGAssistantThreadsState {
  return { threads: [{ id: ALG_ASSISTANT_MAIN_THREAD_ID, messages: [], lastFile: null, updatedAt: now }], lastUsedId: ALG_ASSISTANT_MAIN_THREAD_ID };
}

function algValidateAssistantThread(v: unknown, now: number): ALGAssistantThread | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const o = v as Record<string, unknown>;
  if (typeof o.id !== 'string' || !o.id) return undefined;
  const patientId = typeof o.patientId === 'string' && o.patientId ? o.patientId : undefined;
  if (o.id === ALG_ASSISTANT_MAIN_THREAD_ID && patientId) return undefined;
  const updatedAt = typeof o.updatedAt === 'number' && Number.isFinite(o.updatedAt) ? o.updatedAt : now;
  return {
    id: o.id,
    ...(patientId ? { patientId } : {}),
    messages: algValidateAssistantChatEntries(o.messages),
    lastFile: algValidateAssistantFile(o.lastFile),
    updatedAt,
  };
}

export function algLoadAssistantThreads(storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>, now = Date.now()): ALGAssistantThreadsState {
  try {
    const raw = storage.getItem(ALG_ASSISTANT_THREADS_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const o = parsed as Record<string, unknown>;
        const threads: ALGAssistantThread[] = [];
        const seen = new Set<string>();
        if (Array.isArray(o.threads)) {
          for (const t of o.threads) {
            const valid = algValidateAssistantThread(t, now);
            if (valid && !seen.has(valid.id)) { seen.add(valid.id); threads.push(valid); }
          }
        }
        if (!seen.has(ALG_ASSISTANT_MAIN_THREAD_ID)) {
          threads.unshift({ id: ALG_ASSISTANT_MAIN_THREAD_ID, messages: [], lastFile: null, updatedAt: now });
          seen.add(ALG_ASSISTANT_MAIN_THREAD_ID);
        }
        const lastUsedId = typeof o.lastUsedId === 'string' && seen.has(o.lastUsedId) ? o.lastUsedId : ALG_ASSISTANT_MAIN_THREAD_ID;
        return { threads, lastUsedId };
      }
    }
  } catch {
    // Corrupt threads record — fall through to migration/fresh.
  }
  // No threads record yet: migrate the pre-2.2.41 single chat into Main
  // chat (history preserved, never wiped), then remove the old keys.
  const oldMessages = algLoadAssistantChat(storage);
  const oldFile = algLoadAssistantLastFile(storage);
  const state = algBlankThreadsState(now);
  if (oldMessages.length > 0 || oldFile) {
    state.threads[0] = { ...state.threads[0], messages: oldMessages, lastFile: oldFile, updatedAt: now };
  }
  try {
    storage.removeItem(ALG_ASSISTANT_CHAT_KEY);
    storage.removeItem(ALG_ASSISTANT_LAST_FILE_KEY);
  } catch { /* already gone */ }
  algSaveAssistantThreads(storage, state);
  return state;
}

/**
 * Saves the threads record. A downscaled photo is at most ~250 KB of
 * bytes (~334K chars of base64 since v2.2.44), so several threads with
 * carried documents can exceed the localStorage quota — on failure the
 * save retries keeping the file data ONLY on the last-used thread, then
 * with no file data at all.
 * Messages always persist; only carried file data is ever shed, and
 * the in-memory state is untouched (the file still works this visit).
 */
export function algSaveAssistantThreads(storage: Pick<Storage, 'setItem'>, state: ALGAssistantThreadsState): void {
  const slim = (keepId: string | null): ALGAssistantThreadsState => ({
    ...state,
    threads: state.threads.map(t => ({ ...t, lastFile: keepId !== null && t.id === keepId ? t.lastFile : null })),
  });
  try {
    storage.setItem(ALG_ASSISTANT_THREADS_KEY, JSON.stringify(state));
    return;
  } catch { /* quota — shed file data and retry */ }
  try {
    storage.setItem(ALG_ASSISTANT_THREADS_KEY, JSON.stringify(slim(state.lastUsedId)));
    return;
  } catch { /* still too big — shed all file data */ }
  try {
    storage.setItem(ALG_ASSISTANT_THREADS_KEY, JSON.stringify(slim(null)));
  } catch {
    // Storage full or unavailable: the threads still work in memory.
  }
}

/** Finds the thread for a patient (or Main chat when no patient is given), creating it when it does not exist yet. */
export function algEnsureAssistantThread(state: ALGAssistantThreadsState, patientId?: string, now = Date.now()): { state: ALGAssistantThreadsState; thread: ALGAssistantThread } {
  const id = patientId ? algAssistantThreadIdForPatient(patientId) : ALG_ASSISTANT_MAIN_THREAD_ID;
  const existing = state.threads.find(t => t.id === id);
  if (existing) return { state, thread: existing };
  const thread: ALGAssistantThread = {
    id,
    ...(patientId ? { patientId } : {}),
    messages: [],
    lastFile: null,
    updatedAt: now,
  };
  return { state: { ...state, threads: [...state.threads, thread] }, thread };
}

/** Deletes a patient thread (its local chat history only — never clinic data). Main chat cannot be deleted. */
export function algDeleteAssistantThread(state: ALGAssistantThreadsState, id: string): ALGAssistantThreadsState {
  if (id === ALG_ASSISTANT_MAIN_THREAD_ID) return state;
  const threads = state.threads.filter(t => t.id !== id);
  if (threads.length === state.threads.length) return state;
  return { threads, lastUsedId: state.lastUsedId === id ? ALG_ASSISTANT_MAIN_THREAD_ID : state.lastUsedId };
}

/** Updates one thread's messages and/or carried file, stamps it as the most recent, and marks it last-used. */
export function algTouchAssistantThread(
  state: ALGAssistantThreadsState,
  id: string,
  patch: { messages?: ALGAssistantChatEntry[]; lastFile?: ALGAssistantFile | null },
  now = Date.now(),
): ALGAssistantThreadsState {
  return {
    threads: state.threads.map(t => t.id === id
      ? {
        ...t,
        ...(patch.messages !== undefined ? { messages: patch.messages.slice(-ALG_ASSISTANT_CHAT_MAX) } : {}),
        ...(patch.lastFile !== undefined ? { lastFile: patch.lastFile } : {}),
        updatedAt: now,
      }
      : t),
    lastUsedId: id,
  };
}

/** The thread list's preview: the last message on one line, truncated. */
export function algAssistantThreadPreview(thread: ALGAssistantThread): string {
  const last = thread.messages[thread.messages.length - 1];
  if (!last) return 'No messages yet';
  const oneLine = last.text.replace(/\s+/g, ' ').trim();
  return oneLine.length > 60 ? `${oneLine.slice(0, 57)}…` : oneLine;
}

/** The thread list's time: "3:17 PM" today, "17 Nov" this year, "17 Nov 2026" otherwise. */
export function algAssistantThreadTime(updatedAt: number, now = Date.now()): string {
  const d = new Date(updatedAt);
  const n = new Date(now);
  const sameDay = d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate();
  if (sameDay) return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  const sameYear = d.getFullYear() === n.getFullYear();
  return d.toLocaleDateString('en-GB', sameYear ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' });
}
