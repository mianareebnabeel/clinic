import { describe, expect, it } from 'vitest';
import { ALG_PRINT_A4_SCALE, algPrintCss } from '../services/ALGPrintService';
import { algBillTableOpen } from '../services/ALGBillTemplate';

/**
 * v2.2.34 (item 1) — print paper-size choice: A4 / A5, chosen at print
 * time. The Rx/bill pages are designed at A5; A4 prints the SAME design
 * scaled by √2 to fill the full A4 page (zoom scales layout, so
 * pagination stays one page per sheet). The A5 output must be UNCHANGED
 * from v2.2.33 — the first test pins its stylesheet byte for byte.
 * The picker UI (Rx Actions) and the real print rendering are verified
 * headless (v2234/verify-v2234.mjs); these tests cover the pure parts.
 */

// The v2.2.33 A5 print stylesheet, exactly as ALGPrintService produced it
// (built from lines so the 4-space template-literal indents are exact).
const V2233_A5_CSS = [
  '@page{size:A5 portrait;margin:0}',
  '    html,body{margin:0;padding:0;background:#fff !important;height:auto !important}',
  '    *{-webkit-print-color-adjust:exact;print-color-adjust:exact}',
  '    .alg-rx{height:209.4mm !important;page-break-after:always;break-after:page}',
  '    .alg-diet-page{width:148mm !important;height:209.4mm !important;overflow:hidden;page-break-after:always;break-after:page}',
  '    .alg-rx:last-child,.alg-diet-page:last-child{page-break-after:auto;break-after:auto}',
].join('\n');

describe('v2.2.34 (item 1) — the A5 print stylesheet is unchanged from v2.2.33', () => {
  it('algPrintCss("A5") is byte-identical to the v2.2.33 stylesheet', () => {
    expect(algPrintCss('A5')).toBe(V2233_A5_CSS);
  });

  it('the A5 stylesheet has no zoom (A5 pages print at their designed size)', () => {
    expect(algPrintCss('A5')).not.toContain('zoom');
  });
});

describe('v2.2.34 (item 1) — the A4 print stylesheet scales the A5 design to fill the page', () => {
  it('sets the @page size to A4 portrait', () => {
    expect(algPrintCss('A4')).toContain('@page{size:A4 portrait;margin:0}');
  });

  it('zooms the .alg-rx pages by the exported A4 scale (√2)', () => {
    const css = algPrintCss('A4');
    expect(css).toContain(`.alg-rx{height:209.4mm !important;zoom:${ALG_PRINT_A4_SCALE};page-break-after:always;break-after:page}`);
  });

  it('keeps the A5 page height and the page-break rules (only the scale changes)', () => {
    const css = algPrintCss('A4');
    expect(css).toContain('height:209.4mm !important');
    expect(css).toContain('page-break-after:always;break-after:page');
    expect(css).toContain('.alg-rx:last-child,.alg-diet-page:last-child{page-break-after:auto;break-after:auto}');
  });

  it('keeps the shared html/body and print-color rules identical to A5', () => {
    const a4 = algPrintCss('A4');
    expect(a4).toContain('html,body{margin:0;padding:0;background:#fff !important;height:auto !important}');
    expect(a4).toContain('{-webkit-print-color-adjust:exact;print-color-adjust:exact}');
  });

  it('keeps the pre-existing A4 diet dimensions (diet printing itself stays A5)', () => {
    expect(algPrintCss('A4')).toContain('.alg-diet-page{width:210mm !important;height:296.4mm !important;overflow:hidden;page-break-after:always;break-after:page}');
  });

  it('is deterministic — the same size always produces the same stylesheet', () => {
    expect(algPrintCss('A4')).toBe(algPrintCss('A4'));
    expect(algPrintCss('A5')).toBe(algPrintCss('A5'));
  });
});

describe('v2.2.34 (item 1) — the A4 scale fills the sheet without overflowing it', () => {
  it('the scale is √2 to four decimal places', () => {
    expect(Math.abs(ALG_PRINT_A4_SCALE - Math.SQRT2)).toBeLessThan(0.0001);
  });

  it('the zoomed A5 width (148mm) fills the A4 width (210mm) without overflowing', () => {
    const w = 148 * ALG_PRINT_A4_SCALE;
    expect(w).toBeLessThanOrEqual(210);
    expect(w).toBeGreaterThanOrEqual(209); // within 1mm of the full width
  });

  it('the zoomed print height (209.4mm) fills the A4 height (297mm) without overflowing', () => {
    const h = 209.4 * ALG_PRINT_A4_SCALE;
    expect(h).toBeLessThanOrEqual(297);
    expect(h).toBeGreaterThanOrEqual(296); // within 1mm of the full height
  });

  it('the width ratio would overflow the height — √2, not 210/148, is the safe factor', () => {
    expect(209.4 * (210 / 148)).toBeGreaterThan(297);
    expect(209.4 * ALG_PRINT_A4_SCALE).toBeLessThanOrEqual(297);
  });
});

describe('v2.2.34 (bonus fix found in verification) — the bill # column fits two digits', () => {
  it('the # column is 30px (22px ellipsized rows 10+ to "1..." in the real print path)', () => {
    expect(algBillTableOpen()).toContain('<col style="width:30px">');
  });

  it('the three column widths still sum to the 469px A5 content width', () => {
    const widths = [...algBillTableOpen().matchAll(/width:(\d+)px/g)].map(m => Number(m[1]));
    expect(widths).toHaveLength(3);
    expect(widths.reduce((s, w) => s + w, 0)).toBe(469);
  });
});
