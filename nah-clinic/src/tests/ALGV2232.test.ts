import { describe, expect, it } from 'vitest';
import {
  ALG_RX_CSS, ALG_RX_UR_CSS, algRxDoseText, algRxQtySuffix, algRxRows, algRxSinglePage, type ALGRxView,
} from '../services/ALGRxTemplate';
import { algRxDoseTextUrdu } from '../services/ALGUrduRx';
import { ALG_RX_GENERAL_INSTRUCTIONS } from '../services/ALGMedicineService';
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

describe('v2.2.32 — Dx styled like the ℞ sign', () => {
  it('renders the Dx heading with the .dx-sign class, not the small .h label', () => {
    const h = algRxSinglePage(view());
    expect(h).toContain('class="dx-sign"');
    expect(h).toContain('>Dx<');
    expect(h).not.toContain('class="h">Dx<');
  });
  it('renders the styled Dx in the Urdu prescription too (same shared template)', () => {
    const h = algRxSinglePage(view({ language: 'ur' }));
    expect(h).toContain('class="dx-sign"');
    expect(h).toContain('>Dx<');
  });
  it('styles .dx-sign like .rx-sign: same size, colour and weight, serif for the classic look, tight line-height (single line, no descenders)', () => {
    expect(ALG_RX_CSS).toContain(".alg-rx .dx-sign { font-family: Georgia, 'Times New Roman', serif; font-size: 30px; color: #14432c; font-weight: bold; margin: 0 0 4px; line-height: 1; }");
    expect(ALG_RX_CSS).toContain('.alg-rx .rx-sign { font-size: 30px; color: #14432c; font-weight: bold; margin: 16px 0 4px; }');
  });
  it('shrinks the Dx in step with the ℞ sign at the fit levels (26px at L2, 24px at L3–L5, 20px at L6 — the last resort for the tightest page)', () => {
    expect(ALG_RX_CSS).toContain('.alg-rx.alg-fit-2 .dx-sign { font-size: 26px; }');
    expect(ALG_RX_CSS).toContain('.alg-rx.alg-fit-3 .dx-sign { font-size: 24px; }');
    expect(ALG_RX_CSS).toContain('.alg-rx.alg-fit-4 .dx-sign { font-size: 24px; }');
    expect(ALG_RX_CSS).toContain('.alg-rx.alg-fit-5 .dx-sign { font-size: 24px; }');
    expect(ALG_RX_CSS).toContain('.alg-rx.alg-fit-6 .dx-sign { font-size: 20px; }');
  });
  it('keeps the Dx above the ℞ sign and the medicines (position unchanged)', () => {
    const h = algRxSinglePage(view());
    expect(h.indexOf('>Dx<')).toBeLessThan(h.indexOf('rx-sign'));
    expect(h.indexOf('>Dx<')).toBeLessThan(h.indexOf('MEDICINE'));
  });
  it('keeps the diagnosis paragraph justified (v2.2.31 behaviour intact)', () => {
    expect(algRxSinglePage(view())).toContain('<div class="t diag-t">');
  });
  it('gives the diagnosis cell a class (padding-top 2px, 0 at levels 4–6) instead of an inline 8px the fit levels could not override', () => {
    expect(ALG_RX_CSS).toContain('.alg-rx .diag-cell { padding-top: 2px; }');
    expect(ALG_RX_CSS).toContain('.alg-rx.alg-fit-4 .diag-cell { padding-top: 0; }');
    expect(ALG_RX_CSS).toContain('.alg-rx.alg-fit-6 .diag-cell { padding-top: 0; }');
    expect(algRxSinglePage(view())).toContain('class="diag-cell"');
  });
});

describe('v2.2.32 (item 2) — the dispensed quantity leaves the dose column', () => {
  const syrup2: ALGRxItem = { itemType: 'single', name: 'Ashoka', code: 'NAH-1132', potency: '', size: '120ml', form: 'Syrup', dose: '1 Tea Spoon', freq: '2x daily', timing: 'After meal', price: 400, qty: 2, unitPrice: 200 };
  const tablet20: ALGRxItem = { itemType: 'single', name: 'Arnica', code: 'NAH-143', potency: '30C', form: 'Tablet', dose: '1 Tablet', freq: '3x daily', timing: 'After meal', price: 200, qty: 20, unitPrice: 10 };
  it('the dose column shows ONLY the dose for a qty-2 syrup — no (×2)', () => {
    expect(algRxDoseText(syrup2)).toBe('1 Tea Spoon');
    expect(algRxDoseTextUrdu(syrup2)).not.toContain('×2');
    expect(algRxDoseTextUrdu(syrup2)).toBe('1 چائے کا چمچ');
  });
  it('the quantity suffix rides next to the code for non-tablets with qty > 1 only', () => {
    expect(algRxQtySuffix(syrup2)).toBe(' × 2');
    expect(algRxQtySuffix({ ...syrup2, qty: 1 })).toBe('');
    expect(algRxQtySuffix(tablet20)).toBe('');
    expect(algRxQtySuffix({ ...syrup2, form: undefined } as ALGRxItem)).toBe('');
  });
  it('a tablet line keeps its pack count in the dose and gets no code suffix', () => {
    expect(algRxDoseText(tablet20)).toBe('1 Tablet (20)');
    expect(algRxDoseTextUrdu(tablet20)).toBe('1 گولی (20)');
  });
  it('the printed row shows "NAH-1132 × 2" in the medicine cell and a clean dose', () => {
    const rows = algRxRows(view({ rx: rxOf({ medicines: [syrup2, tablet20] }) }));
    expect(rows[0].html).toContain('<b>NAH-1132 × 2</b>');
    expect(rows[0].html).toContain('>1 Tea Spoon<');
    expect(rows[0].html).not.toContain('×2<');
    expect(rows[1].html).toContain('<b>NAH-143</b>');
    expect(rows[1].html).toContain('>1 Tablet (20)<');
  });
  it('the Urdu row shows the suffix too, wrapped in .lat so bidi cannot reorder it', () => {
    const rows = algRxRows(view({ language: 'ur', rx: rxOf({ medicines: [syrup2] }) }));
    expect(rows[0].html).toContain('<span class="lat">NAH-1132 × 2</span>');
    expect(rows[0].html).not.toContain('(×2)');
  });
});

