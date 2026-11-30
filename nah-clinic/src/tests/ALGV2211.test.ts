import { describe, expect, it } from 'vitest';
import { algFilterMasoodRows, algMasoodPriceFor, algMasoodPriceOptions, algMasoodPriceRows, ALG_MASOOD_PRICES } from '../services/ALGMasoodPrices';
import { ALG_DEFAULT_MEDICINE_NAMES } from '../services/ALGDefaultMedicines';
import { algEmptyDb, algMigrateCodes, algMigrateLegacy, algNormalizeAny } from '../services/ALGMigration';
import { algMigrateCode, algNextComboCode, algNextSingleCode, ALG_CODE_PREFIX } from '../services/ALGMedicineCodes';
import { algSaveCompound, algValidateCompound } from '../services/ALGMedicineService';
import { ALG_FREQUENCIES } from '../services/ALGPrescriptionService';
import { algRxRows, type ALGRxView } from '../services/ALGRxTemplate';
import { ALG_CLINIC } from '../services/ALGClinicInfo';
import type { ALGDb } from '../types/ALGTypes';

describe('Masood Prices list (v2.2.11)', () => {
  it('covers all 1027 defaults, keys matching the medicine list exactly', () => {
    expect(Object.keys(ALG_MASOOD_PRICES)).toHaveLength(1027);
    expect(Object.keys(ALG_MASOOD_PRICES).sort()).toEqual([...ALG_DEFAULT_MEDICINE_NAMES].sort());
  });
  it('spot-checks prices against the catalogue data, including the alt-packing fallback', () => {
    expect(algMasoodPriceFor('Abies Canadensis')).toEqual({ dilution30: 290, q30: 500 });
    expect(algMasoodPriceFor('Cephalandra Indica')).toEqual({ dilution30: 290, q30: 370 });
    expect(algMasoodPriceFor('Ammonium Carbonicum')).toEqual({ altLabel: 'Q 120ML', altPrice: 850 });
    expect(algMasoodPriceFor('abies canadensis')).toEqual({ dilution30: 290, q30: 500 }); // case-insensitive
    expect(algMasoodPriceFor('Not A Real Remedy')).toBeUndefined();
  });
  it('builds 1027 alphabetical rows, each joined to its NAH- code on a fresh install', () => {
    const db = algMigrateLegacy({}).db;
    const rows = algMasoodPriceRows(db.medicines);
    expect(rows).toHaveLength(1027);
    expect(rows.map(r => r.name)).toEqual([...rows.map(r => r.name)].sort((a, b) => a.localeCompare(b)));
    expect(rows.every(r => /^NAH-\d+$/.test(r.code))).toBe(true);
    const abies = rows.find(r => r.name === 'Abies Canadensis')!;
    expect(abies).toMatchObject({ dilution30: 290, q30: 500 });
    const ammon = rows.find(r => r.name === 'Ammonium Carbonicum')!;
    expect(ammon).toMatchObject({ altLabel: 'Q 120ML', altPrice: 850 });
    expect(ammon.dilution30).toBeUndefined();
  });
  it('search filters by name and by code', () => {
    const db = algMigrateLegacy({}).db;
    const rows = algMasoodPriceRows(db.medicines);
    const byName = algFilterMasoodRows(rows, 'cephalandra');
    expect(byName).toHaveLength(1);
    expect(byName[0].name).toBe('Cephalandra Indica');
    const code = rows.find(r => r.name === 'Cephalandra Indica')!.code;
    expect(algFilterMasoodRows(rows, code).map(r => r.name)).toContain('Cephalandra Indica');
    expect(algFilterMasoodRows(rows, '')).toHaveLength(1027);
    expect(algFilterMasoodRows(rows, 'zzz-no-such-remedy')).toHaveLength(0);
  });
});

