import { describe, expect, it } from 'vitest';
import { ALG_CLINIC_DEFAULTS } from '../services/ALGClinicInfo';
import { ALG_RX_CSS, ALG_RX_PRINT_DEFAULTS, algRxFeeBlock, algRxMaxMoneyLen, algRxMedLayout, algRxOverflowDetails, algRxRows, algRxSinglePage, algRxTableOpen, type ALGRxView } from '../services/ALGRxTemplate';
import { algBillMaxMoneyLen, algBillSinglePage, algBillTableOpen, algResolvePayment, type ALGBillView } from '../services/ALGBillTemplate';
import { ALG_WAIVED_FEE_LABEL } from '../services/ALGDiscount';
import type { ALGPatient, ALGPrescription } from '../types/ALGTypes';

const patient: ALGPatient = { id: 'p_1', patientCode: 'NHC-101', name: 'Muhammad Areeb Nabeel', age: '22', gender: 'Male', contact: '03285993502', address: '', dob: '', notes: '', createdAt: '' };
/** The screenshot case: one medicine, Rs 450 + Rs 500 fee = Rs 950 total. */
const rx: ALGPrescription = {
  id: 'r1', rxNumber: 'RX-00001', patientId: 'p_1', date: '2026-11-12', consultFee: 500, showPrice: true,
  medicines: [{ itemType: 'compound', name: 'Cough Mix', code: 'NAH-203', potency: '30', dose: '5 Drops', freq: '3x daily', timing: 'Before meal', price: 450 }],
  instructions: 'Take as directed.',
};
const view = (over: Partial<ALGRxView> = {}): ALGRxView => ({ clinic: ALG_CLINIC_DEFAULTS, logo: '', patient, rx, hideNames: true, ...over });
const bill = (over: Partial<ALGBillView> = {}): ALGBillView => ({ clinic: ALG_CLINIC_DEFAULTS, logo: '', patient, rx, payment: algResolvePayment(), qr: '', ...over });

describe('one medicine = one row (v2.2.16, six columns again in v2.2.17)', () => {
  it('each medicine renders exactly one <tr> with no second-line div inside it', () => {
    const rows = algRxRows(view());
    expect(rows).toHaveLength(1);
    expect(rows[0].html.match(/<tr>/g)).toHaveLength(1);
    expect(rows[0].html).not.toContain('<div');
    expect(rows[0].html).not.toContain('ur-line');
  });
  it('the row carries potency, dose and frequency in their own columns, each on one line', () => {
    const h = algRxRows(view())[0].html;
    expect(h).toContain('>NAH-203<');
    expect(h).toContain('>30<');
    expect(h).toContain('>5 Drops<');
    expect(h).toContain('>3x daily · Before meal<');
    expect(h).toContain('Rs. 450.00');
  });
  it('the medicine-table CSS forbids wrapping and fixes the row height', () => {
    expect(ALG_RX_CSS).toContain('table-layout: fixed');
    expect(ALG_RX_CSS).toContain('white-space: nowrap');
    expect(ALG_RX_CSS).toContain('text-overflow: ellipsis');
    expect(ALG_RX_CSS).toContain('.med.rx td { padding: 7px 2px; font-size: 10px; line-height: 16px; text-align: center; }');
  });
  it('the table header has the six one-row columns and a colgroup whose widths sum to the A5 content width', () => {
    const h = algRxTableOpen(true);
    expect(h).toContain('class="med rx"');
    ['MEDICINE', 'POTENCY', 'DOSE', 'FREQUENCY', 'PRICE'].forEach(t => expect(h).toContain(t));
    expect(h).not.toContain('DOSE / FREQ');
    expect(h).not.toContain('URDU');
    const widths = [...h.matchAll(/width:(\d+)px/g)].map(m => Number(m[1]));
    expect(widths).toHaveLength(6);
    expect(widths.reduce((s, w) => s + w, 0)).toBe(469);
  });
  it('hiding columns gives their width to the medicine column (no gap, widths still sum to 469)', () => {
    for (const rp of [
      { potencyCol: false }, { doseCol: false, freqCol: false },
      { potencyCol: false, doseCol: false, freqCol: false },
    ]) {
      const layout = algRxMedLayout({ ...ALG_RX_PRINT_DEFAULTS, ...rp }, true);
      expect(layout.cols.reduce((s, c) => s + c.width, 0)).toBe(469);
    }
    const onlyMed = algRxMedLayout({ ...ALG_RX_PRINT_DEFAULTS, potencyCol: false, doseCol: false, freqCol: false }, true);
    expect(onlyMed.cols.map(c => c.key)).toEqual(['#', 'medicine', 'price']);
    expect(onlyMed.span).toBe(2);
    expect(algRxMedLayout(ALG_RX_PRINT_DEFAULTS, true).span).toBe(5);
  });
  it('a long HR combo name still renders as one row (it truncates with ellipsis in the browser, it never wraps)', () => {
    const long = view({ hideNames: false, rx: { ...rx, medicines: [{ itemType: 'compound', name: 'HR-100 (TEETHING AID)', code: 'NAH-300', potency: '200', dose: '10 Drops', freq: '2 doses in 3 days', timing: 'Empty stomach', price: 230 }] } });
    const h = algRxRows(long)[0].html;
    expect(h.match(/<tr>/g)).toHaveLength(1);
    expect(h).toContain('HR-100 (TEETHING AID)');
    expect(h).toContain('>200<');
    // v2.2.18 (P1/P2) + v2.2.23 (wider FREQUENCY column, 128px): the frequency
    // no longer fits the cell, so the cell now carries a real '…' in the HTML
    // (html2canvas ignores the CSS ellipsis) and the full text moves to the
    // FULL DOSE DETAILS block below the table. v2.2.29: FREQUENCY is 110px
    // (it funds the widened "Sr. No." column), so the cell truncates a
    // little earlier — the full text is still in FULL DOSE DETAILS.
    expect(h).toContain('2 doses in 3 days · …');
    expect(algRxOverflowDetails(long)).toContain('2 doses in 3 days · Empty stomach');
  });
});

