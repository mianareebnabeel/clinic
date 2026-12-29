import type { ALGDb, ALGMigrationReport, ALGPriceVariant } from '../types/ALGTypes';
import { ALG_DEFAULT_MEDICINE_NAMES } from './ALGDefaultMedicines';
import { ALG_HR_COMBINATIONS } from './ALGHrCombinations';
import { ALG_COMBO_START, ALG_SINGLE_START, algMigrateCode, algNextComboCode, algNextSingleCode } from './ALGMedicineCodes';
import { algGenId, algNum } from '../utils/ALGUtils';
import { algDefaultDietTemplates } from './ALGDietDefaults';
import { algDefaultSingleVariants, algIsPlaceholderVariants, algDefaultPerTabletPrice, algUpgradeOldStandardDrops30ml, ALG_RX_GENERAL_INSTRUCTIONS } from './ALGMedicineService';
import { ALG_PATIENT_CODE_START, algFormatPatientCode, algParseOldPatientCode, algParsePatientCode } from './ALGPatientCodes';
import { algChargeableFee, algGrandTotal, algWaivedFeeAmount } from './ALGDiscount';

export const ALG_DB_VERSION = 6;
/** Saved databases from v4 up keep their shape and are only topped up (never rebuilt). */
const ALG_MIN_KEEP_VERSION = 4;
/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;

/** The sugar slots a fresh install starts with (also the reference for the sync fresh-check: any change makes a db "not fresh"). */
export const ALG_DEFAULT_SUGAR_SLOTS = ['Fasting', 'After breakfast', 'Before lunch', 'After lunch', 'Before dinner', 'After dinner', 'Bedtime'];

/** Keys a backup export adds that are NOT part of the db — stripped on import (v2.2.18, D9/m2). clinicName is the export-time clinic identity (v2.2.19, m28). */
export const ALG_EXPORT_ONLY_KEYS = ['backupTimestamp', 'appVersion', 'tombstones', 'clinicName'] as const;

export function algEmptyDb(): ALGDb {
  return {
    dbVersion: ALG_DB_VERSION, patients: [], prescriptions: [], medicines: [], compounds: [], visits: [], payments: [], notes: [], appointments: [], expenses: [], bpReadings: [], sugarReadings: [], sugarSlots: [...ALG_DEFAULT_SUGAR_SLOTS],
    dietTemplates: algDefaultDietTemplates(), dietAssignments: [], dietSeeded: true, stockMovements: [],
    rxTemplates: [],
    counters: { patient: 0, rx: 0, singleCode: 100, comboCode: 200 },
  };
}

function variants(list: Any, form: string, price: number): ALGPriceVariant[] {
  if (!Array.isArray(list) || list.length === 0) {
    // A legacy price is preserved as a single variant; otherwise a single remedy gets the clinic's default rates.
    if (price > 0) return [{ id: algGenId('pv'), form, qty: 1, unit: 'unit', price }];
    if (form !== 'Bottle') return algDefaultSingleVariants();
    return [{ id: algGenId('pv'), form, qty: 1, unit: 'unit', price }];
  }
  return list.map((v: Any) => ({
    id: v.id || algGenId('pv'), form: v.form || form,
    qty: v.qty === undefined || v.qty === null || v.qty === '' ? 1 : v.qty, unit: v.unit || '', price: algNum(v.price),
  }));
}

/** Billed total: medicines + consultation fee, minus any discount and any waived fee (grand total). Old records have neither, so their totals are unchanged. */
export function algRxBilled(rx: Any): number {
  // v2.2.18 (m3): a malformed legacy Rx (medicines not an array, or a null
  // entry) used to throw a raw TypeError out of the whole migration. Coerce
  // instead — the record still migrates, and the report flags any drift.
  // v2.2.18 ($6): a negative consultation fee in legacy/imported data used to
  // make this total disagree with the bill/register (which clamp the fee at
  // 0). The chargeable fee is clamped, so all paths agree.
  const items = Array.isArray(rx?.medicines) ? rx.medicines : [];
  const subtotal = items.reduce((s: number, m: Any) => s + algNum(m?.price), 0) + algChargeableFee(algNum(rx?.consultFee));
  return algGrandTotal(subtotal, rx?.discount, algWaivedFeeAmount(rx?.feeWaived, rx?.consultFee));
}
/** Legacy paid rule (same as the old app's rxPaid). */
export function algLegacyPaid(rx: Any): number {
  const billed = algRxBilled(rx);
  if (rx.paymentStatus === 'Paid') return billed;
  if (rx.paymentStatus === 'Unpaid' || rx.paymentStatus === undefined) return 0;
  return Math.min(algNum(rx.paidAmount), billed);
}

/**
 * Converts a legacy db (naseemClinicData_v1 / old JSON backup) into the v6 shape.
 * The input object is never mutated; nothing is discarded.
 */
