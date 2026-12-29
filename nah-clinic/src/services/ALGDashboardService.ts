import type { ALGDb } from '../types/ALGTypes';
import { algOutstanding, algRegisterRows } from './ALGReportService';
import { algRxBilled } from './ALGMigration';
import { algRxPaid } from './ALGPatientService';
import { algApptsOn } from './ALGAppointmentService';
import { algLowStockItems } from './ALGInventoryService';

export { algInventorySlices } from './ALGInventoryService';

/* Customize checklist (v2.2.52): every dashboard feature that can be
   ticked on or off, in plain names. The dashboard DEFAULT is the simple
   set only — today's appointments, collection this week, reminder and
   notes, and the four stat cards. Everything else stays hidden until
   the user ticks it here. */
export const ALG_WIDGETS: { id: string; label: string }[] = [
  { id: 'appointments', label: "Today's appointments" },
  { id: 'collection', label: 'Collection this week' },
  { id: 'notes', label: 'Reminder and notes' },
  { id: 'lowStock', label: 'New items required card' },
  { id: 'waiting', label: 'Patient waiting list' },
  { id: 'today', label: "Today's visits" },
  { id: 'followupList', label: 'Follow-ups due list' },
  { id: 'dailySummary', label: "Today's summary" },
  { id: 'newpatients', label: 'New patient list' },
  { id: 'payments', label: 'Payment status chart' },
  { id: 'followups', label: 'Follow-up overview chart' },
  { id: 'apptOverview', label: 'Appointment overview chart' },
  { id: 'gender', label: 'Patients by gender chart' },
  { id: 'inventory', label: 'Inventory overview chart' },
  { id: 'growth', label: 'Patient growth chart' },
  { id: 'cashflow', label: 'Cash flow chart' },
  { id: 'expenses', label: 'Expense chart' },
];
/** The simple default dashboard (approved preview): nothing else shows until ticked. */
export const ALG_DEFAULT_WIDGETS: string[] = ['appointments', 'collection', 'notes'];
/** Widgets whose figures depend on the Year selector; the selector only appears when one of these is shown. */
export const ALG_YEAR_WIDGETS: string[] = ['payments', 'apptOverview', 'growth', 'cashflow', 'expenses'];
export const ALG_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function algDashStats(db: ALGDb, today: string) {
  return {
    patients: db.patients.length, visits: db.visits.length,
    followUpsDue: db.prescriptions.filter(r => r.followup && r.followupStatus !== 'Completed' && r.followup <= today).length,
    receivables: algOutstanding(db).reduce((s, d) => s + d.due, 0),
    lowStock: algLowStockItems(db).length,
  };
}
export const algTodayVisits = (db: ALGDb, today: string) => algRegisterRows(db, { from: today, to: today });
export const algTodayAppts = (db: ALGDb, today: string) => algApptsOn(db, today);
export const algWaiting = (db: ALGDb, today: string) => algApptsOn(db, today).filter(a => a.status === 'checked-in');

/** Day a patient joined: first visit, otherwise when the profile was created. */
export function algRegDate(db: ALGDb, patientId: string): string {
  const v = db.visits.filter(x => x.patientId === patientId).map(x => x.date).sort()[0];
  const p = db.patients.find(x => x.id === patientId);
  return v ?? (p?.createdAt || '').slice(0, 10);
}
export function algRecentPatients(db: ALGDb, n = 8) {
  return db.patients.map(p => ({ p, date: algRegDate(db, p.id) })).sort((a, b) => b.date.localeCompare(a.date)).slice(0, n);
}
const month = (iso: string, year: number) => (iso.startsWith(String(year)) ? parseInt(iso.slice(5, 7), 10) - 1 : -1);
function bucket(items: { date: string; v: number }[], year: number): number[] {
  const out = Array(12).fill(0); items.forEach(i => { const m = month(i.date, year); if (m >= 0) out[m] += i.v; }); return out;
}
export const algMonthlyNewPatients = (db: ALGDb, year: number) => bucket(db.patients.map(p => ({ date: algRegDate(db, p.id), v: 1 })), year);
export const algMonthlyCollected = (db: ALGDb, year: number) => bucket(db.payments.map(p => ({ date: p.date, v: p.amount })), year);
export const algMonthlyExpenses = (db: ALGDb, year: number) => bucket(db.expenses.map(e => ({ date: e.date, v: e.amount })), year);
export function algYears(db: ALGDb, current: number): number[] {
  const ys = new Set<number>([current]);
  [...db.visits.map(v => v.date), ...db.payments.map(p => p.date), ...db.expenses.map(e => e.date), ...db.patients.map(p => algRegDate(db, p.id))].forEach(d => { const y = parseInt(d.slice(0, 4), 10); if (y > 1999) ys.add(y); });
  return [...ys].sort((a, b) => b - a);
}

