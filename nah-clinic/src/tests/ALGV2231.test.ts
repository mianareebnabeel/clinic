import { describe, expect, it } from 'vitest';
import {
  ALG_RX_CSS, ALG_RX_FIT_LEVELS, ALG_RX_UR_CSS, algRxFitBottomMm, algRxFitClass, algRxSinglePage, type ALGRxView,
} from '../services/ALGRxTemplate';
import { ALG_BILL_CSS } from '../services/ALGBillTemplate';
import { algDoubleSidedFileName } from '../services/ALGRxPdf';
import { ALG_RX_UR_LABELS, algTranslateDoseToUrdu } from '../services/ALGUrduRx';
import { algDoseDefaultForForm, algDoseSuggestionsForForm } from '../services/ALGMedicineService';
import { algMoveRxItem } from '../services/ALGPrescriptionService';
import { algVisitSummaryText } from '../features/ALGPatientProfile';
import { ALG_CLINIC_DEFAULTS } from '../services/ALGClinicInfo';
import type { ALGPatient, ALGPrescription, ALGRxItem } from '../types/ALGTypes';

const patient: ALGPatient = { id: 'p_1', patientCode: 'NHC-101', name: 'Muhammad Uzair', age: '22', gender: 'Male', contact: '+92 312 4827974', address: '', dob: '', notes: '', createdAt: '' };
const LONG_DIAGNOSIS = 'Renal colic secondary to right distal ureterolithiasis, 7 mm calculus near the vesicoureteric junction, with mild hydroureteronephrosis; bilateral nephrolithiasis with right lower pole calculus 10 mm and left upper pole multiple calculi, largest 8 mm.';
const med = (i: number): ALGRxItem => ({ itemType: 'single', name: `Remedy ${i}`, code: `NAH-${100 + i}`, potency: '30C', dose: '5 Drops', freq: '3x daily', timing: 'After meal', price: 450 });
const rxOf = (over: Partial<ALGPrescription> = {}): ALGPrescription => ({
  id: 'r1', rxNumber: 'RX-00003', patientId: 'p_1', date: '2026-11-16', consultFee: 2000, showPrice: true,
  medicines: [med(1), med(2), med(3), med(4), med(5), med(6), med(7)], instructions: 'Take in a little water.',
  diagnosis: LONG_DIAGNOSIS, vitals: { bp: '120/80', pulse: '72', temp: '98.6', sugar: '110' },
  ...over,
});
const view = (over: Partial<ALGRxView> = {}): ALGRxView => ({ clinic: ALG_CLINIC_DEFAULTS, logo: '', patient, rx: rxOf(), hideNames: true, rxPrint: { diagnosis: true }, ...over });

