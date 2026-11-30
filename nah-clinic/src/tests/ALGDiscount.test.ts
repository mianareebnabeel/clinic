import { describe, expect, it } from 'vitest';
import { algMigrateLegacy, algRxBilled } from '../services/ALGMigration';
import { algBlankRx, algInputSubtotal, algInputTotal, algRxToInput, algSaveRx, algValidateRx } from '../services/ALGPrescriptionService';
import { algDiscountAmount, algDiscountLabel, algGrandTotal, algResolveDiscount } from '../services/ALGDiscount';
import { algBillSinglePage, algBillTotal, algResolvePayment, type ALGBillView } from '../services/ALGBillTemplate';
import { algRxSinglePage, algRxPrintedTotalAmount, type ALGRxView } from '../services/ALGRxTemplate';
import { ALG_CLINIC_DEFAULTS } from '../services/ALGClinicInfo';

const base = algMigrateLegacy({
  counters: { patient: 1, rx: 0 },
  patients: [{ id: 'p_1', patientCode: 'NHC-101', name: 'Ali', contact: '0300', age: '30', gender: 'Male' }],
  medicines: [{ name: 'Arnica Montana', price: 200 }],
}).db;

/** One medicine (Rs 200) + consultation fee (Rs 100) = subtotal Rs 300. */
const input = () => ({ ...algBlankRx('p_1'), diagnosis: 'Back pain', consultFee: 100, paidNow: 0,
  items: [{ itemType: 'single' as const, name: 'Arnica Montana', code: 'NAH-101', dose: '5 Drops', freq: '3x daily', price: 200 }] });

describe('discount math — one rule everywhere', () => {
  it('flat discount subtracts the Rs amount', () => {
    expect(algDiscountAmount({ type: 'flat', value: 200 }, 1200)).toBe(200);
    expect(algGrandTotal(1200, { type: 'flat', value: 200 })).toBe(1000);
  });
  it('percent discount is a share of the subtotal', () => {
    expect(algDiscountAmount({ type: 'percent', value: 10 }, 1200)).toBe(120);
    expect(algGrandTotal(1200, { type: 'percent', value: 10 })).toBe(1080);
    expect(algGrandTotal(1200, { type: 'percent', value: 25 })).toBe(900);
  });
  it('percent over 100 is clamped — grand total 0, never negative', () => {
    expect(algDiscountAmount({ type: 'percent', value: 150 }, 1200)).toBe(1200);
    expect(algGrandTotal(1200, { type: 'percent', value: 150 })).toBe(0);
    expect(algResolveDiscount({ type: 'percent', value: 150 })).toEqual({ type: 'percent', value: 100 });
  });
  it('flat above the subtotal is clamped at the subtotal', () => {
    expect(algDiscountAmount({ type: 'flat', value: 2000 }, 1200)).toBe(1200);
    expect(algGrandTotal(1200, { type: 'flat', value: 2000 })).toBe(0);
  });
  it('no discount leaves totals unchanged (old records have no discount field)', () => {
    expect(algDiscountAmount(undefined, 1200)).toBe(0);
    expect(algGrandTotal(1200, undefined)).toBe(1200);
    expect(algGrandTotal(1200, { type: 'flat', value: 0 })).toBe(1200);
    expect(algResolveDiscount(undefined)).toEqual({ type: 'flat', value: 0 });
    expect(algDiscountAmount({ type: 'flat', value: -50 }, 1200)).toBe(0);
  });
  it('labels name the percentage, plain "Discount" for flat', () => {
    expect(algDiscountLabel({ type: 'percent', value: 10 })).toBe('Discount (10%)');
    expect(algDiscountLabel({ type: 'flat', value: 200 })).toBe('Discount');
  });
});

