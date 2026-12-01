import { describe, expect, it } from 'vitest';
import {
  ALG_RX_PRINT_DEFAULTS, algRxFeeBlock, algRxMedLayout, algRxSinglePage, algRxTableOpen, algTextWidthPx,
  type ALGRxView,
} from '../services/ALGRxTemplate';
import { algDoubleSidedRxView } from '../services/ALGRxPdf';
import { ALG_PAYMENT_DEFAULTS, algBillSinglePage, type ALGBillView } from '../services/ALGBillTemplate';
import { ALG_CLINIC_DEFAULTS } from '../services/ALGClinicInfo';
import type { ALGPatient, ALGPrescription } from '../types/ALGTypes';

const patient: ALGPatient = { id: 'p_1', patientCode: 'NHC-101', name: 'Muhammad Uzair', age: '22', gender: 'Male', contact: '+92 312 4827974', address: '', dob: '', notes: '', createdAt: '' };
const meds = [{ itemType: 'single' as const, name: 'Nux Vomica', code: 'NAH-134', potency: 'Q', dose: '5 Drops', freq: '3x daily', timing: 'After meal', price: 450 }];
const rxOf = (over: Partial<ALGPrescription> = {}): ALGPrescription => ({
  id: 'r1', rxNumber: 'RX-00003', patientId: 'p_1', date: '2026-11-16', consultFee: 1000, showPrice: true,
  medicines: meds, instructions: 'Take in a little water.', diagnosis: 'Renal colic secondary to distal ureteric calculus',
  vitals: { bp: '120/80', pulse: '72', temp: '98.6', sugar: '110' },
  ...over,
});
const view = (over: Partial<ALGRxView> = {}): ALGRxView => ({ clinic: ALG_CLINIC_DEFAULTS, logo: '', patient, rx: rxOf(), hideNames: true, rxPrint: { diagnosis: true }, ...over });
const billView = (rx: ALGPrescription): ALGBillView => ({ clinic: ALG_CLINIC_DEFAULTS, logo: '', patient, rx, payment: ALG_PAYMENT_DEFAULTS, qr: '' });

describe('v2.2.29 — double-sided Rx carries no prices and no fee info at all', () => {
  it('the double-sided view forces showPrice off, whatever the visit or overrides say', () => {
    const v = view({ rxPrint: { feeLine: true }, printOverrides: { feeLine: true } });
    expect(v.rx.showPrice).toBe(true);
    const ds = algDoubleSidedRxView(v);
    expect(ds.rx.showPrice).toBe(false);
    // The input view is untouched — the single Download Rx still prints prices.
    expect(v.rx.showPrice).toBe(true);
    expect(ds.rx).not.toBe(v.rx);
  });
  it('the double-sided Rx (charged fee) has no PRICE column, no Total row, no fee block, no "Rs." anywhere', () => {
    const h = algRxSinglePage(algDoubleSidedRxView(view({ rx: rxOf({ standardFee: 1000 }) })));
    expect(h).not.toContain('PRICE');
    expect(h).not.toContain('class="tot"');
    expect(h).not.toContain('Total');
    expect(h).not.toContain('CONSULTATION FEE');
    expect(h).not.toContain('Rs.');
    expect(h).not.toContain('included in total');
    expect(h).not.toContain('Not charged');
    expect(h).not.toContain('Fee charged:');
    expect(h).not.toContain('Discount');
  });
  it('the rule holds for the waived and partial fee states too — and with a discount', () => {
    const waived = algRxSinglePage(algDoubleSidedRxView(view({ rx: rxOf({ feeWaived: true, standardFee: 1000 }) })));
    expect(waived).not.toContain('Rs.');
    expect(waived).not.toContain('Not charged');
    const partial = algRxSinglePage(algDoubleSidedRxView(view({ rx: rxOf({ consultFee: 500, standardFee: 1000 }) })));
    expect(partial).not.toContain('Rs.');
    expect(partial).not.toContain('Fee charged:');
    const discounted = algRxSinglePage(algDoubleSidedRxView(view({ rx: rxOf({ discount: { type: 'percent', value: 10 } }) })));
    expect(discounted).not.toContain('Rs.');
    expect(discounted).not.toContain('Discount');
  });
  it('a per-Rx override cannot reintroduce the fee line into a double-sided Rx', () => {
    const v = view({ rxPrint: { feeLine: false }, printOverrides: { feeLine: true } });
    // Without the double-sided rule the override WOULD show the fee block.
    expect(algRxFeeBlock(v)).toContain('CONSULTATION FEE');
    // In double-sided mode it stays hidden.
    expect(algRxSinglePage(algDoubleSidedRxView(v))).not.toContain('CONSULTATION FEE');
    expect(algRxSinglePage(algDoubleSidedRxView(v))).not.toContain('Rs.');
  });
  it('the Urdu double-sided Rx carries no money info either', () => {
    const h = algRxSinglePage(algDoubleSidedRxView(view({ language: 'ur', rx: rxOf({ standardFee: 1000 }) })));
    expect(h).not.toContain('Rs.');
    expect(h).not.toContain('قیمت'); // PRICE header
    expect(h).not.toContain('class="tot"');
    expect(h).not.toContain('مشاورت فیس'); // CONSULTATION FEE heading
    expect(h).not.toContain('کل میں شامل ہے'); // (included in total)
    expect(h).not.toContain('نہیں لی گئی'); // Not charged
    expect(h).not.toContain('لی گئی فیس:'); // Fee charged:
  });
  it('the table rebalances without the PRICE column — widths still sum to 469, no gap', () => {
    for (const codes of [false, true]) {
      const priced = algRxMedLayout(ALG_RX_PRINT_DEFAULTS, true, 12, codes);
      const noPrice = algRxMedLayout(ALG_RX_PRINT_DEFAULTS, false, 12, codes);
      expect(noPrice.cols.reduce((s, c) => s + c.width, 0)).toBe(469);
      expect(noPrice.cols.map(c => c.key)).not.toContain('price');
      const med = (l: ReturnType<typeof algRxMedLayout>) => l.cols.find(c => c.key === 'medicine')!.width;
      // The freed PRICE width goes to the medicine names, not to a gap.
      expect(med(noPrice)).toBeGreaterThan(med(priced));
      expect(med(noPrice) - med(priced)).toBe(priced.cols.find(c => c.key === 'price')!.width);
    }
  });
  it('the regular single Download Rx is unchanged — prices + fee block still print', () => {
    const h = algRxSinglePage(view({ rx: rxOf({ standardFee: 1000 }) }));
    expect(h).toContain('<th class="r">PRICE</th>');
    expect(h).toContain('<td class="r">Rs. 450.00</td>');
    expect(h).toContain('Rs. 1,000.00 (included in total)');
    expect(h).toContain('Rs. 1,450.00');
  });
  it('the bill page keeps ALL money info — totals, fee row, prices', () => {
    const h = algBillSinglePage(billView(rxOf({ standardFee: 1000 })));
    expect(h).toContain('Rs. 450.00');
    expect(h).toContain('Rs. 1,000.00');
    expect(h).toContain('Rs. 1,450.00');
  });
  it('everything clinical stays on the double-sided Rx: diagnosis, vitals, instructions, FULL DOSE DETAILS', () => {
    const overlong = rxOf({
      medicines: [{ itemType: 'single' as const, name: 'Nux Vomica', code: 'NAH-134', potency: 'Q', dose: '5 Drops', freq: 'every 6 hours on alternate days for two weeks', timing: '', price: 450 }],
    });
    const h = algRxSinglePage(algDoubleSidedRxView(view({ rx: overlong })));
    expect(h).toContain('Renal colic secondary to distal ureteric calculus');
    expect(h).toContain('VITALS');
    expect(h).toContain('120/80');
    expect(h).toContain('Take in a little water.');
    expect(h).toContain('FULL DOSE DETAILS');
    expect(h).toContain('every 6 hours on alternate days for two weeks');
  });
});