export function algMigrateLegacy(input: Any): { db: ALGDb; report: ALGMigrationReport } {
  const src: Any = JSON.parse(JSON.stringify(input || {}));
  const db = algEmptyDb();
  const problems: string[] = [];
  const legacyPrescriptions: Any[] = (Array.isArray(src.prescriptions) ? src.prescriptions : []).filter(Boolean);

  const before = {
    patients: (src.patients || []).length, prescriptions: legacyPrescriptions.length,
    medicines: (src.medicines || []).length, compounds: (src.compounds || []).length,
    billed: legacyPrescriptions.reduce((s, r) => s + algRxBilled(r), 0),
    paid: legacyPrescriptions.reduce((s, r) => s + algLegacyPaid(r), 0),
  };

  const c = src.counters || {};
  db.counters.patient = algNum(c.patient); db.counters.rx = algNum(c.rx);
  // v2.2.18 (D2): re-derive the rx counter from the highest RX- number in
  // the file BEFORE numberless prescriptions are numbered below — a legacy
  // file with RX-00123 but no counter used to hand out a duplicate RX-00001.
  db.counters.rx = Math.max(db.counters.rx || 0, ...legacyPrescriptions.map(rx => algParseRxNumber(rx.rxNumber) ?? 0));

  // Patients (codes are renumbered to NHC-101+ by algMigratePatientCodes below;
  // a patient with no code at all gets one there too, in registration order).
  db.patients = (src.patients || []).map((p: Any) => {
    return {
      ...p, id: p.id || algGenId('p'), patientCode: p.patientCode || '', name: p.name || '', age: p.age ?? '', gender: p.gender ?? '', contact: p.contact ?? '',
      address: p.address ?? '', dob: p.dob ?? '', notes: p.notes ?? '', createdAt: p.createdAt || p.date || new Date().toISOString(),
    };
  });
  algMigratePatientCodes(db);

  // Medicines (legacy list, or the original embedded names when the browser had none)
  let meds: Any[] = Array.isArray(src.medicines) ? src.medicines : [];
  // v2.2.18 (D3): a fresh install seeds the defaults with the SAME
  // deterministic ids the top-up uses — the old random ids meant a fresh
  // device and a topped-up device held the same remedy under two ids, and a
  // merge duplicated up to 875 remedies. Legacy medicines keep their own
  // ids (random when absent — they are the clinic's own records, not seeds).
  const seedingDefaults = meds.length === 0;
  if (meds.length === 0) meds = ALG_DEFAULT_MEDICINE_NAMES.map(n => ({ name: n }));
  db.medicines = meds.map((m: Any) => {
    const o = typeof m === 'string' ? { name: m } : { ...m };
    const form = o.form || 'Drops';
    const pv = variants(o.priceVariants, form, algNum(o.price));
    return { ...o, id: o.id || (seedingDefaults ? algDeterministicMedicineId(o.name) : algGenId('m')), name: o.name, potency: o.potency ?? '', size: o.size ?? '', form, category: o.category ?? '',
      active: o.active ?? true, priceVariants: pv, price: pv[0].price, code: algMigrateCode(o.code) || algNextSingleCode(db),
      stockQty: algNum(o.stockQty), reorderLevel: algNum(o.reorderLevel),
      // v2.2.20: a saved per-tablet price is kept; otherwise the Tablet variant implies one (Rs 10 for the standard pack).
      perTabletPrice: (o.perTabletPrice !== undefined && algNum(o.perTabletPrice) > 0) ? algNum(o.perTabletPrice) : algDefaultPerTabletPrice(pv) };
  });

  // Saved compounds
  db.compounds = (Array.isArray(src.compounds) ? src.compounds : []).map((c2: Any) => {
    const created = c2.createdAt || new Date().toISOString();
    return { ...c2, id: c2.id || algGenId('c'), name: c2.name || 'Unnamed Compound',
      components: (c2.components || []).map((k: Any) => ({ id: k.id || algGenId('cc'), medName: k.medName || k.name || '', qty: k.qty ?? '' })),
      dose: c2.dose ?? '', freq: c2.freq ?? '3x daily', timing: c2.timing ?? '', duration: c2.duration ?? '', route: c2.route ?? 'Oral',
      instructions: c2.instructions ?? '', priceVariants: variants(c2.priceVariants, 'Bottle', 0),
      createdAt: created, updatedAt: c2.updatedAt || created, code: algMigrateCode(c2.code) || algNextComboCode(db),
      stockQty: algNum(c2.stockQty), reorderLevel: algNum(c2.reorderLevel) };
  });

  const medCode = new Map(db.medicines.map(m => [m.name, m.code]));
  const cpdCode = new Map(db.compounds.map(k => [k.name, k.code]));

  // Prescriptions -> + one visit each, + one payment each (when something was paid)
  db.prescriptions = legacyPrescriptions.map((rx: Any) => {
    if (!rx.rxNumber) { db.counters.rx++; rx.rxNumber = 'RX-' + String(db.counters.rx).padStart(5, '0'); }
    const rid = rx.id || algGenId('rx');
    if (!db.patients.some(p => p.id === rx.patientId)) problems.push(`${rx.rxNumber}: patient ${rx.patientId} not found`);
    const items = (Array.isArray(rx.medicines) ? rx.medicines : []).map((it: Any) => {
      const type = it.itemType || 'single';
      const code = algMigrateCode(it.code) || (type === 'compound' ? cpdCode.get(it.name) : medCode.get(it.name));
      return { ...it, itemType: type, ...(code ? { code } : {}) };
    });
    const visitId = algGenId('v');
    db.visits.push({ id: visitId, patientId: rx.patientId, date: rx.date, rxId: rid, createdAt: rx.createdAt || new Date().toISOString() });
    const paid = algLegacyPaid(rx);
    if (paid > 0) db.payments.push({ id: algGenId('pay'), patientId: rx.patientId, rxId: rid, date: rx.date, amount: paid,
      method: rx.paymentMethod || 'Cash', note: 'Migrated from legacy payment status', migrated: true });
    return { ...rx, id: rid, visitId, consultFee: algNum(rx.consultFee), medicines: items, invoiceNumber: rx.invoiceNumber ?? null,
      followupStatus: rx.followupStatus ?? (rx.followup ? 'Pending' : null) };
  });

  db.migratedFrom = 'naseemClinicData_v1'; db.migratedAt = new Date().toISOString();
  // Stock movements, if the source already has any (v5/v6 backup restored as legacy); otherwise none.
  db.stockMovements = (Array.isArray(src.stockMovements) ? src.stockMovements : []).map((m: Any) => ({
    id: m.id || algGenId('sm'), itemType: m.itemType === 'compound' ? 'compound' : 'single', itemId: m.itemId || '',
    direction: m.direction === 'out' ? 'out' : 'in', qty: algNum(m.qty), date: m.date || '', reason: m.reason || '', note: m.note || '',
    createdAt: m.createdAt || new Date().toISOString(),
  }));

  const after = {
    patients: db.patients.length, prescriptions: db.prescriptions.length, medicines: db.medicines.length,
    compounds: db.compounds.length, visits: db.visits.length, payments: db.payments.length,
    billed: db.prescriptions.reduce((s, r) => s + algRxBilled(r), 0),
    paid: db.payments.reduce((s, p) => s + p.amount, 0),
  };
  if (after.patients !== before.patients) problems.push('Patient count changed');
  if (after.prescriptions !== before.prescriptions) problems.push('Prescription count changed');
  if (src.medicines?.length && after.medicines !== before.medicines) problems.push('Medicine count changed');
  if (after.compounds !== before.compounds) problems.push('Compound count changed');
  if (after.billed !== before.billed) problems.push(`Billed total changed (${before.billed} -> ${after.billed})`);
  if (after.paid !== before.paid) problems.push(`Paid total changed (${before.paid} -> ${after.paid})`);

  // v2.2.18 (D2): every counter is re-derived from the data itself
  // (max of stored, highest in use, floor) — the old code only re-derived
  // the combination counter, so a legacy file that already held all 1,027
  // names kept singleCode 100 and handed out a duplicate NAH-101.
  algRederiveCounters(db);

  // Same-name + same-contact patients are only flagged, never merged automatically.
  const groups = new Map<string, string[]>();
  db.patients.forEach(p => { const k = `${p.name.trim().toLowerCase()}|${p.contact.trim()}`; groups.set(k, [...(groups.get(k) || []), p.patientCode]); });
  const possibleDuplicatePatients = [...groups.values()].filter(g => g.length > 1);

  return { db, report: { ok: problems.length === 0, before, after, problems, possibleDuplicatePatients } };
}

/**
 * v2.2.11 code migration: every stored medicine code moves from NAH/ to NAH-
 * (NAH/101 → NAH-101, NAH/201 → NAH-201). Codes live on medicines, compounds,
 * and prescription line items (copied there when the line was added); inventory
 * and finance reference items by id, so they need no rewrite. Idempotent.
 * Records whose code changes are COPIED, never mutated in place: the sync
 * merge passes the live state db through here, and mutating its records would
 * corrupt the comparison that decides whether to save.
 */
