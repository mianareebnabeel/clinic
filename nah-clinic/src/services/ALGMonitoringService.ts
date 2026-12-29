import type { ALGBpReading, ALGBpSlot, ALGDb, ALGSugarContext, ALGSugarReading, ALGSugarUnit } from '../types/ALGTypes';
import { algGenId, algToday } from '../utils/ALGUtils';
import { algNormalizeDigits } from '../utils/ALGSearch';
import { algIsValidDate, algIsValidTime } from '../utils/ALGValidate';

export const ALG_BP_SLOTS: { id: ALGBpSlot; label: string }[] = [
  { id: 'morning', label: 'Morning' }, { id: 'afternoon', label: 'Afternoon' }, { id: 'evening', label: 'Evening' }, { id: 'other', label: 'Other' },
];
export const ALG_SUGAR_CONTEXTS: ALGSugarContext[] = ['fasting', 'before meal', 'after meal', 'bedtime', 'random'];
export const ALG_MGDL_PER_MMOL = 18.0182;

export interface ALGRange { from: string; to: string }

export function algRangeDays(days: number | 'all'): ALGRange {
  if (days === 'all') return { from: '', to: '' };
  const d = new Date(); d.setDate(d.getDate() - (days - 1));
  const f = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return { from: f, to: algToday() };
}
export function algInRange<T extends { date: string }>(list: T[], r: ALGRange): T[] {
  const [from, to] = r.from && r.to && r.from > r.to ? [r.to, r.from] : [r.from, r.to];
  return list.filter(x => algIsValidDate(x.date) && (!from || x.date >= from) && (!to || x.date <= to));
}
export const algByTime = <T extends { date: string; time: string }>(a: T, b: T) => (a.date + a.time).localeCompare(b.date + b.time);
export function algTimestamp(r: { date: string; time: string }): number { return new Date(`${r.date}T${r.time || '00:00'}`).getTime(); }

export function algSlotForTime(time: string): ALGBpSlot {
  const h = parseInt(time.split(':')[0], 10);
  if (Number.isNaN(h)) return 'other';
  return h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening';
}

/* ---------- Blood pressure ---------- */
export interface ALGBpInput { date: string; time: string; slot: ALGBpSlot; systolic: string; diastolic: string; pulse: string; note: string }

export function algValidateBp(i: ALGBpInput): Record<string, string> {
  const e: Record<string, string> = {}; const s = Number(algNormalizeDigits(i.systolic)), d = Number(algNormalizeDigits(i.diastolic));
  if (!i.date) e.date = 'Choose the date.'; else if (!algIsValidDate(i.date)) e.date = 'Enter a real date.'; else if (i.date > algToday()) e.date = 'Date cannot be in the future.';
  if (!i.time) e.time = 'Enter the time.'; else if (!algIsValidTime(i.time)) e.time = 'Enter a real time.';
  if (!i.systolic || !Number.isFinite(s) || s < 50 || s > 300) e.systolic = 'Systolic should be 50–300.';
  if (!i.diastolic || !Number.isFinite(d) || d < 30 || d > 200) e.diastolic = 'Diastolic should be 30–200.';
  if (!e.systolic && !e.diastolic && s <= d) e.systolic = 'Systolic must be higher than diastolic.';
  if (i.pulse && (!Number.isFinite(Number(i.pulse)) || Number(i.pulse) < 20 || Number(i.pulse) > 250)) e.pulse = 'Pulse should be 20–250.';
  return e;
}
export function algSaveBp(db: ALGDb, patientId: string, i: ALGBpInput, editId?: string): ALGDb {
  const err = algValidateBp(i); if (Object.keys(err).length) throw new Error(Object.values(err)[0]);
  if (!db.patients.some(p => p.id === patientId)) throw new Error('This patient no longer exists.');
  if (editId && !db.bpReadings.some(x => x.id === editId)) throw new Error('This reading no longer exists. It may have been deleted on another device.');
  const r: ALGBpReading = { id: editId ?? algGenId('bp'), patientId, date: i.date, time: i.time, slot: i.slot, systolic: Number(algNormalizeDigits(i.systolic)), diastolic: Number(algNormalizeDigits(i.diastolic)),
    pulse: i.pulse ? Number(algNormalizeDigits(i.pulse)) : undefined, note: i.note.trim(), createdAt: db.bpReadings.find(x => x.id === editId)?.createdAt ?? new Date().toISOString() };
  return { ...db, bpReadings: editId ? db.bpReadings.map(x => (x.id === editId ? r : x)) : [...db.bpReadings, r] };
}
export const algDeleteBp = (db: ALGDb, id: string): ALGDb => ({ ...db, bpReadings: db.bpReadings.filter(x => x.id !== id) });
export const algPatientBp = (db: ALGDb, pid: string, r: ALGRange) => algInRange(db.bpReadings.filter(x => x.patientId === pid), r).sort(algByTime);

