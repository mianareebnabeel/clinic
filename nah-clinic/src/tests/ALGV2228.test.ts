import { describe, expect, it } from 'vitest';
import { algMigrateLegacy } from '../services/ALGMigration';
import { ALG_VITALS, algBlankRx, algRxToInput, algSaveRx } from '../services/ALGPrescriptionService';
import { algAgeFromDob } from '../services/ALGPatientService';
import {
  ALG_RX_CSS, ALG_RX_PRINT_DEFAULTS, ALG_RX_UR_CSS, algResolveRxPrint, algResolveRxPrintWithOverrides,
  algRxFeeBlock, algRxPrintedTotalAmount, algRxRows, algRxSinglePage, algRxTableOpen, type ALGRxView,
} from '../services/ALGRxTemplate';
import { algDoubleSidedPageLabel } from '../services/ALGRxPdf';
import { algBillTotal } from '../services/ALGBillTemplate';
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

describe('v2.2.28 (1) — diagnosis above the medicines, beside the vitals', () => {
  it('diagnosis prints between the patient block and the ℞ sign, never at the bottom', () => {
    const h = algRxSinglePage(view());
    expect(h).toContain('>Dx<');
    expect(h).toContain('Renal colic secondary to distal ureteric calculus');
    expect(h.indexOf('>Dx<')).toBeLessThan(h.indexOf('rx-sign'));
    expect(h.indexOf('>Dx<')).toBeLessThan(h.indexOf('MEDICINE'));
    expect(h.indexOf('>Dx<')).toBeLessThan(h.indexOf('INSTRUCTIONS'));
  });
  it('diagnosis alone prints full width; vitals alone keep their side column; neither prints nothing', () => {
    const diagOnly = algRxSinglePage(view({ rx: rxOf({ vitals: {} }) }));
    expect(diagOnly).toContain('>Dx<');
    expect(diagOnly).not.toContain('VITALS');
    const vitalsOnly = algRxSinglePage(view({ rx: rxOf({ diagnosis: '' }) }));
    expect(vitalsOnly).toContain('VITALS');
    expect(vitalsOnly).not.toContain('>Dx<');
    const neither = algRxSinglePage(view({ rx: rxOf({ diagnosis: '', vitals: {} }) }));
    expect(neither).not.toContain('>Dx<');
    expect(neither).not.toContain('VITALS');
    expect(neither).not.toContain('diag-vitals');
  });
  it('the Urdu prescription mirrors it: diagnosis + vitals above the medicines, RTL', () => {
    const h = algRxSinglePage(view({ language: 'ur' }));
    // v2.2.31 (item 3): the heading is the Latin "Dx" in BOTH languages now.
    expect(h).toContain('>Dx<');
    expect(h).not.toContain('تشخیص');
    expect(h).toContain('علامات حیات');
    expect(h.indexOf('>Dx<')).toBeLessThan(h.indexOf('rx-sign'));
  });
});

