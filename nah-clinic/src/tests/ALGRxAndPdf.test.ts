import { describe, expect, it } from 'vitest';
import { algMigrateLegacy } from '../services/ALGMigration';
import { algBlankRx, algDuplicateRx, algSaveRx } from '../services/ALGPrescriptionService';
import { ALG_POTENCIES, algSaveCompound, algSaveMedicine } from '../services/ALGMedicineService';
import { algResolveRxPrint, algRxDate, algRxHeader, algRxMoney, algRxSinglePage, type ALGRxView } from '../services/ALGRxTemplate';
import { ALG_CLINIC_DEFAULTS, algApplyClinic, ALG_CLINIC } from '../services/ALGClinicInfo';
import { algPatientStats } from '../services/ALGPatientService';

const base = algMigrateLegacy({
  counters: { patient: 1, rx: 0 },
  patients: [{ id: 'p_1', patientCode: 'NHC-101', name: 'Ali', contact: '0300', age: '30', gender: 'Male' }],
  medicines: [{ name: 'Arnica Montana', price: 200 }, { name: 'Belladonna', price: 150 }],
}).db;

const input = () => ({ ...algBlankRx('p_1'), diagnosis: 'Back pain', consultFee: 100, paidNow: 100,
  items: [{ itemType: 'single' as const, name: 'Arnica Montana', code: 'NAH-101', dose: '5 Drops', freq: '3x daily', price: 200 }] });

describe('saving a visit', () => {
  it('creates one rx + one visit + one payment', () => {
    const { db, rx } = algSaveRx(base, input());
    expect(db.prescriptions).toHaveLength(1); expect(db.visits).toHaveLength(1); expect(db.payments).toHaveLength(1);
    expect(rx.rxNumber).toBe('RX-0001'); expect(rx.paymentStatus).toBe('Partial');
  });
  it('re-saving with the same id (repeated clicks) never creates a duplicate', () => {
    const first = algSaveRx(base, input());
    const again = algSaveRx(first.db, input(), first.rx.id);
    const third = algSaveRx(again.db, input(), first.rx.id);
    expect(third.db.prescriptions).toHaveLength(1); expect(third.db.visits).toHaveLength(1);
    expect(third.db.payments).toHaveLength(1); expect(third.db.counters.rx).toBe(1);
  });
  it('overpayment is change to return (only the total is recorded); empty visits are rejected', () => {
    const over = algSaveRx(base, { ...input(), paidNow: 999 });
    expect(over.db.payments.reduce((s, p) => s + p.amount, 0)).toBe(300);
    expect(() => algSaveRx(base, algBlankRx('p_1'))).toThrow();
  });
  it('intentional duplicate is a separate prescription with no payment', () => {
    const first = algSaveRx(base, input());
    const dup = algDuplicateRx(first.db, first.rx.id);
    expect(dup.db.prescriptions).toHaveLength(2); expect(dup.rx.rxNumber).toBe('RX-0002');
    expect(algPatientStats(dup.db, 'p_1').visits).toBe(2); expect(dup.db.payments).toHaveLength(1);
  });
});

describe('medicines and codes', () => {
  it('new medicine gets the next code; rename keeps it; duplicate names are refused', () => {
    const d1 = algSaveMedicine(base, { name: 'Zincum', potency: '', form: 'Drops', category: '', active: true, priceVariants: [] });
    const z = d1.medicines.find(m => m.name === 'Zincum')!; expect(z.code).toBe('NAH-103');
    const d2 = algSaveMedicine(d1, { name: 'Zincum Met', potency: '30C', form: 'Drops', category: '', active: true, priceVariants: z.priceVariants }, z.id);
    expect(d2.medicines.find(m => m.id === z.id)!.code).toBe('NAH-103');
    expect(() => algSaveMedicine(d2, { name: 'belladonna', potency: '', form: 'Drops', category: '', active: true, priceVariants: [] })).toThrow();
  });
  it('combinations start at NAH-201 and need two medicines', () => {
    const d = algSaveCompound(base, { name: 'Cough Mix', components: [{ medName: 'Arnica Montana', qty: '5' }, { medName: 'Belladonna', qty: '5' }], priceVariants: [] });
    expect(d.compounds[0].code).toBe('NAH-201');
    expect(() => algSaveCompound(base, { name: 'X', components: [{ medName: 'Belladonna', qty: '' }], priceVariants: [] })).toThrow();
  });
});

