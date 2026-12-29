import { describe, expect, it } from 'vitest';
import { algMigrateLegacy } from '../services/ALGMigration';
import { ALG_WAIVED_FEE_LABEL, algDiscountAmount, algGrandTotal } from '../services/ALGDiscount';
import { algBlankRx, algInputTotal, algRxToInput, algSaveRx, algValidateRx } from '../services/ALGPrescriptionService';
import { algAddPayment } from '../services/ALGPatientService';
import { algDailyFinance, algDailySummary, algRegisterRows } from '../services/ALGReportService';
import { ALG_RX_PRINT_DEFAULTS, algEllipsize, algRxDiscountRow, algRxOverflowDetails, algRxRows, algRxSinglePage, algRxPrintedTotalAmount, algRxTotalRow, algTextFits, type ALGRxView } from '../services/ALGRxTemplate';
import { algBillDiscountRow, algBillRows, algBillSinglePage, algBillTotal, algResolvePayment, type ALGBillView } from '../services/ALGBillTemplate';
import { algBuildBpReportPdf, algBuildSugarReportPdf } from '../services/ALGMonitorPdf';
import { ALG_CLINIC_DEFAULTS } from '../services/ALGClinicInfo';
import type { ALGPatient, ALGPrescription, ALGRxItem } from '../types/ALGTypes';

/*
 * v2.2.18 — Worker 2 (money + PDFs). Regression tests from the pre-launch
 * audit (2026-11-13): C2, P1–P5, $1–$7. P4 (diet flow) and P5 (diet date) need
 * a real DOM, so they are verified headless, not here; P3's margin check is
 * headless too (pdftotext -bbox) — the tests here prove the notes are no
 * longer cut at 48 chars.
 */

const base = algMigrateLegacy({
  counters: { patient: 1, rx: 0 },
  patients: [{ id: 'p_1', patientCode: 'NHC-101', name: 'Ali', contact: '0300', age: '30', gender: 'Male' }],
  medicines: [{ name: 'Arnica Montana', price: 200 }],
}).db;

const item = (name: string, price: number, extra: Partial<ALGRxItem> = {}): ALGRxItem =>
  ({ itemType: 'single', name, price, ...extra });
const input = (items: ALGRxItem[] = [item('Arnica Montana', 200)], consultFee = 100) =>
  ({ ...algBlankRx('p_1'), diagnosis: 'Back pain', consultFee, paidNow: 0, items });

const patient: ALGPatient = { id: 'p_1', patientCode: 'NHC-101', name: 'Muhammad Areeb Nabeel', age: '22', gender: 'Male', contact: '03285993502', address: '', dob: '', notes: '', createdAt: '' };
const rxView = (rx: ALGPrescription, over: Partial<ALGRxView> = {}): ALGRxView => ({ clinic: ALG_CLINIC_DEFAULTS, logo: '', patient, rx, hideNames: false, ...over });
const billView = (rx: ALGPrescription): ALGBillView => ({ clinic: ALG_CLINIC_DEFAULTS, logo: '', patient, rx, payment: algResolvePayment(), qr: '' });
const rxOf = (medicines: ALGRxItem[], over: Partial<ALGPrescription> = {}): ALGPrescription =>
  ({ id: 'r1', rxNumber: 'RX-00042', patientId: 'p_1', date: '2026-11-13', consultFee: 500, showPrice: true, medicines, ...over });

describe('$1 — negative line prices are rejected', () => {
  it('a negative medicine price fails validation (fee, discount and paidNow already had this check)', () => {
    expect(algValidateRx(base, input([item('Arnica Montana', -500)], 500)).items).toBeDefined();
    expect(algValidateRx(base, input([item('Arnica Montana', -500)], 500)).items).toMatch(/cannot be negative/);
  });
  it('saving a visit with a negative line price throws instead of wiping out the fee', () => {
    expect(() => algSaveRx(base, input([item('Arnica Montana', -500)], 500))).toThrow(/cannot be negative/);
  });
  it('a zero price is still allowed (a free medicine is not a negative one)', () => {
    expect(algValidateRx(base, input([item('Arnica Montana', 0)], 500)).items).toBeUndefined();
  });
});