describe('v2.2.28 (2, 3, 4) — vitals box: only recorded vitals, with units', () => {
  it('prints exactly the recorded vitals, each with its unit', () => {
    const h = algRxSinglePage(view());
    expect(h).toContain('VITALS');
    expect(h).toContain('120/80'); expect(h).toContain('mmHg');
    expect(h).toContain('72'); expect(h).toContain('bpm');
    expect(h).toContain('98.6'); expect(h).toContain('°F');
    expect(h).toContain('110'); expect(h).toContain('mg/dL');
    // Weight and SpO2 were not recorded for this visit — they must not print.
    expect(h).not.toContain('Weight');
    expect(h).not.toContain('SpO2');
  });
  it('the vitals toggle hides the whole box', () => {
    expect(algRxSinglePage(view({ rxPrint: { diagnosis: true, vitals: false } }))).not.toContain('VITALS');
    expect(ALG_RX_PRINT_DEFAULTS.vitals).toBe(true);
  });
  it('Sugar is a visit vital with its unit, carried through blank / edit round-trips', () => {
    expect(ALG_VITALS.map(v => v.key)).toContain('sugar');
    expect(ALG_VITALS.find(v => v.key === 'sugar')).toEqual({ key: 'sugar', label: 'Sugar', unit: 'mg/dL' });
    expect(algBlankRx('p_1').vitals.sugar).toBe('');
    const db = algMigrateLegacy({ patients: [{ id: 'p_1', patientCode: 'NHC-101', name: 'Ali', contact: '0300' }] }).db;
    const input = algRxToInput({ ...db, prescriptions: [rxOf()] }, rxOf());
    expect(input.vitals.sugar).toBe('110');
  });
  it('in the Urdu box the Latin values are wrapped so bidi cannot reorder them', () => {
    const h = algRxSinglePage(view({ language: 'ur' }));
    expect(h).toContain('<span class="lat"><b>120/80</b>');
    expect(h).toContain('<span class="lat"><b>98.6</b>');
  });
  it('the vitals box CSS is the approved clinical-table style', () => {
    expect(ALG_RX_CSS).toContain('.alg-rx .vitals-box { border: 1px solid #14432c; }');
    expect(ALG_RX_CSS).toContain('.alg-rx .vitals-box .vitals-head { background: #eef5f1; padding: 4px 10px; border-bottom: 1px solid #14432c; text-align: center; }');
    expect(ALG_RX_CSS).toContain('.alg-rx .vitals-box .v-row { display: flex; justify-content: space-between; font-size: 11px; line-height: 1.4; padding: 3px 10px;');
  });
});

describe('v2.2.28 (6) — centered table, PRICE right-aligned', () => {
  it('the English table text is centered and PRICE aligns right', () => {
    expect(ALG_RX_CSS).toContain('.med.rx th { font-size: 8px; padding: 5px 2px; letter-spacing: 0; text-align: center; }');
    expect(ALG_RX_CSS).toContain('.med.rx td { padding: 7px 2px; font-size: 10px; line-height: 16px; text-align: center; }');
    expect(ALG_RX_CSS).toContain('.alg-rx .med.rx th.r, .alg-rx .med.rx td.r { text-align: right; }');
    expect(algRxTableOpen(true)).toContain('<th class="r">PRICE</th>');
    expect(algRxRows(view())[0].html).toContain('<td class="r">Rs. 450.00</td>');
    expect(algRxSinglePage(view())).toContain('<td class="r">Rs. 450.00</td>');
  });
  it('the Urdu price column mirrors (left-aligned in RTL)', () => {
    expect(ALG_RX_UR_CSS).toContain('.alg-rx.alg-rx-ur .med.rx th.r, .alg-rx.alg-rx-ur .med.rx td.r { text-align: left; }');
    expect(algRxRows(view({ language: 'ur' }))[0].html).toContain('<td class="r lat">Rs. 450.00</td>');
  });
});