export function algMigrateCodes(db: ALGDb): ALGDb {
  const recode = <T extends { code?: string }>(r: T): T => {
    const code = algMigrateCode(r.code);
    return code !== undefined && code !== r.code ? { ...r, code } : r;
  };
  db.medicines = (db.medicines || []).map(recode);
  db.compounds = (db.compounds || []).map(recode);
  db.prescriptions = (db.prescriptions || []).map(rx => {
    const items = (rx.medicines || []).map(recode);
    return items.some((it, i) => it !== (rx.medicines || [])[i]) ? { ...rx, medicines: items } : rx;
  });
  return db;
}

/**
 * The load-time normalize step EVERY database passes through, on EVERY load
 * path (localStorage load, backup restore, cloud adopt, cloud merge): old
 * NAH/ codes become NAH-, old PT- patient numbers become NHC-101+, and any
 * default remedy missing from the saved list is added. All steps are idempotent, so running them on every load is safe
 * — and necessary: a database arriving from the cloud (or an old backup) may
 * never have passed through the version that introduced them, and the sync
 * merge must never be able to resurrect old codes (v2.2.12: the adopt path
 * used to take old cloud data wholesale, which is why a phone showed NAH/
 * codes and only 152 medicines after a fresh install + first sync).
 * Never wipes or re-seeds: existing records keep their names, codes (apart
 * from the separator) and prices.
 */
/**
 * v2.2.14 patient-code migration: registration numbers move from PT-0001 to
 * NHC-101 (NHC-102, …). Patients are renumbered in ORIGINAL registration
 * order — earliest first — so the clinic's order is preserved while no
 * patient can tell whether they are #1 or #101. A patient that already
 * carries a valid NHC- number keeps it — unless two patients share one
 * (e.g. two devices issuing the same number while offline), in which case
 * the later-registered one is reassigned to the next free number. The
 * counter ends at the highest number in use (never below 100), so new
 * patients continue after it. Idempotent: a second run changes nothing.
 * Records whose code changes are COPIED, never mutated in place (same rule
 * as algMigrateCodes: the sync merge passes the live state db through here).
 * Nothing else stores the registration number — prescriptions, visits,
 * payments, notes and appointments all reference the patient by id — so
 * rewriting the patient records is the whole migration.
 */
export function algMigratePatientCodes(db: ALGDb): ALGDb {
  const patients = db.patients || [];
  // Registration order: createdAt first, old PT number as tiebreak, then array order (stable sort).
  const order = patients.map((p, i) => ({ p, i })).sort((a, b) =>
    String(a.p.createdAt || '').localeCompare(String(b.p.createdAt || ''))
    || (algParseOldPatientCode(a.p.patientCode) ?? Infinity) - (algParseOldPatientCode(b.p.patientCode) ?? Infinity)
    || a.i - b.i);
  const used = new Set<number>();
  let next = ALG_PATIENT_CODE_START;
  const changed = new Map<string, string>(); // patient id -> new code (only when the code changes)
  for (const { p } of order) {
    const existing = algParsePatientCode(p.patientCode);
    if (existing !== null && existing >= ALG_PATIENT_CODE_START && !used.has(existing)) {
      used.add(existing);
      continue;
    }
    while (used.has(next)) next++;
    used.add(next);
    changed.set(p.id, algFormatPatientCode(next));
    next++;
  }
  if (changed.size > 0) {
    db.patients = patients.map(p => (changed.has(p.id) ? { ...p, patientCode: changed.get(p.id)! } : p));
  }
  const maxUsed = used.size > 0 ? Math.max(...used) : 0;
  const counter = Math.max(Math.floor(db.counters.patient) || 0, ALG_PATIENT_CODE_START - 1, maxUsed);
  if (counter !== db.counters.patient) db.counters = { ...db.counters, patient: counter };
  return db;
}


/**
 * Record-level validation for imported / remote / restored data (v2.2.55,
 * B3/D7). Every load path funnels through algNormalizeLoadedDb, so this one
 * step guarantees the working db shape no matter where the records came
 * from: missing patient fields get defaults, string money coerces to whole
 * rupees, duplicate ids are renumbered (never merged away), prescriptions
 * missing their visit/payment get them synthesised from the prescription
 * itself, and visit dates are reconciled to their prescription. Records
 * that are not objects at all are dropped. Idempotent.
 */