describe('v2.2.31 (1) — fit-to-page density levels', () => {
  it('defines seven levels, 0 (normal) to 6 (tightest readable) — 1–3 alone did not fit 10/12 medicines', () => {
    expect([...ALG_RX_FIT_LEVELS]).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });
  it('maps level 0 to no class and levels 1–6 to alg-fit-N', () => {
    expect(algRxFitClass(0)).toBe('');
    expect(algRxFitClass(1)).toBe(' alg-fit-1');
    expect(algRxFitClass(2)).toBe(' alg-fit-2');
    expect(algRxFitClass(3)).toBe(' alg-fit-3');
    expect(algRxFitClass(4)).toBe(' alg-fit-4');
    expect(algRxFitClass(5)).toBe(' alg-fit-5');
    expect(algRxFitClass(6)).toBe(' alg-fit-6');
  });
  it('tightens the Rx table rows at every level (padding shrinks, never grows)', () => {
    expect(ALG_RX_CSS).toContain('.alg-rx.alg-fit-1 .med.rx td { padding: 5px 2px; }');
    expect(ALG_RX_CSS).toContain('.alg-rx.alg-fit-2 .med.rx td { padding: 4px 2px; font-size: 9.5px; line-height: 15px; }');
    expect(ALG_RX_CSS).toContain('.alg-rx.alg-fit-3 .med.rx td { padding: 3px 2px; font-size: 9px; line-height: 14px; }');
    expect(ALG_RX_CSS).toContain('.alg-rx.alg-fit-4 .med.rx td { padding: 2px 2px; font-size: 9px; line-height: 14px; }');
    expect(ALG_RX_CSS).toContain('.alg-rx.alg-fit-5 .med.rx td { padding: 1px 2px; font-size: 9px; line-height: 14px; }');
    expect(ALG_RX_CSS).toContain('.alg-rx.alg-fit-6 .med.rx td { padding: 1px 2px; font-size: 9px; line-height: 13px; }');
  });
  it('never shrinks Rx table text below the 9px readable floor', () => {
    expect(ALG_RX_CSS).not.toMatch(/\.alg-fit-\d \.med\.rx td \{[^}]*font-size: [1-8]px/);
    expect(ALG_RX_CSS).not.toMatch(/\.alg-fit-\d \.t \{[^}]*font-size: [1-9]px/);
  });
  it('never shrinks Urdu table text below 10.5px (level 6 extreme floor)', () => {
    expect(ALG_RX_UR_CSS).not.toMatch(/\.alg-fit-\d \.med\.rx td \{[^}]*font-size: ([1-9]|10)px/);
    expect(ALG_RX_UR_CSS).toContain('.alg-rx.alg-rx-ur.alg-fit-6 .med.rx td { padding: 1px 2px; font-size: 10.5px; line-height: 1.45; }');
  });
  it('tightens the Urdu table rows too (Nastaleeq needs its own rules — same specificity, injected later)', () => {
    expect(ALG_RX_UR_CSS).toContain('.alg-rx.alg-rx-ur.alg-fit-1 .med.rx td { padding: 5px 2px; }');
    expect(ALG_RX_UR_CSS).toContain('.alg-rx.alg-rx-ur.alg-fit-3 .med.rx td { padding: 3px 2px; font-size: 11px; line-height: 1.5; }');
    expect(ALG_RX_UR_CSS).toContain('.alg-rx.alg-rx-ur.alg-fit-4 .med.rx td { padding: 2px 2px; font-size: 11px; line-height: 1.5; }');
    expect(ALG_RX_UR_CSS).toContain('.alg-rx.alg-rx-ur.alg-fit-5 .med.rx td { padding: 1px 2px; font-size: 11px; line-height: 1.5; }');
    expect(ALG_RX_UR_CSS).toContain('.alg-rx.alg-rx-ur.alg-fit-4 .t { font-size: 12px; line-height: 1.5; margin-top: 3px; }');
  });
  it('tightens the bill rows and the QR at every level', () => {
    expect(ALG_BILL_CSS).toContain('.alg-rx.alg-fit-1 .med.bill td { padding: 8px 5px; }');
    expect(ALG_BILL_CSS).toContain('.alg-rx.alg-fit-3 .med.bill td { padding: 4px 5px; font-size: 11.5px; }');
    expect(ALG_BILL_CSS).toContain('.alg-rx.alg-fit-3 .pay-qr { width: 56px; }');
    expect(ALG_BILL_CSS).toContain('.alg-rx.alg-fit-4 .med.bill td { padding: 3px 5px; font-size: 11.5px; }');
    expect(ALG_BILL_CSS).toContain('.alg-rx.alg-fit-6 .med.bill td { padding: 2px 5px; font-size: 11px; }');
    expect(ALG_BILL_CSS).toContain('.alg-rx.alg-fit-6 .pay-qr { width: 48px; }');
  });
  it('never changes column widths at any level (the JS truncation budgets stay valid)', () => {
    // Scoped to the medicine-table cells: the logo rule below is the one
    // deliberate width change (the header logo, not a column — the
    // truncation budgets never involve it).
    expect(ALG_RX_CSS).not.toMatch(/\.alg-fit-\d \.med\.rx (td|th) \{[^}]*width:/);
    expect(ALG_BILL_CSS).not.toMatch(/\.alg-fit-\d \.med\.bill (td|th) \{[^}]*width:/);
  });
  it('tightens the Total row at levels 4–6 (its 7px padding survived levels 1–3 on specificity)', () => {
    expect(ALG_RX_CSS).toContain('.alg-rx.alg-fit-4 .med.rx tr.tot td { padding: 3px 2px; }');
    expect(ALG_RX_CSS).toContain('.alg-rx.alg-fit-5 .med.rx tr.tot td { padding: 2px 2px; }');
    expect(ALG_RX_CSS).toContain('.alg-rx.alg-fit-6 .med.rx tr.tot td { padding: 2px 2px; }');
  });
  it('shrinks the header logo at levels 4–6, scoped to the header table so the bill QR is untouched', () => {
    expect(ALG_RX_CSS).toContain('.alg-rx.alg-fit-4 .alg-rx-head img { width: 64px !important; }');
    expect(ALG_RX_CSS).toContain('.alg-rx.alg-fit-5 .alg-rx-head img { width: 52px !important; }');
    expect(ALG_RX_CSS).toContain('.alg-rx.alg-fit-6 .alg-rx-head img { width: 52px !important; }');
    expect(algRxSinglePage(view())).toContain('<table class="alg-rx-head">');
  });
  it('moves the footer up 4mm at level 6 only, and the limit helper matches', () => {
    expect(ALG_RX_CSS).toContain('.alg-rx.alg-fit-6 .bottom { bottom: 6mm; }');
    // v2.2.32: the top padding went 6mm → 4mm at L6 — the 12-medicine Urdu
    // Rx (taller Dx + boxed 2-line instruction) still spilled at 6mm.
    expect(ALG_RX_CSS).toContain('.alg-rx.alg-fit-6 { padding-top: 4mm; }');
    expect(ALG_RX_CSS).not.toContain('.alg-rx.alg-fit-5 .bottom { bottom: 6mm; }');
    expect(algRxFitBottomMm(0)).toBe(10);
    expect(algRxFitBottomMm(5)).toBe(10);
    expect(algRxFitBottomMm(6)).toBe(6);
  });
  it('names the Urdu double-sided PDF with -ur, like the single prescription', () => {
    expect(algDoubleSidedFileName('muhammad-uzair-2026-11-16-RX-00007', 'en')).toBe('rx-bill-muhammad-uzair-2026-11-16-RX-00007.pdf');
    expect(algDoubleSidedFileName('muhammad-uzair-2026-11-16-RX-00007', 'ur')).toBe('rx-bill-ur-muhammad-uzair-2026-11-16-RX-00007.pdf');
  });
});

