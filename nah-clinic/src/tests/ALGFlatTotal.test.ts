import { describe, expect, it } from 'vitest';
import { algMigrateLegacy, algRxBilled } from '../services/ALGMigration';
import { ALG_DEFAULT_CONSULT_FEE, algBlankRx, algDivideTotal, algInputSubtotal, algInputTotal, algRxToInput, algSaveRx } from '../services/ALGPrescriptionService';
import { ALG_WAIVED_FEE_LABEL, algGrandTotal, algWaivedFeeAmount } from '../services/ALGDiscount';
import { algBillSinglePage, algBillTotal, algResolvePayment, type ALGBillView } from '../services/ALGBillTemplate';
import { algRxSinglePage, algRxPrintedTotalAmount, type ALGRxView } from '../services/ALGRxTemplate';
import { ALG_CLINIC_DEFAULTS } from '../services/ALGClinicInfo';
import type { ALGRxItem } from '../types/ALGTypes';

const base = algMigrateLegacy({
  counters: { patient: 1, rx: 0 },
  patients: [{ id: 'p_1', patientCode: 'NHC-101', name: 'Ali', contact: '0300', age: '30', gender: 'Male' }],
  medicines: [{ name: 'Arnica Montana', price: 200 }],
}).db;

/** One medicine (Rs 200) + consultation fee (Rs 100) = subtotal Rs 300. */
const input = () => ({ ...algBlankRx('p_1'), diagnosis: 'Back pain', consultFee: 100, paidNow: 0,
  items: [{ itemType: 'single' as const, name: 'Arnica Montana', code: 'NAH-101', dose: '5 Drops', freq: '3x daily', price: 200 }] });

const item = (name: string, price: number): ALGRxItem => ({ itemType: 'single', name, price });