export function algSanitizeDb(db: ALGDb): ALGDb {
  const asList = (v: unknown): Any[] => (Array.isArray(v) ? v.filter(r => r && typeof r === 'object') : []);
  const str = (v: unknown): string => (v === undefined || v === null ? '' : String(v));
  const money = (v: unknown): number => Math.max(0, Math.round(algNum(v)));
  const lists = ['patients','prescriptions','medicines','compounds','visits','payments','notes','appointments','expenses','bpReadings','sugarReadings','dietTemplates','dietAssignments','stockMovements','rxTemplates'] as const;
  for (const k of lists) (db as Any)[k] = asList((db as Any)[k]);
  if (!Array.isArray(db.sugarSlots)) db.sugarSlots = [...ALG_DEFAULT_SUGAR_SLOTS];
  db.sugarSlots = db.sugarSlots.map(str).filter(Boolean);
  if (!db.counters || typeof db.counters !== 'object') db.counters = { patient: 0, rx: 0, singleCode: 100, comboCode: 200 };

  // Duplicate ids: keep the first, renumber later copies with a fresh id.
  // References keep pointing at the first record, which is the one every
  // lookup already found — nothing silently merges or vanishes.
  for (const k of lists) {
    const seen = new Set<string>();
    (db as Any)[k] = (db as Any)[k].map((r: Any) => {
      let id = str(r.id);
      if (!id || seen.has(id)) id = algGenId(k.slice(0, 2));
      seen.add(id);
      return id === r.id ? r : { ...r, id };
    });
  }

  db.patients = db.patients.map((p: Any) => ({
    ...p, patientCode: str(p.patientCode), name: str(p.name) || 'Unnamed patient',
    age: str(p.age), gender: str(p.gender), contact: str(p.contact), address: str(p.address),
    dob: str(p.dob), notes: str(p.notes),
    createdAt: str(p.createdAt) || str(p.date) || new Date().toISOString(),
    ...(Array.isArray(p.weightReadings) ? { weightReadings: p.weightReadings.filter((w: Any) => w && typeof w === 'object') } : {}),
  }));
  db.medicines = db.medicines.map((m: Any) => {
    const pv = (Array.isArray(m.priceVariants) ? m.priceVariants : []).filter(Boolean).map((v: Any) => ({
      id: str(v.id) || algGenId('pv'), form: str(v.form) || str(m.form) || 'Drops',
      qty: v.qty === undefined || v.qty === null || v.qty === '' ? 1 : v.qty,
      unit: str(v.unit), price: money(v.price),
    }));
    const variants = pv.length > 0 ? pv : algDefaultSingleVariants();
    return {
      ...m, name: str(m.name) || 'Unnamed medicine', potency: str(m.potency), form: str(m.form) || 'Drops',
      category: str(m.category), active: m.active !== false, code: str(m.code),
      price: variants[0]?.price ?? money(m.price), stockQty: algNum(m.stockQty), reorderLevel: algNum(m.reorderLevel),
      priceVariants: variants,
    };
  });
  db.compounds = db.compounds.map((c: Any) => ({
    ...c, name: str(c.name) || 'Unnamed combination', code: str(c.code),
    components: (Array.isArray(c.components) ? c.components : []).filter(Boolean).map((k: Any) => ({
      id: str(k.id) || algGenId('cc'), medName: str(k.medName ?? k.name), qty: k.qty ?? '', ...(k.potency ? { potency: str(k.potency) } : {}),
    })),
    dose: str(c.dose), freq: str(c.freq) || '3x daily', timing: str(c.timing), duration: str(c.duration),
    route: str(c.route) || 'Oral', instructions: str(c.instructions),
    createdAt: str(c.createdAt) || new Date().toISOString(), updatedAt: str(c.updatedAt) || str(c.createdAt) || new Date().toISOString(),
    stockQty: algNum(c.stockQty), reorderLevel: algNum(c.reorderLevel),
    priceVariants: (Array.isArray(c.priceVariants) ? c.priceVariants : []).filter(Boolean).map((v: Any) => ({
      id: str(v.id) || algGenId('pv'), form: str(v.form) || 'Bottle',
      qty: v.qty === undefined || v.qty === null || v.qty === '' ? 1 : v.qty,
      unit: str(v.unit), price: money(v.price),
    })),
  }));
  db.prescriptions = db.prescriptions.map((rx: Any) => ({
    ...rx, rxNumber: str(rx.rxNumber), patientId: str(rx.patientId), date: str(rx.date),
    consultFee: money(rx.consultFee),
    ...(rx.paidAmount !== undefined ? { paidAmount: money(rx.paidAmount) } : {}),
    ...(rx.standardFee !== undefined ? { standardFee: money(rx.standardFee) } : {}),
    medicines: (Array.isArray(rx.medicines) ? rx.medicines : []).filter(Boolean).map((it: Any) => ({
      ...it, itemType: it.itemType === 'compound' ? 'compound' : 'single',
      ...(it.price !== undefined ? { price: money(it.price) } : {}),
      ...(it.unitPrice !== undefined && it.unitPrice !== null ? { unitPrice: Math.max(0, algNum(it.unitPrice)) } : {}),
      ...(it.qty !== undefined && it.qty !== null ? { qty: Math.max(1, Math.round(algNum(it.qty) || 1)) } : {}),
    })),
  }));
  db.payments = db.payments.map((p: Any) => ({
    ...p, patientId: str(p.patientId), rxId: str(p.rxId), date: str(p.date),
    amount: money(p.amount), method: str(p.method) || 'Cash', note: str(p.note),
  })).filter((p: Any) => p.amount > 0);
  db.expenses = db.expenses.map((e: Any) => ({
    ...e, date: str(e.date), category: str(e.category) || 'Other', description: str(e.description),
    amount: money(e.amount), method: str(e.method) || 'Cash', createdAt: str(e.createdAt) || new Date().toISOString(),
  }));
  db.appointments = db.appointments.map((a: Any) => ({
    ...a, name: str(a.name), phone: str(a.phone), date: str(a.date), time: str(a.time),
    purpose: str(a.purpose), createdAt: str(a.createdAt) || new Date().toISOString(),
    status: ['scheduled','checked-in','completed','cancelled','no-show'].includes(a.status) ? a.status : 'scheduled',
  }));
  db.notes = db.notes.map((n: Any) => ({
    ...n, patientId: str(n.patientId), date: str(n.date), title: str(n.title),
    description: str(n.description), createdAt: str(n.createdAt) || new Date().toISOString(),
  }));

  // Missing visits/payments (B3): a prescription whose visit row is absent
  // gets one synthesised; a prescription recorded as paid with no payment
  // rows gets the payment its own paidAmount/paymentStatus describes, so
  // profile and finance totals can never disagree about it (B5/B6).
  const visitByRx = new Map<string, Any>();
  for (const v of db.visits as Any[]) if (v.rxId) visitByRx.set(String(v.rxId), v);
  const paidByRx = new Map<string, number>();
  for (const p of db.payments as Any[]) paidByRx.set(p.rxId, (paidByRx.get(p.rxId) ?? 0) + p.amount);
  const rxById = new Map((db.prescriptions as Any[]).map(r => [r.id, r]));
  db.prescriptions = (db.prescriptions as Any[]).map(rx => {
    let out = rx;
    const visit = visitByRx.get(rx.id) ?? (rx.visitId ? (db.visits as Any[]).find(v => v.id === rx.visitId) : undefined);
    if (!visit) {
      const v = { id: algGenId('v'), patientId: rx.patientId, date: rx.date, rxId: rx.id, createdAt: str(rx.createdAt) || new Date().toISOString(), ...(rx.visitType ? { visitType: rx.visitType } : {}) };
      (db.visits as Any[]).push(v);
      visitByRx.set(rx.id, v);
      out = { ...out, visitId: v.id };
    } else if (out.visitId !== visit.id) {
      out = { ...out, visitId: visit.id };
    }
    if ((paidByRx.get(rx.id) ?? 0) === 0) {
      const paid = algLegacyPaid(rx);
      if (paid > 0) {
        (db.payments as Any[]).push({ id: algGenId('pay'), patientId: rx.patientId, rxId: rx.id, date: rx.date, amount: Math.round(paid), method: str(rx.paymentMethod) || 'Cash', note: 'Restored from the prescription payment record', migrated: true });
        paidByRx.set(rx.id, Math.round(paid));
      }
    }
    return out;
  });
  // Visit/Rx date divergence (B6): the prescription date is the clinical
  // record; its visit follows it so register and profile agree.
  db.visits = (db.visits as Any[]).map(v => {
    const rx = v.rxId ? rxById.get(String(v.rxId)) : undefined;
    if (!rx) return { ...v, patientId: str(v.patientId), date: str(v.date), createdAt: str(v.createdAt) || new Date().toISOString() };
    return { ...v, patientId: rx.patientId, date: rx.date, createdAt: str(v.createdAt) || new Date().toISOString() };
  });
  return db;
}

export function algNormalizeLoadedDb(db: ALGDb): ALGDb {
  algSanitizeDb(db);
  algMigrateCodes(db);
  algMigratePatientCodes(db);
  algDedupeMedicinesByName(db);
  algTopUpDefaultMedicines(db);
  algTopUpHrCompounds(db);
  algTopUpPerTabletPrices(db);
  algUpgradeDrops30mlPrices(db);
  algMigrateMedicineCodes(db);
  algMigrateCompoundCodes(db);
  algMigrateRxNumbers(db);
  algMigrateRxInstructions(db);
  algRederiveCounters(db);
  return db;
}