export type ALGLevel = 'good' | 'watch' | 'high' | 'low';
/** Reference bands (AHA-style). A guide for the doctor, not a diagnosis. */
export function algBpStatus(s: number, d: number): { label: string; level: ALGLevel } {
  if (s >= 180 || d >= 120) return { label: 'Very high', level: 'high' };
  if (s >= 140 || d >= 90) return { label: 'High (stage 2)', level: 'high' };
  if (s >= 130 || d >= 80) return { label: 'High (stage 1)', level: 'watch' };
  if (s >= 120) return { label: 'Elevated', level: 'watch' };
  if (s < 90 || d < 60) return { label: 'Low', level: 'low' };
  return { label: 'Normal', level: 'good' };
}

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
export interface ALGBpStats { count: number; avgSys: number; avgDia: number; avgPulse: number; minSys: number; maxSys: number; minDia: number; maxDia: number; bySlot: { slot: ALGBpSlot; count: number; avgSys: number; avgDia: number }[]; high: number }
export function algBpStats(list: ALGBpReading[]): ALGBpStats {
  const sys = list.map(r => r.systolic), dia = list.map(r => r.diastolic);
  return {
    count: list.length, avgSys: avg(sys), avgDia: avg(dia), avgPulse: avg(list.filter(r => r.pulse).map(r => r.pulse!)),
    minSys: sys.length ? Math.min(...sys) : 0, maxSys: sys.length ? Math.max(...sys) : 0, minDia: dia.length ? Math.min(...dia) : 0, maxDia: dia.length ? Math.max(...dia) : 0,
    bySlot: ALG_BP_SLOTS.map(({ id }) => { const l = list.filter(r => r.slot === id); return { slot: id, count: l.length, avgSys: avg(l.map(r => r.systolic)), avgDia: avg(l.map(r => r.diastolic)) }; }).filter(x => x.count),
    high: list.filter(r => algBpStatus(r.systolic, r.diastolic).level === 'high').length,
  };
}

/* ---------- Blood sugar ---------- */
export const algToMgdl = (v: number, u: ALGSugarUnit) => (u === 'mmol/L' ? v * ALG_MGDL_PER_MMOL : v);
export const algFromMgdl = (mg: number, u: ALGSugarUnit) => (u === 'mmol/L' ? mg / ALG_MGDL_PER_MMOL : mg);
export const algFmtSugar = (v: number, u: ALGSugarUnit) => (u === 'mmol/L' ? v.toFixed(1) : String(Math.round(v)));

export interface ALGSugarInput { date: string; time: string; slot: string; context: ALGSugarContext; value: string; unit: ALGSugarUnit; note: string }

