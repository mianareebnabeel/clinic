import type { ALGBpReading, ALGSugarReading, ALGSugarUnit } from '../types/ALGTypes';
import { algBpStatus, algFromMgdl, algSugarStatus, algTimestamp, algToMgdl, ALG_BP_SLOTS, type ALGRange } from './ALGMonitoringService';
import type { ALGSeries } from '../utils/ALGChartMath';

export type ALGBpMetric = 'systolic' | 'diastolic' | 'pulse';
export const ALG_SLOT_COLORS: Record<string, string> = { morning: '#b07d00', afternoon: 'var(--alg-c-green)', evening: '#5b3fa0', other: 'var(--alg-c-grey)' };
const PALETTE = ['var(--alg-c-blue)', '#b07d00', 'var(--alg-c-green)', '#5b3fa0', 'var(--alg-c-red)', '#0f7c8a', '#8a5a00', 'var(--alg-c-grey)'];
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const noon = (date: string) => new Date(`${date}T12:00`).getTime();

/** The period of the same length right before `r`. Undefined for open-ended ranges. */
export function algPrevRange(r: ALGRange): ALGRange | undefined {
  if (!r.from || !r.to) return undefined;
  const day = 86400000; const from = Date.parse(r.from), to = Date.parse(r.to);
  if (!(to >= from)) return undefined;
  const len = Math.round((to - from) / day) + 1; const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
  return { from: iso(from - len * day), to: iso(from - day) };
}

/* ---------- Blood pressure ---------- */
const val = (r: ALGBpReading, m: ALGBpMetric) => (m === 'pulse' ? r.pulse : r[m]);

export function algBpSlotSeries(list: ALGBpReading[], metric: ALGBpMetric): ALGSeries[] {
  return ALG_BP_SLOTS.map(({ id, label }) => ({ name: label, color: ALG_SLOT_COLORS[id],
    points: list.filter(r => r.slot === id && val(r, metric) !== undefined).map(r => ({ t: algTimestamp(r), y: val(r, metric)! })) })).filter(s => s.points.length);
}
export function algBpDailySeries(list: ALGBpReading[]): ALGSeries[] {
  const days = [...new Set(list.map(r => r.date))].sort();
  const pt = (m: ALGBpMetric) => days.map(d => ({ t: noon(d), y: Math.round(avg(list.filter(r => r.date === d).map(r => val(r, m)).filter((x): x is number => x !== undefined))) }));
  return [{ name: 'Systolic (daily average)', color: 'var(--alg-c-red)', points: pt('systolic') }, { name: 'Diastolic (daily average)', color: 'var(--alg-c-blue)', points: pt('diastolic') }];
}
export interface ALGBpSlotRow { slot: string; label: string; color: string; count: number; avgSys: number; avgDia: number; avgPulse: number; high: number }
export function algBpSlotRows(list: ALGBpReading[]): ALGBpSlotRow[] {
  return ALG_BP_SLOTS.map(({ id, label }) => {
    const l = list.filter(r => r.slot === id);
    return { slot: id, label, color: ALG_SLOT_COLORS[id], count: l.length, avgSys: avg(l.map(r => r.systolic)), avgDia: avg(l.map(r => r.diastolic)), avgPulse: avg(l.filter(r => r.pulse).map(r => r.pulse!)),
      high: l.filter(r => algBpStatus(r.systolic, r.diastolic).level === 'high').length };
  }).filter(r => r.count);
}
/** Share of readings below 140/90. */
export function algBpControlRate(list: ALGBpReading[]): number | undefined {
  return list.length ? list.filter(r => r.systolic < 140 && r.diastolic < 90).length / list.length : undefined;
}
export function algChange(now: number, before: number | undefined): number | undefined { return before === undefined || before === 0 || now === 0 ? undefined : now - before; }

/* ---------- Blood sugar ---------- */
const disp = (r: ALGSugarReading, u: ALGSugarUnit) => algFromMgdl(algToMgdl(r.value, r.unit), u);
const round = (v: number, u: ALGSugarUnit) => (u === 'mmol/L' ? Math.round(v * 10) / 10 : Math.round(v));

export function algSugarAllSeries(list: ALGSugarReading[], u: ALGSugarUnit): ALGSeries[] {
  return [{ name: `Blood sugar (${u})`, color: 'var(--alg-c-blue)', points: list.map(r => ({ t: algTimestamp(r), y: round(disp(r, u), u) })) }];
}
export function algSugarSlotSeries(list: ALGSugarReading[], u: ALGSugarUnit, order: string[]): ALGSeries[] {
  const names = [...new Set([...order.filter(s => list.some(r => r.slot === s)), ...list.map(r => r.slot)])];
  return names.map((n, i) => ({ name: n, color: PALETTE[i % PALETTE.length], points: list.filter(r => r.slot === n).map(r => ({ t: algTimestamp(r), y: round(disp(r, u), u) })) }));
}
export function algSugarDailySeries(list: ALGSugarReading[], u: ALGSugarUnit): ALGSeries[] {
  const days = [...new Set(list.map(r => r.date))].sort();
  return [{ name: `Daily average (${u})`, color: 'var(--alg-c-blue)', points: days.map(d => ({ t: noon(d), y: round(avg(list.filter(r => r.date === d).map(r => disp(r, u))), u) })) }];
}
export interface ALGSugarSlotRow { slot: string; count: number; avg: number; min: number; max: number; level: string }
/** Per-slot summary in the chosen unit, in the order of the configured slots. */
export function algSugarSlotRows(list: ALGSugarReading[], u: ALGSugarUnit, order: string[]): ALGSugarSlotRow[] {
  const names = [...new Set([...order.filter(s => list.some(r => r.slot === s)), ...list.map(r => r.slot)])];
  return names.map(n => {
    const l = list.filter(r => r.slot === n); const v = l.map(r => disp(r, u)); const mg = avg(l.map(r => algToMgdl(r.value, r.unit)));
    const ctx = l[0].context;
    return { slot: n, count: l.length, avg: round(avg(v), u), min: round(Math.min(...v), u), max: round(Math.max(...v), u), level: algSugarStatus({ value: mg, unit: 'mg/dL', context: ctx }).level };
  });
}
/** Share of readings that are neither high nor low. */
export function algSugarControlRate(list: ALGSugarReading[]): number | undefined {
  return list.length ? list.filter(r => algSugarStatus(r).level === 'good' || algSugarStatus(r).level === 'watch').length / list.length : undefined;
}
export const algAvgMgdl = (list: ALGSugarReading[]) => avg(list.map(r => algToMgdl(r.value, r.unit)));
export const algAvgSys = (list: ALGBpReading[]) => avg(list.map(r => r.systolic));
export const algAvgDia = (list: ALGBpReading[]) => avg(list.map(r => r.diastolic));