describe('approved A5 prescription template', () => {
  const { db, rx } = algSaveRx(base, input());
  const view = (hideNames: boolean, over: Partial<ALGRxView> = {}): ALGRxView => ({ clinic: ALG_CLINIC_DEFAULTS, logo: 'data:image/png;base64,AAA', patient: db.patients[0], rx, hideNames, ...over });
  it('prints the clinic and doctor details from data, in the template layout', () => {
    const h = algRxSinglePage(view(false));
    ['Naseem Ashraf Homeopathic Clinic', 'Professor Dr Muhammad Nabeel Ashraf', 'DHMS, R.H.M.P', 'Homeopathic Physician', 'Garrison Garden Paradise Block', '0300-4686692',
     'MEDICINE', 'DOSE', 'FREQUENCY', 'PRICE', 'Total', 'CONSULTATION FEE', 'This is a computer generated prescription.', 'No signature required.', 'Rx No:', 'Date:'].forEach(t => expect(h).toContain(t));
    // No registration number by default — the old NCH-155147 was only a sample and must never print.
    expect(h).not.toContain('Registration No');
  });
  it('changing the settings changes the printout (nothing is hard-coded)', () => {
    const h = algRxSinglePage(view(false, { clinic: { ...ALG_CLINIC_DEFAULTS, name: 'Other Clinic', phone: '111', regNo: 'X-9' } }));
    expect(h).toContain('Other Clinic'); expect(h).toContain('Ph: 111'); expect(h).toContain('X-9'); expect(h).not.toContain('Naseem Ashraf Homeopathic Clinic');
  });
  it('the clinic name fits on one line in the header (18px name, 84px logo — verified by headless-Chromium measurement)', () => {
    const h = algRxHeader(view(false));
    expect(h).toContain('font-size:18px;font-weight:bold">Naseem Ashraf Homeopathic Clinic<');
    expect(h).toContain('<img src="data:image/png;base64,AAA" style="width:84px"');
    expect(h).not.toContain('font-size:22px');
  });
  it('privacy ON prints only the code; OFF prints the name', () => {
    expect(algRxSinglePage(view(true))).not.toContain('Arnica'); expect(algRxSinglePage(view(true))).toContain('NAH-101'); expect(algRxSinglePage(view(false))).toContain('Arnica Montana');
  });
  it('formats money and dates like the template', () => {
    expect(algRxMoney(1234.5)).toBe('Rs. 1,234.50'); expect(algRxDate('2026-10-27')).toBe('27 Oct 2026');
    expect(algRxSinglePage(view(false))).toContain('Rs. 200.00'); expect(algRxSinglePage(view(false))).toContain('Rs. 100.00');
  });
  it('escapes anything typed by the user', () => {
    const evil = { ...rx, instructions: '<script>alert(1)</script>', medicines: [{ ...rx.medicines[0], name: '<img src=x onerror=1>' }] };
    const h = algRxSinglePage(view(false, { rx: evil })); expect(h).not.toContain('<script>'); expect(h).not.toContain('<img src=x'); expect(h).toContain('&lt;script&gt;');
  });
  it('hides prices and fee when "show prices" is off, and omits empty sections', () => {
    const h = algRxSinglePage(view(false, { rx: { ...rx, showPrice: false, instructions: '', followup: '' } }));
    expect(h).not.toContain('PRICE'); expect(h).not.toContain('CONSULTATION FEE'); expect(h).not.toContain('INSTRUCTIONS'); expect(h).not.toContain('Follow-up');
  });
  it('diagnosis prints only when the Settings toggle is on, above the medicines (v2.2.28 — moved up from under Instructions)', () => {
    expect(algRxSinglePage(view(false))).not.toContain('>Dx<');
    expect(algRxSinglePage(view(false))).not.toContain('Back pain');
    const h = algRxSinglePage(view(false, { printDiagnosis: true }));
    expect(h).toContain('>Dx<'); expect(h).toContain('Back pain');
    expect(h.indexOf('>Dx<')).toBeLessThan(h.indexOf('rx-sign'));
    expect(h.indexOf('>Dx<')).toBeLessThan(h.indexOf('MEDICINE'));
  });
  it('applying settings updates the shared clinic details used by every report', () => {
    algApplyClinic({ doctor: 'Dr. Test', regNo: 'R-1' }); expect(ALG_CLINIC.doctor).toBe('Dr. Test'); expect(ALG_CLINIC.registration).toBe('Registration No: R-1');
    algApplyClinic(undefined); expect(ALG_CLINIC.doctor).toBe(ALG_CLINIC_DEFAULTS.doctor);
  });
  it('total includes the consultation fee, and a zero fee leaves it unchanged', () => {
    // One Rs. 200 medicine + Rs. 100 fee = Rs. 300 total (the fee block prints below the total, as in v2.2.15).
    expect(algRxSinglePage(view(false))).toContain('Rs. 300.00');
    expect(algRxSinglePage(view(false, { rx: { ...rx, consultFee: 0 } }))).toContain('Rs. 200.00');
    expect(algRxSinglePage(view(false, { rx: { ...rx, consultFee: 0 } }))).not.toContain('Rs. 300.00');
  });
  it('prescription print toggles hide their blocks (and the total row spans the visible columns)', () => {
    const h = algRxSinglePage(view(false, { rxPrint: { logo: false, potencyCol: false, doseCol: false, freqCol: false, instructions: false, feeLine: false, patientContact: false, patientAgeGender: false, footer: false, addressLine: false, degreeLine: false } }));
    expect(h).not.toContain('<img'); expect(h).not.toContain('POTENCY'); expect(h).not.toContain('FREQUENCY');
    expect(h).not.toContain('INSTRUCTIONS'); expect(h).not.toContain('CONSULTATION FEE'); expect(h).not.toContain('Contact:');
    expect(h).not.toContain('30 yrs'); expect(h).not.toContain('This is a computer generated prescription.');
    expect(h).not.toContain('Garrison Garden'); expect(h).not.toContain('DHMS, R.H.M.P');
    // v2.2.23 (item 7): the total row spans the visible columns with one
    // cell each (no colspan) so the dotted separators run through it — only
    // # and MEDICINE remain here, so the row is one empty cell + the label.
    expect(h).not.toContain('colspan');
    expect(h).toContain('<tr class="tot"><td></td><td class="r alg-rx-sumlbl">Total');
    expect(algRxSinglePage(view(false))).not.toContain('colspan');
    expect(algRxSinglePage(view(false, { rxPrint: { diagnosis: true } }))).toContain('>Dx<');
    const withReg = algRxSinglePage(view(false, { clinic: { ...ALG_CLINIC_DEFAULTS, regNo: 'X-9' }, rxPrint: { regNo: false } }));
    expect(withReg).not.toContain('Registration No');
  });
  it('old settings without rxPrint behave as all-ON except diagnosis; the old diagnosis toggle still works', () => {
    const d = algResolveRxPrint(undefined);
    expect(d.diagnosis).toBe(false);
    (Object.keys(d) as (keyof typeof d)[]).filter(k => k !== 'diagnosis').forEach(k => expect(d[k]).toBe(true));
    expect(algResolveRxPrint(undefined, true).diagnosis).toBe(true);
    expect(algResolveRxPrint({ diagnosis: false }, true).diagnosis).toBe(false);
  });
  it('the Drops potency dropdown offers the standard potencies, including 30, 200 and Q', () => {
    expect(ALG_POTENCIES).toContain('30'); expect(ALG_POTENCIES).toContain('200'); expect(ALG_POTENCIES).toContain('Q');
    expect(ALG_POTENCIES).toEqual(['Q', '6', '12', '30', '200', '1M', '10M', 'CM']);
  });
});
