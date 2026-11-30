import { describe, expect, it } from 'vitest';
import { algMigrateLegacy, algNormalizeAny } from '../services/ALGMigration';
import { algParseBackup } from '../services/ALGBackupService';
import { algNextSingleCode } from '../services/ALGMedicineCodes';
import { ALG_DEFAULT_MEDICINE_NAMES } from '../services/ALGDefaultMedicines';

const legacy = {
  dbVersion: 3,
  counters: { patient: 2, rx: 3 },
  patients: [
    { id: 'p_1', patientCode: 'PT-0001', name: 'Ali Khan', age: '30', gender: 'Male', contact: '0300', address: 'Lahore' },
    { id: 'p_2', patientCode: 'PT-0002', name: 'Ali Khan', age: '30', gender: 'Male', contact: '0300', address: 'Lahore' },
  ],
  medicines: [
    { name: 'Arnica Montana', price: 200, form: 'Drops', priceVariants: [{ id: 'v1', form: 'Drops', qty: 30, unit: 'ml', price: 200 }] },
    { name: 'Belladonna', price: 150 },
  ],
  compounds: [{ id: 'c1', name: 'Cough Mix', components: [{ medName: 'Belladonna', qty: '10' }] }],
  prescriptions: [
    { id: 'rx_1', rxNumber: 'RX-00001', patientId: 'p_1', date: '2026-10-01', consultFee: 100, paymentStatus: 'Paid',
      medicines: [{ itemType: 'single', name: 'Arnica Montana', price: 200 }] },
    { id: 'rx_2', rxNumber: 'RX-00002', patientId: 'p_1', date: '2026-10-05', consultFee: 100, paymentStatus: 'Partial', paidAmount: 150,
      medicines: [{ itemType: 'compound', name: 'Cough Mix', price: 300 }] },
    { id: 'rx_3', rxNumber: 'RX-00003', patientId: 'p_2', date: '2026-10-06', consultFee: 50, paymentStatus: 'Unpaid', medicines: [] },
  ],
};

describe('legacy migration', () => {
  const { db, report } = algMigrateLegacy(legacy);
  it('keeps every record and money total', () => {
    expect(report.ok).toBe(true);
    expect(report.after.patients).toBe(2);
    expect(report.after.prescriptions).toBe(3);
    expect(report.after.billed).toBe(report.before.billed);
    expect(report.after.paid).toBe(report.before.paid);
  });
  it('computes paid correctly (paid 300 + partial 150)', () => { expect(report.after.paid).toBe(450); });
  it('creates one visit per prescription and links payments', () => {
    expect(db.visits).toHaveLength(3);
    expect(db.payments).toHaveLength(2);
    expect(db.payments.every(p => db.prescriptions.some(r => r.id === p.rxId))).toBe(true);
  });
  it('assigns stable codes starting at 101 / 201 and stamps them on Rx items', () => {
    expect(db.medicines.map(m => m.code)).toEqual(['NAH-101', 'NAH-102']);
    expect(db.compounds[0].code).toBe('NAH-201');
    expect(db.prescriptions[0].medicines[0].code).toBe('NAH-101');
    expect(db.prescriptions[1].medicines[0].code).toBe('NAH-201');
  });
  it('codes do not change when a medicine is added or renamed', () => {
    const before = db.medicines[0].code;
    db.medicines[0].name = 'Renamed';
    db.medicines.push({ ...db.medicines[1], id: 'new', name: 'AAA First Alphabetically', code: algNextSingleCode(db) });
    db.medicines.sort((a, b) => a.name.localeCompare(b.name));
    expect(db.medicines.find(m => m.id === db.medicines.find(x => x.name === 'Renamed')!.id)!.code).toBe(before);
    expect(db.medicines.find(m => m.name === 'AAA First Alphabetically')!.code).toBe('NAH-103');
  });
  it('flags (does not merge) same name + contact patients', () => {
    expect(report.possibleDuplicatePatients).toEqual([['NHC-101', 'NHC-102']]);
  });
  it('does not mutate the input', () => { expect((legacy.medicines[0] as Record<string, unknown>).code).toBeUndefined(); });
  it('falls back to the original embedded medicine list when none exist', () => {
    const empty = algMigrateLegacy({}).db;
    expect(empty.medicines.length).toBe(ALG_DEFAULT_MEDICINE_NAMES.length);
    expect(empty.medicines[0].code).toBe('NAH-101');
  });
  it('gives seeded single remedies the clinic default prices', () => {
    const empty = algMigrateLegacy({}).db;
    const pv = empty.medicines[0].priceVariants;
    expect(pv.map(v => [v.form, v.qty, v.unit, v.price])).toEqual([
      ['Drops', 10, 'ml', 450], ['Drops', 5, 'ml', 250], ['Tablet', '15/21', 'tablets', 200], ['Drops', 30, 'ml', 1550],
    ]);
    expect(empty.medicines[0].price).toBe(450);
  });
  it('keeps a legacy medicine price instead of the defaults', () => {
    const bella = db.medicines.find(m => m.name === 'Belladonna')!;
    expect(bella.priceVariants).toHaveLength(1);
    expect(bella.price).toBe(150);
  });
  it('upgrades the old Rs 0 placeholder to the default prices, and leaves real prices alone', () => {
    const saved = algMigrateLegacy({}).db;
    saved.medicines[0].priceVariants = [{ id: 'old', form: 'Drops', qty: 1, unit: 'unit', price: 0 }];
    saved.medicines[0].price = 0;
    saved.medicines[1].priceVariants = [{ id: 'real', form: 'Drops', qty: 10, unit: 'ml', price: 500 }];
    saved.medicines[1].price = 500;
    const norm = algNormalizeAny(JSON.parse(JSON.stringify(saved))).db;
    expect(norm.medicines[0].price).toBe(450);
    expect(norm.medicines[0].priceVariants).toHaveLength(4);
    expect(norm.medicines[1].price).toBe(500);
  });
});

describe('backup parsing', () => {
  it('accepts a legacy JSON backup', () => { expect(algParseBackup(JSON.stringify(legacy)).db.patients).toHaveLength(2); });
  it('rejects non-JSON and unrelated JSON', () => {
    expect(() => algParseBackup('nope')).toThrow();
    expect(() => algParseBackup('{"a":1}')).toThrow();
  });
});
