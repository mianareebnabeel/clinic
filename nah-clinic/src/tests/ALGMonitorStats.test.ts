import { describe, expect, it } from 'vitest';
import { algMigrateLegacy } from '../services/ALGMigration';
import { algSaveBp, algSaveSugar, algPatientBp, algPatientSugar } from '../services/ALGMonitoringService';
import { algBpDailySeries, algBpSlotRows, algBpSlotSeries, algBpControlRate, algPrevRange, algSugarSlotRows, algSugarSlotSeries, algSugarDailySeries } from '../services/ALGMonitorStats';

const all = { from: '', to: '' };
let db = algMigrateLegacy({ patients: [{ id: 'p_1', patientCode: 'NHC-101', name: 'Ali' }] }).db;
const bp = (date: string, time: string, slot: 'morning' | 'afternoon' | 'evening', s: number, d: number) => { db = algSaveBp(db, 'p_1', { date, time, slot, systolic: String(s), diastolic: String(d), pulse: '', note: '' }); };
bp('2026-10-01', '08:00', 'morning', 150, 95); bp('2026-10-01', '14:00', 'afternoon', 130, 85); bp('2026-10-01', '20:00', 'evening', 120, 80);
bp('2026-10-02', '08:00', 'morning', 146, 92);
const list = algPatientBp(db, 'p_1', all);

describe('dynamic BP stats', () => {
  it('splits into morning / afternoon / evening with correct averages', () => {
    const rows = algBpSlotRows(list);
    expect(rows.map(r => r.slot)).toEqual(['morning', 'afternoon', 'evening']);
    expect(rows[0]).toMatchObject({ count: 2, avgSys: 148, avgDia: 93.5, high: 2 });
  });
  it('builds one series per slot and daily averages', () => {
    expect(algBpSlotSeries(list, 'systolic').map(s => s.name)).toEqual(['Morning', 'Afternoon', 'Evening']);
    const d = algBpDailySeries(list); expect(d[0].points.map(p => p.y)).toEqual([133, 146]);   // (150+130+120)/3, 146
  });
  it('updates when a new reading is added', () => {
    bp('2026-10-03', '15:00', 'afternoon', 138, 88);
    expect(algBpSlotRows(algPatientBp(db, 'p_1', all)).find(r => r.slot === 'afternoon')!.count).toBe(2);
  });
  it('share under 140/90 and previous period', () => {
    expect(algBpControlRate(list)).toBe(0.5); expect(algBpControlRate([])).toBeUndefined();
    expect(algPrevRange({ from: '2026-10-08', to: '2026-10-14' })).toEqual({ from: '2026-10-01', to: '2026-10-07' }); expect(algPrevRange(all)).toBeUndefined();
  });
});

describe('dynamic sugar stats', () => {
  const sg = (date: string, slot: string, ctx: 'fasting' | 'after meal', v: string, unit: 'mg/dL' | 'mmol/L' = 'mg/dL') => { db = algSaveSugar(db, 'p_1', { date, time: '09:00', slot, context: ctx, value: v, unit, note: '' }); };
  sg('2026-10-01', 'Fasting', 'fasting', '130'); sg('2026-10-02', 'Fasting', 'fasting', '110'); sg('2026-10-02', 'After breakfast', 'after meal', '9', 'mmol/L');
  const l = algPatientSugar(db, 'p_1', all);
  it('groups by the configured slots, in order, converting units', () => {
    const rows = algSugarSlotRows(l, 'mg/dL', db.sugarSlots);
    expect(rows.map(r => r.slot)).toEqual(['Fasting', 'After breakfast']);
    expect(rows[0]).toMatchObject({ count: 2, avg: 120, min: 110, max: 130 }); expect(rows[1].avg).toBe(162);   // 9 mmol/L ≈ 162 mg/dL
    expect(algSugarSlotRows(l, 'mmol/L', db.sugarSlots)[0].avg).toBe(6.7);
  });
  it('builds slot and daily series', () => {
    expect(algSugarSlotSeries(l, 'mg/dL', db.sugarSlots).map(s => s.name)).toEqual(['Fasting', 'After breakfast']);
    expect(algSugarDailySeries(l, 'mg/dL')[0].points).toHaveLength(2);
  });
});
