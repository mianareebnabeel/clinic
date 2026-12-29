import { describe, expect, it } from 'vitest';
import { algEmptyDb, algMigrateLegacy, algNormalizeAny, algTopUpHrCompounds } from '../services/ALGMigration';
import { ALG_HR_COMBINATIONS } from '../services/ALGHrCombinations';
import { algPrescribableCompounds, algSaveCompound, algValidateCompound } from '../services/ALGMedicineService';
import { algApplyRxTemplate, algDeleteRxTemplate, algRenameRxTemplate, algSaveRxTemplate } from '../services/ALGRxTemplateService';
import { algDailySummary, algRegisterRows, algRegisterSummary } from '../services/ALGReportService';
import { algFollowupsDue } from '../services/ALGDashboardService';
import { algFollowupReminderMessage, algNormalizeWaPhone, algRxReadyMessage, algWaMeLink } from '../services/ALGWhatsApp';
import { algBmi, algBmiCategory, algDeleteWeight, algLatestWeight, algSaveWeight } from '../services/ALGWeightService';
import { algAddPatient } from '../services/ALGPatientService';
import { algApplyPull, algDiffDb, algEmptySyncState, algIsFreshDb, type ALGRemoteRow } from '../services/ALGSyncService';
import type { ALGDb } from '../types/ALGTypes';

const seeded = (): ALGDb => algNormalizeAny(algMigrateLegacy({}).db).db;