describe('flat total division — proportional to each line price, with rounded amounts', () => {
  it('divides in proportion to the current prices and sums exactly to the total', () => {
    const lines = [item('A', 450), item('B', 450), item('C', 200)];
    const r = algDivideTotal(lines, 6000);
    expect(r.error).toBeUndefined();
    expect(r.items.map(i => i.price)).toEqual([2500, 2450, 1050]);
    expect(r.items.reduce((s, i) => s + Number(i.price), 0)).toBe(6000);
  });
  it('the last line takes the exact remainder — the sum is always exact', () => {
    const lines = [item('A', 100), item('B', 100), item('C', 100)];
    const r = algDivideTotal(lines, 1000);
    expect(r.items.map(i => i.price)).toEqual([300, 350, 350]);
    expect(r.items.reduce((s, i) => s + Number(i.price), 0)).toBe(1000);
    const odd = algDivideTotal([item('A', 7), item('B', 3)], 999);
    expect(odd.items.reduce((s, i) => s + Number(i.price), 0)).toBe(999);
    expect(odd.items[0].price).toBe(700);
    expect(odd.items[1].price).toBe(299);
  });
  it('rounds to clean amounts: first line to the nearest 100, the rest to the nearest 50', () => {
    expect(algDivideTotal([item('A', 450), item('B', 250)], 1000).items.map(i => i.price)).toEqual([600, 400]); // ratio 9:5
    expect(algDivideTotal([item('A', 300), item('B', 200)], 1000).items.map(i => i.price)).toEqual([600, 400]); // ratio 3:2
    expect(algDivideTotal([item('A', 400), item('B', 300)], 1050).items.map(i => i.price)).toEqual([600, 450]); // ratio 4:3
    expect(algDivideTotal([item('A', 450), item('B', 450)], 1554).items.map(i => i.price)).toEqual([800, 754]); // equal prices, ugly total
    expect(algDivideTotal([item('A', 450), item('B', 450), item('C', 200)], 6000).items.map(i => i.price)).toEqual([2500, 2450, 1050]);
  });
  it('never produces a negative or zero line, and the sum is always exact', () => {
    const totals = [100, 150, 250, 500, 999, 1000, 1050, 1554, 6000, 16000];
    const weightSets = [[450, 250], [450, 450, 200], [100, 100, 100], [7, 3], [1, 1], [1, 1, 1, 1], [1500, 250, 200], [5, 95]];
    for (const t of totals) for (const ws of weightSets) {
      const lines = ws.map((w, k) => item(`M${k}`, w));
      const r = algDivideTotal(lines, t);
      expect(r.error).toBeUndefined();
      expect(r.items.reduce((s, i) => s + Number(i.price), 0)).toBe(t);
      r.items.forEach(i => { expect(Number(i.price)).toBeGreaterThan(0); expect(Number(i.price)).toBeLessThanOrEqual(t); });
    }
  });
  it('a tiny total (under Rs 100) falls back to the exact proportional split', () => {
    expect(algDivideTotal([item('A', 1), item('B', 1)], 50).items.map(i => i.price)).toEqual([25, 25]);
    expect(algDivideTotal([item('A', 2), item('B', 1)], 99).items.map(i => i.price)).toEqual([66, 33]);
    const r = algDivideTotal([item('A', 1), item('B', 1), item('C', 1)], 99);
    expect(r.items.reduce((s, i) => s + Number(i.price), 0)).toBe(99);
  });
  it('a single medicine gets the whole amount', () => {
    const r = algDivideTotal([item('A', 450)], 16000);
    expect(r.error).toBeUndefined();
    expect(r.items.map(i => i.price)).toEqual([16000]);
  });
  it('lines priced at 0 split equally', () => {
    const r = algDivideTotal([item('A', 0), item('B', 0), item('C', 0)], 6000);
    expect(r.items.map(i => i.price)).toEqual([2000, 2000, 2000]);
    const odd = algDivideTotal([item('A', 0), item('B', 0), item('C', 0)], 1000);
    expect(odd.items.map(i => i.price)).toEqual([300, 350, 350]);
  });
  it('no medicines and a zero/negative total are errors, and the items are untouched', () => {
    expect(algDivideTotal([], 6000).error).toBe('Add medicines first.');
    expect(algDivideTotal([item('A', 450)], 0).error).toBeDefined();
    expect(algDivideTotal([item('A', 450)], -100).error).toBeDefined();
    const lines = [item('A', 450)];
    expect(algDivideTotal(lines, 0).items).toEqual(lines);
  });
  it('division does not mutate the original items', () => {
    const lines = [item('A', 450), item('B', 250)];
    algDivideTotal(lines, 1000);
    expect(lines.map(i => i.price)).toEqual([450, 250]);
  });
});

