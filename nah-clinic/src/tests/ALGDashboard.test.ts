import { describe, expect, it } from 'vitest';
import { algMigrateLegacy, algNormalizeAny } from '../services/ALGMigration';
import { algCheckInWalkIn, algDeleteAppt, algSaveAppt, algSetApptStatus, algValidateAppt } from '../services/ALGAppointmentService';
import { algDeleteExpense, algExpenseByCategory, algSaveExpense, algValidateExpense } from '../services/ALGExpenseService';
import { ALG_DEFAULT_WIDGETS, algApptSlices, algDashStats, algFollowupSlices, algGenderSlices, algLoadDashboardHidden, algLoadDashboardShown, algMonthlyCollected, algMonthlyExpenses, algMonthlyNewPatients, algPaymentSlices, algRecentPatients, algSaveDashboardHidden, algSaveDashboardShown, algSaveNote, algToggleHidden, algToggleShown, algWaiting, algWeeklyCollection, algYears } from '../services/ALGDashboardService';

const db0 = algMigrateLegacy({
  patients: [{ id: 'p_1', patientCode: 'NHC-101', name: 'Ali', gender: 'Male', contact: '0300111' }, { id: 'p_2', patientCode: 'NHC-102', name: 'Sara', gender: 'Female' }, { id: 'p_3', patientCode: 'NHC-103', name: 'Noor', createdAt: '2025-06-01T00:00:00.000Z' }],
  prescriptions: [
    { id: 'r1', rxNumber: 'RX-00001', patientId: 'p_1', date: '2026-01-10', consultFee: 100, paymentStatus: 'Paid', followup: '2026-02-01', followupStatus: 'Completed', medicines: [] },
    { id: 'r2', rxNumber: 'RX-00002', patientId: 'p_2', date: '2026-03-05', consultFee: 200, paymentStatus: 'Partial', paidAmount: 50, followup: '2026-03-20', medicines: [] },
    { id: 'r3', rxNumber: 'RX-00003', patientId: 'p_2', date: '2026-10-28', consultFee: 300, paymentStatus: 'Unpaid', followup: '2999-01-01', medicines: [] }],
}).db;

describe('appointments', () => {
  it('validates, saves for registered and unregistered people, and tracks status', () => {
    expect(algValidateAppt(db0, { patientId: '', name: '', phone: '', date: '2026-10-29', time: '10:00', purpose: '' })).toHaveProperty('name');
    let d = algSaveAppt(db0, { patientId: 'p_1', name: '', phone: '', date: '2026-10-29', time: '10:00', purpose: 'Checkup' });
    expect(d.appointments[0]).toMatchObject({ name: 'Ali', phone: '0300111', status: 'scheduled' });
    d = algSaveAppt(d, { patientId: '', name: 'New Person', phone: '0311123456', date: '2026-10-29', time: '09:00', purpose: '' });
    expect(d.appointments[1].patientId).toBeUndefined();
    d = algSetApptStatus(d, d.appointments[0].id, 'completed'); expect(d.appointments[0].status).toBe('completed');
    expect(algDeleteAppt(d, d.appointments[0].id).appointments).toHaveLength(1);
  });
  it('walk-ins go straight to the waiting list', () => {
    const d = algCheckInWalkIn(db0, 'p_1'); const today = d.appointments[0].date;
    expect(algWaiting(d, today)).toHaveLength(1); expect(algWaiting(d, today)[0].purpose).toBe('Walk-in');
  });
});

describe('expenses', () => {
  const i = { date: '2026-10-01', category: 'Rent', description: '', amount: '5000', method: 'Cash' };
  it('validates and totals by category', () => {
    expect(algValidateExpense({ ...i, amount: '0' })).toHaveProperty('amount'); expect(algValidateExpense({ ...i, category: ' ' })).toHaveProperty('category');
    let d = algSaveExpense(db0, i); d = algSaveExpense(d, { ...i, category: 'Utilities', amount: '1200' }); d = algSaveExpense(d, { ...i, amount: '300' });
    expect(algExpenseByCategory(d.expenses)).toEqual([{ category: 'Rent', amount: 5300, count: 2 }, { category: 'Utilities', amount: 1200, count: 1 }]);
    expect(algDeleteExpense(d, d.expenses[0].id).expenses).toHaveLength(2);
  });
});