/**
 * The three per-form instruction lines the old auto-fill used to write
 * (v2.2.20–v2.2.31): one per form, e.g. a "little water" line for Drops.
 * v2.2.32 removed the suggestions, but visits saved before that still
 * CARRY the text — so an old visit reprinted on v2.2.32 still showed it
 * (RX-00003, reported 2026-11-16). The user wants it gone everywhere:
 * only the general homeopathic instruction is the instruction now.
 */
const ALG_OLD_PER_FORM_INSTRUCTIONS: ReadonlySet<string> = new Set([
  'Take in a little water.',
  'Take with water.',
  'Shake well before use.',
]);

/**
 * Replaces the old per-form instruction text on saved prescriptions
 * (v2.2.33, item 1): for every prescription, when the instructions field
 * EXACTLY matches one of the three old auto-filled lines — or is empty —
 * it becomes the general homeopathic instruction. Custom doctor-typed
 * text (anything else) is NEVER touched: an exact match is the only
 * thing that can have come from the old auto-fill, which wrote the
 * lines verbatim. Changed records are COPIED, never mutated in place
 * (same rule as algMigrateCodes: the sync merge passes the live state
 * db through here). Idempotent: a second run changes nothing.
 * Sync: no new mechanism — the boot diff (algDiffDb, ALGApp) compares
 * the pre-normalize db with the normalized one and marks the changed
 * prescriptions dirty, so the rewritten instructions push to the cloud
 * on the next sync like every other load-time migration.
 */
export function algMigrateRxInstructions(db: ALGDb): ALGDb {
  const list = db.prescriptions || [];
  let changed = false;
  const out = list.map(rx => {
    const current = rx.instructions;
    // v2.2.55 (B12): blank instructions stay blank — the doctor may have
    // cleared them on purpose. Only the old auto-filled lines convert.
    if (current !== undefined && ALG_OLD_PER_FORM_INSTRUCTIONS.has(current)) {
      changed = true;
      return { ...rx, instructions: ALG_RX_GENERAL_INSTRUCTIONS };
    }
    return rx;
  });
  if (changed) db.prescriptions = out;
  return db;
}

/**
 * Upgrades the old standard 30ml Drops price (v2.2.23, item 8): the clinic
 * confirmed on 2026-11-13 that 30ml is now Rs 1550 (was Rs 1500). Only
 * medicines whose variants match the OLD standard set exactly are upgraded
 * — those never had a price typed by hand (Rs 1500 was only ever the system
 * standard). A medicine with any other variant set keeps every price it
 * has, including a Rs 1500 the user entered himself. Idempotent: a second
 * run changes nothing.
 */
export function algUpgradeDrops30mlPrices(db: ALGDb): ALGDb {
  for (const m of db.medicines || []) {
    const upgraded = algUpgradeOldStandardDrops30ml(m.priceVariants ?? []);
    if (upgraded) {
      m.priceVariants = upgraded;
      // The list price is the first variant's price (10ml Rs 450) — it does
      // not change, but keep it in sync in case the order ever differs.
      m.price = upgraded[0]?.price ?? m.price;
    }
  }
  return db;
}

/**
 * Fills in the per-tablet price (v2.2.20) on medicines that have a Tablet
 * variant but no per-tablet price yet: the Tablet pack price ÷ the nominal
 * 20-tablet pack size (Rs 10 for the standard Rs 200 pack). Runs on every
 * load path, like the other top-ups — existing installs get the Rs 10
 * default without any price they set being touched: a stored per-tablet
 * price is NEVER overwritten, and a medicine with no Tablet variant gets
 * none. Idempotent: a second run changes nothing.
 */
export function algTopUpPerTabletPrices(db: ALGDb): ALGDb {
  for (const m of db.medicines || []) {
    if (m.perTabletPrice !== undefined && algNum(m.perTabletPrice) > 0) continue;
    const derived = algDefaultPerTabletPrice(m.priceVariants ?? []);
    if (derived !== undefined) m.perTabletPrice = derived;
  }
  return db;
}

/** The number inside an NAH- code (either separator), or null. */
export function algParseNahCode(code: string | undefined): number | null {
  const m = /^NAH[\/-](\d+)$/.exec(String(code || ''));
  return m ? parseInt(m[1], 10) : null;
}

/** The number inside an RX- number, or null. */
export function algParseRxNumber(rxNumber: string | undefined): number | null {
  const m = /^RX-(\d+)$/.exec(String(rxNumber || ''));
  return m ? parseInt(m[1], 10) : null;
}

/** The deterministic code for a Dr. Masood HR product (v2.2.18, D1): HR-N is always NAH-(200+N) on every device. */
export function algHrCode(hr: number): string {
  return `NAH-${200 + hr}`;
}

const algSlug = (name: string): string =>
  name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

/** FNV-1a hash of the exact name (case-sensitive), first 6 hex digits. */
function algNameHash(name: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < name.length; i++) { h ^= name.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16).padStart(8, '0').slice(0, 6);
}

/**
 * Slugs two different default names share ('X Ray' and 'X-ray' both slug to
 * 'x-ray' — the only collision in the 1,027-name list). Names with a
 * colliding slug get a short hash of the exact name in their id, so the two
 * remedies never share an id on any device (v2.2.18, D11).
 */
const ALG_COLLIDING_SLUGS: ReadonlySet<string> = (() => {
  const seen = new Map<string, string>();
  const colliding = new Set<string>();
  for (const n of ALG_DEFAULT_MEDICINE_NAMES) {
    const s = algSlug(n);
    if (seen.has(s) && seen.get(s) !== n) colliding.add(s);
    else seen.set(s, n);
  }
  return colliding;
})();

/**
 * The deterministic id for a default remedy, derived from its exact name
 * (v2.2.18, D3/D11): the fresh-install seed and the top-up use this same
 * scheme, so two devices create the same record for the same remedy instead
 * of a duplicate pair when they sync. Non-colliding names keep the plain
 * `m-def-<slug>` id older versions used — existing installs keep their ids,
 * and the name-based top-up skip means they never duplicate.
 */
export function algDeterministicMedicineId(name: string): string {
  const slug = algSlug(name);
  return ALG_COLLIDING_SLUGS.has(slug) ? `m-def-${slug}-${algNameHash(name)}` : `m-def-${slug}`;
}

/** True when a medicine differs from its untouched seeded state (same fields as the sync fresh-check, minus price — see algIsUntouchedDefaultMedicine). */
function algMedicineHasUserEdits(m: ALGDb['medicines'][number]): boolean {
  return (m.potency ?? '') !== '' || (m.category ?? '') !== '' || m.active === false
    || (m.stockQty || 0) !== 0 || (m.reorderLevel || 0) !== 0 || (m.form !== undefined && m.form !== 'Drops');
}