describe('prescription price dropdown options (v2.2.11)', () => {
  it('lists the clinic price first, then the Masood prices', () => {
    expect(algMasoodPriceOptions('Abies Canadensis', 450)).toEqual([
      { label: 'Clinic price — Rs 450', value: 450 },
      { label: 'Masood Dil 30ml (cost) — Rs 290', value: 290 },
      { label: 'Masood Q 30ml (cost) — Rs 500', value: 500 },
    ]);
  });
  it('uses the alt packing when no 30ml exists', () => {
    expect(algMasoodPriceOptions('Ammonium Carbonicum', 450)).toEqual([
      { label: 'Clinic price — Rs 450', value: 450 },
      { label: 'Masood Q 120ML (cost) — Rs 850', value: 850 },
    ]);
  });
  it('shows only the clinic price for medicines with no Masood price, and dedupes equal values', () => {
    expect(algMasoodPriceOptions('Not A Real Remedy', 450)).toEqual([{ label: 'Clinic price — Rs 450', value: 450 }]);
    // Clinic price equal to a Masood price appears once.
    expect(algMasoodPriceOptions('Abies Canadensis', 290)).toEqual([
      { label: 'Clinic price — Rs 290', value: 290 },
      { label: 'Masood Q 30ml (cost) — Rs 500', value: 500 },
    ]);
  });
});

describe('code migration NAH/ → NAH- (v2.2.11)', () => {
  it('new codes use the NAH- prefix', () => {
    expect(ALG_CODE_PREFIX).toBe('NAH-');
    const db = algEmptyDb();
    expect(algNextSingleCode(db)).toBe('NAH-101');
    expect(algNextComboCode(db)).toBe('NAH-201');
  });
  it('algMigrateCode rewrites only old NAH/ codes', () => {
    expect(algMigrateCode('NAH/101')).toBe('NAH-101');
    expect(algMigrateCode('NAH/201')).toBe('NAH-201');
    expect(algMigrateCode('NAH-101')).toBe('NAH-101');
    expect(algMigrateCode('RX-00001')).toBe('RX-00001');
    expect(algMigrateCode(undefined)).toBeUndefined();
  });
  it('algNormalizeAny migrates stored codes on medicines, compounds and Rx items, and is idempotent', () => {
    const v5: Record<string, unknown> = {
      dbVersion: 5,
      patients: [{ id: 'p_1', patientCode: 'PT-0001', name: 'Ali', age: '30', gender: 'Male', contact: '', address: '', dob: '', notes: '', createdAt: '2026-01-01' }],
      medicines: [{ id: 'm1', name: 'Arnica Montana', potency: '', price: 200, form: 'Drops', category: '', active: true, priceVariants: [{ id: 'v1', form: 'Drops', qty: 10, unit: 'ml', price: 450 }], code: 'NAH/101', stockQty: 0, reorderLevel: 0 }],
      compounds: [{ id: 'c1', name: 'Cough Mix', components: [{ id: 'cc1', medName: 'Belladonna', qty: '10' }], dose: '', freq: '3x daily', timing: '', duration: '', route: 'Oral', instructions: '', priceVariants: [], createdAt: '2026-01-01', updatedAt: '2026-01-01', code: 'NAH/201', stockQty: 0, reorderLevel: 0 }],
      prescriptions: [{ id: 'rx_1', rxNumber: 'RX-00001', patientId: 'p_1', date: '2026-10-01', consultFee: 100, medicines: [
        { itemType: 'single', name: 'Arnica Montana', code: 'NAH/101', price: 200 },
        { itemType: 'compound', name: 'Cough Mix', code: 'NAH/201', price: 300 },
      ] }],
      visits: [], payments: [], notes: [], appointments: [], expenses: [], bpReadings: [], sugarReadings: [],
      dietTemplates: [], dietAssignments: [], stockMovements: [],
      counters: { patient: 1, rx: 1, singleCode: 101, comboCode: 201 },
    };
    const once = algNormalizeAny(v5).db;
    expect(once.dbVersion).toBe(6);
    expect(once.medicines.find(m => m.id === 'm1')!.code).toBe('NAH-101');
    // v2.2.18 (D1): HR-01 owns NAH-201 deterministically, so the normalize
    // repair moves the user's combination to NAH-223 (no HR-23).
    expect(once.compounds[0].code).toBe('NAH-223');
    expect(once.prescriptions[0].medicines.map(m => m.code)).toEqual(['NAH-101', 'NAH-201']);
    // Running it again changes nothing.
    const twice = algNormalizeAny(once).db;
    expect(twice.medicines.find(m => m.id === 'm1')!.code).toBe('NAH-101');
    expect(twice.prescriptions[0].medicines.map(m => m.code)).toEqual(['NAH-101', 'NAH-201']);
    // And the standalone migrator agrees.
    expect(algMigrateCodes(JSON.parse(JSON.stringify(v5)) as ALGDb).medicines[0].code).toBe('NAH-101');
  });
  it('legacy migration also rewrites preserved old codes', () => {
    const { db } = algMigrateLegacy({
      medicines: [{ name: 'Arnica Montana', price: 200, code: 'NAH/101' }],
      compounds: [{ name: 'Cough Mix', code: 'NAH/201', components: [{ medName: 'Belladonna', qty: '10' }] }],
      prescriptions: [{ id: 'rx_1', rxNumber: 'RX-00001', patientId: 'p_1', date: '2026-10-01', consultFee: 0,
        medicines: [{ itemType: 'single', name: 'Arnica Montana', code: 'NAH/101', price: 200 }] }],
    });
    expect(db.medicines[0].code).toBe('NAH-101');
    expect(db.compounds[0].code).toBe('NAH-201');
    expect(db.prescriptions[0].medicines[0].code).toBe('NAH-101');
  });
});