describe('dashboard numbers', () => {
  it('stats are computed from the data', () => {
    expect(algDashStats(db0, '2026-10-29')).toMatchObject({ patients: 3, visits: 3, followUpsDue: 1, receivables: 450 });   // r2 follow-up overdue; 150 + 300 owed
  });
  it('monthly series and slices add up', () => {
    expect(algMonthlyNewPatients(db0, 2026)[0]).toBe(1); expect(algMonthlyNewPatients(db0, 2026).reduce((a, b) => a + b, 0)).toBe(2);   // Noor has no visit and joined in 2025
    expect(algMonthlyCollected(db0, 2026)[2]).toBe(50); expect(algMonthlyExpenses(algSaveExpense(db0, { date: '2026-05-03', category: 'Rent', description: '', amount: '10', method: 'Cash' }), 2026)[4]).toBe(10);
    expect(algPaymentSlices(db0, 2026).map(s => s.value)).toEqual([1, 1, 1]);
    expect(algFollowupSlices(db0, '2026-10-29').map(s => s.value)).toEqual([1, 1, 1]);
    expect(algGenderSlices(db0).map(s => s.value)).toEqual([1, 1, 1]);
    expect(algApptSlices(db0, 2026).every(s => s.value === 0)).toBe(true);
  });
  it('recent patients, years, note and widget toggles', () => {
    expect(algRecentPatients(db0, 2)).toHaveLength(2); expect(algYears(db0, 2026)).toContain(2026);
    expect(algSaveNote(db0, 'Order drops').dashNote?.text).toBe('Order drops');
    // v2.2.19 (m30): widget visibility is per-device (localStorage), not a synced setting.
    expect(algToggleHidden([], 'growth')).toEqual(['growth']);
    expect(algToggleHidden(['growth'], 'growth')).toEqual([]);
    const mem = new Map<string, string>();
    const storage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v); }, removeItem: (k: string) => { mem.delete(k); }, clear: () => mem.clear(), key: () => null, length: 0 } as Storage;
    expect(algLoadDashboardHidden(storage, ['growth'])).toEqual(['growth']); // seeds once from the old synced setting
    algSaveDashboardHidden(storage, ['growth', 'notes']);
    expect(algLoadDashboardHidden(storage, [])).toEqual(['growth', 'notes']); // the saved local list wins over the seed
  });
  it('simple dashboard default and checklist persistence (v2.2.53)', () => {
    const mem = new Map<string, string>();
    const storage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v); }, removeItem: (k: string) => { mem.delete(k); }, clear: () => mem.clear(), key: () => null, length: 0 } as Storage;
    expect(ALG_DEFAULT_WIDGETS).toEqual(['appointments', 'collection', 'notes']);
    expect(algLoadDashboardShown(storage)).toEqual(ALG_DEFAULT_WIDGETS); // fresh device: simple only
    expect(algLoadDashboardShown(undefined)).toEqual(ALG_DEFAULT_WIDGETS);
    const next = algToggleShown(ALG_DEFAULT_WIDGETS, 'waiting');
    algSaveDashboardShown(storage, next);
    expect(algLoadDashboardShown(storage)).toEqual(next); // checklist choice persists
    expect(algToggleShown(next, 'waiting')).toEqual(ALG_DEFAULT_WIDGETS);
    algSaveDashboardShown(storage, ['waiting', 'not-a-widget']);
    expect(algLoadDashboardShown(storage)).toEqual(['waiting']); // unknown ids dropped
  });
  it('old dashboard state resets once to simple, then choices persist (v2.2.53)', () => {
    // Areeb's phone, 2026-12-28: pre-fix hidden list + a cluttered v2
    // shown list must NOT keep Year/New-items/Today's-visits on screen.
    const mem = new Map<string, string>([
      ['nahClinicDashboardHidden_v1', JSON.stringify([])],
      ['nahClinicDashboardShown_v2', JSON.stringify(['appointments', 'collection', 'notes', 'lowStock', 'today', 'payments', 'waiting'])],
    ]);
    const storage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v); }, removeItem: (k: string) => { mem.delete(k); }, clear: () => mem.clear(), key: () => null, length: 0 } as Storage;
    expect(algLoadDashboardShown(storage)).toEqual(ALG_DEFAULT_WIDGETS);
    expect(mem.has('nahClinicDashboardHidden_v1')).toBe(false);
    expect(mem.has('nahClinicDashboardShown_v2')).toBe(false);
    // After the one-time reset, a ticked feature persists across loads.
    algSaveDashboardShown(storage, [...ALG_DEFAULT_WIDGETS, 'waiting']);
    expect(algLoadDashboardShown(storage)).toEqual([...ALG_DEFAULT_WIDGETS, 'waiting']);
    // Corrupt v3 value also falls back to simple instead of clutter.
    mem.set('nahClinicDashboardShown_v3', 'not json');
    expect(algLoadDashboardShown(storage)).toEqual(ALG_DEFAULT_WIDGETS);
  });
  it('collection this week counts elapsed days only, vs the same days last week', () => {
    // 2026-12-28 is a Monday; week = 28 Dec 2026 to 3 Jan 2027.
    const d = { ...db0, payments: [
      { id: 'x1', date: '2026-12-28', amount: 1000 }, { id: 'x2', date: '2026-12-30', amount: 500 },
      { id: 'x3', date: '2027-01-03', amount: 250 }, { id: 'x4', date: '2026-12-22', amount: 1000 },
      { id: 'x5', date: '2026-12-20', amount: 9999 }, { id: 'x6', date: '2026-12-21', amount: 400 },
    ] } as typeof db0;
    const w = algWeeklyCollection(d, '2026-12-28');
    expect(w.days.map(x => x.amount)).toEqual([1000, 0, 500, 0, 0, 0, 250]);
    expect(w.days[0].isToday).toBe(true);
    // Monday only: future days (500 + 250) do not count, and last week is
    // Monday 21 Dec only (400), not the whole week.
    expect(w.elapsedDays).toBe(1);
    expect(w.total).toBe(1000); expect(w.lastWeekTotal).toBe(400); expect(w.changePct).toBe(150);
    expect(algWeeklyCollection(db0, '2026-12-28').changePct).toBeNull();
  });
  it('older saved data gets empty appointments and expenses', () => {
    const old = algNormalizeAny({ dbVersion: 4, patients: [], prescriptions: [], medicines: [], compounds: [], visits: [], payments: [], counters: { patient: 0, rx: 0, singleCode: 100, comboCode: 200 } }).db;
    expect(old.appointments).toEqual([]); expect(old.expenses).toEqual([]);
  });
  it('older saved data is upgraded to v6 with empty stock', () => {
    const old = algNormalizeAny({ dbVersion: 4, patients: [], prescriptions: [], medicines: [{ id: 'm1', name: 'Arnica Montana', code: 'NAH-101' }], compounds: [], visits: [], payments: [], counters: { patient: 0, rx: 0, singleCode: 100, comboCode: 200 } }).db;
    expect(old.dbVersion).toBe(6);
    expect(old.medicines[0]).toMatchObject({ code: 'NAH-101', stockQty: 0, reorderLevel: 0 });
    expect(old.stockMovements).toEqual([]);
  });
});