describe('flat total division — unit prices stay consistent (v2.2.50, item 2)', () => {
  // The builder shows "qty × Rs unit = total". Divide used to change only
  // the total, leaving the ORIGINAL unit price on screen ("1 × Rs 500 =
  // Rs 800" — the clinic PC screenshot). Every divided line must now
  // satisfy algLineTotal(qty, unitPrice) === price.
  const priced = (name: string, qty: number, unitPrice: number): ALGRxItem =>
    ({ itemType: 'single', name, qty, unitPrice, price: qty * unitPrice });
  const consistent = (items: ALGRxItem[]) => items.forEach(i => {
    expect(i.unitPrice).toBeDefined();
    expect(Math.round((i.qty ?? 1) * Number(i.unitPrice))).toBe(i.price);
  });

  it('the clinic-PC case: 1 × 500 and 1 × 450 divided over Rs 1500 read 1 × 800 and 1 × 700', () => {
    const r = algDivideTotal([priced('Rhus Toxicodendron', 1, 500), priced('Carbo Vegetabilis', 1, 450)], 1500);
    expect(r.items.map(i => i.price)).toEqual([800, 700]);
    expect(r.items.map(i => i.unitPrice)).toEqual([800, 700]);
    consistent(r.items);
  });
  it('a tablet line (qty 20) gets a per-tablet unit price that reproduces its divided total', () => {
    const r = algDivideTotal([priced('Tablets', 20, 10), priced('Drops', 1, 450)], 1000);
    consistent(r.items);
    expect(r.items.reduce((s, i) => s + Number(i.price), 0)).toBe(1000);
  });
  it('the single-medicine branch sets the unit price too', () => {
    const r = algDivideTotal([priced('A', 2, 450)], 1000);
    expect(r.items[0].price).toBe(1000);
    expect(r.items[0].unitPrice).toBe(500);
    consistent(r.items);
  });
  it('the single-active-line branch zeroes the other lines consistently', () => {
    const r = algDivideTotal([priced('A', 1, 0), priced('B', 1, 450)], 600);
    expect(r.items.map(i => i.price)).toEqual([0, 600]);
    expect(r.items.map(i => i.unitPrice)).toEqual([0, 600]);
    consistent(r.items);
  });
  it('an awkward split (Rs 100 over qty 3) still multiplies back exactly', () => {
    const r = algDivideTotal([priced('A', 3, 30), priced('B', 1, 10)], 100);
    consistent(r.items);
    expect(r.items.reduce((s, i) => s + Number(i.price), 0)).toBe(100);
  });
  it('every line of every sweep stays consistent, whatever the quantities', () => {
    const totals = [100, 999, 1000, 1554, 6000];
    const qtySets = [[1, 1], [20, 1], [3, 2, 1], [1, 20, 5], [2, 2]];
    for (const t of totals) for (const qs of qtySets) {
      const lines = qs.map((q, k) => priced(`M${k}`, q, 100 + k * 150));
      const r = algDivideTotal(lines, t);
      expect(r.error).toBeUndefined();
      expect(r.items.reduce((s, i) => s + Number(i.price), 0)).toBe(t);
      consistent(r.items);
    }
  });
  it('old lines without qty/unit divide as 1 × the new price', () => {
    const r = algDivideTotal([item('A', 450), item('B', 450)], 1000);
    expect(r.items.map(i => i.unitPrice)).toEqual([500, 500]);
    consistent(r.items);
  });
});

describe('consultation fee default Rs 500', () => {
  it('every new prescription defaults to Rs 500', () => {
    expect(ALG_DEFAULT_CONSULT_FEE).toBe(500);
    expect(algBlankRx('p_1').consultFee).toBe(500);
    expect(algBlankRx('p_1').feeWaived).toBe(false);
  });
  it('a saved new prescription keeps the Rs 500 fee unless the visit changed it', () => {
    const { rx } = algSaveRx(base, { ...input(), consultFee: 500 });
    expect(rx.consultFee).toBe(500);
    const changed = algSaveRx(base, { ...input(), consultFee: 1000 });
    expect(changed.rx.consultFee).toBe(1000);
  });
  it('an old prescription keeps its saved fee when edited', () => {
    const { db, rx } = algSaveRx(base, input());
    expect(algRxToInput(db, rx).consultFee).toBe(100);
    expect(algRxToInput(db, rx).feeWaived).toBe(false);
  });
});

