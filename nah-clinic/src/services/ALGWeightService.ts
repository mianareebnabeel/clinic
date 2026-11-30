import type { ALGDb, ALGPatient, ALGWeightReading } from '../types/ALGTypes';
import { algGenId, algToday } from '../utils/ALGUtils';
import type { ALGLevel } from './ALGMonitoringService';
import { algInRange, type ALGRange } from './ALGMonitoringService';

/**
 * Weight / BMI tracking (v2.2.15), following the BP/sugar monitoring pattern.
 * Readings live on the patient record (patient.weightReadings), so they sync
 * with the patient — no new Supabase table. Height (cm) is an optional field
 * on the patient record; BMI needs both a weight and a height.
 */

export interface ALGWeightInput { date: string; weightKg: string; note: string }

export function algValidateWeight(i: ALGWeightInput): Record<string, string> {
  const e: Record<string, string> = {};
  const w = Number(i.weightKg);
  if (!i.date) e.date = 'Choose the date.';
  else if (i.date > algToday()) e.date = 'Date cannot be in the future.';
  if (!i.weightKg || !Number.isFinite(w) || w < 2 || w > 400) e.weightKg = 'Weight should be 2–400 kg.';
  return e;
}

export function algValidateHeight(heightCm: number | undefined): string | undefined {
  if (heightCm === undefined) return undefined;
  if (!Number.isFinite(heightCm) || heightCm < 50 || heightCm > 250) return 'Height should be 50–250 cm.';
  return undefined;
}

/** BMI = kg / m², to one decimal. null when the height is missing. */
export function algBmi(weightKg: number, heightCm: number | undefined | null): number | null {
  if (!weightKg || !heightCm || heightCm <= 0) return null;
  const m = heightCm / 100;
  return Math.round((weightKg / (m * m)) * 10) / 10;
}

/** Standard WHO bands. A guide for the doctor, not a diagnosis. */
export function algBmiCategory(bmi: number | null): { label: string; level: ALGLevel } {
  if (bmi === null) return { label: '—', level: 'good' };
  if (bmi < 18.5) return { label: 'Underweight', level: 'low' };
  if (bmi < 25) return { label: 'Normal', level: 'good' };
  if (bmi < 30) return { label: 'Overweight', level: 'watch' };
  return { label: 'Obese', level: 'high' };
}

export function algSaveWeight(db: ALGDb, patientId: string, i: ALGWeightInput, editId?: string): ALGDb {
  const err = algValidateWeight(i);
  if (Object.keys(err).length) throw new Error(Object.values(err)[0]);
  return {
    ...db,
    patients: db.patients.map(p => {
      if (p.id !== patientId) return p;
      const list = p.weightReadings ?? [];
      const r: ALGWeightReading = {
        id: editId ?? algGenId('wt'), patientId, date: i.date, weightKg: Number(i.weightKg),
        note: i.note.trim(), createdAt: list.find(x => x.id === editId)?.createdAt ?? new Date().toISOString(),
      };
      const next = editId ? list.map(x => (x.id === editId ? r : x)) : [...list, r];
      return { ...p, weightReadings: next };
    }),
  };
}

export const algDeleteWeight = (db: ALGDb, patientId: string, id: string): ALGDb => ({
  ...db,
  patients: db.patients.map(p => (p.id === patientId ? { ...p, weightReadings: (p.weightReadings ?? []).filter(x => x.id !== id) } : p)),
});

/** Readings oldest first, in range. */
export function algPatientWeights(patient: ALGPatient, range: ALGRange): ALGWeightReading[] {
  return algInRange(patient.weightReadings ?? [], range).sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));
}

/** The latest reading (by date), with its BMI when the height is known. */
export function algLatestWeight(patient: ALGPatient): { reading: ALGWeightReading; bmi: number | null } | null {
  const list = patient.weightReadings ?? [];
  if (list.length === 0) return null;
  const reading = [...list].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))[0];
  return { reading, bmi: algBmi(reading.weightKg, patient.heightCm) };
}
