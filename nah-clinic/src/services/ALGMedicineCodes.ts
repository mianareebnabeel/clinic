import type { ALGDb } from '../types/ALGTypes';

export const ALG_SINGLE_START = 101;
export const ALG_COMBO_START = 201;
export const ALG_CODE_PREFIX = 'NAH-';
/** The code separator used before v2.2.11 (NAH/101 → NAH-101). Kept only for the one-way migration in ALGMigration. */
export const ALG_OLD_CODE_PREFIX = 'NAH/';

/**
 * Rewrites an old NAH/ code to the NAH- form (NAH/101 → NAH-101). Already-migrated
 * NAH- codes and anything else pass through unchanged, so this is safe to run twice.
 */
export function algMigrateCode(code: string | undefined): string | undefined {
  if (!code) return code;
  return code.startsWith(ALG_OLD_CODE_PREFIX) ? ALG_CODE_PREFIX + code.slice(ALG_OLD_CODE_PREFIX.length) : code;
}

/**
 * Codes are handed out from a persistent counter and stored on the record, so they never
 * change when medicines are added, renamed, or sorted. Old alphabetical numbers are not used.
 */
export function algNextSingleCode(db: ALGDb): string {
  db.counters.singleCode = Math.max(db.counters.singleCode || 0, ALG_SINGLE_START - 1) + 1;
  return ALG_CODE_PREFIX + db.counters.singleCode;
}
export function algNextComboCode(db: ALGDb): string {
  db.counters.comboCode = Math.max(db.counters.comboCode || 0, ALG_COMBO_START - 1) + 1;
  return ALG_CODE_PREFIX + db.counters.comboCode;
}
/** Display label for a prescription line: privacy ON = code only, OFF = code + name. */
export function algItemLabel(code: string | undefined, name: string, hideNames: boolean): string {
  if (hideNames) return code || '—';
  return code ? `${code} · ${name}` : name;
}
