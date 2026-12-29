import { algNormalizeDigits } from './ALGSearch';

/** Shared validators (v2.2.55, B9/B10): real calendar dates, real times, whole rupees, sane caps. */

/** True only for a real calendar date in YYYY-MM-DD form (2026-02-30 is false). */
export function algIsValidDate(s: unknown): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s ?? '').trim());
  if (!m) return false;
  const y = Number(m[1]); const mo = Number(m[2]); const d = Number(m[3]);
  if (y < 1900 || y > 2100 || mo < 1 || mo > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

/** True for HH:MM (24h) or h:MM AM/PM times that exist (25:99 is false). */
export function algIsValidTime(s: unknown): boolean {
  const t = algNormalizeDigits(s).trim().toUpperCase();
  const m = /^(\d{1,2}):(\d{2})\s*(AM|PM)?$/.exec(t);
  if (!m) return false;
  const h = Number(m[1]); const min = Number(m[2]);
  if (min > 59) return false;
  return m[3] ? h >= 1 && h <= 12 : h <= 23;
}

/** Money cap: no single clinic amount above this is accepted as typed (typo guard). */
export const ALG_MAX_MONEY = 10_000_000;

/**
 * Whole-rupee check for typed money (payments, expenses, variant prices):
 * returns an error message, or undefined when the amount is acceptable.
 * Paisa typed by hand is refused with a plain message instead of being
 * silently rounded in one place and kept in another.
 */
export function algWholeRupeeError(v: unknown, label = 'Amount'): string | undefined {
  const n = typeof v === 'number' ? v : Number(algNormalizeDigits(v).replace(/,/g, ''));
  if (!Number.isFinite(n)) return `${label} must be a number.`;
  if (n < 0) return `${label} cannot be negative.`;
  if (!Number.isInteger(n)) return `${label} must be in whole rupees (no paisa).`;
  if (n > ALG_MAX_MONEY) return `${label} looks too large — please check the amount.`;
  return undefined;
}

/** Age in years from free text, Urdu digits included ("۳۴", "34 years", "6 months" -> 0). Null when unreadable. */
export function algParseAgeYears(age: unknown): number | null {
  const t = algNormalizeDigits(age).trim().toLowerCase();
  const m = /^(\d{1,3})\s*(years?|yrs?|y|months?|m)?$/.exec(t);
  if (!m) return null;
  const n = Number(m[1]);
  if (m[2] && /^(months?|m)$/.test(m[2])) return Math.floor(n / 12);
  return n;
}