describe('v2.2.32 (item 3) — instructions presentation, REVERTED in v2.2.33 (item 2: the box looked bad and the prescription overdone)', () => {
  it('renders the instructions PLAIN: a label + the text below, no box, no header strip', () => {
    const h = algRxSinglePage(view());
    expect(h).toContain('<div class="h">INSTRUCTIONS</div><div class="t">Take in a little water.</div>');
    expect(h).not.toContain('instr-box');
    expect(h).not.toContain('instr-head');
    expect(h).not.toContain('instr-body');
  });
  it('renders the Urdu label plain too, with the ہدایات heading', () => {
    const h = algRxSinglePage(view({ language: 'ur' }));
    expect(h).toContain('<div class="h">ہدایات</div><div class="t">Take in a little water.</div>');
    expect(h).not.toContain('instr-box');
  });
  it('carries no box CSS anywhere (base, fit levels, Urdu)', () => {
    expect(ALG_RX_CSS).not.toContain('instr-box');
    expect(ALG_RX_CSS).not.toContain('instr-head');
    expect(ALG_RX_CSS).not.toContain('instr-body');
    expect(ALG_RX_UR_CSS).not.toContain('instr-body');
  });
  it('level 6 removes the last dead space (margins only — no font shrinks) so the 12-medicine Urdu Rx still fits one page', () => {
    expect(ALG_RX_CSS).toContain('.alg-rx.alg-fit-6 .bar { margin: 0; }');
    expect(ALG_RX_CSS).toContain('.alg-rx.alg-fit-6 .h { margin-top: 0; }');
    expect(ALG_RX_CSS).toContain('.alg-rx.alg-fit-6 .rx-sign { font-size: 24px; margin: 0; }');
    expect(ALG_RX_CSS).toContain('.alg-rx.alg-fit-6 .t { line-height: 1.3; font-size: 11px; margin-top: 0; }');
    expect(ALG_RX_CSS).toContain('.alg-rx.alg-fit-6 { padding-top: 4mm; }');
    expect(ALG_RX_CSS).toContain('.alg-rx.alg-fit-6 .vitals-box .vitals-head { padding: 2px 10px; }');
    expect(ALG_RX_UR_CSS).toContain('.alg-rx.alg-rx-ur.alg-fit-6 .t { font-size: 12px; line-height: 1.45; margin-top: 0; }');
  });
  it('prints no instructions section at all when the visit has no instruction text (the section is omitted, as before)', () => {
    const h = algRxSinglePage(view({ rx: rxOf({ instructions: '' }) }));
    expect(h).not.toContain('INSTRUCTIONS');
  });
  it('prints no instructions section at all when the instructions toggle is off', () => {
    expect(algRxSinglePage(view({ rxPrint: { diagnosis: true, instructions: false } }))).not.toContain('INSTRUCTIONS');
  });
});

describe('v2.2.32 (item 4) — the general homeopathic instruction IS the instruction', () => {
  it('prints the general instruction plainly when the field holds it (English)', () => {
    const h = algRxSinglePage(view({ rx: rxOf({ instructions: ALG_RX_GENERAL_INSTRUCTIONS }) }));
    expect(h).toContain(`<div class="h">INSTRUCTIONS</div><div class="t">${ALG_RX_GENERAL_INSTRUCTIONS}</div>`);
  });
  it('prints the Urdu general line in the Urdu prescription when the field still holds the English general text verbatim', () => {
    const h = algRxSinglePage(view({ language: 'ur', rx: rxOf({ instructions: ALG_RX_GENERAL_INSTRUCTIONS }) }));
    expect(h).toContain('دوا کھانے سے آدھا گھنٹہ پہلے یا بعد میں لیں۔ کافی، چائے، پودینہ اور تیز خوشبو والی اشیاء سے پرہیز کریں۔');
    expect(h).not.toContain('Take medicine half an hour before or after meals.');
  });
  it('prints edited text exactly as typed — including in the Urdu prescription, with no translation', () => {
    const h = algRxSinglePage(view({ language: 'ur', rx: rxOf({ instructions: 'Take in a little water.' }) }));
    expect(h).toContain('Take in a little water.');
    expect(h).not.toContain('دوا کھانے سے آدھا گھنٹہ');
  });
});