describe('waived consultation fee', () => {
  it('waiving subtracts the fee from the grand total everywhere', () => {
    const waived = { ...input(), feeWaived: true };
    expect(algInputSubtotal(waived)).toBe(300);
    expect(algInputTotal(waived)).toBe(200);
    expect(algGrandTotal(300, undefined, algWaivedFeeAmount(true, 100))).toBe(200);
    const { rx } = algSaveRx(base, waived);
    expect(rx.feeWaived).toBe(true);
    expect(algRxBilled(rx)).toBe(200);
    expect(algBillTotal(rx)).toBe(200);
    expect(algRxPrintedTotalAmount([{ html: '', price: 200 }], 100, true, undefined, true)).toBe(200);
  });
  it('a waived fee and a user discount both apply — subtotal minus discount minus fee', () => {
    const both = { ...input(), feeWaived: true, discount: { type: 'flat' as const, value: 50 } };
    expect(algInputTotal(both)).toBe(150); // 300 − 50 − 100
    const { rx } = algSaveRx(base, both);
    expect(algRxBilled(rx)).toBe(150);
    expect(algBillTotal(rx)).toBe(150);
  });
  it('a percent discount is computed on what is charged, not on the waived fee (v2.2.18 $2 — was 170 under the old percent-on-subtotal rule)', () => {
    const both = { ...input(), feeWaived: true, discount: { type: 'percent' as const, value: 10 } };
    expect(algInputTotal(both)).toBe(180); // 300 − 20 (10% of the Rs 200 charged) − 100
  });
  it('the waived fee never makes a total negative', () => {
    expect(algGrandTotal(300, { type: 'flat', value: 250 }, 100)).toBe(0);
    expect(algWaivedFeeAmount(true, 0)).toBe(0);
    expect(algWaivedFeeAmount(false, 500)).toBe(0);
    expect(algWaivedFeeAmount(undefined, 500)).toBe(0);
  });
  it('the waived flag is stored and round-trips through edit', () => {
    const { db, rx } = algSaveRx(base, { ...input(), feeWaived: true });
    expect(algRxToInput(db, rx).feeWaived).toBe(true);
    const { rx: plain } = algSaveRx(base, input());
    expect(plain.feeWaived).toBe(false);
  });
  it('an old prescription without the flag is unchanged (fee charged)', () => {
    const { rx } = algSaveRx(base, input());
    expect(algRxBilled({ ...rx, feeWaived: undefined })).toBe(300);
    expect(algBillTotal({ ...rx, feeWaived: undefined })).toBe(300);
  });
});

describe('waived-fee row on the prescription and the bill', () => {
  const { db, rx } = algSaveRx(base, { ...input(), feeWaived: true });
  const rxView = (r: typeof rx): ALGRxView => ({ clinic: ALG_CLINIC_DEFAULTS, logo: '', patient: db.patients[0], rx: r, hideNames: false });
  const billView = (r: typeof rx): ALGBillView => ({ clinic: ALG_CLINIC_DEFAULTS, logo: '', patient: db.patients[0], rx: r, payment: algResolvePayment(), qr: '' });

  it('the prescription shows the fee block with "Not charged" and NO waived-fee row in the table (v2.2.28)', () => {
    const h = algRxSinglePage(rxView(rx));
    expect(h).toContain('CONSULTATION FEE');
    expect(h).toContain('Fee waived — Rs. 100.00 not charged and not included in the total.');
    expect(h).not.toContain(ALG_WAIVED_FEE_LABEL);
    expect(h).not.toContain('- Rs. 100.00');
    expect(h).toContain('Rs. 200.00');
  });
  it('a charged fee shows no waived row', () => {
    const { rx: plain } = algSaveRx(base, input());
    expect(algRxSinglePage(rxView(plain))).not.toContain(ALG_WAIVED_FEE_LABEL);
    expect(algBillSinglePage(billView(plain))).not.toContain(ALG_WAIVED_FEE_LABEL);
  });
  it('waived fee plus user discount: the bill shows BOTH rows, the prescription only the Discount row + the "Not charged" fee block (v2.2.28)', () => {
    const { rx: both } = algSaveRx(base, { ...input(), feeWaived: true, discount: { type: 'flat', value: 50 } });
    const bill = algBillSinglePage(billView(both));
    expect(bill).toContain('Discount');
    expect(bill).toContain('Less: consultation fee waived (not charged)');
    expect(bill).toContain('- Rs. 50.00');
    expect(bill).toContain('- Rs. 100.00');
    expect(bill).toContain('Rs. 150.00');
    const h = algRxSinglePage(rxView(both));
    expect(h).toContain('Discount');
    expect(h).not.toContain(ALG_WAIVED_FEE_LABEL);
    expect(h).toContain('- Rs. 50.00');
    expect(h).not.toContain('- Rs. 100.00');
    expect(h).toContain('Fee waived — Rs. 100.00 not charged and not included in the total.');
    expect(h).toContain('Rs. 150.00');
  });
  it('the bill shows the waived-fee row and the grand total', () => {
    const h = algBillSinglePage(billView(rx));
    expect(h).toContain('Consultation fee');
    expect(h).toContain('Less: consultation fee waived (not charged)');
    expect(h).toContain('- Rs. 100.00');
    expect(h).toContain('Rs. 200.00');
  });
});