describe('$2 — a percent discount applies only to money actually charged', () => {
  it('the audit case: medicines 1,000 + fee 500 waived + 10% → discount Rs 100, total Rs 900', () => {
    expect(algDiscountAmount({ type: 'percent', value: 10 }, 1500, 500)).toBe(100);
    expect(algGrandTotal(1500, { type: 'percent', value: 10 }, 500)).toBe(900);
    const i = { ...input([item('Arnica Montana', 1000)], 500), feeWaived: true, discount: { type: 'percent' as const, value: 10 } };
    expect(algInputTotal(i)).toBe(900);
    const { rx } = algSaveRx(base, i);
    expect(algBillTotal(rx)).toBe(900);
  });
  it('a flat discount is capped at the charged amount too', () => {
    expect(algDiscountAmount({ type: 'flat', value: 1200 }, 1500, 500)).toBe(1000);
    expect(algGrandTotal(1500, { type: 'flat', value: 1200 }, 500)).toBe(0);
  });
  it('without a waived fee nothing changes (percent still on the subtotal)', () => {
    expect(algDiscountAmount({ type: 'percent', value: 10 }, 1500)).toBe(150);
    expect(algGrandTotal(1500, { type: 'percent', value: 10 })).toBe(1350);
  });
  it('the printed discount rows use the charged base on both documents', () => {
    expect(algRxDiscountRow({ type: 'percent', value: 10 }, 1500, true, ALG_RX_PRINT_DEFAULTS, 500)).toContain('- Rs. 100.00');
    const rx = rxOf([item('Arnica Montana', 1000)], { feeWaived: true, discount: { type: 'percent', value: 10 } });
    expect(algBillDiscountRow(billView(rx))).toContain('- Rs. 100.00');
    expect(algRxSinglePage(rxView(rx))).toContain('- Rs. 100.00');
    expect(algBillSinglePage(billView(rx))).toContain('- Rs. 100.00');
  });
});

describe('$3 — grand totals are whole rupees', () => {
  it('the audit case: medicines 1,055 + fee 500, 10% off → Rs 1,400 (was Rs 1,399.50)', () => {
    expect(algGrandTotal(1555, { type: 'percent', value: 10 })).toBe(1400);
    const i = { ...input([item('Arnica Montana', 1055)], 500), discount: { type: 'percent' as const, value: 10 } };
    expect(algInputTotal(i)).toBe(1400);
  });
  it('every totals path agrees on the rounded total, and the displayed amount is payable', () => {
    const i = { ...input([item('Arnica Montana', 1055)], 500), discount: { type: 'percent' as const, value: 10 } };
    const { db, rx } = algSaveRx(base, i);
    expect(algBillTotal(rx)).toBe(1400);
    expect(algRxPrintedTotalAmount([{ html: '', price: 1055 }], 500, true, { type: 'percent', value: 10 })).toBe(1400);
    expect(algRegisterRows(db, { from: rx.date, to: rx.date })[0].billed).toBe(1400);
    expect(algDailyFinance(db, { from: rx.date, to: rx.date })[0].billed).toBe(1400);
    expect(algDailySummary(db, rx.date).billed).toBe(1400);
    // Paying the displayed Rs 1,400 used to throw "more than the balance due (Rs 1400)".
    const paid = algAddPayment(db, rx.id, 1400, 'Cash');
    expect(paid.payments).toHaveLength(1);
    expect(() => algAddPayment(db, rx.id, 1401, 'Cash')).toThrow();
  });
  it('the worst-case prescription total prints as whole rupees (Rs. 3,942.00, not Rs. 3,942.45)', () => {
    const worst = rxOf([
      item('Rauwolfia Serpentina', 1500, { potency: '10M', dose: '5 Drops', freq: '2 doses in 3 days', timing: 'Empty stomach' }),
      item('HR-100 (TEETHING AID)', 230, { potency: 'CM', dose: '10 Drops', freq: 'Once every 2 weeks', timing: 'With water' }),
      item('Arsenicum Album', 450, { potency: '200', dose: '2 Tablets', freq: '3x daily', timing: 'Before meal' }),
      item('Nux Vomica', 250, { potency: '30', dose: '5 Drops', freq: '4x daily', timing: 'After meal' }),
      item('Sulphur', 1250.5, { potency: '1M', dose: '1 Spoon', freq: 'Once a week', timing: 'Empty stomach' }),
      item('Calcarea Carbonica', 200, { potency: '6X', dose: '3 Tablets', freq: 'Every 2 hours', timing: 'With water' }),
    ], { discount: { type: 'percent', value: 10 } });
    const h = algRxSinglePage(rxView(worst));
    expect(h).toContain('Rs. 3,942.00');
    expect(h).not.toContain('3,942.45');
    expect(algBillTotal(worst)).toBe(3942);
  });
  it('halves round up (Math.round) and whole totals are untouched', () => {
    expect(algGrandTotal(100.5, undefined)).toBe(101);
    expect(algGrandTotal(100.4, undefined)).toBe(100);
    expect(algGrandTotal(1200, { type: 'flat', value: 200 })).toBe(1000);
  });
});