export interface ALGSlice { label: string; value: number; color: string }
export function algPaymentSlices(db: ALGDb, year: number): ALGSlice[] {
  let paid = 0, partial = 0, unpaid = 0;
  db.prescriptions.filter(r => r.date.startsWith(String(year))).forEach(r => { const b = algRxBilled(r), p = algRxPaid(db, r.id); if (b <= 0 || p >= b) paid++; else if (p > 0) partial++; else unpaid++; });
  return [{ label: 'Paid', value: paid, color: 'var(--alg-c-green)' }, { label: 'Partial', value: partial, color: 'var(--alg-c-gold)' }, { label: 'Unpaid', value: unpaid, color: 'var(--alg-c-red)' }];
}
/* ---------- Follow-ups due (v2.2.15) ---------- */
export interface ALGFollowupDue { rxId: string; patientId: string; patientName: string; patientCode: string; contact: string; followup: string; rxNumber: string; visitDate: string }
export interface ALGFollowupGroups { overdue: ALGFollowupDue[]; today: ALGFollowupDue[]; upcoming: ALGFollowupDue[] }

/**
 * Patients whose follow-up date is overdue, today, or in the next 7 days.
 * Completed follow-ups are excluded. Overdue first (oldest first), then
 * today, then upcoming (soonest first). Nothing is sent automatically —
 * the user taps to remind on WhatsApp.
 */
export function algFollowupsDue(db: ALGDb, today: string): ALGFollowupGroups {
  const plus7 = (() => { const d = new Date(`${today}T12:00`); d.setDate(d.getDate() + 7); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })();
  const out: ALGFollowupGroups = { overdue: [], today: [], upcoming: [] };
  db.prescriptions.forEach(r => {
    if (!r.followup || r.followupStatus === 'Completed' || r.followup > plus7) return;
    const p = db.patients.find(x => x.id === r.patientId);
    if (!p) return;
    const row: ALGFollowupDue = { rxId: r.id, patientId: p.id, patientName: p.name, patientCode: p.patientCode, contact: p.contact, followup: r.followup, rxNumber: r.rxNumber, visitDate: r.date };
    if (r.followup < today) out.overdue.push(row);
    else if (r.followup === today) out.today.push(row);
    else out.upcoming.push(row);
  });
  out.overdue.sort((a, b) => a.followup.localeCompare(b.followup));
  out.upcoming.sort((a, b) => a.followup.localeCompare(b.followup));
  return out;
}

