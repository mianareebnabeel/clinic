import type { ALGDb, ALGPrescription, ALGVisitType } from '../types/ALGTypes';
import { algChargeableFee, algDiscountAmount, algGrandTotal, algWaivedFeeAmount } from './ALGDiscount';
import { algRxPaid } from './ALGPatientService';
import { algVisitType } from './ALGPrescriptionService';
import { algInRange, type ALGRange } from './ALGMonitoringService';
import { algNum } from '../utils/ALGUtils';

/**
 * One prescription's money, split into its parts: the pre-discount subtotal
 * (medicines + consultation fee, fee clamped at 0), the discount, the waived
 * fee, and the billed total (grand total). One function so the register,
 * finance and daily summary can never disagree about any of the parts.
 */
export function algRxMoneyParts(rx: ALGPrescription): { subtotal: number; discount: number; waived: number; billed: number } {
  const subtotal = (rx.medicines || []).reduce((s, m) => s + algNum(m.price), 0) + algChargeableFee(algNum(rx.consultFee));
  const waived = algWaivedFeeAmount(rx.feeWaived, rx.consultFee);
  const discount = algDiscountAmount(rx.discount, subtotal, waived);
  return { subtotal, discount, waived, billed: algGrandTotal(subtotal, rx.discount, waived) };
}

/**
 * Billed total for one prescription: medicines + consultation fee, minus any
 * discount and any waived fee. v2.2.18 ($6): the fee is clamped at 0 here (a
 * negative fee from legacy/imported data must never reduce the bill) — the
 * same rule the Rx/bill templates apply. This is algRxBilled with the clamp;
 * once algRxBilled (ALGMigration.ts) applies the same clamp, this can delegate
 * to it again.
 */
function algBilled(rx: ALGPrescription): number {
  return algRxMoneyParts(rx).billed;
}

/* ---------- Daily visit register ---------- */
export interface ALGRegRow {
  visitId: string; rxId: string; date: string; rxNumber: string; patientId: string; patientName: string; patientCode: string; contact: string;
  summary: string; medCount: number; billed: number; paid: number; due: number; firstVisit: boolean; visitType: ALGVisitType;
}

export function algRegisterRows(db: ALGDb, range: ALGRange, query = ''): ALGRegRow[] {
  const q = query.trim().toLowerCase();
  const firstDate = new Map<string, string>();
  db.visits.forEach(v => { const f = firstDate.get(v.patientId); if (!f || v.date < f) firstDate.set(v.patientId, v.date); });
  const rows: ALGRegRow[] = [];
  for (const v of algInRange(db.visits, range)) {
    const rx = db.prescriptions.find(r => r.id === v.rxId); const p = db.patients.find(x => x.id === v.patientId);
    if (!rx || !p) continue;
    const billed = algBilled(rx), paid = algRxPaid(db, rx.id);
    const hay = [p.name, p.patientCode, p.contact, rx.rxNumber, rx.diagnosis, rx.complaint, ...rx.medicines.map(m => String(m.name ?? ''))].join(' ').toLowerCase();
    if (q && !hay.includes(q)) continue;
    rows.push({ visitId: v.id, rxId: rx.id, date: v.date, rxNumber: rx.rxNumber, patientId: p.id, patientName: p.name, patientCode: p.patientCode, contact: p.contact,
      summary: rx.diagnosis || rx.complaint || '', medCount: rx.medicines.length, billed, paid, due: Math.max(0, billed - paid), firstVisit: firstDate.get(p.id) === v.date, visitType: algVisitType(rx) });
  }
  return rows.sort((a, b) => b.date.localeCompare(a.date) || b.rxNumber.localeCompare(a.rxNumber));
}

export function algRegisterSummary(rows: ALGRegRow[]) {
  return { visits: rows.length, patients: new Set(rows.map(r => r.patientId)).size, newPatients: rows.filter(r => r.firstVisit).length,
    billed: rows.reduce((s, r) => s + r.billed, 0), paid: rows.reduce((s, r) => s + r.paid, 0), due: rows.reduce((s, r) => s + r.due, 0) };
}

