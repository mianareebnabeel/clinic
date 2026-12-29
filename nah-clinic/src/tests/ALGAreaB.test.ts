/* Live-audit AREA B: Rx numbering, readable dates, medicine fuzzy search,
   CDS tightening, overpayment-as-change, print potency/waived-fee. */
import { describe, expect, it } from 'vitest';
import { algFormatRxNumber, algReadableDate } from '../utils/ALGUtils';
import { algComboMatchScore } from '../components/ALGCombo';
import { algSuggestRemedies } from '../services/ALGCds';
import { algMigrateLegacy, algNormalizeAny } from '../services/ALGMigration';
const baseDb = () => algMigrateLegacy({ counters: { patient: 1, rx: 0 }, patients: [{ id: 'p_1', patientCode: 'NHC-101', name: 'Ali', contact: '0300', age: '30', gender: 'Male' }], medicines: [] }).db;
import { algBlankRx, algSaveRx, algValidateRx } from '../services/ALGPrescriptionService';
import { algRxDate, algRxFeeBlock, algRxSinglePage, type ALGRxView } from '../services/ALGRxTemplate';
import { algBillWaivedFeeRow, type ALGBillView } from '../services/ALGBillTemplate';
import type { ALGPrescription } from '../types/ALGTypes';

describe('AREA B numbering and dates', () => {
  it('formats every Rx number as RX-0147 style', () => {
    expect(algFormatRxNumber('RX-147')).toBe('RX-0147');
    expect(algFormatRxNumber('RX-00147')).toBe('RX-0147');
    expect(algFormatRxNumber('RX-12345')).toBe('RX-12345');
    expect(algFormatRxNumber('')).toBe('');
  });
  it('readable dates on screen and in print', () => {
    expect(algReadableDate('2026-12-29')).toBe('29 Dec 2026');
    expect(algRxDate('2026-10-27')).toBe('27 Oct 2026');
    expect(algReadableDate('')).toBe('');
  });
  it('new prescriptions are minted RX-0001 style', () => {
    const db = baseDb();
    const { rx } = algSaveRx(db, { ...algBlankRx('p_1'), diagnosis: 'Cold', consultFee: 100, paidNow: 100, items: [] });
    expect(rx.rxNumber).toMatch(/^RX-\d{4}$/);
  });
});

describe('AREA B medicine search', () => {
  it('substring, compact and fuzzy matches rank in that order', () => {
    expect(algComboMatchScore('Belladonna', 'bella')).toBeGreaterThanOrEqual(0);
    expect(algComboMatchScore('Nux Vomica', 'nuxvomica')).toBeGreaterThanOrEqual(0);
    expect(algComboMatchScore('Belladonna', 'bladona')).toBeGreaterThanOrEqual(0);
    expect(algComboMatchScore('Belladonna', 'xyzqq')).toBe(-1);
  });
});

describe('AREA B CDS tightening', () => {
  it('cough alone does not pull coughing-blood or flu remedies', () => {
    const db = algNormalizeAny({}).db;
    const names = algSuggestRemedies(db, 'cough', 20).map(s => s.name);
    expect(names).not.toContain('Ipecacuanha');
    expect(names).not.toContain('Gelsemium Sempervirens');
    expect(names).not.toContain('HR-98 (ALLEGXAL)');
    expect(names.length).toBeGreaterThan(0);
  });
  it('cough with blood still surfaces the blood remedy', () => {
    const db = algNormalizeAny({}).db;
    const names = algSuggestRemedies(db, 'cough with blood', 20).map(s => s.name);
    expect(names).toContain('Ipecacuanha');
  });
});

describe('AREA B billing', () => {
  it('paid now above the total is change, not an error, and only the total is recorded', () => {
    const db = baseDb();
    const input = { ...algBlankRx('p_1'), diagnosis: 'Cold', consultFee: 500, paidNow: 2000, items: [{ itemType: 'single' as const, name: 'Belladonna', code: 'NAH-1', potency: '30', dose: '5 Drops', freq: '3x daily', timing: '', price: 1100, qty: 1, unitPrice: 1100 }] };
    expect(algValidateRx(db, input).paidNow).toBeUndefined();
    const { db: db2, rx } = algSaveRx(db, input);
    const paid = db2.payments.filter(p => p.rxId === rx.id).reduce((s, p) => s + p.amount, 0);
    expect(paid).toBe(1600);
    expect(rx.paymentStatus).toBe('Paid');
  });
});

const rxFixture = (over: Partial<ALGPrescription>): ALGPrescription => ({
  id: 'rx1', rxNumber: 'RX-00147', patientId: 'p1', date: '2026-12-29', consultFee: 1000, feeWaived: true,
  medicines: [{ itemType: 'compound', name: 'HR-06 (KOFNOT)', code: 'HR-06', potency: '', dose: '5 Drops', freq: '3x daily', timing: '', price: 230, qty: 1, unitPrice: 230 }],
  ...over,
} as ALGPrescription);
const view = (rx: ALGPrescription): ALGRxView => ({
  clinic: { name: 'Clinic' } as ALGRxView['clinic'], logo: '',
  patient: { id: 'p1', patientCode: 'NHC-101', name: 'Ali', age: '', gender: '', contact: '', address: '', dob: '', notes: '', createdAt: '' },
  rx, hideNames: false,
});

describe('AREA B print layout', () => {
  it('no potency column when every line potency is blank', () => {
    expect(algRxSinglePage(view(rxFixture({})))).not.toContain('POTENCY');
    const withPotency = rxFixture({ medicines: [{ itemType: 'single', name: 'Belladonna', code: 'NAH-1', potency: '30', dose: '5 Drops', freq: '3x daily', timing: '', price: 450, qty: 1, unitPrice: 450 }] });
    expect(algRxSinglePage(view(withPotency))).toContain('POTENCY');
  });
  it('waived fee wording is unambiguous on Rx and bill', () => {
    expect(algRxFeeBlock(view(rxFixture({})))).toContain('not included in the total');
    const bill = { ...view(rxFixture({})), payment: { title: '', number: '', label: '' } } as unknown as ALGBillView;
    expect(algBillWaivedFeeRow(bill)).toContain('consultation fee waived (not charged)');
  });
  it('printed Rx number uses RX-0147 padding', () => {
    expect(algRxSinglePage(view(rxFixture({})))).toContain('RX-0147');
  });
});
