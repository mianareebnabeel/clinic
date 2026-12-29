import type { ALGDb, ALGNote, ALGPatient, ALGPayment, ALGPrescription } from '../types/ALGTypes';
import { algRxBilled } from './ALGMigration';
import { algFormatPatientCode, algNextPatientNumber } from './ALGPatientCodes';
import { algGenId, algNum, algToday } from '../utils/ALGUtils';
import { algDigitsOnly, algNormalizeDigits, algPatientSearchMatch } from '../utils/ALGSearch';
import { algIsValidDate, algParseAgeYears, algWholeRupeeError } from '../utils/ALGValidate';

export type ALGPatientInput = Pick<ALGPatient, 'name' | 'age' | 'gender' | 'contact' | 'address' | 'dob' | 'notes' | 'heightCm' | 'allergies'>;

export function algValidatePatient(v: ALGPatientInput): Record<string, string> {
  const e: Record<string, string> = {};
  if (!v.name.trim()) e.name = 'Enter the patient name.';
  // v2.2.19 (m37/m40): the age number is captured so it can be range-checked
  // (150 and 200 were accepted silently), and "years" is accepted alongside
  // "yrs" — "34 years" was rejected while "34 yrs" passed.
  const age = algNormalizeDigits(v.age).trim();
  if (age) {
    const m = /^(\d{1,3})(\s*(years?|yrs?|months?|y|m))?$/i.exec(age);
    if (!m) e.age = 'Use a number, e.g. 34.';
    else if (Number(m[1]) > 120 && !/months?|^m$/i.test(m[3] ?? '')) e.age = 'Age cannot be more than 120.';
    else if (Number(m[1]) > 1440) e.age = 'Age cannot be more than 120 years.';
  }
  // v2.2.55 (B9): a real calendar date, not in the future, and consistent
  // with a typed age (a year of slack for birthdays/rounding).
  if (v.dob && !algIsValidDate(v.dob)) e.dob = 'Enter a real date of birth.';
  else if (v.dob && v.dob > algToday()) e.dob = 'Date of birth cannot be in the future.';
  else if (v.dob && age && !e.age) {
    const fromDob = algAgeFromDob(v.dob);
    const typed = algParseAgeYears(age);
    if (fromDob !== '' && typed !== null && Math.abs(Number(fromDob) - typed) > 1) {
      e.age = `Age does not match the date of birth (about ${fromDob} years). Correct one of them.`;
    }
  }
  // v2.2.19 (m39): at least 10 DIGITS — the old check counted characters, so a 7-character number passed.
  if (v.contact.trim() && (!/^[+\d][\d\s-]{6,}$/.test(algNormalizeDigits(v.contact).trim()) || algDigitsOnly(v.contact).length < 10 || algDigitsOnly(v.contact).length > 15)) e.contact = 'Enter a valid phone number (at least 10 digits).';
  if (v.heightCm !== undefined && (!Number.isFinite(v.heightCm) || v.heightCm < 50 || v.heightCm > 250)) e.heightCm = 'Height should be 50–250 cm.';
  return e;
}

/**
 * Completed years from a date of birth (v2.2.28, item 9): entering a DOB
 * auto-fills the age, so the user only ever enters one of the two. Dates
 * are parsed as calendar dates (not `new Date(iso)`, which is UTC and
 * shifts the day near midnight PKT). '' for a missing, malformed or future
 * DOB — the caller keeps whatever age was already there.
 */
export function algAgeFromDob(dob: string, today: string = algToday()): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dob || '').trim());
  const t = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(today || '').trim());
  if (!m || !t) return '';
  const by = Number(m[1]); const bm = Number(m[2]); const bd = Number(m[3]);
  const ty = Number(t[1]); const tm = Number(t[2]); const td = Number(t[3]);
  if (!algIsValidDate(dob)) return '';
  if (bm < 1 || bm > 12 || bd < 1 || bd > 31) return '';
  if (by > ty || (by === ty && (bm > tm || (bm === tm && bd > td)))) return '';
  let age = ty - by;
  if (tm < bm || (tm === bm && td < bd)) age--;
  return String(age);
}

/** Patients already on file with the same name AND the same phone number (phone compared digit-only,
 * so "0300-1234567" matches "03001234567"). Used only as a warning — never blocks saving. */