describe('$4 — daily summary reconciles: billed − paid for this day’s visits = outstanding', () => {
  // The audit scenario: 10 Nov visit (1,500) paid in full on 11 Nov; 11 Nov visit (1,500) unpaid.
  const db4 = (() => {
    const d0 = algMigrateLegacy({
      patients: [{ id: 'p_1', patientCode: 'NHC-101', name: 'Ali', contact: '0300' }],
      prescriptions: [
        { id: 'r1', rxNumber: 'RX-00001', patientId: 'p_1', date: '2026-11-10', consultFee: 500, paymentStatus: 'Unpaid', medicines: [{ itemType: 'single', name: 'Belladonna', price: 1000 }] },
        { id: 'r2', rxNumber: 'RX-00002', patientId: 'p_1', date: '2026-11-11', consultFee: 500, paymentStatus: 'Unpaid', medicines: [{ itemType: 'single', name: 'Belladonna', price: 1000 }] },
      ],
    }).db;
    return algAddPayment(d0, 'r1', 1500, 'Cash', '2026-11-11');
  })();

  it('10 Nov: billed 1,500, collected 0, paid for the day’s visits 1,500, outstanding 0', () => {
    const s = algDailySummary(db4, '2026-11-10');
    expect(s).toMatchObject({ billed: 1500, collected: 0, paidForVisits: 1500, outstanding: 0 });
    expect(s.billed - s.paidForVisits).toBe(s.outstanding);
  });
  it('11 Nov: billed 1,500, collected 1,500 (for the older visit), paid 0, outstanding 1,500', () => {
    const s = algDailySummary(db4, '2026-11-11');
    expect(s).toMatchObject({ billed: 1500, collected: 1500, paidForVisits: 0, outstanding: 1500 });
    expect(s.billed - s.paidForVisits).toBe(s.outstanding);
  });
});

describe('$5 — hiding the fee line keeps the Rx arithmetic explainable', () => {
  const noFeeLine = { ...ALG_RX_PRINT_DEFAULTS, feeLine: false };
  it('fee line off + fee charged: the total says it includes the consultation fee', () => {
    const h = algRxSinglePage(rxView(rxOf([item('Arnica Montana', 1000)]), { rxPrint: noFeeLine }));
    expect(h).toContain('Total (includes consultation fee)');
    expect(h).toContain('Rs. 1,500.00');
    expect(h).not.toContain('CONSULTATION FEE');
  });
  it('fee line off + fee waived: no waived-fee row, plain Total (the total includes no fee)', () => {
    const h = algRxSinglePage(rxView(rxOf([item('Arnica Montana', 1000)], { feeWaived: true }), { rxPrint: noFeeLine }));
    expect(h).not.toContain(ALG_WAIVED_FEE_LABEL);
    expect(h).not.toContain('includes consultation fee');
    expect(h).toContain('Rs. 1,000.00'); // medicines only — the visible rows now sum to the total
  });
  it('fee line on: the label stays plain Total and the waived state shows in the fee block, not in the table (v2.2.28)', () => {
    const h = algRxSinglePage(rxView(rxOf([item('Arnica Montana', 1000)], { feeWaived: true })));
    expect(h).toContain('>Total<');
    expect(h).not.toContain('includes consultation fee');
    expect(h).not.toContain(ALG_WAIVED_FEE_LABEL);
    expect(h).toContain('Fee waived — Rs. 500.00 not charged and not included in the total.');
    expect(algRxTotalRow(1500, true, ALG_RX_PRINT_DEFAULTS, false)).toContain('>Total<');
    expect(algRxTotalRow(1500, true, ALG_RX_PRINT_DEFAULTS, true)).toContain('Total (includes consultation fee)');
  });
});