export function algValidateSugar(i: ALGSugarInput): Record<string, string> {
  const e: Record<string, string> = {}; const v = Number(algNormalizeDigits(i.value));
  if (!i.date) e.date = 'Choose the date.'; else if (!algIsValidDate(i.date)) e.date = 'Enter a real date.'; else if (i.date > algToday()) e.date = 'Date cannot be in the future.';
  if (!i.time) e.time = 'Enter the time.'; else if (!algIsValidTime(i.time)) e.time = 'Enter a real time.';
  if (!i.slot.trim()) e.slot = 'Choose a time slot.';
  const [lo, hi] = i.unit === 'mmol/L' ? [0.5, 55] : [10, 1000];
  if (!i.value || !Number.isFinite(v) || v < lo || v > hi) e.value = `Value should be ${lo}–${hi} ${i.unit}.`;
  return e;
}
export function algSaveSugar(db: ALGDb, patientId: string, i: ALGSugarInput, editId?: string): ALGDb {
  const err = algValidateSugar(i); if (Object.keys(err).length) throw new Error(Object.values(err)[0]);
  if (!db.patients.some(p => p.id === patientId)) throw new Error('This patient no longer exists.');
  if (editId && !db.sugarReadings.some(x => x.id === editId)) throw new Error('This reading no longer exists. It may have been deleted on another device.');
  const r: ALGSugarReading = { id: editId ?? algGenId('bs'), patientId, date: i.date, time: i.time, slot: i.slot.trim(), context: i.context, value: Number(algNormalizeDigits(i.value)), unit: i.unit, note: i.note.trim(),
    createdAt: db.sugarReadings.find(x => x.id === editId)?.createdAt ?? new Date().toISOString() };
  return { ...db, sugarReadings: editId ? db.sugarReadings.map(x => (x.id === editId ? r : x)) : [...db.sugarReadings, r] };
}
export const algDeleteSugar = (db: ALGDb, id: string): ALGDb => ({ ...db, sugarReadings: db.sugarReadings.filter(x => x.id !== id) });
export const algPatientSugar = (db: ALGDb, pid: string, r: ALGRange) => algInRange(db.sugarReadings.filter(x => x.patientId === pid), r).sort(algByTime);

/** Reference bands in mg/dL by when the reading was taken. A guide for the doctor, not a diagnosis. */
export function algSugarStatus(r: Pick<ALGSugarReading, 'value' | 'unit' | 'context'>): { label: string; level: ALGLevel } {
  const mg = algToMgdl(r.value, r.unit);
  if (mg < 70) return { label: 'Low', level: 'low' };
  if (r.context === 'fasting' || r.context === 'before meal') {
    if (mg < 100) return { label: 'Normal', level: 'good' };
    if (mg < 126) return { label: 'Raised', level: 'watch' };
    return { label: 'High', level: 'high' };
  }
  if (r.context === 'after meal') {
    if (mg < 140) return { label: 'Normal', level: 'good' };
    if (mg < 200) return { label: 'Raised', level: 'watch' };
    return { label: 'High', level: 'high' };
  }
  if (mg < 140) return { label: 'Normal', level: 'good' };
  if (mg < 200) return { label: 'Raised', level: 'watch' };
  return { label: 'High', level: 'high' };
}
export interface ALGSugarStats { count: number; avg: number; min: number; max: number; low: number; high: number; normal: number }
/** Values in mg/dL; convert for display with algFromMgdl. */
export function algSugarStats(list: ALGSugarReading[]): ALGSugarStats {
  const mg = list.map(r => algToMgdl(r.value, r.unit)); const st = list.map(algSugarStatus);
  return { count: list.length, avg: avg(mg), min: mg.length ? Math.min(...mg) : 0, max: mg.length ? Math.max(...mg) : 0,
    low: st.filter(s => s.level === 'low').length, high: st.filter(s => s.level === 'high').length, normal: st.filter(s => s.level === 'good').length };
}

/* ---------- Configurable sugar time slots ---------- */
export function algAddSlot(db: ALGDb, name: string): ALGDb {
  const n = name.trim(); if (!n) throw new Error('Enter a slot name.');
  if (db.sugarSlots.some(s => s.toLowerCase() === n.toLowerCase())) throw new Error('This slot already exists.');
  return { ...db, sugarSlots: [...db.sugarSlots, n] };
}
/** Removing a slot from the list never changes readings already recorded with it. */
export const algRemoveSlot = (db: ALGDb, name: string): ALGDb => ({ ...db, sugarSlots: db.sugarSlots.filter(s => s !== name) });
export function algRenameSlot(db: ALGDb, from: string, to: string): ALGDb {
  if (!db.sugarSlots.includes(from)) throw new Error('This time slot no longer exists.');
  const n = to.trim(); if (!n) throw new Error('Enter a slot name.');
  if (db.sugarSlots.some(s => s !== from && s.toLowerCase() === n.toLowerCase())) throw new Error('This slot already exists.');
  return { ...db, sugarSlots: db.sugarSlots.map(s => (s === from ? n : s)), sugarReadings: db.sugarReadings.map(r => (r.slot === from ? { ...r, slot: n } : r)) };
}
