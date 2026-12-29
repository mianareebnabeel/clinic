import type { ALGDiscount, ALGRxItem, ALGRxLanguage } from '../types/ALGTypes';
import { ALG_FREQUENCIES } from './ALGPrescriptionService';
import { algNum } from '../utils/ALGUtils';

/**
 * Urdu prescription language (v2.2.24, item 5). The prescription is either
 * TOTALLY English (as before) or TOTALLY Urdu — never mixed on one page.
 * The Urdu template mirrors the English one (same ALG_RX_CSS structure, RTL);
 * this module holds every Urdu string and the translation of the structured
 * dose/frequency values the builder produces.
 *
 * What translates, and what does not:
 * - Labels, headers, blocks and the clinic details translate (the clinic's
 *   Urdu details live in Settings, editable like the English ones).
 * - Dose and frequency translate when they are STANDARD builder values
 *   (the fixed frequency list, the timing list, the per-form dose
 *   suggestions) — a dictionary + number patterns cover all of them.
 * - FREE TEXT cannot be translated: a custom frequency, custom dose text and
 *   the visit's instructions print exactly as typed (usually English).
 *   Remedy names are proper nouns and always stay Latin, as on any Urdu
 *   prescription in Pakistan. Money, dates and codes stay Latin too.
 */

/** The saved language, resolved: anything that is not 'ur' reads as English. */
export function algRxLanguageOf(raw: unknown): ALGRxLanguage {
  return raw === 'ur' ? 'ur' : 'en';
}

/** Every fixed label the Urdu prescription prints (the English twins live inline in ALGRxTemplate). */
export const ALG_RX_UR_LABELS = {
  contact: 'رابطہ:',
  date: 'تاریخ:',
  rxNo: 'نسخہ نمبر:',
  regNo: 'رجسٹریشن نمبر:',
  visit: 'معائنہ:',
  online: 'آن لائن',
  medicine: 'دوا',
  /** v2.2.29: the row-number column header ("Sr. No." in English). */
  srNo: 'نمبر شمار',
  potency: 'طاقت',
  dose: 'خوراک',
  freq: 'طریقہ استعمال',
  price: 'قیمت',
  total: 'کل',
  paid: 'ادا شدہ',
  balanceDue: 'بقایا رقم',
  paidInFull: 'مکمل ادائیگی ہو گئی',
  credit: 'اضافی ادائیگی',
  totalWithFee: 'کل (مشاورت فیس شامل ہے)',
  discount: 'رعایت',
  waivedFee: 'رعایت — مشاورت فیس نہیں لی گئی',
  feeBlock: 'مشاورت فیس',
  /** v2.2.28 (item 12): the three fee-block states, in Urdu. */
  notCharged: 'نہیں لی گئی',
  feeCharged: 'لی گئی فیس:',
  includedInTotal: '(کل میں شامل ہے)',
  instructions: 'ہدایات',
  /** v2.2.32 (item 4): the general homeopathic instruction, printed on every prescription below the visit's own instruction. */
  generalInstructions: 'دوا کھانے سے آدھا گھنٹہ پہلے یا بعد میں لیں۔ کافی، چائے، پودینہ اور تیز خوشبو والی اشیاء سے پرہیز کریں۔',
  /** v2.2.31 (item 3): the diagnosis heading is the Latin abbreviation "Dx"
      in BOTH languages (like ℞) — the Urdu word is no longer printed. */
  diagnosis: 'Dx',
  /** v2.2.28 (item 2): the vitals block heading. */
  vitals: 'علامات حیات',
  followup: 'دوبارہ معائنہ:',
  fullDoseDetails: 'مکمل خوراک کی تفصیل',
  phone: 'فون:',
  male: 'مرد',
  female: 'خاتون',
  years: 'سال',
} as const;

export function algDiscountLabelUrdu(discount: ALGDiscount | undefined | null): string {
  if (!discount) return ALG_RX_UR_LABELS.discount;
  return discount.type === 'percent' ? `رعایت (${algNum(discount.value)}%)` : ALG_RX_UR_LABELS.discount;
}

/** The 14 fixed frequencies, in the same order as ALG_FREQUENCIES. */
const ALG_FREQ_UR: Record<string, string> = {
  'Once daily': 'دن میں 1 مرتبہ',
  '2x daily': 'دن میں 2 مرتبہ',
  '3x daily': 'دن میں 3 مرتبہ',
  '4x daily': 'دن میں 4 مرتبہ',
  'Every 2 hours': 'ہر 2 گھنٹے بعد',
  'At bedtime': 'سوتے وقت',
  'As needed': 'ضرورت کے وقت',
  'Once a week': 'ہفتے میں 1 مرتبہ',
  'Twice a week': 'ہفتے میں 2 مرتبہ',
  'Every 2nd day': 'ہر دوسرے دن',
  'Every 3rd day': 'ہر تیسرے دن',
  '2 doses in 3 days': '3 دن میں 2 خوراکیں',
  'Once every 2 weeks': 'ہر 2 ہفتے میں 1 مرتبہ',
  'Once a month': 'مہینے میں 1 مرتبہ',
};

/** The timing options (ALGNewVisit TIMING). */
const ALG_TIMING_UR: Record<string, string> = {
  'Before meal': 'کھانے سے پہلے',
  'After meal': 'کھانے کے بعد',
  'Empty stomach': 'خالی پیٹ',
  'With water': 'پانی کے ساتھ',
};

/** True when every standard frequency has a Urdu translation (a test asserts this, so a new frequency cannot ship untranslated). */
export function algUrduFrequenciesComplete(): boolean {
  return ALG_FREQUENCIES.every(f => typeof ALG_FREQ_UR[f] === 'string' && ALG_FREQ_UR[f].length > 0);
}