describe('$6 — a negative legacy fee cannot make the Rx total differ from the bill/register total', () => {
  // Fee −200, medicines 1,000: the bill/register used to say 800 while the Rx said 1,000.
  const neg = rxOf([item('Arnica Montana', 1000)], { consultFee: -200 });
  const db6 = algMigrateLegacy({
    patients: [{ id: 'p_1', patientCode: 'NHC-101', name: 'Ali', contact: '0300' }],
    prescriptions: [{ id: 'r1', rxNumber: 'RX-00001', patientId: 'p_1', date: '2026-11-13', consultFee: -200, paymentStatus: 'Unpaid', medicines: [{ itemType: 'single', name: 'Arnica Montana', price: 1000 }] }],
  }).db;
  it('bill, Rx, register and finance all agree on Rs 1,000', () => {
    expect(algBillTotal(neg)).toBe(1000);
    expect(algRxPrintedTotalAmount([{ html: '', price: 1000 }], -200, true)).toBe(1000);
    expect(algRegisterRows(db6, { from: '2026-11-13', to: '2026-11-13' })[0].billed).toBe(1000);
    expect(algDailyFinance(db6, { from: '2026-11-13', to: '2026-11-13' })[0].billed).toBe(1000);
    expect(algDailySummary(db6, '2026-11-13').billed).toBe(1000);
  });
  it('the printed bill never shows a total below its visible items', () => {
    const h = algBillSinglePage(billView(neg));
    expect(h).toContain('Rs. 1,000.00');
    expect(h).not.toContain('Rs. 800.00');
  });
});

describe('$7 — edit-visit shows the live paid amount (auto + fixed payments)', () => {
  // Visit billed 1,500 with a Rs 500 payment recorded on the patient profile (non-auto).
  const setup = () => {
    const { db, rx } = algSaveRx(base, input([item('Arnica Montana', 1000)], 500));
    return { db: algAddPayment(db, rx.id, 500, 'Cash'), rx };
  };
  it('algRxToInput reports paidNow = 500, not 0', () => {
    const { db, rx } = setup();
    expect(algRxToInput(db, rx).paidNow).toBe(500);
  });
  it('saving an untouched edit changes nothing (no double-counted payment)', () => {
    const { db, rx } = setup();
    const { db: db2, rx: rx2 } = algSaveRx(db, algRxToInput(db, rx), rx.id);
    expect(db2.payments.filter(p => p.rxId === rx.id)).toHaveLength(1);
    expect(db2.payments.filter(p => p.rxId === rx.id)[0].amount).toBe(500);
    expect(rx2.paidAmount).toBe(500);
    expect(rx2.paymentStatus).toBe('Partial');
  });
  it('raising paidNow to 700 records only the extra 200 as the auto payment', () => {
    const { db, rx } = setup();
    const { db: db2, rx: rx2 } = algSaveRx(db, { ...algRxToInput(db, rx), paidNow: 700 }, rx.id);
    const pays = db2.payments.filter(p => p.rxId === rx.id);
    expect(pays.reduce((s, p) => s + p.amount, 0)).toBe(700);
    expect(pays.filter(p => p.auto).map(p => p.amount)).toEqual([200]);
    expect(rx2.paidAmount).toBe(700);
  });
  it('paidNow cannot drop below the fixed payments; above the bill total is change to return', () => {
    const { db, rx } = setup();
    const edit = algRxToInput(db, rx);
    expect(algValidateRx(db, { ...edit, paidNow: 400 }, rx.id).paidNow).toBeDefined();
    expect(algValidateRx(db, { ...edit, paidNow: 1600 }, rx.id).paidNow).toBeUndefined();
    expect(algValidateRx(db, { ...edit, paidNow: 500 }, rx.id).paidNow).toBeUndefined();
    expect(algValidateRx(db, { ...edit, paidNow: 1500 }, rx.id).paidNow).toBeUndefined();
  });
  it('a new visit is unchanged: paidNow is the payment recorded now', () => {
    const { db, rx } = algSaveRx(base, { ...input([item('Arnica Montana', 1000)], 500), paidNow: 200 });
    expect(db.payments.filter(p => p.rxId === rx.id).map(p => p.amount)).toEqual([200]);
    expect(rx.paidAmount).toBe(200);
  });
});