describe('v2.2.28 (7, 12) — fee block: three states, totals unchanged', () => {
  it('charged in full: "(included in total)", total = medicines + fee', () => {
    const h = algRxSinglePage(view({ rx: rxOf({ standardFee: 1000 }) }));
    expect(h).toContain('Rs. 1,000.00 (included in total)');
    expect(h).not.toContain('Fee charged:');
    expect(h).not.toContain('Not charged');
    expect(h).toContain('Rs. 1,450.00'); // 450 + 1000
  });
  it('waived: "— Not charged", total = medicines only, no row in the table', () => {
    const h = algRxSinglePage(view({ rx: rxOf({ feeWaived: true, standardFee: 1000 }) }));
    expect(h).toContain('Fee waived — Rs. 1,000.00 not charged and not included in the total.');
    expect(h).not.toContain('- Rs. 1,000.00');
    expect(h).toContain('Rs. 450.00');
    expect(algRxPrintedTotalAmount([{ html: '', price: 450 }], 1000, true, undefined, true)).toBe(450);
  });
  it('partial: standard fee + "Fee charged:" lines, total = medicines + charged fee', () => {
    const h = algRxSinglePage(view({ rx: rxOf({ consultFee: 500, standardFee: 1000 }) }));
    expect(h).toContain('Rs. 1,000.00<br>Fee charged: Rs. 500.00 (included in total)');
    expect(h).toContain('Rs. 950.00'); // 450 + 500
  });
  it('an old record without a snapshot prints the single charged line', () => {
    expect(algRxFeeBlock(view({ rx: rxOf({ consultFee: 1000 }) }))).toBe('<div class="h">CONSULTATION FEE</div><div class="t">Rs. 1,000.00 (included in total)</div>');
  });
  it('a zero standard fee never triggers the partial display', () => {
    expect(algRxFeeBlock(view({ rx: rxOf({ consultFee: 500, standardFee: 0 }) }))).toContain('Rs. 500.00 (included in total)');
    expect(algRxFeeBlock(view({ rx: rxOf({ consultFee: 500, standardFee: 0 }) }))).not.toContain('Fee charged:');
  });
  it('the fee block still respects the fee toggle, show-prices and a zero fee', () => {
    expect(algRxFeeBlock(view({ rxPrint: { diagnosis: true, feeLine: false } }))).toBe('');
    expect(algRxFeeBlock(view({ rx: rxOf({ showPrice: false }) }))).toBe('');
    expect(algRxFeeBlock(view({ rx: rxOf({ consultFee: 0 }) }))).toBe('');
  });
  it('the Urdu fee block mirrors all three states', () => {
    expect(algRxFeeBlock(view({ language: 'ur', rx: rxOf({ standardFee: 1000 }) }))).toContain('(کل میں شامل ہے)');
    expect(algRxFeeBlock(view({ language: 'ur', rx: rxOf({ feeWaived: true, standardFee: 1000 }) }))).toContain('نہیں لی گئی');
    expect(algRxFeeBlock(view({ language: 'ur', rx: rxOf({ consultFee: 500, standardFee: 1000 }) }))).toContain('لی گئی فیس:');
  });
  it('the bill total matches the Rx total in all three fee states', () => {
    const rows = [{ html: '', price: 450 }];
    const cases: { rx: ALGPrescription; total: number }[] = [
      { rx: rxOf({ standardFee: 1000 }), total: 1450 },
      { rx: rxOf({ feeWaived: true, standardFee: 1000 }), total: 450 },
      { rx: rxOf({ consultFee: 500, standardFee: 1000 }), total: 950 },
    ];
    for (const { rx, total } of cases) {
      expect(algRxPrintedTotalAmount(rows, rx.consultFee, true, rx.discount, rx.feeWaived)).toBe(total);
      expect(algBillTotal(rx)).toBe(total);
    }
  });
  it('the audit case still holds: medicines 1,000 + fee 500 waived + 10% → discount Rs 100, total Rs 900', () => {
    expect(algRxPrintedTotalAmount([{ html: '', price: 1000 }], 500, true, { type: 'percent', value: 10 }, true)).toBe(900);
  });
});

describe('v2.2.28 (12) — the standard-fee snapshot', () => {
  it('saving snapshots the Settings default, and the snapshot survives a later default change', () => {
    const base = algMigrateLegacy({
      counters: { patient: 1, rx: 0 },
      patients: [{ id: 'p_1', patientCode: 'NHC-101', name: 'Ali', contact: '0300', age: '30', gender: 'Male' }],
    }).db;
    const withDefault = { ...base, settings: { defaultConsultFee: 1000 } };
    const input = { ...algBlankRx('p_1'), consultFee: 500, items: [{ itemType: 'single' as const, name: 'Arnica Montana', code: 'NAH-101', dose: '5 Drops', freq: '3x daily', price: 450 }] };
    const { db: savedDb, rx } = algSaveRx(withDefault, input);
    expect(rx.standardFee).toBe(1000);
    // The default changes later (to 300) — a reprint still shows the fee
    // that applied then, because the snapshot lives on the visit, not in
    // Settings.
    const h = algRxSinglePage({ clinic: ALG_CLINIC_DEFAULTS, logo: '', patient: savedDb.patients[0], rx, hideNames: false });
    expect(h).toContain('Rs. 1,000.00<br>Fee charged: Rs. 500.00 (included in total)');
    expect(h).toContain('Rs. 950.00');
  });
  it('without a saved default the snapshot falls back to the Rs 500 standard', () => {
    const base = algMigrateLegacy({
      patients: [{ id: 'p_1', patientCode: 'NHC-101', name: 'Ali', contact: '0300' }],
    }).db;
    const input = { ...algBlankRx('p_1'), consultFee: 500, items: [{ itemType: 'single' as const, name: 'Arnica Montana', code: 'NAH-101', dose: '5 Drops', freq: '3x daily', price: 450 }] };
    expect(algSaveRx(base, input).rx.standardFee).toBe(500);
  });
});