/* ---------- Daily summary (v2.2.15) ---------- */
export interface ALGTopMedicine { name: string; code: string; count: number }
export interface ALGDailySummary {
  date: string; patients: number; visits: number; newPatients: number;
  billed: number; collected: number; outstanding: number;
  /** Discounts given on this day's visits (v2.2.19, m17) — the money the clinic chose not to charge. */
  discounts: number;
  /** Consultation fees waived on this day's visits (v2.2.19, m17). */
  waived: number;
  /** Payments made against THIS day's visits (whenever they were paid) — unlike `collected`, which counts payments RECEIVED this day (including for older visits). Billed − paidForVisits = outstanding, so the three money figures reconcile on one screen ($4). */
  paidForVisits: number;
  topMedicines: ALGTopMedicine[];
}
/**
 * One day at a glance. Every figure comes from the same data the register
 * and finance screens use — no separate bookkeeping: patients/visits/billed
 * from the register rows, collected from that day's payments, outstanding
 * from the day's unpaid balances, most-used medicines from that day's
 * prescriptions. Complements the Daily Register; it never replaces it.
 */
export function algDailySummary(db: ALGDb, date: string): ALGDailySummary {
  const rows = algRegisterRows(db, { from: date, to: date });
  const s = algRegisterSummary(rows);
  const collected = db.payments.filter(p => p.date === date).reduce((sum, p) => sum + p.amount, 0);
  const counts = new Map<string, ALGTopMedicine>();
  db.prescriptions.filter(r => r.date === date).forEach(r => r.medicines.forEach(m => {
    const name = String(m.name ?? '').trim();
    if (!name) return;
    const key = `${m.code ?? ''}|${name}`;
    const x = counts.get(key) ?? { name, code: String(m.code ?? ''), count: 0 };
    x.count++;
    counts.set(key, x);
  }));
  const topMedicines = [...counts.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)).slice(0, 8);
  // v2.2.19 (m17): discounts and waived fees for the day, from the same
  // visit-based finance rows — never a second count that could disagree.
  const day = algDailyFinance(db, { from: date, to: date }).find(d => d.date === date);
  return { date, patients: s.patients, visits: s.visits, newPatients: s.newPatients, billed: s.billed, collected, outstanding: s.due, discounts: day?.discounts ?? 0, waived: day?.waived ?? 0, paidForVisits: s.paid, topMedicines };
}

/* ---------- Finance ---------- */
export interface ALGLedgerRow { date: string; kind: 'charge' | 'payment'; patientId: string; patientName: string; rxNumber: string; method: string; charge: number; payment: number; note: string; balance?: number }

/** Charges (bill at the visit date) and payments, linked to patient and prescription. With a patient chosen, a running balance is added. */
export function algLedger(db: ALGDb, range: ALGRange, patientId = ''): ALGLedgerRow[] {
  const name = (id: string) => db.patients.find(p => p.id === id)?.name ?? 'Unknown';
  const rows: ALGLedgerRow[] = [];
  db.prescriptions.filter(r => !patientId || r.patientId === patientId).forEach(r => {
    const billed = algBilled(r); if (billed <= 0) return;
    rows.push({ date: r.date, kind: 'charge', patientId: r.patientId, patientName: name(r.patientId), rxNumber: r.rxNumber, method: '', charge: billed, payment: 0, note: '' });
  });
  db.payments.filter(p => !patientId || p.patientId === patientId).forEach(p => {
    const rx = db.prescriptions.find(r => r.id === p.rxId);
    rows.push({ date: p.date, kind: 'payment', patientId: p.patientId, patientName: name(p.patientId), rxNumber: rx?.rxNumber ?? '', method: p.method, charge: 0, payment: p.amount,
      note: p.migrated ? 'Carried over from old app (date = visit date)' : p.note });
  });
  rows.sort((a, b) => a.date.localeCompare(b.date) || (a.kind === b.kind ? 0 : a.kind === 'charge' ? -1 : 1));
  if (patientId) { let bal = 0; rows.forEach(r => { bal += r.charge - r.payment; r.balance = bal; }); }
  return algInRange(rows, range);
}

