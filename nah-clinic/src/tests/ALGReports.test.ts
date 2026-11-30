import { describe, expect, it } from 'vitest';
import { algMigrateLegacy } from '../services/ALGMigration';
import { algAddPayment } from '../services/ALGPatientService';
import { algByMethod, algCsv, algDailyFinance, algFinanceTotals, algLedger, algOutstanding, algRegisterRows, algRegisterSummary } from '../services/ALGReportService';
import { algBuildFinancePdf } from '../services/ALGFinancePdf';

const all = { from: '', to: '' };
const db0 = algMigrateLegacy({
  patients: [{ id: 'p_1', patientCode: 'NHC-101', name: 'Ali', contact: '0300' }, { id: 'p_2', patientCode: 'NHC-102', name: 'Sara', contact: '0311' }],
  prescriptions: [
    { id: 'r1', rxNumber: 'RX-00001', patientId: 'p_1', date: '2026-10-01', consultFee: 100, paymentStatus: 'Paid', diagnosis: 'Cold', medicines: [{ itemType: 'single', name: 'Belladonna', price: 150 }] },
    { id: 'r2', rxNumber: 'RX-00002', patientId: 'p_1', date: '2026-10-10', consultFee: 100, paymentStatus: 'Partial', paidAmount: 40, medicines: [] },
    { id: 'r3', rxNumber: 'RX-00003', patientId: 'p_2', date: '2026-10-10', consultFee: 200, paymentStatus: 'Unpaid', complaint: 'Headache', medicines: [] },
  ],
}).db;

describe('daily register', () => {
  it('filters by date and searches name, diagnosis, medicine, Rx no.', () => {
    expect(algRegisterRows(db0, { from: '2026-10-10', to: '2026-10-10' })).toHaveLength(2);
    expect(algRegisterRows(db0, all, 'sara')).toHaveLength(1); expect(algRegisterRows(db0, all, 'belladonna')).toHaveLength(1);
    expect(algRegisterRows(db0, all, 'headache')[0].patientName).toBe('Sara'); expect(algRegisterRows(db0, all, 'rx-00002')).toHaveLength(1);
  });
  it('marks first visits and totals correctly', () => {
    const s = algRegisterSummary(algRegisterRows(db0, all));
    expect(s).toMatchObject({ visits: 3, patients: 2, newPatients: 2, billed: 550, paid: 290, due: 260 });
  });
});

describe('finance', () => {
  it('totals match billed, collected and outstanding', () => {
    const t = algFinanceTotals(db0, all); expect(t).toMatchObject({ billed: 550, collected: 290, visits: 3, outstandingAll: 260 });
  });
  it('partial payments reduce the balance accurately and appear in the ledger', () => {
    const db = algAddPayment(db0, 'r2', 60, 'Bank transfer', '2026-10-12');
    expect(algOutstanding(db).find(o => o.patientId === 'p_1')).toBeUndefined();
    const led = algLedger(db, all, 'p_1'); expect(led[led.length - 1].balance).toBe(0);
    expect(algByMethod(db, all).find(m => m.method === 'Bank transfer')!.amount).toBe(60);
  });
  it('ledger rows link patient and prescription and respect the date range', () => {
    const led = algLedger(db0, { from: '2026-10-10', to: '2026-10-10' });
    expect(led.every(r => r.date === '2026-10-10')).toBe(true); expect(led.some(r => r.rxNumber === 'RX-00003' && r.patientName === 'Sara')).toBe(true);
  });
  it('daily rows add up', () => { expect(algDailyFinance(db0, all).reduce((s, d) => s + d.billed, 0)).toBe(550); });
  it('outstanding is biggest first', () => { expect(algOutstanding(db0).map(o => o.patientName)).toEqual(['Sara', 'Ali']); });
  it('CSV escapes quotes/commas and neutralises formulas', () => {
    const c = algCsv(['a', 'b'], [['=HYPERLINK("x")', 'x, "y"'], [5, '-1+2']]);
    expect(c).toContain("'=HYPERLINK"); expect(c).toContain('"x, ""y"""'); expect(c).toContain("'-1+2"); expect(c).toContain('\r\n5,');
  });
  it('builds an A4 report', () => { expect(Math.round(algBuildFinancePdf(db0, all).internal.pageSize.getWidth())).toBe(210); });
});