describe('HR combinations (v2.2.15)', () => {
  it('the data file holds 102 HR products with unique names', () => {
    expect(ALG_HR_COMBINATIONS).toHaveLength(102);
    expect(new Set(ALG_HR_COMBINATIONS.map(h => h.name)).size).toBe(102);
    expect(ALG_HR_COMBINATIONS.find(h => h.hr === 6)?.name).toBe('HR-06 (KOFNOT)');
  });

  it('fresh install seeds all 102 as combinations with NAH-2xx codes, store prices and no invented components', () => {
    const db = seeded();
    const hr = db.compounds.filter(c => c.source === 'masood');
    expect(hr).toHaveLength(102);
    expect(db.compounds).toHaveLength(102);
    const codes = hr.map(c => c.code).sort();
    expect(codes[0]).toBe('NAH-201');
    // v2.2.18 (D1): HR codes are deterministic — HR-N is always NAH-(200+N),
    // so the highest is HR-105 → NAH-305 (the old sequential scheme ended at
    // NAH-302, and gave different codes per device when the local max differed).
    expect(codes[101]).toBe('NAH-305');
    expect(hr.find(c => c.name === 'HR-24 (FAIRY FACE)')!.code).toBe('NAH-224');
    expect(new Set(codes).size).toBe(102);
    const kofnot = hr.find(c => c.name === 'HR-06 (KOFNOT)')!;
    expect(kofnot.code).toBe('NAH-206');
    expect(kofnot.priceVariants[0].price).toBe(230);
    expect(kofnot.priceVariants[0].form).toBe('Bottle');
    expect(kofnot.components).toHaveLength(0); // the store lists no ingredients — never invented
    expect(kofnot.indication).toContain('cough');
    expect(kofnot.active).toBe(true);
    const diabenol = hr.find(c => c.name === 'HR-01 (DIABENOL)')!;
    expect(diabenol.priceVariants[0].price).toBe(900);
    expect(diabenol.priceVariants[0].qty).toBe(60);
  });

  it('top-up on an existing install starts after the highest combination code in use and is idempotent', () => {
    const db = algMigrateLegacy({}).db; // no HR yet: algMigrateLegacy alone does not top up
    const withUser = algSaveCompound(db, { name: 'My Mix', components: [{ medName: 'Arnica Montana', qty: '5' }, { medName: 'Belladonna', qty: '5' }], priceVariants: [] });
    expect(withUser.compounds[0].code).toBe('NAH-201');
    algTopUpHrCompounds(withUser);
    const hr = withUser.compounds.filter(c => c.source === 'masood');
    expect(hr).toHaveLength(102);
    // v2.2.18 (D1): HR codes are deterministic, not "after the local max" —
    // HR-01 is always NAH-201, even when a user combination already holds
    // NAH-201. The duplicate is resolved by the normalize repair (the user
    // combination moves to the lowest free code), not by the top-up.
    expect(hr.map(c => c.code).sort()[0]).toBe('NAH-201');
    expect(withUser.compounds.find(c => c.name === 'My Mix')!.code).toBe('NAH-201'); // untouched by the top-up alone
    const before = JSON.stringify(withUser.compounds);
    algTopUpHrCompounds(withUser);
    expect(JSON.stringify(withUser.compounds)).toBe(before); // second run changes nothing
  });

  it('a name already present (clinic added an HR product by hand) is skipped, not duplicated', () => {
    const db = algMigrateLegacy({}).db;
    const withHand = algSaveCompound(db, { name: 'HR-06 (KOFNOT)', components: [{ medName: 'Arnica Montana', qty: '5' }, { medName: 'Belladonna', qty: '5' }], priceVariants: [] });
    algTopUpHrCompounds(withHand);
    expect(withHand.compounds.filter(c => c.name === 'HR-06 (KOFNOT)')).toHaveLength(1);
    expect(withHand.compounds.filter(c => c.source === 'masood')).toHaveLength(101);
  });

  it('HR combos are offered by the visit-builder search (active combinations)', () => {
    const db = seeded();
    const offered = algPrescribableCompounds(db);
    expect(offered.some(c => c.name === 'HR-06 (KOFNOT)')).toBe(true);
    expect(offered).toHaveLength(102);
    // Deactivating one hides it from the builder, like any combination.
    const deactivated = { ...db, compounds: db.compounds.map(c => (c.name === 'HR-06 (KOFNOT)' ? { ...c, active: false } : c)) };
    expect(algPrescribableCompounds(deactivated).some(c => c.name === 'HR-06 (KOFNOT)')).toBe(false);
  });

  it('a fresh db holding only seeded HR combos still counts as fresh (first sync adopts)', () => {
    expect(algIsFreshDb(seeded())).toBe(true);
  });

  it('validation: user-made combinations still need ≥2 components; seeded brand combos do not', () => {
    const db = seeded();
    expect(algValidateCompound(db, { name: 'X', components: [{ medName: 'Arnica Montana', qty: '' }], priceVariants: [] })).toBe('A combination needs at least two medicines.');
    expect(algValidateCompound(db, { name: 'HR-06 (KOFNOT)', components: [], priceVariants: [], brand: true }, db.compounds.find(c => c.name === 'HR-06 (KOFNOT)')!.id)).toBeUndefined();
    // Editing a brand combo keeps its empty components list and its source/indication.
    const hr6 = db.compounds.find(c => c.name === 'HR-06 (KOFNOT)')!;
    const edited = algSaveCompound(db, { name: 'HR-06 (KOFNOT)', components: [], priceVariants: [{ id: 'pv', form: 'Bottle', qty: 20, unit: 'ml', price: 250 }], active: true, brand: true }, hr6.id);
    const after = edited.compounds.find(c => c.id === hr6.id)!;
    expect(after.components).toHaveLength(0);
    expect(after.source).toBe('masood');
    expect(after.indication).toBe(hr6.indication);
    expect(after.priceVariants[0].price).toBe(250);
    expect(after.code).toBe(hr6.code);
  });
});