export interface ALGDayRow { date: string; visits: number; billed: number; collected: number; discounts: number; waived: number }
export function algDailyFinance(db: ALGDb, range: ALGRange): ALGDayRow[] {
  const m = new Map<string, ALGDayRow>();
  const get = (d: string) => { let x = m.get(d); if (!x) { x = { date: d, visits: 0, billed: 0, collected: 0, discounts: 0, waived: 0 }; m.set(d, x); } return x; };
  // v2.2.19 (m16): count VISITS, not prescriptions — an orphan prescription
  // (no visit row, e.g. from an old import) used to inflate Finance while
  // the register and daily summary (both visit-based) ignored it. A visit
  // whose prescription is missing is skipped, like the register does.
  // v2.2.19 (m17): discounts and waived fees are summed per day too, so
  // Finance can finally report what the clinic chose not to charge.
  algInRange(db.visits, range).forEach(v => {
    const rx = db.prescriptions.find(r => r.id === v.rxId);
    if (!rx) return;
    const parts = algRxMoneyParts(rx);
    const x = get(v.date);
    x.visits++; x.billed += parts.billed; x.discounts += parts.discount; x.waived += parts.waived;
  });
  algInRange(db.payments, range).forEach(p => { get(p.date).collected += p.amount; });
  return [...m.values()].sort((a, b) => b.date.localeCompare(a.date));
}
export function algByMethod(db: ALGDb, range: ALGRange): { method: string; amount: number; count: number }[] {
  const m = new Map<string, { method: string; amount: number; count: number }>();
  algInRange(db.payments, range).forEach(p => { const k = p.method || 'Other'; const x = m.get(k) ?? { method: k, amount: 0, count: 0 }; x.amount += p.amount; x.count++; m.set(k, x); });
  return [...m.values()].sort((a, b) => b.amount - a.amount);
}
export interface ALGDueRow { patientId: string; patientName: string; patientCode: string; contact: string; visits: number; due: number; oldest: string }
/** Everyone who still owes money, all time. Largest balance first. */
export function algOutstanding(db: ALGDb): ALGDueRow[] {
  const m = new Map<string, ALGDueRow>();
  db.prescriptions.forEach(r => {
    const due = Math.max(0, algBilled(r) - algRxPaid(db, r.id)); if (due <= 0) return;
    const p = db.patients.find(x => x.id === r.patientId); if (!p) return;
    const x = m.get(p.id) ?? { patientId: p.id, patientName: p.name, patientCode: p.patientCode, contact: p.contact, visits: 0, due: 0, oldest: r.date };
    x.visits++; x.due += due; if (r.date < x.oldest) x.oldest = r.date; m.set(p.id, x);
  });
  return [...m.values()].sort((a, b) => b.due - a.due);
}
export function algFinanceTotals(db: ALGDb, range: ALGRange) {
  const days = algDailyFinance(db, range);
  return { billed: days.reduce((s, d) => s + d.billed, 0), collected: days.reduce((s, d) => s + d.collected, 0), visits: days.reduce((s, d) => s + d.visits, 0),
    discounts: days.reduce((s, d) => s + d.discounts, 0), waived: days.reduce((s, d) => s + d.waived, 0),
    outstandingAll: algOutstanding(db).reduce((s, d) => s + d.due, 0) };
}

/** CSV with quotes escaped. Cells that start with = + - @ get a leading ' so spreadsheets never run them as formulas. */
export function algCsv(head: string[], rows: (string | number)[][]): string {
  const cell = (v: string | number) => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s) && typeof v === 'string') s = "'" + s; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return '\ufeff' + [head, ...rows].map(r => r.map(cell).join(',')).join('\r\n');
}
