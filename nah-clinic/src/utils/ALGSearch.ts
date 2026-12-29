/**
 * Search normalisation (v2.2.55, B11): one shared rule for every search box.
 * Urdu/Arabic digits become Latin digits, Arabic yeh/kaf/heh variants fold to
 * the Urdu forms people type, diacritics and tatweel drop, and matching is
 * multi-word: every typed word must match somewhere (any order), with phone
 * numbers compared digit-only so dashes/spaces never hide a patient.
 */
const DIGITS: Record<string, string> = {};
'۰۱۲۳۴۵۶۷۸۹'.split('').forEach((c, i) => { DIGITS[c] = String(i); }); // Urdu/Persian digits
'٠١٢٣٤٥٦٧٨٩'.split('').forEach((c, i) => { DIGITS[c] = String(i); }); // Arabic-Indic digits

export function algNormalizeDigits(s: unknown): string {
  return String(s ?? '').replace(/[۰-۹٠-٩]/g, c => DIGITS[c] ?? c);
}

export function algNormalizeSearchText(s: unknown): string {
  return algNormalizeDigits(s)
    .replace(/ي/g, 'ی') // Arabic yeh -> Urdu yeh
    .replace(/ك/g, 'ک') // Arabic kaf -> Urdu kaf
    .replace(/ه/g, 'ہ') // Arabic heh -> Urdu heh goal (word-final forms fold together)
    .replace(/ة/g, 'ہ')
    .replace(/[ً-ٰٟـ]/g, '') // harakat + tatweel
    .replace(/‌/g, ' ')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export const algDigitsOnly = (s: unknown): string => algNormalizeDigits(s).replace(/\D/g, '');

/**
 * Multi-word token match: every whitespace-separated word in the query must
 * appear in the haystack (normalised), in any order. A word that is mostly
 * digits also matches against the haystack's digits only (phone numbers).
 */
export function algMatchesSearch(haystack: unknown, query: unknown): boolean {
  const q = algNormalizeSearchText(query);
  if (!q) return true;
  const hay = algNormalizeSearchText(haystack);
  const hayDigits = algDigitsOnly(haystack);
  return q.split(' ').every(tok => {
    if (hay.includes(tok)) return true;
    const d = algDigitsOnly(tok);
    return d.length >= 3 && hayDigits.includes(d);
  });
}

/** Patient match used by every patient search: name, code and phone, tokenised. */
export function algPatientSearchMatch(
  p: { name?: string; patientCode?: string; contact?: string }, query: string,
): boolean {
  const q = algNormalizeSearchText(query);
  if (!q) return true;
  const hay = `${p.name ?? ''} ${p.patientCode ?? ''} ${p.contact ?? ''}`;
  if (algMatchesSearch(hay, q)) return true;
  // Bare number = registration number or phone fragment.
  const d = algDigitsOnly(q);
  if (d && !/[a-z؀-ۿ]/.test(q)) {
    return algDigitsOnly(p.patientCode).includes(d) || algDigitsOnly(p.contact).includes(d);
  }
  return false;
}