export function algFindDuplicatePatients(db: ALGDb, v: Pick<ALGPatientInput, 'name' | 'contact'>, excludeId?: string): ALGPatient[] {
  const name = v.name.trim().toLowerCase();
  const phone = algDigitsOnly(v.contact);
  if (!phone) return [];
  // v2.2.55 (B12): the same phone under a DIFFERENT name warns too — a
  // family phone is common, but so is re-registering the same person with
  // a spelling change. It stays a warning, never a block.
  return db.patients.filter(p => p.id !== excludeId && algDigitsOnly(p.contact) === phone
    && (p.name.trim().toLowerCase() === name || (name !== '' && phone.length >= 7)));
}

/** Creates a patient with a permanent id and the next NHC-code. Returns a new db (input untouched). */
export function algAddPatient(db: ALGDb, v: ALGPatientInput): { db: ALGDb; patient: ALGPatient } {
  const counter = algNextPatientNumber(db.counters.patient);
  const errors = algValidatePatient(v);
  if (Object.keys(errors).length) throw new Error(Object.values(errors)[0]);
  const patient: ALGPatient = {
    ...v, name: v.name.trim(), age: algNormalizeDigits(v.age).trim(), contact: algNormalizeDigits(v.contact).trim(),
    id: algGenId('p'), patientCode: algFormatPatientCode(counter), createdAt: new Date().toISOString(),
  };
  return { db: { ...db, patients: [...db.patients, patient], counters: { ...db.counters, patient: counter } }, patient };
}

/** True when a patient matches a search query: name, registration number (full 'NHC-102' or just '102'), or phone. */
export function algPatientMatchesQuery(p: ALGPatient, q: string): boolean {
  return algPatientSearchMatch(p, q);
}

/**
 * New Visit patient-picker match (v2.2.50, item 6): name or patient code by
 * substring (case-insensitive), phone by DIGITS — "0300111" finds
 * "0300-1111101" and "0300-111" finds it too, because dashes and spaces in
 * stored numbers never match what a person types. An empty query matches
 * everyone (the picker opens on the first patients).
 */
export function algPatientPickerMatches(p: ALGPatient, q: string): boolean {
  return algPatientSearchMatch(p, q);
}

/** Patients matching the picker query, in db order (no silent re-sorting — the doctor's register order stays). */
export function algPatientPickerFilter(patients: ALGPatient[], q: string): ALGPatient[] {
  return patients.filter(p => algPatientPickerMatches(p, q));
}

/** How many patients the picker shows before "See more", and how many each "See more" adds (v2.2.50, item 6). */
export const ALG_PATIENT_PICKER_FIRST = 5;
export const ALG_PATIENT_PICKER_STEP = 10;

/** One picker page: the visible slice plus whether more matches wait behind "See more". */
export function algPatientPickerPage<T>(matches: T[], shown: number): { page: T[]; hasMore: boolean; remaining: number } {
  const page = matches.slice(0, Math.max(0, shown));
  return { page, hasMore: matches.length > page.length, remaining: matches.length - page.length };
}

/** id and patientCode are permanent: they are never changed by an edit. */
export function algUpdatePatient(db: ALGDb, id: string, v: ALGPatientInput): ALGDb {
  if (!db.patients.some(p => p.id === id)) throw new Error('This patient no longer exists. They may have been deleted on another device.');
  const errors = algValidatePatient(v);
  if (Object.keys(errors).length) throw new Error(Object.values(errors)[0]);
  return { ...db, patients: db.patients.map(p => (p.id === id ? { ...p, ...v, name: v.name.trim(), age: algNormalizeDigits(v.age).trim(), contact: algNormalizeDigits(v.contact).trim() } : p)) };
}

export function algRxPaid(db: ALGDb, rxId: string): number {
  return db.payments.filter(p => p.rxId === rxId).reduce((s, p) => s + p.amount, 0);
}
export function algRxOutstanding(db: ALGDb, rx: ALGPrescription): number {
  return Math.max(0, algRxBilled(rx) - algRxPaid(db, rx.id));
}

export interface ALGPatientStats { visits: number; billed: number; paid: number; outstanding: number; credit: number; lastVisit?: string }

export function algPatientRx(db: ALGDb, patientId: string): ALGPrescription[] {
  return db.prescriptions.filter(r => r.patientId === patientId).sort((a, b) => b.date.localeCompare(a.date) || b.rxNumber.localeCompare(a.rxNumber));
}

export function algPatientStats(db: ALGDb, patientId: string): ALGPatientStats {
  return algPatientAggregates(db).get(patientId)
    ?? { visits: 0, billed: 0, paid: 0, outstanding: 0, credit: 0 };
}