describe('v2.2.29 — "Sr. No." header on the row-number column', () => {
  it('the English header reads "Sr. No." — not blank, not "#", not "Serial Number", not "Medicine Number"', () => {
    expect(algRxTableOpen(true)).toContain('<th>Sr. No.</th>');
    expect(algRxTableOpen(true)).not.toContain('<th></th>');
    expect(algRxTableOpen(true)).not.toContain('<th>#</th>');
    expect(algRxTableOpen(true)).not.toContain('Serial Number');
    expect(algRxTableOpen(true)).not.toContain('Medicine Number');
    expect(algRxSinglePage(view())).toContain('<th>Sr. No.</th>');
  });
  it('the Urdu header reads "نمبر شمار"', () => {
    expect(algRxTableOpen(true, ALG_RX_PRINT_DEFAULTS, 12, false, 'ur')).toContain('<th>نمبر شمار</th>');
    expect(algRxSinglePage(view({ language: 'ur' }))).toContain('<th>نمبر شمار</th>');
  });
  it('the header is present in the double-sided no-prices Rx too, both languages', () => {
    expect(algRxSinglePage(algDoubleSidedRxView(view()))).toContain('<th>Sr. No.</th>');
    expect(algRxSinglePage(algDoubleSidedRxView(view({ language: 'ur' })))).toContain('<th>نمبر شمار</th>');
    expect(algRxTableOpen(false)).toContain('<th>Sr. No.</th>');
  });
  it('the widened column fits both headers without wrapping or ellipsis', () => {
    // Real headless measurements (Chromium canvas, real fonts): "Sr. No." is
    // 24.5px at the 8px header font; "نمبر شمار" is 21px at 11px Nastaleeq.
    // The layout's own measurement must agree the column fits both, with the
    // 4px cell padding accounted for.
    for (const codes of [false, true]) {
      for (const lang of ['en', 'ur'] as const) {
        const w = algRxMedLayout(ALG_RX_PRINT_DEFAULTS, true, 12, codes, lang).cols.find(c => c.key === '#')!.width;
        expect(w - 4).toBeGreaterThanOrEqual(algTextWidthPx('Sr. No.', 8));
        expect(w - 4).toBeGreaterThanOrEqual(algTextWidthPx('نمبر شمار', 11, false, true));
      }
    }
  });
  it('widths still sum to the 469px A5 content width in both modes, priced and no-prices', () => {
    for (const codes of [false, true]) {
      for (const showPrice of [true, false]) {
        const layout = algRxMedLayout(ALG_RX_PRINT_DEFAULTS, showPrice, 12, codes);
        expect(layout.cols.reduce((s, c) => s + c.width, 0)).toBe(469);
      }
    }
  });
});