/**
 * Same-name dedup for medicines (v2.2.18, D3): the backstop for the old
 * fresh-seed scheme, which gave default remedies random ids while the top-up
 * gave them deterministic ones — merging two such devices produced
 * same-name pairs. One record per name survives: the one carrying the
 * deterministic id wins (so every device converges on the same id); if
 * neither does, the lowest id wins (deterministic given the same set). When
 * the winner is still an untouched default and the dropped record carries
 * user edits (potency, form, stock, …), those edits are copied onto the
 * winner instead of being silently lost. Price-only edits are not merged —
 * default rates changed between versions, so an old seed's prices cannot be
 * told apart from a user's price edit (the same documented limitation as
 * the sync fresh-check).
 */
export function algDedupeMedicinesByName(db: ALGDb): ALGDb {
  const list = db.medicines || [];
  const groups = new Map<string, typeof list>();
  list.forEach(m => {
    const k = String(m.name || '').trim().toLowerCase();
    const g = groups.get(k);
    if (g) g.push(m); else groups.set(k, [m]);
  });
  let changed = false;
  const out: typeof list = [];
  for (const [, g] of groups) {
    if (g.length === 1) { out.push(g[0]); continue; }
    changed = true;
    const sorted = [...g].sort((a, b) =>
      (algDeterministicMedicineId(a.name) === a.id ? 0 : 1) - (algDeterministicMedicineId(b.name) === b.id ? 0 : 1)
      || String(a.id).localeCompare(String(b.id)));
    let winner = sorted[0];
    const loser = sorted.find(m => m !== winner && algMedicineHasUserEdits(m));
    if (loser && !algMedicineHasUserEdits(winner)) {
      winner = {
        ...winner, potency: loser.potency, form: loser.form, category: loser.category, active: loser.active,
        priceVariants: loser.priceVariants, price: loser.price, stockQty: loser.stockQty, reorderLevel: loser.reorderLevel,
      };
    }
    out.push(winner);
  }
  if (changed) db.medicines = out;
  return db;
}

/**
 * Reassigns duplicate/invalid codes within one list. `getCode` parses the
 * current code number (null = needs one); `setCode` writes a new code;
 * `order` sorts the records that need a new code (deterministic given the
 * same set, so two devices repair the same db the same way). The first
 * record per code number (in `order`) keeps it; the rest take the lowest
 * free numbers from `floor` up. Returns the new list (same reference when
 * nothing changed).
 */
function algRepairCodes<T extends { id: string }>(
  list: T[], floor: number,
  getCode: (r: T) => number | null, setCode: (r: T, n: number) => T,
  order: (a: T, b: T) => number,
): T[] {
  const used = new Set<number>();
  const need: T[] = [];
  const groups = new Map<number, T[]>();
  for (const r of list) {
    const n = getCode(r);
    if (n === null || n < floor) { need.push(r); continue; }
    const g = groups.get(n);
    if (g) g.push(r); else groups.set(n, [r]);
  }
  for (const [n, g] of groups) {
    const sorted = [...g].sort(order);
    used.add(n);
    need.push(...sorted.slice(1));
  }
  if (need.length === 0) return list;
  need.sort(order);
  let next = floor;
  const nextFree = (): number => { while (used.has(next)) next++; used.add(next); return next; };
  const changed = new Map<string, T>();
  for (const r of need) changed.set(r.id, setCode(r, nextFree()));
  return list.map(r => changed.get(r.id) ?? r);
}

/**
 * Duplicate-code repair for medicines (v2.2.18, D1): two devices at the same
 * counter, both offline, hand out the same NAH- code — after a sync both
 * records persist with it. Mirrors algMigratePatientCodes: the first record
 * (lowest id — deterministic given the same set) keeps the code, later ones
 * are reassigned to the next free codes. Records with a missing or
 * unparseable code get one too. Copy-on-write, idempotent. Prescription
 * line items are historical snapshots and are NOT rewritten.
 */
export function algMigrateMedicineCodes(db: ALGDb): ALGDb {
  const list = db.medicines || [];
  const repaired = algRepairCodes(list, ALG_SINGLE_START,
    m => algParseNahCode(m.code),
    (m, n) => ({ ...m, code: `NAH-${n}` }),
    (a, b) => String(a.id).localeCompare(String(b.id)));
  if (repaired !== list) db.medicines = repaired;
  return db;
}

/** The HR number of a seeded combination: from its id (`c-def-hr-N`), else from its catalogue name. */
function algHrNumberOf(c: ALGDb['compounds'][number]): number | null {
  const m = /^c-def-hr-(\d+)$/.exec(String(c.id || ''));
  if (m) return parseInt(m[1], 10);
  const hit = ALG_HR_COMBINATIONS.find(h => h.name.trim().toLowerCase() === String(c.name || '').trim().toLowerCase());
  return hit ? hit.hr : null;
}

/**
 * Canonical HR codes (v2.2.18, D1): a seeded Dr. Masood HR product always
 * carries NAH-(200+hr) — the same code on every device. Older versions
 * handed out sequential codes after the local max, so the same product held
 * different codes per device and last-write-wins flipped the code on sync.
 * Existing installs converge here on the next load; a user-made combination
 * holding the same code is reassigned by the duplicate repair (the seeded
 * product keeps it). Renaming a product does not change its code — the code
 * identifies the product, and the id still carries the HR number.
 */
export function algCanonicalizeHrCodes(db: ALGDb): ALGDb {
  const list = db.compounds || [];
  let changed = false;
  const next = list.map(c => {
    if (c.source !== 'masood') return c;
    const hr = algHrNumberOf(c);
    if (hr === null) return c;
    const code = algHrCode(hr);
    if (c.code === code) return c;
    changed = true;
    return { ...c, code };
  });
  if (changed) db.compounds = next;
  return db;
}

/**
 * Duplicate-code repair for combinations (v2.2.18, D1): same rule as
 * medicines, plus the HR priority — a seeded HR product holding its
 * canonical code keeps it over a user-made combination sharing the code
 * (the user record is reassigned), so HR codes stay deterministic across
 * devices. Among user records the earliest-created keeps the code.
 */
export function algMigrateCompoundCodes(db: ALGDb): ALGDb {
  algCanonicalizeHrCodes(db);
  const list = db.compounds || [];
  const isCanonicalHr = (c: ALGDb['compounds'][number]): boolean => {
    const hr = algHrNumberOf(c);
    return c.source === 'masood' && hr !== null && c.code === algHrCode(hr);
  };
  const repaired = algRepairCodes(list, ALG_COMBO_START,
    c => algParseNahCode(c.code),
    (c, n) => ({ ...c, code: `NAH-${n}` }),
    (a, b) => (isCanonicalHr(a) ? 0 : 1) - (isCanonicalHr(b) ? 0 : 1)
      || String(a.createdAt || '').localeCompare(String(b.createdAt || ''))
      || String(a.id).localeCompare(String(b.id)));
  if (repaired !== list) db.compounds = repaired;
  return db;
}