describe('WhatsApp links (v2.2.15)', () => {
  it('normalizes Pakistani numbers for wa.me', () => {
    expect(algNormalizeWaPhone('0300-4686692')).toBe('923004686692');
    expect(algNormalizeWaPhone('03004686692')).toBe('923004686692');
    expect(algNormalizeWaPhone('+92 300 4686692')).toBe('923004686692');
    expect(algNormalizeWaPhone('3004686692')).toBe('923004686692');
    expect(algNormalizeWaPhone('')).toBe('');
    expect(algNormalizeWaPhone(undefined)).toBe('');
    expect(algNormalizeWaPhone('123')).toBe('');
  });

  it('wa.me link format carries the number and the encoded message; empty without a number', () => {
    const link = algWaMeLink('0300-4686692', algRxReadyMessage('prescription'));
    expect(link).toBe('https://wa.me/923004686692?text=' + encodeURIComponent('Assalam-o-Alaikum, your prescription from Naseem Ashraf Homeopathic Clinic is ready.'));
    expect(algWaMeLink('', 'hello')).toBe('');
    expect(algWaMeLink('0300-4686692', algFollowupReminderMessage('Ali', '2026-11-20'))).toContain('923004686692');
    expect(algFollowupReminderMessage('Ali', '2026-11-20')).toContain('Ali');
    expect(algFollowupReminderMessage('Ali', '2026-11-20')).toContain('2026-11-20');
  });
});

describe('prescription templates (v2.2.15)', () => {
  // Codes come from the seeded db itself (NAH-101 is Abelmoschus, not Cephalandra).
  const seed = seeded();
  const cephCode = seed.medicines.find(m => m.name === 'Cephalandra Indica')!.code;
  const hr6Code = seed.compounds.find(c => c.name === 'HR-06 (KOFNOT)')!.code;
  const items = [
    { itemType: 'single' as const, name: 'Cephalandra Indica', code: cephCode, potency: '30', dose: '5 Drops', freq: '3x daily', timing: 'After meal', price: 450 },
    { itemType: 'compound' as const, name: 'HR-06 (KOFNOT)', code: hr6Code, dose: '10 Drops', freq: '2x daily', price: 230 },
  ];
  it('save needs a name and at least one item; names are unique', () => {
    const db = seeded();
    expect(() => algSaveRxTemplate(db, '', items)).toThrow('Give the template a name.');
    expect(() => algSaveRxTemplate(db, 'X', [])).toThrow('Add at least one medicine');
    const saved = algSaveRxTemplate(db, 'Sugar protocol', items, 'Take before meals.');
    expect(saved.rxTemplates).toHaveLength(1);
    expect(saved.rxTemplates[0].items).toHaveLength(2);
    expect(() => algSaveRxTemplate(saved, 'sugar protocol', items)).toThrow('already exists');
  });

  it('apply copies items with CURRENT prices (not the prices stored with the template)', () => {
    const db = seeded();
    const saved = algSaveRxTemplate(db, 'Sugar protocol', items);
    // The clinic changes the remedy's price after saving the template.
    const repriced = { ...saved, medicines: saved.medicines.map(m => (m.name === 'Cephalandra Indica' ? { ...m, priceVariants: [{ ...m.priceVariants[0], price: 999 }] } : m)) };
    const applied = algApplyRxTemplate(repriced, repriced.rxTemplates[0]);
    expect(applied).toHaveLength(2);
    expect(applied[0]).toMatchObject({ name: 'Cephalandra Indica', potency: '30', dose: '5 Drops', freq: '3x daily', timing: 'After meal', price: 999 });
    expect(applied[1]).toMatchObject({ name: 'HR-06 (KOFNOT)', price: 230 }); // HR price unchanged
    // A line whose medicine was removed from the file keeps the stored price as a fallback.
    const removed = { ...saved, medicines: saved.medicines.filter(m => m.name !== 'Cephalandra Indica') };
    expect(algApplyRxTemplate(removed, removed.rxTemplates[0])[0].price).toBe(450);
  });

  it('rename and delete', () => {
    const db = algSaveRxTemplate(seeded(), 'Old name', items);
    const id = db.rxTemplates[0].id;
    const renamed = algRenameRxTemplate(db, id, 'New name');
    expect(renamed.rxTemplates[0].name).toBe('New name');
    expect(algDeleteRxTemplate(renamed, id).rxTemplates).toHaveLength(0);
  });

  it('templates sync through the meta row: a template save marks meta dirty, a pull brings it down', () => {
    const db = seeded();
    const saved = algSaveRxTemplate(db, 'Sugar protocol', items);
    const state = algDiffDb(db, saved, '2026-11-12T22:00:00.000Z', algEmptySyncState());
    expect(state.metaDirtyAt).toBe('2026-11-12T22:00:00.000Z');
    const metaRow: ALGRemoteRow = { id: 'main', data: { settings: undefined, counters: saved.counters, sugarSlots: saved.sugarSlots, rxTemplates: saved.rxTemplates }, updated_at: '2026-11-12T22:00:00.000Z', deleted: false };
    const { db: pulled } = algApplyPull(db, { clinic_meta: [metaRow] }, algEmptySyncState());
    expect(pulled.rxTemplates).toHaveLength(1);
    expect(pulled.rxTemplates[0].name).toBe('Sugar protocol');
  });
});