describe('C2 — an unmapped custom frequency appears in full on the printed Rx', () => {
  const unmapped = rxOf([item('Arnica Montana', 450, { code: 'NAH-101', potency: '200', dose: '5 Drops', freq: 'every 6 hours on alternate days', timing: 'Before meal' })]);
  it('the full frequency prints in the FULL DOSE DETAILS block below the table', () => {
    const det = algRxOverflowDetails(rxView(unmapped));
    expect(det).toContain('FULL DOSE DETAILS');
    expect(det).toContain('every 6 hours on alternate days · Before meal');
    expect(det).toContain('5 Drops');
    expect(algRxSinglePage(rxView(unmapped))).toContain('every 6 hours on alternate days · Before meal');
  });
  it('the table cell itself is ellipsized (with a real …) and the row stays one line', () => {
    const h = algRxRows(rxView(unmapped))[0].html;
    expect(h).toContain('…');
    expect(h).not.toContain('every 6 hours on alternate days · Before meal');
    expect(h.match(/<tr>/g)).toHaveLength(1);
    expect(h).not.toContain('<div');
  });
  it('the details block respects the codes-only privacy mode', () => {
    const det = algRxOverflowDetails(rxView(unmapped, { hideNames: true }));
    expect(det).toContain('NAH-101');
    expect(det).not.toContain('Arnica Montana');
  });
  it('no details block when the frequency column is toggled off (the user chose not to print it)', () => {
    const v = rxView(unmapped, { rxPrint: { ...ALG_RX_PRINT_DEFAULTS, freqCol: false } });
    expect(algRxOverflowDetails(v)).toBe('');
  });
});

describe('P1 — ordinary mapped frequencies that overflow the column are printed in full', () => {
  const worst = rxOf([
    item('Rauwolfia Serpentina', 1500, { potency: '10M', dose: '5 Drops', freq: '2 doses in 3 days', timing: 'Empty stomach' }),
    item('HR-100 (TEETHING AID)', 230, { potency: 'CM', dose: '10 Drops', freq: 'Once every 2 weeks', timing: 'With water' }),
    item('Arsenicum Album', 450, { potency: '200', dose: '2 Tablets', freq: '3x daily', timing: 'Before meal' }),
    item('Nux Vomica', 250, { potency: '30', dose: '5 Drops', freq: '4x daily', timing: 'After meal' }),
    item('Sulphur', 1250, { potency: '1M', dose: '1 Spoon', freq: 'Once a week', timing: 'Empty stomach' }),
    item('Calcarea Carbonica', 200, { potency: '6X', dose: '3 Tablets', freq: 'Every 2 hours', timing: 'With water' }),
  ]);
  it('every overflowing frequency + timing appears in full in the details block', () => {
    const det = algRxOverflowDetails(rxView(worst));
    expect(det).toContain('2 doses in 3 days · Empty stomach');
    expect(det).toContain('Once every 2 weeks · With water');
    expect(det).toContain('Once a week · Empty stomach');
    expect(det).toContain('Every 2 hours · With water');
  });
  it('an ordinary fitting frequency needs no details block', () => {
    // v2.2.29: FREQUENCY is 110px (it funds the widened "Sr. No." column).
    // The common timed string '3x daily · Before meal' still fits in
    // production — it measures ~97px in a real browser against 106px of
    // usable width — but the test-time estimate (0.5/char) calls it 120px,
    // so the boundary case here is the plain frequency; the timed string's
    // fit is verified headlessly (real canvas measurement), not by estimate.
    const plain = rxOf([item('Arnica Montana', 450, { potency: '200', dose: '5 Drops', freq: '3x daily', timing: '' })]);
    expect(algRxOverflowDetails(rxView(plain))).toBe('');
    expect(algRxRows(rxView(plain))[0].html).toContain('>3x daily<');
  });
});

