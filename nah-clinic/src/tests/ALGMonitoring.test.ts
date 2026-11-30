import { describe, expect, it } from 'vitest';
import { algMigrateLegacy, algNormalizeAny } from '../services/ALGMigration';
import { algAddSlot, algBpStats, algBpStatus, algInRange, algPatientBp, algPatientSugar, algRemoveSlot, algRenameSlot, algSaveBp, algSaveSugar, algSlotForTime, algSugarStatus, algToMgdl, algValidateBp, algValidateSugar, algDeleteBp } from '../services/ALGMonitoringService';
import { algBuildBpReportPdf, algBuildSugarReportPdf } from '../services/ALGMonitorPdf';

const base = algMigrateLegacy({ patients: [{ id: 'p_1', patientCode: 'NHC-101', name: 'Ali', age: '50' }] }).db;
const bp = (o = {}) => ({ date: '2026-10-20', time: '08:00', slot: 'morning' as const, systolic: '150', diastolic: '95', pulse: '80', note: '', ...o });
const bs = (o = {}) => ({ date: '2026-10-20', time: '07:00', slot: 'Fasting', context: 'fasting' as const, value: '130', unit: 'mg/dL' as const, note: '', ...o });
const range = { from: '', to: '' };

describe('blood pressure', () => {
  it('validates sensible values', () => {
    expect(Object.keys(algValidateBp(bp()))).toHaveLength(0);
    expect(algValidateBp(bp({ systolic: '80', diastolic: '90' }))).toHaveProperty('systolic');
    expect(algValidateBp(bp({ systolic: 'abc' }))).toHaveProperty('systolic');
    expect(algValidateBp(bp({ date: '2999-01-01' }))).toHaveProperty('date');
    expect(algValidateBp(bp({ pulse: '5' }))).toHaveProperty('pulse');
  });
  it('saves, edits, deletes and links to the patient', () => {
    let d = algSaveBp(base, 'p_1', bp()); d = algSaveBp(d, 'p_1', bp({ date: '2026-10-21', time: '18:00', slot: 'evening', systolic: '125', diastolic: '78' }));
    expect(algPatientBp(d, 'p_1', range)).toHaveLength(2); expect(algPatientBp(d, 'p_2', range)).toHaveLength(0);
    const id = d.bpReadings[0].id; d = algSaveBp(d, 'p_1', bp({ systolic: '135' }), id);
    expect(d.bpReadings).toHaveLength(2); expect(d.bpReadings[0].systolic).toBe(135);
    expect(algDeleteBp(d, id).bpReadings).toHaveLength(1);
  });
  it('classifies and summarises', () => {
    expect(algBpStatus(118, 76).label).toBe('Normal'); expect(algBpStatus(150, 95).level).toBe('high'); expect(algBpStatus(85, 55).level).toBe('low');
    const d = algSaveBp(algSaveBp(base, 'p_1', bp()), 'p_1', bp({ time: '19:00', slot: 'evening', systolic: '110', diastolic: '70' }));
    const st = algBpStats(d.bpReadings); expect(st.count).toBe(2); expect(st.avgSys).toBe(130); expect(st.high).toBe(1); expect(st.bySlot.map(s => s.slot)).toEqual(['morning', 'evening']);
  });
  it('picks a time-of-day slot from the time', () => { expect(algSlotForTime('08:30')).toBe('morning'); expect(algSlotForTime('14:00')).toBe('afternoon'); expect(algSlotForTime('20:00')).toBe('evening'); });
  it('filters by date range', () => {
    const l = [{ date: '2026-10-01' }, { date: '2026-10-15' }, { date: '2026-10-30' }];
    expect(algInRange(l, { from: '2026-10-10', to: '2026-10-20' })).toHaveLength(1);
  });
});

describe('blood sugar', () => {
  it('validates per unit', () => {
    expect(algValidateSugar(bs({ value: '7.2', unit: 'mmol/L' }))).toEqual({});
    expect(algValidateSugar(bs({ value: '7.2' }))).toHaveProperty('value');
    expect(algValidateSugar(bs({ slot: '' }))).toHaveProperty('slot');
  });
  it('converts units and classifies by context', () => {
    expect(Math.round(algToMgdl(7, 'mmol/L'))).toBe(126);
    expect(algSugarStatus({ value: 130, unit: 'mg/dL', context: 'fasting' }).level).toBe('high');
    expect(algSugarStatus({ value: 130, unit: 'mg/dL', context: 'after meal' }).level).toBe('good');
    expect(algSugarStatus({ value: 60, unit: 'mg/dL', context: 'random' }).level).toBe('low');
    expect(algSugarStatus({ value: 5, unit: 'mmol/L', context: 'fasting' }).level).toBe('good');
  });
  it('saves readings per patient', () => { const d = algSaveSugar(base, 'p_1', bs()); expect(algPatientSugar(d, 'p_1', range)).toHaveLength(1); });
  it('time slots can be added, renamed and removed without touching old readings', () => {
    let d = algAddSlot(base, '3 AM'); expect(d.sugarSlots).toContain('3 AM'); expect(() => algAddSlot(d, '3 am')).toThrow();
    d = algSaveSugar(d, 'p_1', bs({ slot: '3 AM' })); d = algRenameSlot(d, '3 AM', 'Night'); expect(d.sugarReadings[0].slot).toBe('Night');
    d = algRemoveSlot(d, 'Night'); expect(d.sugarSlots).not.toContain('Night'); expect(d.sugarReadings[0].slot).toBe('Night');
  });
});

describe('storage compatibility and reports', () => {
  it('older saved data gets the new empty lists and default slots', () => {
    const old = algNormalizeAny({ dbVersion: 4, patients: [], prescriptions: [], medicines: [], compounds: [], visits: [], payments: [], counters: { patient: 0, rx: 0, singleCode: 100, comboCode: 200 } }).db;
    expect(old.bpReadings).toEqual([]); expect(old.sugarSlots).toContain('Fasting');
  });
  it('builds A4 reports', () => {
    const d = algSaveSugar(algSaveBp(base, 'p_1', bp()), 'p_1', bs());
    const a = algBuildBpReportPdf(d.patients[0], d.bpReadings, range).internal.pageSize; expect(Math.round(a.getWidth())).toBe(210);
    expect(algBuildSugarReportPdf(d.patients[0], d.sugarReadings, range, 'mmol/L').getNumberOfPages()).toBe(1);
    expect(algBuildBpReportPdf(d.patients[0], [], range).getNumberOfPages()).toBe(1);
  });
  it('a long list paginates', () => {
    let d = base; for (let i = 0; i < 90; i++) d = algSaveBp(d, 'p_1', bp({ date: `2026-09-${String((i % 28) + 1).padStart(2, '0')}`, time: `${String(i % 24).padStart(2, '0')}:10` }));
    expect(algBuildBpReportPdf(d.patients[0], algPatientBp(d, 'p_1', range), range).getNumberOfPages()).toBeGreaterThan(1);
  });
});