describe('daily summary (v2.2.15)', () => {
  const db0 = algMigrateLegacy({
    patients: [{ id: 'p_1', patientCode: 'NHC-101', name: 'Ali', contact: '0300' }, { id: 'p_2', patientCode: 'NHC-102', name: 'Sara', contact: '0311' }],
    prescriptions: [
      { id: 'r1', rxNumber: 'RX-00001', patientId: 'p_1', date: '2026-10-10', consultFee: 500, paymentStatus: 'Paid', medicines: [{ itemType: 'single', name: 'Belladonna', price: 450 }, { itemType: 'single', name: 'Arnica Montana', price: 200 }] },
      { id: 'r2', rxNumber: 'RX-00002', patientId: 'p_2', date: '2026-10-10', consultFee: 500, paymentStatus: 'Unpaid', medicines: [{ itemType: 'single', name: 'Belladonna', price: 450 }] },
      { id: 'r3', rxNumber: 'RX-00003', patientId: 'p_1', date: '2026-10-11', consultFee: 500, paymentStatus: 'Unpaid', medicines: [] },
    ],
  }).db;

  it('figures match the register and finance data for the date', () => {
    const s = algDailySummary(db0, '2026-10-10');
    const reg = algRegisterSummary(algRegisterRows(db0, { from: '2026-10-10', to: '2026-10-10' }));
    expect(s.visits).toBe(reg.visits);
    expect(s.patients).toBe(reg.patients);
    expect(s.billed).toBe(reg.billed);
    expect(s.outstanding).toBe(reg.due);
    expect(s).toMatchObject({ visits: 2, patients: 2, billed: 2100, collected: 1150, outstanding: 950 });
    expect(s.topMedicines[0]).toMatchObject({ name: 'Belladonna', count: 2 });
    expect(s.topMedicines[1]).toMatchObject({ name: 'Arnica Montana', count: 1 });
  });

  it('another date shows only that day', () => {
    expect(algDailySummary(db0, '2026-10-11')).toMatchObject({ visits: 1, patients: 1, billed: 500, collected: 0, outstanding: 500 });
    expect(algDailySummary(db0, '2026-10-12')).toMatchObject({ visits: 0, patients: 0, billed: 0, collected: 0, outstanding: 0, topMedicines: [] });
  });
});

