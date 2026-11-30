import type { ALGDb } from '../types/ALGTypes';

/**
 * Patient registration numbers: NHC-101, NHC-102, … (v2.2.14).
 * The old PT-0001 format told every patient exactly which number they were;
 * the NHC- prefix with a 101 start keeps the sequence (easy for the clinic —
 * numbers still go up in registration order) without advertising it.
 */
export const ALG_PATIENT_CODE_PREFIX = 'NHC-';
export const ALG_PATIENT_CODE_START = 101;
/** The format used before v2.2.14 (PT-0001). Kept only for the one-way migration in ALGMigration. */
export const ALG_OLD_PATIENT_CODE_PREFIX = 'PT-';

export function algFormatPatientCode(n: number): string {
  return `${ALG_PATIENT_CODE_PREFIX}${n}`;
}

/** The number inside an NHC- code, or null for anything else. */
export function algParsePatientCode(code: string | undefined): number | null {
  const m = /^NHC-(\d+)$/.exec(String(code || ''));
  return m ? parseInt(m[1], 10) : null;
}

/** The number inside an old PT- code, or null. Used only to preserve registration order during migration. */
export function algParseOldPatientCode(code: string | undefined): number | null {
  const m = /^PT-(\d+)$/.exec(String(code || ''));
  return m ? parseInt(m[1], 10) : null;
}

/** The next patient number from a counter value: never below the 101 start. */
export function algNextPatientNumber(counter: number): number {
  return Math.max(Math.floor(counter) || 0, ALG_PATIENT_CODE_START - 1) + 1;
}

/** Hands out the next NHC- code, advancing the db counter (mirrors algNextSingleCode). */
export function algNextPatientCode(db: ALGDb): string {
  db.counters.patient = algNextPatientNumber(db.counters.patient);
  return algFormatPatientCode(db.counters.patient);
}