describe('v2.2.28 (8) — per-prescription print overrides', () => {
  it('overrides default from Settings and win over them for that prescription only', () => {
    const settings = { diagnosis: false, feeLine: true };
    const resolved = algResolveRxPrintWithOverrides(settings, undefined, { diagnosis: true, feeLine: false });
    expect(resolved.diagnosis).toBe(true);
    expect(resolved.feeLine).toBe(false);
    expect(resolved.logo).toBe(true); // untouched keys follow Settings/defaults
    const h = algRxSinglePage(view({ rxPrint: settings, printOverrides: { diagnosis: true } }));
    expect(h).toContain('>Dx<');
    const h2 = algRxSinglePage(view({ rxPrint: settings, printOverrides: { feeLine: false } }));
    expect(h2).not.toContain('CONSULTATION FEE');
    // And without overrides the same Settings print the default.
    expect(algRxSinglePage(view({ rxPrint: settings }))).not.toContain('>Dx<');
  });
  it('resolving with overrides never mutates the saved Settings', () => {
    const saved = { diagnosis: false, feeLine: true };
    const before = JSON.stringify(saved);
    algResolveRxPrintWithOverrides(saved, undefined, { diagnosis: true });
    expect(JSON.stringify(saved)).toBe(before);
    expect(algResolveRxPrint(saved).diagnosis).toBe(false);
  });
  it('the vitals toggle is part of the override set', () => {
    expect(algResolveRxPrintWithOverrides(undefined, undefined, { vitals: false }).vitals).toBe(false);
    expect(algResolveRxPrintWithOverrides(undefined, undefined, {}).vitals).toBe(true);
  });
});

describe('v2.2.28 (9) — DOB auto-fills the age', () => {
  it('completed years, with the birthday rule', () => {
    expect(algAgeFromDob('1994-06-15', '2026-11-16')).toBe('32');
    expect(algAgeFromDob('1994-12-01', '2026-11-16')).toBe('31'); // birthday not reached yet
    expect(algAgeFromDob('2000-11-16', '2026-11-16')).toBe('26'); // birthday today
    expect(algAgeFromDob('2000-02-29', '2026-02-28')).toBe('25');
    expect(algAgeFromDob('2000-02-29', '2026-03-01')).toBe('26');
  });
  it('missing, malformed or future DOB yields nothing (the age stays as typed)', () => {
    expect(algAgeFromDob('')).toBe('');
    expect(algAgeFromDob('not-a-date')).toBe('');
    expect(algAgeFromDob('2027-01-01', '2026-11-16')).toBe('');
    expect(algAgeFromDob('2026-13-01', '2026-11-16')).toBe('');
  });
});

describe('v2.2.28 (11) — double-sided page labels', () => {
  it('numbers the merged document, Rx pages first then bill pages', () => {
    expect(algDoubleSidedPageLabel(1, 2, false)).toBe('Page 1 of 2');
    expect(algDoubleSidedPageLabel(2, 2, false)).toBe('Page 2 of 2');
    expect(algDoubleSidedPageLabel(3, 4, false)).toBe('Page 3 of 4');
    expect(algDoubleSidedPageLabel(1, 2, true)).toBe('صفحہ 1 از 2');
    expect(algDoubleSidedPageLabel(2, 3, true)).toBe('صفحہ 2 از 3');
  });
});