export function algFollowupSlices(db: ALGDb, today: string): ALGSlice[] {
  const l = db.prescriptions.filter(r => r.followup);
  const done = l.filter(r => r.followupStatus === 'Completed').length;
  const over = l.filter(r => r.followupStatus !== 'Completed' && (r.followup as string) < today).length;
  return [{ label: 'Completed', value: done, color: 'var(--alg-c-green)' }, { label: 'Pending', value: l.length - done - over, color: 'var(--alg-c-blue)' }, { label: 'Overdue', value: over, color: 'var(--alg-c-red)' }];
}
export function algApptSlices(db: ALGDb, year: number): ALGSlice[] {
  const l = db.appointments.filter(a => a.date.startsWith(String(year)));
  const n = (s: string) => l.filter(a => a.status === s).length;
  return [{ label: 'Completed', value: n('completed'), color: 'var(--alg-c-green)' }, { label: 'Scheduled', value: n('scheduled'), color: 'var(--alg-c-blue)' }, { label: 'Checked in', value: n('checked-in'), color: 'var(--alg-c-gold)' },
    { label: 'Cancelled', value: n('cancelled'), color: 'var(--alg-c-red)' }, { label: 'No show', value: n('no-show'), color: 'var(--alg-c-grey)' }];
}
export function algGenderSlices(db: ALGDb): ALGSlice[] {
  const g = (x: string) => db.patients.filter(p => p.gender.toLowerCase() === x).length;
  const known = g('male') + g('female');
  return [{ label: 'Male', value: g('male'), color: 'var(--alg-c-blue)' }, { label: 'Female', value: g('female'), color: 'var(--alg-c-gold)' }, { label: 'Not set', value: db.patients.length - known, color: 'var(--alg-c-grey2)' }];
}
export function algSaveNote(db: ALGDb, text: string): ALGDb { return { ...db, dashNote: { text, updatedAt: new Date().toISOString() } }; }

/* ---------- Collection this week (v2.2.52, simple dashboard) ---------- */
export interface ALGWeekCollection {
  days: { label: string; date: string; amount: number; isToday: boolean }[];
  /** Days of this week that have arrived so far, today included. */
  elapsedDays: number;
  /** Collected on the elapsed days only; future days never count. */
  total: number;
  /** Collected on the same weekdays last week, for a fair comparison. */
  lastWeekTotal: number;
  /** Percent change vs the same days last week; null when those days collected nothing. */
  changePct: number | null;
}
const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
/** Money collected each day of the current week (Monday to Sunday), with the same week before it for comparison. */
export function algWeeklyCollection(db: ALGDb, today: string): ALGWeekCollection {
  const base = new Date(`${today}T12:00:00`);
  const monday = new Date(base); monday.setDate(base.getDate() - ((base.getDay() + 6) % 7));
  const byDate = new Map<string, number>();
  db.payments.forEach(p => byDate.set(p.date, (byDate.get(p.date) ?? 0) + p.amount));
  const labels = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
  const days = labels.map((label, i) => {
    const d = new Date(monday); d.setDate(monday.getDate() + i);
    const date = isoDay(d);
    return { label, date, amount: byDate.get(date) ?? 0, isToday: date === today };
  });
  /* Live-audit Area A: only elapsed days count, and last week is
     compared over the same weekdays, so a Monday is never judged
     against a full week. */
  const elapsedDays = days.filter(d => d.date <= today).length;
  let lastWeekTotal = 0;
  for (let i = 0; i < elapsedDays; i++) { const d = new Date(monday); d.setDate(monday.getDate() - 7 + i); lastWeekTotal += byDate.get(isoDay(d)) ?? 0; }
  const total = days.slice(0, elapsedDays).reduce((s, d) => s + d.amount, 0);
  return { days, elapsedDays, total, lastWeekTotal, changePct: lastWeekTotal > 0 ? Math.round(((total - lastWeekTotal) / lastWeekTotal) * 100) : null };
}

/**
 * Dashboard widget visibility is a PER-DEVICE preference (v2.2.19, m30): it
 * used to live in db.settings, so hiding a widget on the phone hid it on the
 * PC too. It now lives in this device's localStorage only (like the theme)
 * and never syncs. The old synced `settings.dashboardHidden` is stripped by
 * the shell at boot (ALGApp) after the Dashboard seeds from it once.
 */
export const ALG_DASHBOARD_HIDDEN_KEY = 'nahClinicDashboardHidden_v1';
/**
 * v2.2.52: the checklist now stores which widgets are SHOWN, under a new
 * key. Devices upgrading from the old hidden-list start once from the
 * simple default dashboard (Areeb's instruction, 2026-12-28); after
 * that, their checklist choices persist on this device.
 */