describe('v2.2.31 (2+3) — diagnosis justified, heading is Dx', () => {
  it('justifies the diagnosis paragraph via the .diag-t class', () => {
    expect(ALG_RX_CSS).toContain('.alg-rx .diag-t { text-align: justify; }');
    expect(algRxSinglePage(view())).toContain('<div class="t diag-t">');
  });
  it('prints "Dx" as the diagnosis heading in English, never DIAGNOSIS', () => {
    const h = algRxSinglePage(view());
    expect(h).toContain('>Dx<');
    expect(h).not.toContain('DIAGNOSIS');
  });
  it('prints the Latin "Dx" in the Urdu prescription too', () => {
    expect(ALG_RX_UR_LABELS.diagnosis).toBe('Dx');
    const h = algRxSinglePage(view({ language: 'ur' }));
    expect(h).toContain('>Dx<');
    expect(h).not.toContain('تشخیص');
  });
  it('keeps the Dx heading above the medicines, beside the vitals', () => {
    const h = algRxSinglePage(view());
    expect(h.indexOf('>Dx<')).toBeLessThan(h.indexOf('rx-sign'));
    expect(h.indexOf('>Dx<')).toBeLessThan(h.indexOf('MEDICINE'));
  });
});

describe('v2.2.31 (4) — visit summary preview (the mobile overflow fix)', () => {
  it('shortens a long diagnosis to an 80-character preview with an ellipsis', () => {
    const t = algVisitSummaryText(LONG_DIAGNOSIS, '');
    expect(t.length).toBeLessThanOrEqual(81);
    expect(t.endsWith('…')).toBe(true);
    expect(t.startsWith('Renal colic secondary')).toBe(true);
  });
  it('keeps a short diagnosis whole, with no ellipsis', () => {
    expect(algVisitSummaryText('Acute back pain', '')).toBe('Acute back pain');
  });
  it('falls back to the complaint when there is no diagnosis', () => {
    expect(algVisitSummaryText('', 'Severe pain in the side')).toBe('Severe pain in the side');
  });
  it('falls back to "Visit" when there is neither', () => {
    expect(algVisitSummaryText('', '')).toBe('Visit');
    expect(algVisitSummaryText(undefined, undefined)).toBe('Visit');
  });
});

