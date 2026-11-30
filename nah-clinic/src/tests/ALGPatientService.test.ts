import { describe, expect, it } from 'vitest';
import { algMigrateLegacy } from '../services/ALGMigration';
import { algAddPatient, algAddPayment, algFindDuplicatePatients, algPatientStats, algUpdatePatient, algValidatePatient } from '../services/ALGPatientService';

const base = algMigrateLegacy({
  counters: { patient: 1, rx: 1 },
  patients: [{ id: 'p_1', patientCode: 'PT-0001', name: 'Ali', contact: '0300' }],
  prescriptions: [{ id: 'rx_1', rxNumber: 'RX-00001', patientId: 'p_1', date: '2026-10-01', consultFee: 100, paymentStatus: 'Partial', paidAmount: 40, medicines: [] }],
}).db;

describe('patient service', () => {
  it('gives new patients a permanent id and next NHC code', () => {
    const { db, patient } = algAddPatient(base, { name: ' Sara ', age: '', gender: '', contact: '', address: '', dob: '', notes: '' });
    expect(patient.patientCode).toBe('NHC-102'); expect(patient.name).toBe('Sara');
    expect(algUpdatePatient(db, patient.id, { ...patient, name: 'Sara B' }).patients[1].id).toBe(patient.id);
    expect(algUpdatePatient(db, patient.id, { ...patient, name: 'Sara B' }).patients[1].patientCode).toBe('NHC-102');
  });
  it('validates input', () => {
    expect(algValidatePatient({ name: '', age: 'abc', contact: '12', gender: '', address: '', dob: '', notes: '' })).toHaveProperty('name');
  });
  it('tracks partial payments and blocks overpayment', () => {
    expect(algPatientStats(base, 'p_1').outstanding).toBe(60);
    const after = algAddPayment(base, 'rx_1', 60, 'Cash');
    expect(algPatientStats(after, 'p_1').outstanding).toBe(0);
    expect(() => algAddPayment(base, 'rx_1', 61, 'Cash')).toThrow();
    expect(() => algAddPayment(base, 'rx_1', 0, 'Cash')).toThrow();
  });
  it('finds same name + same phone as a possible duplicate (phone compared digit-only)', () => {
    const v = { name: ' ali ', age: '', gender: '', contact: '0300', address: '', dob: '', notes: '' };
    expect(algFindDuplicatePatients(base, v).map(p => p.patientCode)).toEqual(['NHC-101']);
    expect(algFindDuplicatePatients(base, { ...v, contact: '030-0' }).map(p => p.patientCode)).toEqual(['NHC-101']); // same digits, different dashes
    expect(algFindDuplicatePatients(base, { ...v, contact: '0300-000-0000' })).toHaveLength(0); // different digits
    expect(algFindDuplicatePatients(base, { ...v, name: 'Ali B' })).toHaveLength(0);            // same phone, different name
    expect(algFindDuplicatePatients(base, { ...v, contact: '' })).toHaveLength(0);              // no phone, no match
    expect(algFindDuplicatePatients(base, v, 'p_1')).toHaveLength(0);                          // self excluded when editing
  });
});
