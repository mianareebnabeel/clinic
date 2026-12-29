import { describe, expect, it } from 'vitest';
import { algEmptyDb, algMigrateRxInstructions, algNormalizeLoadedDb } from '../services/ALGMigration';
import { algDiffDb, algEmptySyncState } from '../services/ALGSyncService';
import { ALG_RX_GENERAL_INSTRUCTIONS } from '../services/ALGMedicineService';
import { algRxSinglePage, type ALGRxView } from '../services/ALGRxTemplate';
import { ALG_CLINIC_DEFAULTS } from '../services/ALGClinicInfo';
import type { ALGDb, ALGPatient, ALGPrescription } from '../types/ALGTypes';

const GENERAL = ALG_RX_GENERAL_INSTRUCTIONS;
const rxOf = (n: number, instructions?: string): ALGPrescription => ({
  id: `r${n}`, rxNumber: `RX-${String(n).padStart(5, '0')}`, patientId: 'p_1', date: '2026-11-16', consultFee: 500,
  medicines: [], instructions, diagnosis: '',
});
const dbOf = (rxs: ALGPrescription[]): ALGDb => ({ ...algEmptyDb(), prescriptions: rxs });
const patient: ALGPatient = { id: 'p_1', patientCode: 'NHC-101', name: 'Muhammad Uzair', age: '22', gender: 'Male', contact: '+92 312 4827974', address: '', dob: '', notes: '', createdAt: '' };

describe('v2.2.33 (item 1) — old per-form instruction text migrates to the general instruction', () => {
  it('replaces "Take in a little water." with the general instruction', () => {
    const db = dbOf([rxOf(1, 'Take in a little water.')]);
    expect(algMigrateRxInstructions(db).prescriptions[0].instructions).toBe(GENERAL);
  });
  it('replaces "Take with water." with the general instruction', () => {
    const db = dbOf([rxOf(1, 'Take with water.')]);
    expect(algMigrateRxInstructions(db).prescriptions[0].instructions).toBe(GENERAL);
  });
  it('replaces "Shake well before use." with the general instruction', () => {
    const db = dbOf([rxOf(1, 'Shake well before use.')]);
    expect(algMigrateRxInstructions(db).prescriptions[0].instructions).toBe(GENERAL);
  });
  it('preserves empty instructions exactly as saved (B12 — blank stays blank)', () => {
    const db = dbOf([rxOf(1, undefined), rxOf(2, ''), rxOf(3, '   ')]);
    const out = algMigrateRxInstructions(db).prescriptions;
    expect(out.map(r => r.instructions)).toEqual([undefined, '', '   ']);
  });
  it('never touches custom doctor-typed text', () => {
    const custom = 'Avoid cold drinks.';
    const db = dbOf([rxOf(1, custom)]);
    expect(algMigrateRxInstructions(db).prescriptions[0].instructions).toBe(custom);
  });
  it('never touches text that merely CONTAINS an old line (exact match only)', () => {
    const db = dbOf([rxOf(1, 'Take in a little water. Avoid cold drinks.'), rxOf(2, 'Take in a little water. ')]);
    const out = algMigrateRxInstructions(db).prescriptions;
    expect(out[0].instructions).toBe('Take in a little water. Avoid cold drinks.');
    expect(out[1].instructions).toBe('Take in a little water. ');
  });
  it('leaves a prescription already holding the general instruction untouched (same record)', () => {
    const rx = rxOf(1, GENERAL);
    const db = dbOf([rx]);
    expect(algMigrateRxInstructions(db).prescriptions[0]).toBe(rx);
  });
  it('is idempotent: a second run changes nothing', () => {
    const db = dbOf([rxOf(1, 'Take in a little water.'), rxOf(2, 'Avoid cold drinks.'), rxOf(3, '')]);
    const once = algMigrateRxInstructions(db);
    const snap = JSON.stringify(once.prescriptions);
    expect(JSON.stringify(algMigrateRxInstructions(once).prescriptions)).toBe(snap);
  });
  it('copies changed records instead of mutating them in place (the sync merge passes the live db through normalize)', () => {
    const rx = rxOf(1, 'Take in a little water.');
    const db = dbOf([rx]);
    const out = algMigrateRxInstructions(db).prescriptions[0];
    expect(out).not.toBe(rx);
    expect(out.instructions).toBe(GENERAL);
    expect(rx.instructions).toBe('Take in a little water.');
  });
  it('changes nothing else on the prescription', () => {
    const rx = rxOf(1, 'Shake well before use.');
    rx.medicines = [{ itemType: 'single', name: 'Sulphur', code: 'NAH-140', potency: '30C', dose: '5 Drops', freq: '3x daily', timing: 'After meal', price: 450 }];
    rx.consultFee = 2000;
    const out = algMigrateRxInstructions(dbOf([rx])).prescriptions[0];
    expect(out.medicines).toEqual(rx.medicines);
    expect(out.consultFee).toBe(2000);
    expect(out.rxNumber).toBe(rx.rxNumber);
  });
  it('runs inside algNormalizeLoadedDb, on every load path', () => {
    const db = dbOf([rxOf(1, 'Take in a little water.'), rxOf(2, ''), rxOf(3, 'Avoid cold drinks.')]);
    const out = algNormalizeLoadedDb(db).prescriptions;
    expect(out[0].instructions).toBe(GENERAL);
    expect(out[1].instructions).toBe(''); // B12: blank preserved
    expect(out[2].instructions).toBe('Avoid cold drinks.');
  });
  it('the boot diff picks the migration up (the rewritten instructions sync via the existing pattern — no new mechanism)', () => {
    const db = dbOf([rxOf(1, 'Take in a little water.'), rxOf(2, 'Avoid cold drinks.')]);
    const stored = JSON.parse(JSON.stringify(db)) as ALGDb;
    const loaded = algNormalizeLoadedDb(db);
    const state = algDiffDb(stored, loaded, '2026-11-16T00:00:00.000Z', algEmptySyncState());
    expect(state.dirty.prescriptions?.['r1']).toEqual({ at: '2026-11-16T00:00:00.000Z', deleted: false });
    expect(loaded.prescriptions[1].instructions).toBe('Avoid cold drinks.'); // r2 text untouched (visit synthesis may dirty it, B3)
  });
  it('a migrated visit prints the general instruction plainly — no box, no old text (EN + UR)', () => {
    const db = dbOf([rxOf(1, 'Take in a little water.')]);
    const migrated = algMigrateRxInstructions(db).prescriptions[0];
    const view = (over: Partial<ALGRxView> = {}): ALGRxView => ({ clinic: ALG_CLINIC_DEFAULTS, logo: '', patient, rx: migrated, hideNames: true, rxPrint: { diagnosis: true }, ...over });
    const en = algRxSinglePage(view());
    expect(en).toContain(`<div class="h">INSTRUCTIONS</div><div class="t">${GENERAL}</div>`);
    expect(en).not.toContain('Take in a little water.');
    expect(en).not.toContain('instr-box');
    const ur = algRxSinglePage(view({ language: 'ur' }));
    expect(ur).toContain('دوا کھانے سے آدھا گھنٹہ پہلے یا بعد میں لیں۔ کافی، چائے، پودینہ اور تیز خوشبو والی اشیاء سے پرہیز کریں۔');
    expect(ur).not.toContain('Take in a little water.');
    expect(ur).not.toContain('instr-box');
  });
});