/**
 * Duplicate-number repair for prescriptions (v2.2.18, D1): two devices at
 * the same rx counter, both offline, issue the same RX- number. The
 * earliest-dated prescription keeps it; later ones take the next free
 * numbers. Visits and payments reference prescriptions by id, so rewriting
 * the number is the whole repair. Copy-on-write, idempotent.
 */
export function algMigrateRxNumbers(db: ALGDb): ALGDb {
  const list = db.prescriptions || [];
  const repaired = algRepairCodes(list, 1,
    rx => algParseRxNumber(rx.rxNumber),
    (rx, n) => ({ ...rx, rxNumber: 'RX-' + String(n).padStart(5, '0') }),
    (a, b) => String(a.date || '').localeCompare(String(b.date || ''))
      || String(a.createdAt || '').localeCompare(String(b.createdAt || ''))
      || String(a.id).localeCompare(String(b.id)));
  if (repaired !== list) db.prescriptions = repaired;
  return db;
}

/**
 * Re-derives every counter from the data itself (v2.2.18, D2): each counter
 * is max(stored, highest number in use, floor). Counters saved by older
 * versions (or hand-edited backups) are never trusted — a stale or missing
 * counter used to hand out duplicate NAH-/RX- codes, and a partial counters
 * object produced RX-00NaN. Non-finite stored values count as 0.
 */
export function algRederiveCounters(db: ALGDb): ALGDb {
  const c = (db.counters ?? {}) as Partial<ALGDb['counters']>;
  const finite = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? Math.floor(v) : 0);
  const maxNah = (list: { code?: string }[]): number => list.reduce((mx, r) => {
    const n = algParseNahCode(r.code);
    return n !== null ? Math.max(mx, n) : mx;
  }, 0);
  const maxPatient = (db.patients || []).reduce((mx, p) => {
    const n = algParsePatientCode(p.patientCode);
    return n !== null ? Math.max(mx, n) : mx;
  }, 0);
  const maxRx = (db.prescriptions || []).reduce((mx, rx) => {
    const n = algParseRxNumber(rx.rxNumber);
    return n !== null ? Math.max(mx, n) : mx;
  }, 0);
  const next = {
    patient: Math.max(finite(c.patient), maxPatient, ALG_PATIENT_CODE_START - 1),
    rx: Math.max(finite(c.rx), maxRx, 0),
    singleCode: Math.max(finite(c.singleCode), maxNah(db.medicines || []), ALG_SINGLE_START - 1),
    comboCode: Math.max(finite(c.comboCode), maxNah(db.compounds || []), ALG_COMBO_START - 1),
  };
  if (JSON.stringify(next) !== JSON.stringify(db.counters ?? {})) db.counters = next;
  return db;
}

/** v4+ collections a legacy (v1–v3) db never has — their presence proves the shape even when dbVersion/visits/payments are missing (v2.2.18, D4). */
const ALG_V4_SHAPE_KEYS = ['notes', 'appointments', 'expenses', 'bpReadings', 'sugarReadings', 'dietTemplates', 'dietAssignments', 'stockMovements', 'rxTemplates'] as const;

/** True when the input already has v4+ shape — it must be kept in place, never legacy-migrated (which would drop 9 collections). */
function algHasV4Shape(input: Any): boolean {
  if (!input || typeof input !== 'object') return false;
  if (ALG_V4_SHAPE_KEYS.some(k => Array.isArray(input[k]))) return true;
  if (Array.isArray(input.sugarSlots)) return true;
  if (input.settings !== undefined && typeof input.settings === 'object' && input.settings !== null) return true;
  if (input.dashNote !== undefined && typeof input.dashNote === 'object' && input.dashNote !== null) return true;
  return false;
}

/** Accepts an already-v4/v5/v6 db or a legacy one and returns a v6 db. `kept` is true when the input was already v4+ (kept in place, not legacy-migrated). `preNormalizeDb` is the legacy db after migration but BEFORE the load-time normalize (v2.2.19, m8) — the boot diff's baseline for legacy loads, so top-ups and code repairs made by the normalize sync up. */
export function algNormalizeAny(input: Any): { db: ALGDb; report?: ALGMigrationReport; kept: boolean; preNormalizeDb?: ALGDb } {
  const alreadyV4 = input && input.dbVersion >= ALG_MIN_KEEP_VERSION && Array.isArray(input.visits) && Array.isArray(input.payments);
  if (alreadyV4 || algHasV4Shape(input)) {
    // Older saved data has no diet fields: the spread supplies the starter templates once.
    // v4 data has no stock fields either: stock defaults to 0 (not counted yet), reorder level to 0 (no warning).
    const db: ALGDb = { ...algEmptyDb(), ...input, dietSeeded: true, dbVersion: ALG_DB_VERSION };
    // D4: a v4-shaped db routed here by shape (not version) may lack
    // visits/payments/counters, or carry them as null — coerce every list
    // and the counters instead of trusting the spread (an explicit null
    // would otherwise survive and crash the first `.length` read).
    const listKeys = ['patients', 'prescriptions', 'medicines', 'compounds', 'visits', 'payments', 'notes', 'appointments', 'expenses', 'bpReadings', 'sugarReadings', 'dietAssignments', 'stockMovements', 'rxTemplates'] as const;
    for (const k of listKeys) if (!Array.isArray((db as Any)[k])) (db as Any)[k] = [];
    if (!Array.isArray(db.dietTemplates)) db.dietTemplates = algDefaultDietTemplates();
    if (!Array.isArray(db.sugarSlots)) db.sugarSlots = [...ALG_DEFAULT_SUGAR_SLOTS];
    if (!db.counters || typeof db.counters !== 'object') db.counters = { patient: 0, rx: 0, singleCode: 100, comboCode: 200 };
    // Backup-only keys never belong in the working db (v2.2.18, D9/m2).
    for (const k of ALG_EXPORT_ONLY_KEYS) delete (db as Any)[k];
    // Medicines still on the old untouched Rs 0 placeholder get the clinic's default rates; any real price is left alone.
    db.medicines = (db.medicines || []).map(m => {
      const pv = Array.isArray(m.priceVariants) ? m.priceVariants : [];
      const upgrade = pv.length === 0 || algIsPlaceholderVariants(pv);
      const next = upgrade ? algDefaultSingleVariants() : pv;
      return { ...m, priceVariants: next, price: next[0].price, stockQty: algNum(m.stockQty), reorderLevel: algNum(m.reorderLevel) };
    });
    db.compounds = (db.compounds || []).map(c => ({ ...c, stockQty: algNum(c.stockQty), reorderLevel: algNum(c.reorderLevel) }));
    // v2.2.11 codes + v2.2.9/v2.2.10 new defaults, applied on EVERY load (not
    // gated on a version number): a db saved by any older version converges
    // here, and the step is idempotent so re-running it changes nothing.
    algNormalizeLoadedDb(db);
    return { db, kept: true };
  }
  // Legacy data: migrate it, then run the full normalize (top-ups, code
  // repairs, counter re-derivation) — the same convergence every other load
  // path gets. The report still validates the legacy conversion alone.
  // The pre-normalize snapshot (deep copy) is the boot diff's baseline
  // (v2.2.19, m8): without it the load-time changes on a legacy db never
  // synced up, because the boot diff had nothing to compare against.
  const { db, report } = algMigrateLegacy(input);
  const preNormalizeDb = JSON.parse(JSON.stringify(db)) as ALGDb;
  algNormalizeLoadedDb(db);
  return { db, report, kept: false, preNormalizeDb };
}