describe('discount validation + saving', () => {
  it('a negative discount and a percent over 100 are rejected', () => {
    expect(algValidateRx(base, { ...input(), discount: { type: 'flat', value: -10 } }).discount).toBeDefined();
    expect(algValidateRx(base, { ...input(), discount: { type: 'percent', value: 101 } }).discount).toBeDefined();
    expect(algValidateRx(base, { ...input(), discount: { type: 'percent', value: 100 } }).discount).toBeUndefined();
  });
  it('a flat discount above the subtotal is allowed — it is clamped, not rejected', () => {
    expect(algValidateRx(base, { ...input(), discount: { type: 'flat', value: 2000 } }).discount).toBeUndefined();
  });
  it('the discount is stored on the prescription and round-trips through edit', () => {
    const { db, rx } = algSaveRx(base, { ...input(), discount: { type: 'percent', value: 10 } });
    expect(rx.discount).toEqual({ type: 'percent', value: 10 });
    expect(algRxToInput(db, rx).discount).toEqual({ type: 'percent', value: 10 });
    expect(algBlankRx('p_1').discount).toEqual({ type: 'flat', value: 0 });
  });
  it('payment status is judged against the grand total, not the subtotal', () => {
    const { rx } = algSaveRx(base, { ...input(), discount: { type: 'flat', value: 100 }, paidNow: 200 });
    expect(rx.paymentStatus).toBe('Paid'); // grand total is Rs 200
  });
});

describe('discounted totals are consistent everywhere', () => {
  it('form total, billed total and bill total all use the grand total', () => {
    const flat = { ...input(), discount: { type: 'flat' as const, value: 50 } };
    expect(algInputSubtotal(flat)).toBe(300);
    expect(algInputTotal(flat)).toBe(250);
    const { rx } = algSaveRx(base, flat);
    expect(algRxBilled(rx)).toBe(250);
    expect(algBillTotal(rx)).toBe(250);
  });
  it('an old prescription without a discount is unchanged', () => {
    const { rx } = algSaveRx(base, input());
    expect(algRxBilled({ ...rx, discount: undefined })).toBe(300);
    expect(algBillTotal({ ...rx, discount: undefined })).toBe(300);
  });
  it('the Rx template total helper applies the discount', () => {
    const rows = [{ html: '', price: 200 }];
    expect(algRxPrintedTotalAmount(rows, 100, true)).toBe(300);
    expect(algRxPrintedTotalAmount(rows, 100, true, { type: 'percent', value: 10 })).toBe(270);
    expect(algRxPrintedTotalAmount(rows, 100, false, { type: 'percent', value: 10 })).toBe(0);
  });
});

describe('discount row on the prescription and the bill', () => {
  const { db, rx } = algSaveRx(base, { ...input(), discount: { type: 'percent', value: 10 } });
  const rxView = (r: typeof rx): ALGRxView => ({ clinic: ALG_CLINIC_DEFAULTS, logo: '', patient: db.patients[0], rx: r, hideNames: false });
  const billView = (r: typeof rx): ALGBillView => ({ clinic: ALG_CLINIC_DEFAULTS, logo: '', patient: db.patients[0], rx: r, payment: algResolvePayment(), qr: '' });

  it('the prescription shows the discount row and the grand total', () => {
    const h = algRxSinglePage(rxView(rx));
    expect(h).toContain('Discount (10%)');
    expect(h).toContain('- Rs. 30.00');
    expect(h).toContain('Rs. 270.00');
  });
  it('a flat discount shows a plain Discount row', () => {
    const { rx: flat } = algSaveRx(base, { ...input(), discount: { type: 'flat', value: 50 } });
    const h = algRxSinglePage(rxView(flat));
    expect(h).toContain('Discount');
    expect(h).not.toContain('Discount (');
    expect(h).toContain('- Rs. 50.00');
    expect(h).toContain('Rs. 250.00');
  });
  it('no discount means no discount row anywhere', () => {
    const { rx: plain } = algSaveRx(base, input());
    expect(algRxSinglePage(rxView(plain))).not.toContain('Discount');
    expect(algBillSinglePage(billView(plain))).not.toContain('Discount');
  });
  it('the bill shows the discount row and the grand total', () => {
    const h = algBillSinglePage(billView(rx));
    expect(h).toContain('Discount (10%)');
    expect(h).toContain('- Rs. 30.00');
    expect(h).toContain('Rs. 270.00');
    expect(algBillTotal(rx)).toBe(270);
  });
});