/**
 * Per-patient totals for the whole clinic in ONE pass (v2.2.55, D16/B5):
 * the patients list used to recompute billed/paid per row by scanning every
 * prescription and payment (O(patients x prescriptions)). Overpayment is
 * reported as credit instead of masking what another visit still owes:
 * outstanding and credit are computed per prescription, then summed.
 */
export function algPatientAggregates(db: ALGDb): Map<string, ALGPatientStats> {
  const paidByRx = new Map<string, number>();
  for (const p of db.payments) paidByRx.set(p.rxId, (paidByRx.get(p.rxId) ?? 0) + algNum(p.amount));
  const out = new Map<string, ALGPatientStats>();
  const blank = (): ALGPatientStats => ({ visits: 0, billed: 0, paid: 0, outstanding: 0, credit: 0 });
  for (const rx of db.prescriptions) {
    const st = out.get(rx.patientId) ?? blank();
    const billed = algRxBilled(rx);
    const paid = paidByRx.get(rx.id) ?? 0;
    st.billed += billed; st.paid += paid;
    st.outstanding += Math.max(0, billed - paid);
    st.credit += Math.max(0, paid - billed);
    out.set(rx.patientId, st);
  }
  for (const v of db.visits) {
    const st = out.get(v.patientId) ?? blank();
    st.visits += 1;
    if (!st.lastVisit || v.date > st.lastVisit) st.lastVisit = v.date;
    out.set(v.patientId, st);
  }
  return out;
}

/** Balance for one prescription: due and credit are separate, never netted silently (B5). */
export function algRxBalance(db: ALGDb, rx: ALGPrescription): { billed: number; paid: number; due: number; credit: number } {
  const billed = algRxBilled(rx);
  const paid = algRxPaid(db, rx.id);
  return { billed, paid, due: Math.max(0, billed - paid), credit: Math.max(0, paid - billed) };
}

export function algAddNote(db: ALGDb, patientId: string, title: string, description: string, date = algToday()): ALGDb {
  if (!db.patients.some(p => p.id === patientId)) throw new Error('This patient no longer exists.');
  if (!title.trim() && !description.trim()) throw new Error('Write a note title or description first.');
  if (!algIsValidDate(date)) throw new Error('Enter a real date for the note.');
  const note: ALGNote = { id: algGenId('n'), patientId, date, title: title.trim(), description: description.trim(), createdAt: new Date().toISOString() };
  return { ...db, notes: [...db.notes, note] };
}

/** Records a payment against one prescription. Throws if it would exceed the outstanding balance. */
export function algAddPayment(db: ALGDb, rxId: string, amount: number, method: string, date = algToday(), note = ''): ALGDb {
  const rx = db.prescriptions.find(r => r.id === rxId);
  if (!rx) throw new Error('Prescription not found.');
  const amt = algNum(amount);
  if (amt <= 0) throw new Error('Enter an amount greater than zero.');
  const moneyErr = algWholeRupeeError(amt);
  if (moneyErr) throw new Error(moneyErr);
  if (!algIsValidDate(date)) throw new Error('Enter a real payment date.');
  const due = algRxOutstanding(db, rx);
  if (amt > due) throw new Error(`This is more than the balance due (Rs ${Math.round(due)}).`);
  const pay: ALGPayment = { id: algGenId('pay'), patientId: rx.patientId, rxId, date, amount: amt, method, note };
  const next: ALGDb = { ...db, payments: [...db.payments, pay] };
  // v2.2.19 (m13): keep the stored payment status in step — it used to go
  // stale after later payments (a visit paid in full on the profile still
  // said 'Partial' on the record). Recomputed from the live totals, with
  // the same rule algSaveRx uses (a zero-total visit is Paid).
  const billed = algRxBilled(rx);
  const paid = algRxPaid(next, rxId);
  const paymentStatus = billed <= 0 || paid >= billed ? 'Paid' : paid > 0 ? 'Partial' : 'Unpaid';
  return { ...next, prescriptions: next.prescriptions.map(r => (r.id === rxId ? { ...r, paymentStatus, paidAmount: paid } : r)) };
}

export function algCompleteFollowup(db: ALGDb, rxId: string): ALGDb {
  if (!db.prescriptions.some(r => r.id === rxId)) throw new Error('This prescription no longer exists.');
  return { ...db, prescriptions: db.prescriptions.map(r => (r.id === rxId ? { ...r, followupStatus: 'Completed' } : r)) };
}