/**
 * Adds default remedies that are missing from a saved db (new defaults shipped in a
 * later version — the seed list only applies to a fresh install with no medicines at
 * all, so without this an existing clinic would never see the new remedies).
 * Existing records are never touched: their names, codes and prices stay exactly as
 * saved. New remedies get the standard default price variants and fresh sequential
 * codes after the highest code already in use. Ids are derived from the name, so two
 * devices topping up the same remedy create the same record instead of a duplicate
 * when they sync (last-write-wins per record id). Idempotent: safe to run on every load.
 */
export function algTopUpDefaultMedicines(db: ALGDb): ALGDb {
  const have = new Set((db.medicines || []).map(m => String(m.name || '').trim().toLowerCase()));
  const missing = ALG_DEFAULT_MEDICINE_NAMES.filter(n => !have.has(n.trim().toLowerCase()));
  const maxCode = (db.medicines || []).reduce((mx, m) => {
    // Both separators parse: a db that has not been code-migrated yet still counts its NAH/ codes.
    const n = algParseNahCode(m.code);
    return n !== null ? Math.max(mx, n) : mx;
  }, 0);
  // Copy the counters object: the sync merge passes the live state db through
  // here, and mutating its counters in place would corrupt the comparison
  // that decides whether to save.
  // v2.2.18 (D2): the counter is re-derived even when nothing is missing —
  // a legacy db that already holds all 1,027 names used to keep singleCode
  // 100 here (the early return skipped the re-derivation) and hand out a
  // duplicate NAH-101 to the next medicine.
  const singleCode = Math.max(db.counters.singleCode || 0, maxCode, ALG_SINGLE_START - 1);
  if (singleCode !== db.counters.singleCode) db.counters = { ...db.counters, singleCode };
  if (missing.length === 0) return db;
  // Ids are deterministic from the exact name (see algDeterministicMedicineId),
  // so two devices topping up the same remedy create the same record. The
  // -2 suffix survives only as a backstop for an id a user record already
  // holds — the name-based skip above means a default remedy is never
  // added twice.
  const usedIds = new Set((db.medicines || []).map(m => m.id));
  const added = missing.map(name => {
    const pv = algDefaultSingleVariants();
    const baseId = algDeterministicMedicineId(name);
    let id = baseId;
    let n = 2;
    while (usedIds.has(id)) { id = `${baseId}-${n}`; n++; }
    usedIds.add(id);
    return {
      id, name, potency: '', form: 'Drops', category: '', active: true,
      priceVariants: pv, price: pv[0].price, code: algNextSingleCode(db), stockQty: 0, reorderLevel: 0,
      perTabletPrice: algDefaultPerTabletPrice(pv), // v2.2.20: Rs 10 for the standard Rs 200 tablet pack
    };
  });
  db.medicines = [...(db.medicines || []), ...added];
  return db;
}

/**
 * Adds the Dr. Masood HR combinations (v2.2.15) that are missing from a saved
 * db — the same top-up pattern as algTopUpDefaultMedicines, for combinations.
 * Runs on EVERY load path (fresh install, existing install, backup restore,
 * cloud adopt/merge), so every device converges on the same 102 HR products.
 *
 * Existing records are never touched. New HR combinations get their
 * DETERMINISTIC code (HR-N is always NAH-(200+N) — v2.2.18, D1), the store
 * bottle price (editable later on the Medicines page), and deterministic ids
 * (`c-def-hr-6`) so two devices topping up the same product create the same
 * record instead of a duplicate when they sync. Names already present
 * (e.g. the clinic added an HR product by hand) are skipped. Older versions
 * assigned sequential codes after the local max, so the same product held
 * different codes per device; the duplicate repair in algNormalizeLoadedDb
 * reassigns a user-made combination that holds an HR product's code (the
 * seeded product keeps it).
 *
 * The store lists NO ingredients for HR products, so seeded HR combinations
 * carry an EMPTY components list, the marker source 'masood', and the store
 * indication as their description. Ingredients are never invented; the
 * ≥2-components validation is relaxed only for these seeded brand combos
 * (see algValidateCompound), and the visit builder offers them like any
 * other active combination.
 */
export function algTopUpHrCompounds(db: ALGDb): ALGDb {
  const have = new Set((db.compounds || []).map(c => String(c.name || '').trim().toLowerCase()));
  const missing = ALG_HR_COMBINATIONS.filter(h => !have.has(h.name.trim().toLowerCase()));
  const maxCode = (db.compounds || []).reduce((mx, c) => {
    const n = algParseNahCode(c.code);
    return n !== null ? Math.max(mx, n) : mx;
  }, 0);
  const now = new Date().toISOString();
  const added = missing.map(h => {
    // Presentation is a bottle size ("20ml", "60ml") — it becomes the single
    // price variant, so the visit builder shows the store price for the bottle.
    const m = /^(\d+)\s*(ml|g|mg)$/i.exec(h.presentation.trim());
    const pv: ALGPriceVariant[] = [{ id: algGenId('pv'), form: 'Bottle', qty: m ? Number(m[1]) : 1, unit: m ? m[2].toLowerCase() : 'bottle', price: h.price }];
    return {
      id: `c-def-hr-${h.hr}`, name: h.name, components: [] as ALGDb['compounds'][number]['components'],
      dose: '', freq: '3x daily', timing: '', duration: '', route: 'Oral', instructions: '',
      priceVariants: pv, createdAt: now, updatedAt: now,
      code: algHrCode(h.hr), stockQty: 0, reorderLevel: 0, active: true,
      source: 'masood' as const, indication: h.indication,
    };
  });
  if (added.length > 0) db.compounds = [...(db.compounds || []), ...added];
  // Copy the counters object (same rule as the medicines top-up: the sync
  // merge passes the live state db through here, and mutating its counters
  // in place would corrupt the comparison that decides whether to save).
  // The counter covers the deterministic codes just assigned, so the next
  // user-made combination starts after them even on a direct top-up call.
  const maxAssigned = missing.reduce((mx, h) => Math.max(mx, 200 + h.hr), 0);
  const comboCode = Math.max(db.counters.comboCode || 0, maxCode, ALG_COMBO_START - 1, maxAssigned);
  if (comboCode !== db.counters.comboCode) db.counters = { ...db.counters, comboCode };
  return db;
}