describe('P2 — the … ellipsis is part of the string, so it survives into the PDF', () => {
  it('algEllipsize leaves fitting text alone and ends overflowing text with …', () => {
    expect(algEllipsize('Short', 100, 10)).toBe('Short');
    expect(algEllipsize('', 100, 10)).toBe('');
    const long = algEllipsize('Rauwolfia Serpentina Longname Test Medicine', 154, 10.5, true);
    expect(long.endsWith('…')).toBe(true);
    expect(long.length).toBeLessThan('Rauwolfia Serpentina Longname Test Medicine'.length);
    expect(algTextFits(long, 154, 10.5, true)).toBe(true);
  });
  it('a long medicine name is ellipsized in the Rx row', () => {
    const h = algRxRows(rxView(rxOf([item('Rauwolfia Serpentina Longname Test Medicine', 1500, { potency: '10M', dose: '5 Drops', freq: '3x daily', timing: 'Before meal' })])))[0].html;
    expect(h).toContain('…');
    expect(h).not.toContain('Rauwolfia Serpentina Longname Test Medicine');
  });
  it('a long item name is ellipsized in the bill row', () => {
    const h = algBillRows(billView(rxOf([item('Rauwolfia Serpentina Longname Test Medicine Extra Strength Formula', 1500)])))[0].html;
    expect(h).toContain('…');
    expect(h).not.toContain('Rauwolfia Serpentina Longname Test Medicine Extra Strength Formula');
  });
  it('short names are untouched on both documents', () => {
    // v2.2.29: the frequency here is the plain '3x daily' — the timed
    // '3x daily · Before meal' still fits in production (97px real vs
    // 106px usable) but the test-time estimate calls it 120px, so it no
    // longer serves as a no-ellipsis fixture in unit tests (see the P1
    // note above; the timed string is verified headlessly instead).
    const h = algRxRows(rxView(rxOf([item('Arnica Montana', 450, { potency: '200', dose: '5 Drops', freq: '3x daily', timing: '' })])))[0].html;
    expect(h).toContain('>Arnica Montana<');
    expect(h).not.toContain('…');
    const b = algBillRows(billView(rxOf([item('Arnica Montana', 450)])))[0].html;
    expect(b).toContain('>Arnica Montana<');
    expect(b).not.toContain('…');
  });
});

describe('P3 — BP/sugar report notes are wrapped, never cut at 48 chars', () => {
  const bpNote = 'Felt dizzy after climbing stairs in the morning, rested for half an hour then felt better and normal again';
  const sugarNote = 'Ate a large dinner with sweets at a wedding function late at night before this reading was taken';
  const pdfText = (doc: { output: (type: 'arraybuffer') => ArrayBuffer }): string =>
    Buffer.from(doc.output('arraybuffer')).toString('latin1');
  it('the full BP note prints (the tail past 48 chars used to be lost)', () => {
    const list = Array.from({ length: 60 }, (_, i) => ({
      id: `bp${i}`, patientId: 'p_1', date: `2026-08-${String(15 + (i % 16)).padStart(2, '0')}`, time: '08:00', slot: 'morning',
      systolic: 120, diastolic: 80, pulse: 70, note: i === 10 ? bpNote : '', createdAt: '',
    }));
    const text = pdfText(algBuildBpReportPdf(patient, list as never, { from: '2026-08-15', to: '2026-10-13' }));
    // Single words: the note wraps across lines, so only whole words are contiguous in the PDF.
    expect(text).toContain('dizzy');
    expect(text).toContain('better');
    expect(text).toContain('again');
  });
  it('the full sugar note prints (it used to run off the page edge)', () => {
    const list = Array.from({ length: 60 }, (_, i) => ({
      id: `su${i}`, patientId: 'p_1', date: `2026-08-${String(15 + (i % 16)).padStart(2, '0')}`, time: '07:30', slot: 'Fasting',
      context: 'fasting', value: 110, unit: 'mg/dL' as const, note: i === 20 ? sugarNote : '', createdAt: '',
    }));
    const text = pdfText(algBuildSugarReportPdf(patient, list as never, { from: '2026-08-15', to: '2026-10-13' }, 'mg/dL'));
    expect(text).toContain('wedding');
    expect(text).toContain('function');
    expect(text).toContain('taken');
  });
});