/** A frequency in Urdu, or the original text when it is a custom (free-text) frequency. */
export function algTranslateFreqToUrdu(freq: string): string {
  const t = String(freq ?? '').trim();
  return ALG_FREQ_UR[t] ?? t;
}

/** A timing value in Urdu, or the original text when it is not a standard timing. */
export function algTranslateTimingToUrdu(timing: string): string {
  const t = String(timing ?? '').trim();
  return ALG_TIMING_UR[t] ?? t;
}

/** The frequency cell's full text for one medicine, in Urdu (frequency + timing, joined with an Urdu comma). */
export function algRxFreqTextUrdu(m: ALGRxItem): string {
  const parts = [algTranslateFreqToUrdu(m.freq as string), algTranslateTimingToUrdu(m.timing as string)].filter(Boolean);
  return parts.join('، ');
}

/**
 * A standard dose in Urdu ("5 Drops" → "5 قطرے"). Number patterns cover the
 * per-form suggestions; anything else prints as typed. The quantity suffix
 * ("(×2)" / "(20)") is numbers only and passes through unchanged.
 * v2.2.31 (item 6): syrup doses are SPOONS now ("1 Tea Spoon", "2 Tea
 * Spoons", "1 Table Spoon", "1/2 Tea Spoon"), so those patterns translate
 * too — "1/2 Tea Spoon" is "آدھا چائے کا چمچ" (half a tea spoon).
 */
export function algTranslateDoseToUrdu(dose: string): string {
  const t = String(dose ?? '').trim();
  let m = /^(\d+(?:\.\d+)?)\s*Drops?$/i.exec(t);
  if (m) return `${m[1]} قطرے`;
  m = /^(\d+)\s*Tablets?$/i.exec(t);
  if (m) return Number(m[1]) === 1 ? '1 گولی' : `${m[1]} گولیاں`;
  m = /^(\d+(?:\.\d+)?)\s*ml$/i.exec(t);
  if (m) return `${m[1]} ملی لیٹر`;
  m = /^(\d+)\s*Powder$/i.exec(t);
  if (m) return `${m[1]} پوڈر`;
  m = /^(\d+)\s*tsp$/i.exec(t);
  if (m) return Number(m[1]) === 1 ? '1 چائے کا چمچ' : `${m[1]} چائے کے چمچ`;
  m = /^1\/2\s*Tea\s?Spoons?$/i.exec(t);
  if (m) return 'آدھا چائے کا چمچ';
  m = /^(\d+(?:\.\d+)?)\s*Tea\s?Spoons?$/i.exec(t);
  if (m) return Number(m[1]) === 1 ? '1 چائے کا چمچ' : `${m[1]} چائے کے چمچ`;
  m = /^1\/2\s*Table\s?Spoons?$/i.exec(t);
  if (m) return 'آدھا کھانے کا چمچ';
  m = /^(\d+(?:\.\d+)?)\s*Table\s?Spoons?$/i.exec(t);
  if (m) return Number(m[1]) === 1 ? '1 کھانے کا چمچ' : `${m[1]} کھانے کے چمچ`;
  m = /^Qty (\d+)$/i.exec(t);
  if (m) return `مقدار ${m[1]}`;
  return t;
}

/**
 * The dose cell's full text for one medicine, in Urdu. Mirrors algRxDoseText
 * (same quantity rules: tablet lines print their quantity, other lines only
 * when more than one is dispensed) with the dose itself translated.
 */
export function algRxDoseTextUrdu(m: ALGRxItem): string {
  const dose = algTranslateDoseToUrdu(m.dose as string);
  const qty = algNum(m.qty);
  if (!(qty > 0)) return dose;
  const form = typeof m.form === 'string' ? m.form : undefined;
  // v2.2.32 (item 2): like the English dose — a non-tablet line NEVER
  // carries its quantity in the dose ("(×2)" reads as a doubled dose).
  // The quantity rides next to the medicine code (algRxQtySuffix).
  if (form !== undefined && form !== 'Tablet') return dose;
  return dose ? `${dose} (${qty})` : `${qty} گولیاں`;
}

/** "32 yrs" → "32 سال"; a non-numeric age prints as typed. */
export function algAgeTextUrdu(age: string): string {
  const t = String(age ?? '').trim();
  if (!t) return '';
  return /^\d+$/.test(t) ? `${t} ${ALG_RX_UR_LABELS.years}` : t;
}

/** "Male"/"Female" in Urdu; anything else prints as typed. */
export function algGenderTextUrdu(gender: string): string {
  const t = String(gender ?? '').trim();
  if (t === 'Male') return ALG_RX_UR_LABELS.male;
  if (t === 'Female') return ALG_RX_UR_LABELS.female;
  return t;
}

/**
 * Nastaleeq runs NARROWER than Arial at the same size (it cascades
 * diagonally): measured in headless Chromium with the bundled font, the
 * longest standard frequency+timing ("دن میں 3 مرتبہ، کھانے سے پہلے") is
 * 94px at 12px — about 0.26em/char; shorter strings run wider per char
 * (0.30–0.42em/char, digits widest). The no-DOM estimate uses 0.30em/char:
 * it matches mid-length strings closely, overestimates long ones a little
 * (safe: a fitting string may truncate in tests, never in the browser,
 * where the canvas measurement with the real Nastaleeq font is
 * authoritative) and underestimates short ones that are far below any
 * column limit anyway.
 */
export const ALG_UR_CHAR_FACTOR = 0.30;
/** The Nastaleeq family, as declared in ALGDiet.css (bundled woff2). */
export const ALG_UR_FONT_FAMILY = '"Jameel Noori Nastaleeq", "Noto Naskh Arabic", serif';