describe('combinations (v2.2.11)', () => {
  const input = (over: Partial<Parameters<typeof algSaveCompound>[1]> = {}) => ({
    name: 'Sugar Mix', components: [
      { medName: 'Cephalandra Indica', qty: '10', potency: 'Q' },
      { medName: 'Syzygium Jambolanum', qty: '10', potency: 'Q' },
    ], priceVariants: [{ id: 'pv1', form: 'Bottle', qty: 1, unit: 'unit', price: 600 }], ...over,
  });
  it('saves with NAH-2xx code, component potencies and active by default', () => {
    const db = algSaveCompound(algEmptyDb(), input());
    expect(db.compounds[0].code).toBe('NAH-201');
    expect(db.compounds[0].components.map(c => [c.medName, c.potency])).toEqual([
      ['Cephalandra Indica', 'Q'], ['Syzygium Jambolanum', 'Q'],
    ]);
    expect(db.compounds[0].active).toBe(true);
  });
  it('validation still holds: unique name and at least two medicines', () => {
    const db = algSaveCompound(algEmptyDb(), input());
    expect(algValidateCompound(db, input())).toBe('A combination with this name already exists.');
    expect(algValidateCompound(db, input({ name: 'Other', components: [{ medName: 'Nux Vomica', qty: '10' }] }))).toBe('A combination needs at least two medicines.');
    expect(algValidateCompound(db, input({ name: '' }))).toBe('Enter the combination name.');
  });
  it('deactivating keeps the code and the record', () => {
    const db = algSaveCompound(algEmptyDb(), input());
    const id = db.compounds[0].id;
    const off = algSaveCompound(db, input({ active: false }), id);
    expect(off.compounds[0].active).toBe(false);
    expect(off.compounds[0].code).toBe('NAH-201');
    expect(off.compounds).toHaveLength(1);
  });
});

describe('flexible dose frequencies (v2.2.11)', () => {
  it('presets cover weekly / alternate-day / fortnightly / monthly dosing, and keep the old ones', () => {
    for (const f of ['Once daily', '2x daily', '3x daily', '4x daily', 'Once a week', 'Twice a week', 'Every 2nd day', 'Every 3rd day', '2 doses in 3 days', 'Once every 2 weeks', 'Once a month']) {
      expect(ALG_FREQUENCIES).toContain(f);
    }
  });
  const view = (freq: string): ALGRxView => ({
    clinic: ALG_CLINIC, logo: '', patient: { id: 'p_1', patientCode: 'NHC-101', name: 'Ali', age: '30', gender: 'Male', contact: '', address: '', dob: '', notes: '', createdAt: '' },
    rx: { id: 'rx_1', rxNumber: 'RX-00001', patientId: 'p_1', date: '2026-11-12', consultFee: 500, showPrice: true,
      medicines: [{ itemType: 'single', name: 'Sulphur', code: 'NAH-150', potency: '200', dose: '5 Drops', freq, price: 450 }] },
    hideNames: false,
  });
  it('new presets print in the Rx frequency column exactly as chosen', () => {
    expect(algRxRows(view('2 doses in 3 days'))[0].html).toContain('2 doses in 3 days');
    expect(algRxRows(view('Once a week'))[0].html).toContain('Once a week');
    expect(algRxRows(view('Once every 2 weeks'))[0].html).toContain('Once every 2 weeks');
  });
  it('old frequency text is untouched', () => {
    expect(algRxRows(view('3x daily'))[0].html).toContain('3x daily');
    expect(algRxRows(view('Every 2 hours'))[0].html).toContain('Every 2 hours');
  });
});