export const ALG_DASHBOARD_SHOWN_KEY = 'nahClinicDashboardShown_v3';
/** Pre-v3 dashboard keys: read never, removed on the one-time simple reset. */
export const ALG_DASHBOARD_LEGACY_KEYS = ['nahClinicDashboardHidden_v1', 'nahClinicDashboardShown_v2'];

/** Widgets shown on this device; the simple default until the user changes the checklist.
 *  v2.2.53: the stored value is versioned ({ v: 3, shown }). ANY older
 *  state — the pre-v2.2.52 hidden list, or a v2 shown list a device
 *  picked up before the simple default existed — is ignored exactly
 *  once: the device lands on the simple dashboard, the old keys are
 *  removed, and from then on checklist choices persist. (Real-testing
 *  audit 2026-12-28: Areeb's phone still showed Year selector, New
 *  items card and Today's visits after the v2.2.52 fix.) */
export function algLoadDashboardShown(storage: Storage | undefined): string[] {
  if (!storage) return [...ALG_DEFAULT_WIDGETS];
  try {
    const raw = storage.getItem(ALG_DASHBOARD_SHOWN_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.v === 3 && Array.isArray(parsed.shown)) {
        return parsed.shown.filter((x: unknown) => typeof x === 'string' && ALG_WIDGETS.some(w => w.id === x));
      }
    }
  } catch { /* fall through to the one-time simple reset */ }
  algSaveDashboardShown(storage, [...ALG_DEFAULT_WIDGETS]);
  try { ALG_DASHBOARD_LEGACY_KEYS.forEach(k => storage.removeItem(k)); } catch { /* ignore */ }
  return [...ALG_DEFAULT_WIDGETS];
}

/** Persists the shown widget ids on this device, versioned. Never throws. */
export function algSaveDashboardShown(storage: Storage | undefined, shown: string[]): void {
  if (!storage) return;
  try { storage.setItem(ALG_DASHBOARD_SHOWN_KEY, JSON.stringify({ v: 3, shown })); } catch { /* keep in-memory state */ }
}

/** Toggles one widget id in a shown list (pure, unit-testable). */
export function algToggleShown(shown: string[], id: string): string[] {
  return shown.includes(id) ? shown.filter(x => x !== id) : [...shown, id];
}

/** This device's storage for per-device preferences — undefined outside a browser (node tests, SSR). */
export function algLocalStorage(): Storage | undefined {
  try { return typeof localStorage !== 'undefined' ? localStorage : undefined; } catch { return undefined; }
}

/** The hidden widget ids on this device. Seeds once from the old synced setting (v2.2.18 and earlier) so an upgrade keeps the user's layout. */
export function algLoadDashboardHidden(storage: Storage | undefined, seedFromSettings?: string[]): string[] {
  if (!storage) return Array.isArray(seedFromSettings) ? [...seedFromSettings] : [];
  try {
    const raw = storage.getItem(ALG_DASHBOARD_HIDDEN_KEY);
    if (raw) { const parsed = JSON.parse(raw); if (Array.isArray(parsed)) return parsed.filter(x => typeof x === 'string'); }
  } catch { /* fall through to the seed */ }
  return Array.isArray(seedFromSettings) ? [...seedFromSettings] : [];
}

/** Persists the hidden widget ids on this device. Never throws — a preference that fails to save is not worth crashing over. */
export function algSaveDashboardHidden(storage: Storage | undefined, hidden: string[]): void {
  if (!storage) return;
  try { storage.setItem(ALG_DASHBOARD_HIDDEN_KEY, JSON.stringify(hidden)); } catch { /* keep the in-memory state; it just won't survive a reload */ }
}

/** Toggles one widget id in a hidden list (pure, so it is unit-testable). */
export function algToggleHidden(hidden: string[], id: string): string[] {
  return hidden.includes(id) ? hidden.filter(x => x !== id) : [...hidden, id];
}
