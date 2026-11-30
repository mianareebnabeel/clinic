import type { ALGClinicSettings } from '../types/ALGTypes';

/** Factory values (taken from the approved prescription template). The Settings page overrides them. */
export const ALG_CLINIC_DEFAULTS: ALGClinicSettings = {
  name: 'Naseem Ashraf Homeopathic Clinic',
  doctor: 'Professor Dr Muhammad Nabeel Ashraf',
  degree: 'DHMS, R.H.M.P',
  title: 'Homeopathic Physician',
  regNo: '', // Intentionally blank: the old 'NCH-155147' was only a sample. Enter the real number in Settings.
  address: 'Garrison Garden Paradise Block, Manawan, Lahore, Pakistan',
  phone: '0300-4686692',
  footerLine1: 'This is a computer generated prescription.',
  footerLine2: 'No signature required.',
  logo: '',
  // Urdu clinic details (v2.2.24, item 5) — printed on Urdu prescriptions.
  nameUr: 'نسیم اشرف ہومیوپیتھک کلینک',
  doctorUr: 'پروفیسر ڈاکٹر محمد نبیل اشرف',
  degreeUr: 'ڈی ایچ ایم ایس (آر ایچ ایم پی)',
  titleUr: 'ہومیوپیتھک فزیشن',
  addressUr: 'گیریژن گارڈن پیراڈائز بلاک، مناواں، لاہور، پاکستان',
  footerLine1Ur: 'یہ کمپیوٹر سے تیار کردہ نسخہ ہے۔',
  footerLine2Ur: 'دستخط کی ضرورت نہیں۔',
};

/**
 * The live clinic details used by every printout. It is updated by algApplyClinic() whenever the saved settings load or change,
 * so PDFs always read the current values. The old field names are kept so other reports keep working.
 */
export const ALG_CLINIC = {
  ...ALG_CLINIC_DEFAULTS,
  qualification: ALG_CLINIC_DEFAULTS.degree,
  // v2.2.19 (m18): the old unconditional template left 'Registration No: ' with
  // no number when regNo is blank — a truthy string, so it passed every
  // guard (the monitor header dangled a '·' after the title, the diet PDF
  // printed an empty registration line). Same rule as algApplyClinic below.
  registration: ALG_CLINIC_DEFAULTS.regNo ? `Registration No: ${ALG_CLINIC_DEFAULTS.regNo}` : '',
  footer: `${ALG_CLINIC_DEFAULTS.footerLine1} ${ALG_CLINIC_DEFAULTS.footerLine2}`,
  logoUrl: './ALGLogo.png',
};

/**
 * The clinic does not want the dash in "computer-generated": saved settings from
 * older versions still carry the hyphenated text, so it is normalized to
 * "computer generated" wherever a footer is resolved or reworded.
 */
export function algNormalizeFooterText(line: string): string {
  return line.replace(/computer-generated/gi, 'computer generated');
}

/**
 * Rewords a footer line for a different document: "prescription" becomes "bill" or "diet plan".
 * Whole word, case-insensitive; text that never mentions a prescription is left untouched.
 * Also drops the hyphen from "computer-generated" (see algNormalizeFooterText).
 */
export function algFooterForDoc(line: string, word: string): string {
  return algNormalizeFooterText(line).replace(/\bprescription\b/gi, word);
}

export function algResolveClinic(saved?: Partial<ALGClinicSettings>): ALGClinicSettings {
  const out = { ...ALG_CLINIC_DEFAULTS };
  (Object.keys(out) as (keyof ALGClinicSettings)[]).forEach(k => { const v = saved?.[k]; if (typeof v === 'string') out[k] = v; });
  out.footerLine1 = algNormalizeFooterText(out.footerLine1);
  out.footerLine2 = algNormalizeFooterText(out.footerLine2);
  return out;
}

export function algApplyClinic(saved?: Partial<ALGClinicSettings>): ALGClinicSettings {
  const c = algResolveClinic(saved);
  Object.assign(ALG_CLINIC, c, {
    qualification: c.degree, registration: c.regNo ? `Registration No: ${c.regNo}` : '',
    footer: `${c.footerLine1} ${c.footerLine2}`.trim(), logoUrl: c.logo || './ALGLogo.png',
  });
  return c;
}
