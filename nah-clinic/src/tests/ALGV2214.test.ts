import { describe, expect, it } from 'vitest';
import { algEmptyDb, algMigrateLegacy, algMigratePatientCodes, algNormalizeAny } from '../services/ALGMigration';
import { algAddPatient, algPatientMatchesQuery } from '../services/ALGPatientService';
import { ALG_PATIENT_CODE_START, algFormatPatientCode, algNextPatientNumber, algParsePatientCode } from '../services/ALGPatientCodes';
import { algMergeCounters } from '../services/ALGSyncService';
import { algRegisterRows } from '../services/ALGReportService';
import type { ALGDb, ALGPatient } from '../types/ALGTypes';

const mkPatient = (id: string, code: string, name: string, createdAt: string): ALGPatient => ({
  id, patientCode: code, name, age: '30', gender: 'Male', contact: '0300', address: '', dob: '', notes: '', createdAt,
});

const input = (name: string) => ({ name, age: '', gender: '', contact: '', address: '', dob: '', notes: '' });

describe('NHC- patient registration numbers (v2.2.14)', () => {
  it('starts at NHC-101: the first patient on a fresh db gets NHC-101, the second NHC-102', () => {
    expect(ALG_PATIENT_CODE_START).toBe(101);
    const fresh = algEmptyDb();
    const first = algAddPatient(fresh, input('Ali'));
    expect(first.patient.patientCode).toBe('NHC-101');
    const second = algAddPatient(first.db, input('Sara'));
    expect(second.patient.patientCode).toBe('NHC-102');
    expect(second.db.counters.patient).toBe(102);
  });

  it('never goes below 101, whatever the stored counter says', () => {
    expect(algNextPatientNumber(0)).toBe(101);
    expect(algNextPatientNumber(5)).toBe(101); // an old small counter (PT- era) still starts at 101
    expect(algNextPatientNumber(NaN)).toBe(101);
    expect(algNextPatientNumber(150)).toBe(151);
    expect(algFormatPatientCode(101)).toBe('NHC-101');
    expect(algParsePatientCode('NHC-102')).toBe(102);
    expect(algParsePatientCode('PT-0001')).toBeNull();
  });

  it('migration renumbers existing patients in ORIGINAL registration order, starting at NHC-101', () => {
    // Deliberately scrambled array order: the February patient is listed first.
    const db: ALGDb = {
      ...algEmptyDb(),
      patients: [
        mkPatient('p_feb', 'PT-0002', 'Feb Patient', '2026-02-10T00:00:00.000Z'),
        mkPatient('p_jan', 'PT-0001', 'Jan Patient', '2026-01-05T00:00:00.000Z'),
        mkPatient('p_mar', 'PT-0003', 'Mar Patient', '2026-03-01T00:00:00.000Z'),
        mkPatient('p_nocode', '', 'No Code Patient', '2026-04-01T00:00:00.000Z'),
      ],
      counters: { patient: 3, rx: 0, singleCode: 100, comboCode: 200 },
    };
    algMigratePatientCodes(db);
    const byId = new Map(db.patients.map(p => [p.id, p.patientCode]));
    expect(byId.get('p_jan')).toBe('NHC-101');
    expect(byId.get('p_feb')).toBe('NHC-102');
    expect(byId.get('p_mar')).toBe('NHC-103');
    expect(byId.get('p_nocode')).toBe('NHC-104');
    expect(db.counters.patient).toBe(104);
    // The next patient continues after the highest number.
    expect(algAddPatient(db, input('Next')).patient.patientCode).toBe('NHC-105');
  });

  it('migration is idempotent and keeps patients that already have NHC- numbers', () => {
    const db: ALGDb = {
      ...algEmptyDb(),
      patients: [
        mkPatient('p_1', 'NHC-101', 'Ali', '2026-01-01T00:00:00.000Z'),
        mkPatient('p_2', 'PT-0002', 'Sara', '2026-02-01T00:00:00.000Z'),
      ],
      counters: { patient: 101, rx: 0, singleCode: 100, comboCode: 200 },
    };
    algMigratePatientCodes(db);
    expect(db.patients.map(p => p.patientCode)).toEqual(['NHC-101', 'NHC-102']);
    const snap = JSON.stringify(db.patients);
    algMigratePatientCodes(db);
    expect(JSON.stringify(db.patients)).toBe(snap);
    expect(db.counters.patient).toBe(102);
  });

  it('repairs duplicate NHC- numbers (two devices issuing offline): the earlier patient keeps the number', () => {
    const db: ALGDb = {
      ...algEmptyDb(),
      patients: [
        mkPatient('p_early', 'NHC-105', 'Early', '2026-01-01T00:00:00.000Z'),
        mkPatient('p_late', 'NHC-105', 'Late', '2026-02-01T00:00:00.000Z'),
      ],
      counters: { patient: 105, rx: 0, singleCode: 100, comboCode: 200 },
    };
    algMigratePatientCodes(db);
    const codes = db.patients.map(p => p.patientCode);
    expect(new Set(codes).size).toBe(2); // unique again
    expect(db.patients.find(p => p.id === 'p_early')!.patientCode).toBe('NHC-105');
    expect(db.patients.find(p => p.id === 'p_late')!.patientCode).toMatch(/^NHC-\d+$/);
  });

  it('legacy migration renumbers PT- patients to NHC-101+ in order', () => {
    const { db } = algMigrateLegacy({
      counters: { patient: 2, rx: 0 },
      patients: [
        { id: 'p_1', patientCode: 'PT-0001', name: 'Ali', contact: '0300', createdAt: '2026-01-01T00:00:00.000Z' },
        { id: 'p_2', patientCode: 'PT-0002', name: 'Sara', contact: '0311', createdAt: '2026-01-02T00:00:00.000Z' },
      ],
    });
    expect(db.patients.map(p => p.patientCode)).toEqual(['NHC-101', 'NHC-102']);
    expect(db.counters.patient).toBe(102);
  });

  it('an old v5 db converges through algNormalizeAny: codes, counter, and linked records intact', () => {
    const v5: Record<string, unknown> = {
      dbVersion: 5,
      patients: [mkPatient('p_1', 'PT-0001', 'Ali', '2026-01-01T00:00:00.000Z')],
      medicines: [], compounds: [],
      prescriptions: [{ id: 'rx_1', rxNumber: 'RX-00001', patientId: 'p_1', date: '2026-10-01', consultFee: 100, medicines: [] }],
      visits: [{ id: 'v_1', patientId: 'p_1', date: '2026-10-01', rxId: 'rx_1', createdAt: '2026-10-01T00:00:00.000Z' }],
      payments: [{ id: 'pay_1', patientId: 'p_1', rxId: 'rx_1', date: '2026-10-01', amount: 100, method: 'Cash', note: '' }],
      notes: [], appointments: [], expenses: [], bpReadings: [], sugarReadings: [],
      dietTemplates: [], dietAssignments: [], stockMovements: [],
      counters: { patient: 1, rx: 1, singleCode: 100, comboCode: 200 },
    };
    const once = algNormalizeAny(v5).db;
    expect(once.patients[0].patientCode).toBe('NHC-101');
    expect(once.counters.patient).toBe(101);
    // Everything still links by patient id (nothing else stores the code string).
    expect(once.prescriptions[0].patientId).toBe('p_1');
    expect(once.visits[0].patientId).toBe('p_1');
    expect(once.payments[0].patientId).toBe('p_1');
    // The register shows the new code.
    const rows = algRegisterRows(once, { from: '', to: '' });
    expect(rows).toHaveLength(1);
    expect(rows[0].patientCode).toBe('NHC-101');
    // Running it again changes nothing.
    const twice = algNormalizeAny(once).db;
    expect(twice.patients[0].patientCode).toBe('NHC-101');
    expect(twice.counters.patient).toBe(101);
  });

  it('counter max-merges across devices, so the next number continues after the highest', () => {
    const local = { patient: 103, rx: 1, singleCode: 100, comboCode: 200 };
    const merged = algMergeCounters(local, { patient: 110, rx: 2, singleCode: 100, comboCode: 200 });
    expect(merged.patient).toBe(110);
    const db: ALGDb = { ...algEmptyDb(), counters: merged };
    expect(algAddPatient(db, input('New')).patient.patientCode).toBe('NHC-111');
    // A lower remote counter never pulls the counter back down.
    expect(algMergeCounters(local, { patient: 50 }).patient).toBe(103);
  });

  it('search finds patients by registration number (full code or digits alone)', () => {
    const ali = mkPatient('p_1', 'NHC-101', 'Ali', '2026-01-01T00:00:00.000Z');
    const sara = mkPatient('p_2', 'NHC-102', 'Sara', '2026-01-02T00:00:00.000Z');
    expect(algPatientMatchesQuery(sara, 'NHC-102')).toBe(true);
    expect(algPatientMatchesQuery(sara, '102')).toBe(true);
    expect(algPatientMatchesQuery(ali, '102')).toBe(false);
    expect(algPatientMatchesQuery(ali, 'nhc-101')).toBe(true); // case-insensitive
    expect(algPatientMatchesQuery(ali, 'ali')).toBe(true);
    expect(algPatientMatchesQuery(ali, '0300')).toBe(true);
    expect(algPatientMatchesQuery(ali, '999')).toBe(false);
    expect(algPatientMatchesQuery(ali, '')).toBe(true);
    // The register search uses the code too.
    const db: ALGDb = {
      ...algEmptyDb(),
      patients: [ali, sara],
      prescriptions: [
        { id: 'rx_1', rxNumber: 'RX-00001', patientId: 'p_1', date: '2026-10-01', consultFee: 100, medicines: [] },
        { id: 'rx_2', rxNumber: 'RX-00002', patientId: 'p_2', date: '2026-10-02', consultFee: 100, medicines: [] },
      ],
      visits: [
        { id: 'v_1', patientId: 'p_1', date: '2026-10-01', rxId: 'rx_1', createdAt: '2026-10-01T00:00:00.000Z' },
        { id: 'v_2', patientId: 'p_2', date: '2026-10-02', rxId: 'rx_2', createdAt: '2026-10-02T00:00:00.000Z' },
      ],
    } as ALGDb;
    expect(algRegisterRows(db, { from: '', to: '' }, '102').map(r => r.patientCode)).toEqual(['NHC-102']);
    expect(algRegisterRows(db, { from: '', to: '' }, 'NHC-101').map(r => r.patientCode)).toEqual(['NHC-101']);
  });
});