describe('consultation fee below the total (v2.2.17 — back to the v2.2.15 layout)', () => {
  it('the screenshot case: fee block below the total, total still Rs 950.00', () => {
    const h = algRxSinglePage(view());
    expect(h).toContain('Rs. 950.00');
    expect(h.indexOf('CONSULTATION FEE')).toBeGreaterThan(-1);
    expect(h.indexOf('CONSULTATION FEE')).toBeGreaterThan(h.indexOf('>Total<'));
    expect(h.indexOf('CONSULTATION FEE')).toBeGreaterThan(h.indexOf('</table>'));
  });
  it('order with a discount: discount → total → fee block', () => {
    const h = algRxSinglePage(view({ rx: { ...rx, discount: { type: 'percent', value: 10 } } }));
    expect(h.indexOf('Discount (10%)')).toBeLessThan(h.indexOf('>Total<'));
    expect(h.indexOf('>Total<')).toBeLessThan(h.indexOf('CONSULTATION FEE'));
  });
  it('waived fee: NO row in the table any more (v2.2.28) — the fee block below the table shows "Not charged", total still Rs 450.00', () => {
    const h = algRxSinglePage(view({ rx: { ...rx, feeWaived: true } }));
    expect(h).not.toContain(ALG_WAIVED_FEE_LABEL);
    expect(h).not.toContain('- Rs. 500.00');
    expect(h.indexOf('>Total<')).toBeLessThan(h.indexOf('CONSULTATION FEE'));
    expect(h).toContain('Fee waived — Rs. 500.00 not charged and not included in the total.');
    expect(h).toContain('Rs. 450.00'); // total excludes the waived fee
  });
  it('the fee block respects the fee toggle, the show-prices toggle and a zero fee', () => {
    expect(algRxSinglePage(view({ rxPrint: { feeLine: false } }))).not.toContain('CONSULTATION FEE');
    expect(algRxSinglePage(view({ rx: { ...rx, showPrice: false } }))).not.toContain('CONSULTATION FEE');
    expect(algRxSinglePage(view({ rx: { ...rx, consultFee: 0 } }))).not.toContain('CONSULTATION FEE');
    expect(algRxFeeBlock(view())).toContain('CONSULTATION FEE');
    expect(algRxFeeBlock(view({ rxPrint: { feeLine: false } }))).toBe('');
  });
  it('the bill still has the fee above the total (unchanged — only the prescription reverted)', () => {
    const h = algBillSinglePage(bill());
    expect(h.indexOf('Consultation fee')).toBeLessThan(h.indexOf('>Total<'));
    const both = algBillSinglePage(bill({ rx: { ...rx, feeWaived: true, discount: { type: 'flat', value: 50 } } }));
    expect(both.indexOf('Consultation fee')).toBeLessThan(both.indexOf('>Total<'));
    expect(both).toContain('Rs. 400.00');
  });
  it('the bill table is fixed-layout with a price column wide enough for the total', () => {
    const h = algBillSinglePage(bill());
    expect(h).toContain('class="med bill"');
    const widths = [...h.matchAll(/<col style="width:(\d+)px">/g)].map(m => Number(m[1]));
    expect(widths).toHaveLength(3);
    expect(widths.reduce((s, w) => s + w, 0)).toBe(469);
  });
  it('the price column accounts for the "- " prefix on discount rows (money must never truncate)', () => {
    // "- Rs. 1,083.00" is 14 chars — longer than any item price or total on this bill.
    expect(algRxMaxMoneyLen([{ html: '', price: 450 }], 9247, 1083, 500)).toBe(14);
    // Screenshot case + 10% discount + waived fee: longest is "- Rs. 500.00" (12 chars).
    expect(algBillMaxMoneyLen(bill({ rx: { ...rx, feeWaived: true, discount: { type: 'percent', value: 10 } } }))).toBe(12);
    const widths = [...algBillTableOpen(14).matchAll(/width:(\d+)px/g)].map(m => Number(m[1]));
    expect(widths[2]).toBeGreaterThanOrEqual(96); // "- Rs. 1,083.00" at 12.5px needs ~89px
    const h = algBillSinglePage(bill({ rx: { ...rx, feeWaived: true, discount: { type: 'percent', value: 10 } } }));
    expect(h).toContain('- Rs. 45.00'); // v2.2.18 ($2): 10% of the Rs 450 charged, not of the Rs 950 subtotal (was Rs. 95.00)
  });
});
