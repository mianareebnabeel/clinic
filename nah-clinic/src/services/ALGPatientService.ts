import type { ALGDb, ALGNote, ALGPatient, ALGPayment, ALGPrescription } from '../types/ALGTypes';
import { algRxBilled } from './ALGMigration';
import { algFormatPatientCode, algNextPatientNumber } from './ALGPatientCodes';
import { algGenId, algNum, algToday } from '../utils/ALGUtils';

export type ALGPatientInput = Pick<ALGPatient, 'name' | 'age' | 'gender' | 'contact' | 'address' | 'dob' | 'notes' | 'heightCm' | 'allergies'>;

export function algValidatePatient(v: ALGPatientInput): Record<string, string> {
  const e: Record<string, string> = {};
  if (!v.name.trim()) e.name = 'Enter the patient name.';
  // v2.2.19 (m37/m40): the age number is captured so it can be range-checked
  // (150 and 200 were accepted silently), and "years" is accepted alongside
  // "yrs" — "34 years" was rejected while "34 yrs" passed.
  const age = v.age.trim();
  if (age) {
    const m = /^(\d{1,3})(\s*(years?|yrs?|months?|y|m))?$/i.exec(age);
    if (!m) e.age = 'Use a number, e.g. 34.';
    else if (Number(m[1]) > 120) e.age = 'Age cannot be more than 120.';
  }
  // v2.2.19 (m38): a date of birth after today is a typo, not a patient.
  if (v.dob && v.dob > algToday()) e.dob = 'Date of birth cannot be in the future.';
  // v2.2.19 (m39): at least 10 DIGITS — the old check counted characters, so a 7-character number passed.
  if (v.contact.trim() && (!/^[+\d][\d\s-]{6,}$/.test(v.contact.trim()) || v.contact.replace(/\D/g, '').length < 10)) e.contact = 'Enter a valid phone number (at least 10 digits).';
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
  const phone = v.contact.replace(/\D/g, '');
  if (!name || !phone) return [];
  return db.patients.filter(p => p.id !== excludeId && p.name.trim().toLowerCase() === name && p.contact.replace(/\D/g, '') === phone);
}

/** Creates a patient with a permanent id and the next NHC-code. Returns a new db (input untouched). */
export function algAddPatient(db: ALGDb, v: ALGPatientInput): { db: ALGDb; patient: ALGPatient } {
  const counter = algNextPatientNumber(db.counters.patient);
  const patient: ALGPatient = {
    ...v, name: v.name.trim(), id: algGenId('p'), patientCode: algFormatPatientCode(counter), createdAt: new Date().toISOString(),
  };
  return { db: { ...db, patients: [...db.patients, patient], counters: { ...db.counters, patient: counter } }, patient };
}

/** True when a patient matches a search query: name, registration number (full 'NHC-102' or just '102'), or phone. */
export function algPatientMatchesQuery(p: ALGPatient, q: string): boolean {
  const t = q.trim().toLowerCase();
  if (!t) return true;
  return p.name.toLowerCase().includes(t) || p.patientCode.toLowerCase().includes(t) || p.contact.includes(t);
}

/**
 * New Visit patient-picker match (v2.2.50, item 6): name or patient code by
 * substring (case-insensitive), phone by DIGITS — "0300111" finds
 * "0300-1111101" and "0300-111" finds it too, because dashes and spaces in
 * stored numbers never match what a person types. An empty query matches
 * everyone (the picker opens on the first patients).
 */
export function algPatientPickerMatches(p: ALGPatient, q: string): boolean {
  const t = q.trim().toLowerCase();
  if (!t) return true;
  if (p.name.toLowerCase().includes(t) || p.patientCode.toLowerCase().includes(t)) return true;
  const digits = t.replace(/\D/g, '');
  return digits.length > 0 && String(p.contact ?? '').replace(/\D/g, '').includes(digits);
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
  return { ...db, patients: db.patients.map(p => (p.id === id ? { ...p, ...v, name: v.name.trim() } : p)) };
}

export function algRxPaid(db: ALGDb, rxId: string): number {
  return db.payments.filter(p => p.rxId === rxId).reduce((s, p) => s + p.amount, 0);
}
export function algRxOutstanding(db: ALGDb, rx: ALGPrescription): number {
  return Math.max(0, algRxBilled(rx) - algRxPaid(db, rx.id));
}

export interface ALGPatientStats { visits: number; billed: number; paid: number; outstanding: number; lastVisit?: string }

export function algPatientRx(db: ALGDb, patientId: string): ALGPrescription[] {
  return db.prescriptions.filter(r => r.patientId === patientId).sort((a, b) => b.date.localeCompare(a.date) || b.rxNumber.localeCompare(a.rxNumber));
}

export function algPatientStats(db: ALGDb, patientId: string): ALGPatientStats {
  const rxs = algPatientRx(db, patientId);
  const billed = rxs.reduce((s, r) => s + algRxBilled(r), 0);
  const paid = rxs.reduce((s, r) => s + algRxPaid(db, r.id), 0);
  const visitDates = db.visits.filter(v => v.patientId === patientId).map(v => v.date).sort();
  return { visits: visitDates.length, billed, paid, outstanding: Math.max(0, billed - paid), lastVisit: visitDates[visitDates.length - 1] };
}

export function algAddNote(db: ALGDb, patientId: string, title: string, description: string, date = algToday()): ALGDb {
  const note: ALGNote = { id: algGenId('n'), patientId, date, title: title.trim(), description: description.trim(), createdAt: new Date().toISOString() };
  return { ...db, notes: [...db.notes, note] };
}

/** Records a payment against one prescription. Throws if it would exceed the outstanding balance. */
export function algAddPayment(db: ALGDb, rxId: string, amount: number, method: string, date = algToday(), note = ''): ALGDb {
  const rx = db.prescriptions.find(r => r.id === rxId);
  if (!rx) throw new Error('Prescription not found.');
  const amt = algNum(amount);
  if (amt <= 0) throw new Error('Enter an amount greater than zero.');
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
  return { ...db, prescriptions: db.prescriptions.map(r => (r.id === rxId ? { ...r, followupStatus: 'Completed' } : r)) };
}