describe('v2.2.31 (6) — syrup doses in spoons', () => {
  it('defaults a syrup dose to "1 Tea Spoon"', () => {
    expect(algDoseDefaultForForm('Syrup')).toBe('1 Tea Spoon');
  });
  it('suggests spoon doses for syrup — no millilitres anywhere', () => {
    expect(algDoseSuggestionsForForm('Syrup')).toEqual(['1 Tea Spoon', '2 Tea Spoons', '1 Table Spoon', '1/2 Tea Spoon']);
    expect(algDoseSuggestionsForForm('Syrup').join(' ')).not.toMatch(/ml/i);
  });
  it('leaves the other forms untouched', () => {
    expect(algDoseDefaultForForm('Drops')).toBe('5 Drops');
    expect(algDoseDefaultForForm('Tablet')).toBe('1 Tablet');
    expect(algDoseDefaultForForm('Powder')).toBe('1 Powder');
    expect(algDoseSuggestionsForForm('Drops')).toContain('5 Drops');
    expect(algDoseSuggestionsForForm('Tablet')).toContain('1 Tablet');
  });
  it('translates spoon doses to Urdu for the Urdu prescription', () => {
    expect(algTranslateDoseToUrdu('1 Tea Spoon')).toBe('1 چائے کا چمچ');
    expect(algTranslateDoseToUrdu('2 Tea Spoons')).toBe('2 چائے کے چمچ');
    expect(algTranslateDoseToUrdu('1 Table Spoon')).toBe('1 کھانے کا چمچ');
    expect(algTranslateDoseToUrdu('1/2 Tea Spoon')).toBe('آدھا چائے کا چمچ');
  });
  it('still translates the old ml doses (saved lines keep printing correctly)', () => {
    expect(algTranslateDoseToUrdu('5 ml')).toBe('5 ملی لیٹر');
  });
});

describe('v2.2.31 (7) — reorder prescription lines', () => {
  const items: ALGRxItem[] = [med(1), med(2), med(3)];
  it('moves a line down by swapping with the next', () => {
    expect(algMoveRxItem(items, 0, 1).map(i => i.code)).toEqual(['NAH-102', 'NAH-101', 'NAH-103']);
  });
  it('moves a line up by swapping with the previous', () => {
    expect(algMoveRxItem(items, 2, -1).map(i => i.code)).toEqual(['NAH-101', 'NAH-103', 'NAH-102']);
  });
  it('refuses to move the first line up or the last line down', () => {
    expect(algMoveRxItem(items, 0, -1)).toBe(items);
    expect(algMoveRxItem(items, 2, 1)).toBe(items);
  });
  it('refuses an out-of-range index', () => {
    expect(algMoveRxItem(items, -1, 1)).toBe(items);
    expect(algMoveRxItem(items, 3, -1)).toBe(items);
  });
  it('returns a new array and leaves the input untouched', () => {
    const next = algMoveRxItem(items, 1, 1);
    expect(next).not.toBe(items);
    expect(items.map(i => i.code)).toEqual(['NAH-101', 'NAH-102', 'NAH-103']);
    expect(next.map(i => i.code)).toEqual(['NAH-101', 'NAH-103', 'NAH-102']);
  });
});