describe('follow-up reminders (v2.2.15)', () => {
  const db0 = algMigrateLegacy({
    patients: [
      { id: 'p_1', patientCode: 'NHC-101', name: 'Ali', contact: '0300-1111111' },
      { id: 'p_2', patientCode: 'NHC-102', name: 'Sara', contact: '' },
      { id: 'p_3', patientCode: 'NHC-103', name: 'Bilal', contact: '0300-3333333' },
    ],
    prescriptions: [
      { id: 'r1', rxNumber: 'RX-00001', patientId: 'p_1', date: '2026-11-01', consultFee: 0, followup: '2026-11-10', medicines: [] },
      { id: 'r2', rxNumber: 'RX-00002', patientId: 'p_2', date: '2026-11-05', consultFee: 0, followup: '2026-11-12', medicines: [] },
      { id: 'r3', rxNumber: 'RX-00003', patientId: 'p_3', date: '2026-11-06', consultFee: 0, followup: '2026-11-15', medicines: [] },
      { id: 'r4', rxNumber: 'RX-00004', patientId: 'p_1', date: '2026-11-07', consultFee: 0, followup: '2026-11-25', medicines: [] },
      { id: 'r5', rxNumber: 'RX-00005', patientId: 'p_3', date: '2026-11-02', consultFee: 0, followup: '2026-11-09', followupStatus: 'Completed', medicines: [] },
    ],
  }).db;

  it('groups overdue / today / upcoming (next 7 days) and excludes completed and far-future', () => {
    const g = algFollowupsDue(db0, '2026-11-12');
    expect(g.overdue.map(r => r.rxId)).toEqual(['r1']);
    expect(g.today.map(r => r.rxId)).toEqual(['r2']);
    expect(g.upcoming.map(r => r.rxId)).toEqual(['r3']);
    expect(g.overdue[0]).toMatchObject({ patientName: 'Ali', patientCode: 'NHC-101', contact: '0300-1111111', followup: '2026-11-10', rxNumber: 'RX-00001' });
  });

  it('a patient without a phone number gets no wa.me link', () => {
    const g = algFollowupsDue(db0, '2026-11-12');
    expect(algWaMeLink(g.today[0].contact, 'hi')).toBe('');
    expect(algWaMeLink(g.overdue[0].contact, 'hi')).toContain('923001111111');
  });
});

describe('weight / BMI tracking (v2.2.15)', () => {
  it('BMI math and bands', () => {
    expect(algBmi(70, 170)).toBe(24.2);
    expect(algBmi(70, undefined)).toBeNull();
    expect(algBmi(70, 0)).toBeNull();
    expect(algBmiCategory(17).label).toBe('Underweight');
    expect(algBmiCategory(22).label).toBe('Normal');
    expect(algBmiCategory(27).label).toBe('Overweight');
    expect(algBmiCategory(32).label).toBe('Obese');
    expect(algBmiCategory(null).label).toBe('—');
  });

  it('weight history: save / edit / delete, latest reading with BMI on the profile', () => {
    const { db: d0, patient } = algAddPatient(algEmptyDb(), { name: 'Ali', age: '30', gender: 'Male', contact: '03001234567', address: '', dob: '', notes: '', heightCm: 170 });
    const d1 = algSaveWeight(d0, patient.id, { date: '2026-11-01', weightKg: '80', note: '' });
    const d2 = algSaveWeight(d1, patient.id, { date: '2026-11-10', weightKg: '78', note: 'after diet' });
    const p2 = d2.patients[0];
    expect(p2.weightReadings).toHaveLength(2);
    const latest = algLatestWeight(p2)!;
    expect(latest.reading.weightKg).toBe(78);
    expect(latest.bmi).toBe(27);
    const d3 = algSaveWeight(d2, patient.id, { date: '2026-11-10', weightKg: '77', note: '' }, latest.reading.id);
    expect(d3.patients[0].weightReadings).toHaveLength(2); // edit, not a new reading
    expect(algLatestWeight(d3.patients[0])!.reading.weightKg).toBe(77);
    const d4 = algDeleteWeight(d3, patient.id, latest.reading.id);
    expect(algLatestWeight(d4.patients[0])!.reading.weightKg).toBe(80);
    expect(() => algSaveWeight(d4, patient.id, { date: '2026-11-12', weightKg: '500', note: '' })).toThrow('2–400');
    expect(() => algSaveWeight(d4, patient.id, { date: '2999-01-01', weightKg: '70', note: '' })).toThrow('future');
  });

  it('height is optional: without it the BMI stays blank but the weight still records', () => {
    const { db: d0, patient } = algAddPatient(algEmptyDb(), { name: 'Sara', age: '25', gender: 'Female', contact: '', address: '', dob: '', notes: '' });
    const d1 = algSaveWeight(d0, patient.id, { date: '2026-11-10', weightKg: '60', note: '' });
    const latest = algLatestWeight(d1.patients[0])!;
    expect(latest.reading.weightKg).toBe(60);
    expect(latest.bmi).toBeNull();
  });
});
