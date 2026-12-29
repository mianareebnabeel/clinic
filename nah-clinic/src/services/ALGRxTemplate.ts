import type { ALGClinicSettings, ALGDiscount, ALGPatient, ALGPrescription, ALGRxItem, ALGRxLanguage, ALGRxPrintOptions } from '../types/ALGTypes';
import { algChargeableFee, algDiscountAmount, algDiscountLabel, algGrandTotal } from './ALGDiscount';
import { ALG_VITALS } from './ALGPrescriptionService';
import { ALG_RX_GENERAL_INSTRUCTIONS } from './ALGMedicineService';
import { algFormatRxNumber, algNum, algReadableDate } from '../utils/ALGUtils';
import {
  ALG_RX_UR_LABELS, ALG_UR_CHAR_FACTOR, ALG_UR_FONT_FAMILY, algAgeTextUrdu, algDiscountLabelUrdu, algGenderTextUrdu,
  algRxDoseTextUrdu, algRxFreqTextUrdu, algRxLanguageOf,
} from './ALGUrduRx';

/** Prescription print defaults: everything on except the diagnosis block (the approved template has no space for it). */
export const ALG_RX_PRINT_DEFAULTS: ALGRxPrintOptions = {
  logo: true, degreeLine: true, regNo: true, patientContact: true, patientAgeGender: true,
  potencyCol: true, doseCol: true, freqCol: true,
  instructions: true, diagnosis: false, vitals: true, feeLine: true, followup: true, footer: true, addressLine: true,
};

/** The print toggles in UI order, with their labels — shared by Settings (the defaults) and Rx Actions (the per-prescription overrides). */
export const ALG_RX_PRINT_TOGGLE_LABELS: [keyof ALGRxPrintOptions, string][] = [
  ['logo', 'Clinic logo'], ['degreeLine', 'Doctor degrees / title line'], ['regNo', 'Registration number line'],
  ['patientContact', 'Patient contact number'], ['patientAgeGender', 'Patient age & gender'],
  ['potencyCol', 'Potency column'], ['doseCol', 'Dose column'], ['freqCol', 'Frequency column'],
  ['instructions', 'Instructions block'], ['diagnosis', 'Diagnosis block'], ['vitals', 'Vitals block'],
  ['feeLine', 'Consultation fee line'],
  ['followup', 'Follow-up line'], ['footer', 'Footer lines'], ['addressLine', 'Clinic address / phone line'],
];

/**
 * Merges saved toggles over the defaults. Old saved settings without `rxPrint` behave as all-ON except diagnosis.
 * `legacyDiagnosis` is the old standalone Settings toggle — it only applies when the new diagnosis toggle was never saved.
 */
export function algResolveRxPrint(saved?: Partial<ALGRxPrintOptions>, legacyDiagnosis?: boolean): ALGRxPrintOptions {
  const out = { ...ALG_RX_PRINT_DEFAULTS };
  if (saved) (Object.keys(out) as (keyof ALGRxPrintOptions)[]).forEach(k => { if (typeof saved[k] === 'boolean') out[k] = saved[k] as boolean; });
  if (saved?.diagnosis === undefined && legacyDiagnosis === true) out.diagnosis = true;
  return out;
}

/**
 * The print toggles for ONE prescription (v2.2.28, item 8): the Settings
 * defaults, with this prescription's own overrides on top. Only the keys
 * the prescription actually changes are stored on it — everything else
 * follows Settings, so a later Settings change still flows through.
 */
export function algResolveRxPrintWithOverrides(saved?: Partial<ALGRxPrintOptions>, legacyDiagnosis?: boolean, overrides?: Partial<ALGRxPrintOptions>): ALGRxPrintOptions {
  const out = algResolveRxPrint(saved, legacyDiagnosis);
  if (overrides) (Object.keys(out) as (keyof ALGRxPrintOptions)[]).forEach(k => { if (typeof overrides[k] === 'boolean') out[k] = overrides[k] as boolean; });
  return out;
}

/*
 * The approved A5 prescription layout (docs/ALGPrescriptionTemplate.reference.html), split into small pure functions
 * that return HTML strings. Nothing about the clinic or the patient is written here: it all arrives as data.
 *
 * ONE-ROW RULE (v2.2.16, kept in v2.2.17): each medicine is exactly one table row and each row is exactly one line tall — nothing in
 * the medicine table ever wraps. The table uses fixed layout with pixel widths computed by algRxMedLayout (the A5
 * content width is 469px at 96dpi); every cell is nowrap + overflow hidden + ellipsis, and the row height is fixed
 * by a 16px line-height, so even the longest name or frequency can only truncate, never stretch the row. Measured
 * in headless Chromium (see ALGV2216/ALGV2217 tests + the v2.2.16 verification notes).
 *
 * ENGLISH ONLY (v2.2.17): the Urdu dose lines and the visit's Urdu instructions (v2.2.15) were removed at the
 * user's request — the Urdu/English mix made the prescription look messy. The prescription is English-only again,
 * as in v2.2.14, with the six-column table (# | MEDICINE | POTENCY | DOSE | FREQUENCY | PRICE). The diet plans
 * are untouched and stay bilingual — that was always the design and he likes it.
 *
 * URDU TWIN (v2.2.24, item 5): the prescription is now EITHER totally English OR totally Urdu — a language
 * choice (Settings default + per-print choice), never mixed on one page. The Urdu template (ALG_RX_UR_CSS)
 * mirrors this one exactly — same header, green bar, patient block, ℞ sign, 6-column table with light-green
 * header + dotted separators + solid total border, same below-table blocks and footer — with the page mirrored
 * to RTL, the table text CENTRED in its cells, and the logo + ℞ sign staying LEFT like English (his explicit
 * call). Urdu type is slightly larger (12px vs 10px) because Nastaleeq needs room. The builders below branch on
 * `view.language`; the English path is untouched.
 *
 * v2.2.28 REDESIGN: the diagnosis moved from the bottom to ABOVE the medicines, beside a vitals side column
 * (only the vitals recorded for that visit, with units); the English table text is CENTRED like the Urdu one,
 * with PRICE right-aligned (money columns align right); the waived fee left the table entirely — ALL fee
 * communication happens in the fee block below the table (charged: "(included in total)"; waived: "— Not
 * charged"; partial: standard fee + "Fee charged:" lines, from the snapshot saved with the visit). The table
 * holds medicines + Total only, never a fee/discount row. The one-row rule, the fixed layout and the FULL
 * DOSE DETAILS overflow block are unchanged.
 */
export const ALG_RX_CSS = `
  .alg-rx, .alg-rx * { box-sizing: border-box; }
  .alg-rx { position: relative; width: 148mm; height: 210mm; padding: 12mm 12mm 10mm; overflow: hidden; background: #fff;
            font-family: Inter, Arial, Helvetica, sans-serif; color: #1a1a2e; font-size: 12px; line-height: normal; }
  .alg-rx table { border-collapse: collapse; width: 100%; }
  .alg-rx .green { color: #14432c; } .alg-rx .lbl { color: #777; } .alg-rx .sub { font-size: 10.5px; color: #555; margin-top: 2px; }
  .alg-rx .bar { height: 3px; background: #14432c; margin: 12px 0; }
  .alg-rx .rx-sign { font-size: 30px; color: #14432c; font-weight: bold; margin: 16px 0 4px; }
  /* v2.2.32: the Dx heading is styled like the ℞ sign — the same large,
     bold, dark-green symbol treatment (serif, for the classic medical
     look), a matching companion above the diagnosis instead of a small
     label. No top margin: the diagnosis cell's padding + the row's
     margin already space it from the patient block. The fit levels
     shrink it in step with the ℞ sign (26px at L2, 24px at L3–L6). */
  .alg-rx .dx-sign { font-family: Georgia, 'Times New Roman', serif; font-size: 30px; color: #14432c; font-weight: bold; margin: 0 0 4px; line-height: 1; }
  .alg-rx .r { text-align: right; } .alg-rx .c { text-align: center; }
  .alg-rx .med { table-layout: fixed; }
  .alg-rx .med th { font-size: 9.5px; color: #14432c; text-align: left; padding: 7px 5px; letter-spacing: .5px; border-top: 1.5px solid #14432c; border-bottom: 1.5px solid #14432c; background: #eef5f1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .alg-rx .med td { padding: 11px 5px; border-bottom: 1px solid #ddd; font-size: 12.5px; vertical-align: middle; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  /* v2.2.23 (item 7): dotted vertical separators between the columns, on the
     prescription AND the bill table. Every cell after the first carries a
     dotted left border, so the lines run the FULL height of the table —
     header through the Discount/Total rows (those rows emit one cell per
     column, not a colspan, so the lines are unbroken). The Total row's solid
     bottom border closes the table, so the dotted lines terminate cleanly. */
  .alg-rx .med th + th, .alg-rx .med td + td { border-left: 1px dotted #b9b9b9; }
  /* Summary-row labels (Discount / Total, v2.2.23 item 7) sit in
     the narrow FREQUENCY column, so a long label wraps to two lines instead
     of truncating — the one-line rule covers medicine rows only. (Before
     v2.2.28 the waived-fee label wrapped here too — the waived fee no
     longer sits in the table at all.) */
  .alg-rx .med.rx td.alg-rx-sumlbl { white-space: normal; line-height: 1.35; }
  .alg-rx .med tr.tot td { border-bottom: 1.5px solid #14432c; font-weight: bold; padding: 9px 5px; }
  .alg-rx .med.rx th { font-size: 8px; padding: 5px 2px; letter-spacing: 0; text-align: center; }
  .alg-rx .med.rx td { padding: 7px 2px; font-size: 10px; line-height: 16px; text-align: center; }
  /* v2.2.28 (item 6): the English table text is CENTRED like the Urdu one —
     except PRICE, which stays right-aligned (standard for money columns). */
  .alg-rx .med.rx th.r, .alg-rx .med.rx td.r { text-align: right; }
  .alg-rx .med.rx tr.tot td { padding: 7px 2px; }
  .alg-rx .med.rx .med-name { font-size: 10.5px; }
  /* v2.2.28 (items 1–2): diagnosis + vitals row above the medicines. The
     vitals box is the approved "clinical table" style (style A): a thin
     dark-green border, a header strip in the medicines-table header green
     with the heading CENTRED, hairline row separators, label left /
     bold value+unit right, tight rows. The column is narrow (diagnosis
     70% / vitals ~30%) so the label–value gap stays small. */
  .alg-rx .diag-vitals { margin-top: 14px; }
  /* v2.2.32 (item 1, fit): the diagnosis cell's top padding is a class now
     (was an inline 8px — fit levels cannot override inline styles), and
     2px instead of 8px: with the tall Dx the old padding pushed the symbol
     visibly below the vitals box top. Levels 4–6 drop it to 0. */
  .alg-rx .diag-cell { padding-top: 2px; }
  .alg-rx .vitals-box { border: 1px solid #14432c; }
  .alg-rx .vitals-box .vitals-head { background: #eef5f1; padding: 4px 10px; border-bottom: 1px solid #14432c; text-align: center; }
  .alg-rx .vitals-box .v-row { display: flex; justify-content: space-between; font-size: 11px; line-height: 1.4; padding: 3px 10px; border-bottom: 1px solid #e0e0e0; white-space: nowrap; }
  .alg-rx .vitals-box .v-row:last-child { border-bottom: none; }
  .alg-rx .h { font-size: 9.5px; color: #14432c; font-weight: bold; letter-spacing: .8px; margin-top: 18px; }
  .alg-rx .t { margin-top: 5px; line-height: 1.5; }
  /* v2.2.31 (item 2): the diagnosis paragraph is JUSTIFIED (both edges
     straight) instead of left-aligned with a ragged right edge. Only the
     diagnosis gets this — instructions and the fee block stay as they are. */
  .alg-rx .diag-t { text-align: justify; }
  .alg-rx .diag-block { margin-top: 14px; }
  /* v2.2.31 (item 1): fit-to-page density levels. The page builders try
     level 0 (the normal layout above) and, when the document would spill
     onto a second page, rebuild denser — up to level 6. Every level only
     tightens SPACING and slightly reduces sizes; the readable floor is
     9px table text / 11px body text (about 7pt / 8pt printed), never
     smaller. Column widths never change, so the JS truncation budgets
     (measured at the normal sizes) stay conservative at every level.
     Levels 1–3 alone were NOT enough: measured headless, a 10-medicine
     prescription still spilled its INSTRUCTIONS block (short by ~2px)
     and a 12-medicine one its fee + instructions blocks (short by ~48px)
     at level 3 — and a 7-medicine URDU one spilled both blocks too
     (short by ~26px: Urdu rows are taller). Levels 4–6 below close
     those gaps. Each level restates the FULL tightening — only one
     alg-fit-N class is ever on a page, so a level never inherits the
     one below it. */
  .alg-rx.alg-fit-1 .med.rx td { padding: 5px 2px; }
  .alg-rx.alg-fit-1 .rx-sign { margin: 12px 0 4px; }
  .alg-rx.alg-fit-1 .h { margin-top: 14px; }
  .alg-rx.alg-fit-1 .diag-vitals, .alg-rx.alg-fit-1 .diag-block { margin-top: 10px; }
  .alg-rx.alg-fit-2 .med.rx td { padding: 4px 2px; font-size: 9.5px; line-height: 15px; }
  .alg-rx.alg-fit-2 .med.rx th { padding: 4px 2px; }
  .alg-rx.alg-fit-2 .rx-sign { font-size: 26px; margin: 8px 0 4px; }
  .alg-rx.alg-fit-2 .dx-sign { font-size: 26px; }
  .alg-rx.alg-fit-2 .h { margin-top: 10px; }
  .alg-rx.alg-fit-2 .t { line-height: 1.4; }
  .alg-rx.alg-fit-2 .bar { margin: 8px 0; }
  .alg-rx.alg-fit-2 .diag-vitals, .alg-rx.alg-fit-2 .diag-block { margin-top: 8px; }
  .alg-rx.alg-fit-3 .med.rx td { padding: 3px 2px; font-size: 9px; line-height: 14px; }
  .alg-rx.alg-fit-3 .med.rx .med-name { font-size: 9.5px; }
  .alg-rx.alg-fit-3 .med.rx th { padding: 3px 2px; }
  .alg-rx.alg-fit-3 .rx-sign { font-size: 24px; margin: 6px 0 2px; }
  .alg-rx.alg-fit-3 .dx-sign { font-size: 24px; }
  .alg-rx.alg-fit-3 .h { margin-top: 8px; }
  .alg-rx.alg-fit-3 .t { line-height: 1.35; font-size: 11px; }
  .alg-rx.alg-fit-3 .bar { margin: 6px 0; }
  .alg-rx.alg-fit-3 .diag-vitals, .alg-rx.alg-fit-3 .diag-block { margin-top: 6px; }
  /* v2.2.31 (item 1, fix): levels 4–6 — what 1–3 left alone. The Total
     row (its 7px padding survived every level — the .tot rule beats the
     fit rules on specificity, so these rules name it outright), the
     vitals box, the logo (84 → 64 → 52px — the header is the tallest
     block on the page; the logo's width is inline, so !important, and
     the rule is scoped to .alg-rx-head so the bill's QR is untouched)
     and the page's top padding; level 6 also moves the footer up 4mm
     (the builders' limit follows via algRxFitBottomMm). The readable
     floor HOLDS at every level: 9px table / 11px body. Measured
     headless: level 4 ≈ 80px, level 5 ≈ +38px, level 6 ≈ +40px on a
     12-medicine prescription — 12 medicines + a long diagnosis +
     vitals + instructions fit on ONE A5 page in both languages. */
  .alg-rx.alg-fit-4 .med.rx td { padding: 2px 2px; font-size: 9px; line-height: 14px; }
  .alg-rx.alg-fit-4 .med.rx .med-name { font-size: 9.5px; }
  .alg-rx.alg-fit-4 .med.rx th { padding: 2px 2px; }
  .alg-rx.alg-fit-4 .med.rx tr.tot td { padding: 3px 2px; }
  .alg-rx.alg-fit-4 .rx-sign { font-size: 24px; margin: 4px 0 2px; }
  .alg-rx.alg-fit-4 .dx-sign { font-size: 24px; }
  .alg-rx.alg-fit-4 .h { margin-top: 6px; }
  .alg-rx.alg-fit-4 .diag-cell { padding-top: 0; }
  .alg-rx.alg-fit-4 .t { line-height: 1.35; font-size: 11px; margin-top: 3px; }
  .alg-rx.alg-fit-4 .bar { margin: 4px 0; }
  .alg-rx.alg-fit-4 .diag-vitals, .alg-rx.alg-fit-4 .diag-block { margin-top: 4px; }
  .alg-rx.alg-fit-4 .vitals-box .v-row { padding: 2px 10px; }
  .alg-rx.alg-fit-4 .vitals-box .vitals-head { padding: 3px 10px; }
  .alg-rx.alg-fit-4 { padding-top: 10mm; }
  .alg-rx.alg-fit-4 .alg-rx-head img { width: 64px !important; }
  .alg-rx.alg-fit-5 .med.rx td { padding: 1px 2px; font-size: 9px; line-height: 14px; }
  .alg-rx.alg-fit-5 .med.rx .med-name { font-size: 9.5px; }
  .alg-rx.alg-fit-5 .med.rx th { padding: 1px 2px; }
  .alg-rx.alg-fit-5 .med.rx tr.tot td { padding: 2px 2px; }
  .alg-rx.alg-fit-5 .rx-sign { font-size: 24px; margin: 4px 0 2px; }
  .alg-rx.alg-fit-5 .dx-sign { font-size: 24px; }
  .alg-rx.alg-fit-5 .h { margin-top: 5px; }
  .alg-rx.alg-fit-5 .diag-cell { padding-top: 0; }
  .alg-rx.alg-fit-5 .t { line-height: 1.3; font-size: 11px; margin-top: 3px; }
  .alg-rx.alg-fit-5 .bar { margin: 4px 0; }
  .alg-rx.alg-fit-5 .diag-vitals, .alg-rx.alg-fit-5 .diag-block { margin-top: 3px; }
  .alg-rx.alg-fit-5 .vitals-box .v-row { padding: 2px 10px; font-size: 10.5px; }
  .alg-rx.alg-fit-5 .vitals-box .vitals-head { padding: 3px 10px; }
  .alg-rx.alg-fit-5 .fu { padding: 5px 10px; }
  .alg-rx.alg-fit-5 .addr { margin-top: 8px; padding-top: 5px; }
  .alg-rx.alg-fit-5 { padding-top: 10mm; }
  .alg-rx.alg-fit-5 .alg-rx-head img { width: 52px !important; }
  .alg-rx.alg-fit-6 .med.rx td { padding: 1px 2px; font-size: 9px; line-height: 13px; }
  .alg-rx.alg-fit-6 .med.rx .med-name { font-size: 9.5px; }
  .alg-rx.alg-fit-6 .med.rx th { padding: 1px 2px; }
  .alg-rx.alg-fit-6 .med.rx tr.tot td { padding: 2px 2px; }
  .alg-rx.alg-fit-6 .rx-sign { font-size: 24px; margin: 0; }
  .alg-rx.alg-fit-6 .dx-sign { font-size: 20px; }
  .alg-rx.alg-fit-6 .h { margin-top: 0; }
  .alg-rx.alg-fit-6 .diag-cell { padding-top: 0; }
  .alg-rx.alg-fit-6 .t { line-height: 1.3; font-size: 11px; margin-top: 0; }
  .alg-rx.alg-fit-6 .bar { margin: 0; }
  .alg-rx.alg-fit-6 .diag-vitals, .alg-rx.alg-fit-6 .diag-block { margin-top: 3px; }
  .alg-rx.alg-fit-6 .vitals-box .v-row { padding: 1px 10px; font-size: 10.5px; }
  .alg-rx.alg-fit-6 .vitals-box .vitals-head { padding: 2px 10px; }
  .alg-rx.alg-fit-6 .fu { padding: 5px 10px; }
  .alg-rx.alg-fit-6 .addr { margin-top: 8px; padding-top: 5px; }
  .alg-rx.alg-fit-6 { padding-top: 4mm; }
  .alg-rx.alg-fit-6 .bottom { bottom: 6mm; }
  .alg-rx.alg-fit-6 .alg-rx-head img { width: 52px !important; }
  .alg-rx .det-h { font-size: 9px; color: #14432c; font-weight: bold; letter-spacing: .8px; margin-top: 12px; }
  .alg-rx .det-t { margin-top: 3px; line-height: 1.45; font-size: 11px; }
  .alg-rx .fu { background: #e8f1ec; padding: 7px 12px; border-radius: 6px; display: inline-block; }
  .alg-rx .bottom { position: absolute; left: 12mm; right: 12mm; bottom: 10mm; }
  .alg-rx .addr { margin-top: 14px; border-top: 1px solid #ddd; padding-top: 8px; text-align: center; font-size: 9.5px; color: #555; }
`;

/**
 * The Urdu prescription stylesheet (v2.2.24, item 5). It is applied INSTEAD
 * of the layout above only in the sense that its rules (scoped
 * `.alg-rx.alg-rx-ur`, higher specificity) override the English ones — the
 * page div keeps class `alg-rx` and gains `alg-rx-ur` + dir="rtl". Same
 * design, mirrored: Nastaleeq for Urdu text (Arial for the Latin names,
 * money and dates), table text CENTRED in its cells, the logo + ℞ sign LEFT
 * like English, slightly larger type (12px table cells). The dotted
 * separators and the solid total border are inherited from the base rules.
 */
export const ALG_RX_UR_CSS = `
  .alg-rx.alg-rx-ur { font-family: ${ALG_UR_FONT_FAMILY}; direction: rtl; }
  .alg-rx.alg-rx-ur .lat { font-family: Arial, Helvetica, sans-serif; direction: ltr; unicode-bidi: embed; }
  .alg-rx.alg-rx-ur .r { text-align: left; }
  .alg-rx.alg-rx-ur .rx-sign { text-align: left; font-family: Arial, Helvetica, sans-serif; }
  .alg-rx.alg-rx-ur .med th { font-size: 11px; padding: 5px 2px; text-align: center; }
  .alg-rx.alg-rx-ur .med td { padding: 7px 2px; font-size: 12px; line-height: 1.7; text-align: center; }
  .alg-rx.alg-rx-ur .med.rx th { font-size: 11px; padding: 5px 2px; }
  .alg-rx.alg-rx-ur .med.rx td { padding: 7px 2px; font-size: 12px; line-height: 1.7; }
  /* v2.2.28 (item 6): the money alignment mirrors with the table — PRICE
     aligns LEFT in the Urdu (RTL) table, where the price column sits on
     the left edge. Higher specificity than the base .med.rx td.r rule. */
  .alg-rx.alg-rx-ur .med.rx th.r, .alg-rx.alg-rx-ur .med.rx td.r { text-align: left; }
  .alg-rx.alg-rx-ur .med.rx .med-name { font-size: 12px; }
  .alg-rx.alg-rx-ur .h { font-size: 11px; }
  .alg-rx.alg-rx-ur .t { font-size: 13px; line-height: 1.7; }
  /* v2.2.31 (item 1): the Urdu fit levels. The base fit rules (above) cover
     the shared properties, but the Urdu table cells and body text carry
     their own sizes/line-heights at the same specificity — and the Urdu
     stylesheet is injected AFTER the base one, so it wins ties. These
     rules (one more class in the selector) win outright. Same floor as
     English: 11px table text / 12px body text, never smaller. */
  .alg-rx.alg-rx-ur.alg-fit-1 .med.rx td { padding: 5px 2px; }
  .alg-rx.alg-rx-ur.alg-fit-2 .med.rx td { padding: 4px 2px; line-height: 1.6; }
  .alg-rx.alg-rx-ur.alg-fit-2 .t { line-height: 1.6; }
  .alg-rx.alg-rx-ur.alg-fit-3 .med.rx td { padding: 3px 2px; font-size: 11px; line-height: 1.5; }
  .alg-rx.alg-rx-ur.alg-fit-3 .t { font-size: 12px; line-height: 1.5; }
  /* v2.2.31 (item 1, fix): Urdu levels 4–6 — level 3 still spilled a
     7-medicine Urdu prescription (short by ~26px: Nastaleeq rows are
     taller). Same tightening as English, with the table-cell and body
     rules restated at the higher specificity the Urdu stylesheet needs
     (its base rules tie the English fit rules and win on injection
     order — without these, the Urdu cells would fall back to their
     7px-padding / 13px-body sizes at levels 4–6). The Urdu floor holds
     through level 5 (11px table / 12px body); level 6 — a 12-medicine
     Urdu prescription, the extreme case — allows 10.5px table text at
     1.45 line-height, still ~8pt printed and legible, rather than a
     second page the user explicitly rejected. */
  .alg-rx.alg-rx-ur.alg-fit-4 .med.rx td { padding: 2px 2px; font-size: 11px; line-height: 1.5; }
  .alg-rx.alg-rx-ur.alg-fit-4 .med.rx th { padding: 2px 2px; }
  .alg-rx.alg-rx-ur.alg-fit-4 .t { font-size: 12px; line-height: 1.5; margin-top: 3px; }
  .alg-rx.alg-rx-ur.alg-fit-5 .med.rx td { padding: 1px 2px; font-size: 11px; line-height: 1.5; }
  .alg-rx.alg-rx-ur.alg-fit-5 .med.rx th { padding: 1px 2px; }
  .alg-rx.alg-rx-ur.alg-fit-5 .t { font-size: 12px; line-height: 1.5; margin-top: 3px; }
  .alg-rx.alg-rx-ur.alg-fit-6 .med.rx td { padding: 1px 2px; font-size: 10.5px; line-height: 1.45; }
  .alg-rx.alg-rx-ur.alg-fit-6 .med.rx th { padding: 1px 2px; }
  .alg-rx.alg-rx-ur.alg-fit-6 .t { font-size: 12px; line-height: 1.45; margin-top: 0; }
  .alg-rx.alg-rx-ur .det-t { font-size: 12px; line-height: 1.7; }
  .alg-rx.alg-rx-ur .fu { font-size: 13px; }
  .alg-rx.alg-rx-ur .bottom td.r { font-size: 11px; line-height: 1.7; }
  .alg-rx.alg-rx-ur .addr { font-size: 11px; }
`;

export const algEsc = (s: unknown): string =>
  String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/**
 * Fit-to-page density levels (v2.2.31, item 1): 0 is the normal layout, 6
 * is the tightest READABLE layout. The page builders (ALGRxPdf,
 * ALGBillPdf) try them in order until the document fits on one A5 page.
 * Levels 1–3 tighten rows and spacing; 4–6 (added after headless
 * measurement showed 3 was not enough for 10/12 medicines, or 7 in
 * Urdu) also tighten the Total row, the vitals box, the logo and the
 * page margins — level 6 moves the footer up 4mm (see
 * algRxFitBottomMm). Pure — unit-tested without a DOM.
 */
export const ALG_RX_FIT_LEVELS = [0, 1, 2, 3, 4, 5, 6] as const;
export type ALGRxFitLevel = (typeof ALG_RX_FIT_LEVELS)[number];
/** The page class for a fit level — '' for level 0 (the normal layout, no class needed). */
export const algRxFitClass = (level: number): string => (level > 0 ? ` alg-fit-${level}` : '');
/** The footer's distance from the page's bottom edge at a fit level, in mm — 10mm normally, 6mm at the extreme level 6, where the footer itself moves up to buy 4mm (`.alg-fit-6 .bottom { bottom: 6mm }`). The page builders' content limit must use this, not a hardcoded 10mm, so the measured limit matches where the footer actually sits. Pure — unit-tested without a DOM. */
export const algRxFitBottomMm = (fit: number): number => (fit >= 6 ? 6 : 10);

export function algRxMoney(n: unknown): string {
  const v = Number(n) || 0;
  const parts = v.toFixed(2).split('.');
  parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return 'Rs. ' + parts.join('.');
}

/*
 * Text measurement for the print templates (v2.2.18, P2/C2/P1). The PDF pipeline
 * rasterises the page with html2canvas, which ignores CSS `text-overflow:
 * ellipsis` — truncated text was hard-clipped mid-letter with no sign anything
 * was missing. So truncation is done in JS, with a real '…' in the string, and
 * any dose/frequency that cannot fit is printed in full below the table.
 * Measurement uses an offscreen canvas with the same font the table renders in
 * (Arial — the Inter fallback); where there is no DOM (unit tests) a
 * per-character estimate is used instead. The factors are calibrated on real
 * headless measurements (v2.2.17): regular text runs 0.45–0.51em/char, bold
 * 0.53em/char at worst — 0.50/0.53 keeps ordinary strings ("3x daily · Before
 * meal" sits exactly on the FREQUENCY boundary) fitting in tests while every
 * genuinely over-long string still truncates. The browser's canvas measurement
 * is authoritative; the estimate only decides test-time behaviour.
 */
let algMeasureCtx: CanvasRenderingContext2D | null | undefined;
export function algTextWidthPx(text: string, fontPx: number, bold = false, ur = false): number {
  const s = String(text ?? '');
  if (typeof document !== 'undefined') {
    if (algMeasureCtx === undefined) {
      try { algMeasureCtx = document.createElement('canvas').getContext('2d'); } catch { algMeasureCtx = null; }
    }
    if (algMeasureCtx) {
      // v2.2.24 (item 5): Urdu is measured in Nastaleeq — Arial has no
      // Nastaleeq glyphs, so measuring Urdu text in Arial falls back to an
      // unrelated font and the width is wrong.
      algMeasureCtx.font = `${bold ? 'bold ' : ''}${fontPx}px ${ur ? ALG_UR_FONT_FAMILY : 'Arial, Helvetica, sans-serif'}`;
      return algMeasureCtx.measureText(s).width;
    }
  }
  // No DOM (unit tests): a per-character estimate. Nastaleeq runs narrower
  // than Latin (ALG_UR_CHAR_FACTOR, calibrated on real headless measurements).
  return s.length * fontPx * (ur ? ALG_UR_CHAR_FACTOR : (bold ? 0.53 : 0.5));
}
/** True when `text` fits in `maxPx` at the given font — the same measurement algEllipsize uses. */
export function algTextFits(text: string, maxPx: number, fontPx: number, bold = false, ur = false): boolean {
  return algTextWidthPx(text, fontPx, bold, ur) <= maxPx;
}
/**
 * Truncates `text` with a trailing '…' so it fits in `maxPx` at the given font
 * (P2). Returns the text unchanged when it already fits. The ellipsis is part
 * of the string, so it survives html2canvas into the PDF — unlike the CSS one.
 */
export function algEllipsize(text: string, maxPx: number, fontPx: number, bold = false, ur = false): string {
  const s = String(text ?? '');
  if (algTextFits(s, maxPx, fontPx, bold, ur)) return s;
  let lo = 0, hi = s.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (algTextFits(s.slice(0, mid) + '…', maxPx, fontPx, bold, ur)) lo = mid; else hi = mid - 1;
  }
  return s.slice(0, Math.max(0, lo)) + '…';
}
/** 2026-10-27 -> 27-10-2026 */
export function algRxDate(iso: string): string { return algReadableDate(iso || ''); }
const ageText = (a: string) => { const t = String(a ?? '').trim(); return !t ? '' : /^\d+$/.test(t) ? `${t} yrs` : t; };

export interface ALGRxView {
  clinic: ALGClinicSettings; logo: string; patient: ALGPatient; rx: ALGPrescription;
  /** true = print codes instead of medicine names */
  hideNames: boolean;
  /** true = print the diagnosis as a line under Instructions (Settings toggle, off by default) */
  printDiagnosis?: boolean;
  /** Prescription print toggles from Settings (all on except diagnosis when absent). */
  rxPrint?: Partial<ALGRxPrintOptions>;
  /** This prescription's own print overrides (v2.2.28, item 8) — they win over the Settings toggles above. */
  printOverrides?: Partial<ALGRxPrintOptions>;
  /** Prescription language (v2.2.24, item 5): 'en' (default) or 'ur'. Absent = English. */
  language?: ALGRxLanguage;
  /** Amount already paid against this prescription (E1). Absent = unknown, no paid/balance rows print. */
  paidAmount?: number;
}

/** The language this view prints in — anything that is not 'ur' reads as English. */
export const algRxViewLanguage = (v: ALGRxView): ALGRxLanguage => algRxLanguageOf(v.language);

const rpOf = (v: ALGRxView): ALGRxPrintOptions => {
  const rp = algResolveRxPrintWithOverrides(v.rxPrint, v.printDiagnosis, v.printOverrides);
  // No placeholder potency blanks: when no line carries a potency or size,
  // the whole column is left off the printed table.
  const anyPotency = (v.rx.medicines || []).some(m => String(m.form === 'Syrup' ? (m.size ?? '') : (m.potency ?? '')).trim() !== '');
  return anyPotency ? rp : { ...rp, potencyCol: false };
};

/** The effective print toggles for a view (Settings defaults + this prescription's overrides). Exported for the PDF builders, which resolve the toggles once per document. */
export const algRxPrintOf = (v: ALGRxView): ALGRxPrintOptions => rpOf(v);

export interface ALGRxRow { html: string; price: number }

/** Pre-discount sum: medicines + consultation fee (only when prices are shown and the fee is above zero). The fee is clamped at 0 ($6) — a negative fee from legacy/imported data never reduces the bill. v2.2.28 (item 7): a WAIVED fee never enters the subtotal — the fee block below the table carries the waived state, so the table's arithmetic is medicines-only and needs no cancelling row. The total is unchanged (the old formula added the fee and subtracted it again). */
export function algRxSubtotalAmount(rows: ALGRxRow[], consultFee: number, showPrice: boolean, feeWaived = false): number {
  if (!showPrice) return 0;
  return rows.reduce((s, r) => s + r.price, 0) + (feeWaived ? 0 : algChargeableFee(Number(consultFee) || 0));
}

/** Printed total: medicines + consultation fee, minus any discount (grand total). DISPLAY-ONLY (v2.2.19, m11): it returns 0 when prices are hidden — that is the amount printed on the document, not the amount owed. Money logic must use algGrandTotal/algRxBilled instead, never this. v2.2.28: the waived fee is already excluded from the subtotal, so nothing is subtracted twice — the percent discount base is the subtotal itself (medicines only when waived, exactly as before). */
export function algRxPrintedTotalAmount(rows: ALGRxRow[], consultFee: number, showPrice: boolean, discount?: ALGDiscount | null, feeWaived?: boolean): number {
  return algGrandTotal(algRxSubtotalAmount(rows, consultFee, showPrice, !!feeWaived), discount, 0);
}

/*
 * Medicine-table layout (v2.2.17, rebalanced v2.2.23, item 5): the six-column table is back (# | MEDICINE | POTENCY | DOSE | FREQUENCY |
 * PRICE), with the v2.2.16 fixed-layout discipline — fixed pixel widths that always sum to the 469px A5 content
 * width, every cell nowrap + ellipsis, fixed 16px line-height. The # / POTENCY / DOSE / FREQUENCY columns have
 * fixed widths sized to their content ("3x daily · Before meal" is ~97px at 10px, measured in headless Chromium);
 * PRICE is content-aware (money must never truncate); MEDICINE takes the remainder, so hiding a column (a print
 * toggle) gives its width to the medicine names instead of leaving a gap.
 * v2.2.23: the widths are mode-aware. In codes-only mode the MEDICINE column
 * holds short codes (NAH-1130 ≈ 45px), so POTENCY / DOSE / FREQUENCY take
 * the freed space (60/84/144 — the approved mockup's proportions). In names
 * mode the medicine names need more room, so the split is 52/76/128 and
 * MEDICINE keeps ~133px (a 22-char name still fits). The old single split
 * (44/64/116) squeezed POTENCY and DOSE until their headers read as one word.
 * v2.2.29: the row-number column grew 16px → 34px for the "Sr. No." header,
 * and the FREQUENCY column funds it (128 → 110 names, 144 → 126 codes) so
 * the MEDICINE widths stay exactly as v2.2.28 — a medicine name has no
 * safety net if it truncates, while an over-long frequency always prints in
 * full in the FULL DOSE DETAILS block below the table. The common "3x daily
 * · Before meal" (~97px measured in a real browser) still fits the 110px
 * names column in production; the test-time estimate (0.5/char) calls it
 * 120px, so the ALGV2218 boundary fixtures use the plain frequency and the
 * timed string's fit is verified headlessly instead.
 */
export type ALGRxMedColKey = '#' | 'medicine' | 'potency' | 'dose' | 'freq' | 'price';
export interface ALGRxMedLayout { cols: { key: ALGRxMedColKey; width: number }[]; span: number }
export const ALG_RX_MED_WIDTH = 469; // A5 content width in CSS px: 148mm page - 2x12mm padding, at 96dpi
/** v2.2.29: the row-number column carries the "Sr. No." header now (it was
 *  blank), so it is 34px instead of 16px — "Sr. No." measures 24.5px at the
 *  8px header font in headless Chromium (+ 4px cell padding = 28.5px), and
 *  the Urdu header "نمبر شمار" measures 21px at 11px Nastaleeq, so one
 *  width fits both languages with room to spare. The extra width comes out
 *  of MEDICINE (the remainder column), as designed. */
const ALG_RX_HASH_W = 34;
/** Names mode: potency/dose/frequency widths (MEDICINE takes the remainder, ~133px). v2.2.29: FREQUENCY is 110px (was 128) — it funds the widened "Sr. No." column, and the common "3x daily · Before meal" (~97px) still fits. */
const ALG_RX_POTENCY_W = 52;
const ALG_RX_DOSE_W = 76;
const ALG_RX_FREQ_W = 110;
/** Codes-only mode: the medicine codes are short, so the freed space goes to potency/dose/frequency (MEDICINE ~101px). v2.2.29: FREQUENCY is 126px (was 144), funding the "Sr. No." column the same way. */
const ALG_RX_POTENCY_W_CODES = 60;
const ALG_RX_DOSE_W_CODES = 84;
const ALG_RX_FREQ_W_CODES = 126;
/** Price column width from the longest money string that must fit ("Rs. 1,500.00" = 57px at 10px): money must never truncate. Urdu money is set at 12px ("Rs. 1,850.00" = 68px measured), so the Urdu column starts at 78px (the approved mockup's width). */
export function algRxPriceColWidth(maxMoneyLen: number, lang: ALGRxLanguage = 'en'): number {
  if (lang === 'ur') return Math.min(110, Math.max(78, Math.ceil(maxMoneyLen * 6) + 6));
  return Math.min(96, Math.max(64, Math.ceil(maxMoneyLen * 5.4) + 6));
}
export function algRxMedLayout(rp: ALGRxPrintOptions, showPrice: boolean, maxMoneyLen = 12, codesOnly = false, lang: ALGRxLanguage = 'en'): ALGRxMedLayout {
  const priceW = showPrice ? algRxPriceColWidth(maxMoneyLen, lang) : 0;
  const potencyW = codesOnly ? ALG_RX_POTENCY_W_CODES : ALG_RX_POTENCY_W;
  const doseW = codesOnly ? ALG_RX_DOSE_W_CODES : ALG_RX_DOSE_W;
  const freqW = codesOnly ? ALG_RX_FREQ_W_CODES : ALG_RX_FREQ_W;
  const fixed: { key: ALGRxMedColKey; width: number }[] = [{ key: '#', width: ALG_RX_HASH_W }];
  if (rp.potencyCol) fixed.push({ key: 'potency', width: potencyW });
  if (rp.doseCol) fixed.push({ key: 'dose', width: doseW });
  if (rp.freqCol) fixed.push({ key: 'freq', width: freqW });
  const medW = ALG_RX_MED_WIDTH - priceW - fixed.reduce((s, c) => s + c.width, 0);
  const cols: ALGRxMedLayout['cols'] = [fixed[0], { key: 'medicine', width: medW }, ...fixed.slice(1)];
  if (showPrice) cols.push({ key: 'price', width: priceW });
  return { cols, span: cols.filter(c => c.key !== 'price').length };
}
/** The longest money string on this prescription (item prices + grand total + the "- Rs. …" discount rows), so the PRICE column never truncates. */
export function algRxMaxMoneyLen(rows: ALGRxRow[], total: number, discountAmt = 0, waivedAmt = 0): number {
  const neg = (n: number) => (n > 0 ? algRxMoney(n).length + 2 : 0); // "- Rs. 1,083.00" is 2 chars longer than "Rs. 1,083.00"
  return Math.max(0, ...rows.map(r => algRxMoney(r.price).length), algRxMoney(total).length, neg(discountAmt), neg(waivedAmt));
}

/** Horizontal padding inside a medicine-table cell (`.med.rx td` is `7px 2px`); the text must fit in the column width minus this. No extra slack: the common "3x daily · Before meal" sits exactly on the FREQUENCY boundary, and any slack would ellipsize it needlessly — the canvas measurement is accurate to a pixel, and the CSS ellipsis remains as the live-DOM safety net. */
const ALG_RX_CELL_PAD_X = 4;
/** The longest money string for THIS prescription, from its own data — the one number the PRICE (and therefore MEDICINE) column width depends on. Shared by the rows, the table header and the overflow check so all three agree. */
export function algRxMaxMoneyLenForView(v: ALGRxView): number {
  const showPrice = v.rx.showPrice !== false;
  const prices = (v.rx.medicines || []).map(m => ({ html: '', price: Number(m.price) || 0 }));
  const subtotal = algRxSubtotalAmount(prices, v.rx.consultFee, showPrice, !!v.rx.feeWaived);
  const total = algRxPrintedTotalAmount(prices, v.rx.consultFee, showPrice, v.rx.discount, v.rx.feeWaived);
  // v2.2.28: the subtotal already excludes a waived fee, so the discount is
  // computed on it directly (waived = 0) and there is no "- Rs. …" waived
  // row left on the prescription to widen the PRICE column for.
  return algRxMaxMoneyLen(prices, total, algDiscountAmount(v.rx.discount, subtotal, 0), 0);
}
/** The medicine-table layout for this prescription, with the real PRICE column width (v2.2.18: rows used to assume a default money length, so the JS truncation could disagree with the rendered table by up to 25px). v2.2.23: the widths are mode-aware — codes-only prescriptions get the wider potency/dose/frequency split (item 5). */
function algRxLayoutForView(v: ALGRxView): ALGRxMedLayout {
  return algRxMedLayout(rpOf(v), v.rx.showPrice !== false, algRxMaxMoneyLenForView(v), !!v.hideNames, algRxViewLanguage(v));
}
/** Usable text width of one column, in px. */
const algRxColAvail = (layout: ALGRxMedLayout, key: ALGRxMedColKey): number => {
  const c = layout.cols.find(x => x.key === key);
  return c ? c.width - ALG_RX_CELL_PAD_X : 0;
};
/** The frequency cell's full text for one medicine (frequency + timing). */
const algRxFreqText = (m: ALGRxItem): string =>
  [m.freq, m.timing].filter(x => typeof x === 'string' && x).join(' · ');

/**
 * The dose cell's full text for one medicine (v2.2.20): a tablet line prints
 * its quantity with the dose — "2 Tablets (20)" — so the patient and the
 * dispenser both see how many tablets to give. A tablet line with no dose
 * text prints "20 Tablets". v2.2.22 (bug 1): every line is quantity-priced
 * now, so the quantity is form-aware. v2.2.32 (item 2): a non-tablet line
 * NEVER carries its quantity in the dose any more — "1 Tea Spoon (×2)"
 * reads as a DOUBLED dose (take two teaspoons), when the ×2 is the
 * dispensed quantity (2 bottles), not the dose. The dose column shows ONLY
 * the dose; the quantity rides next to the medicine code/name
 * (algRxQtySuffix). A non-tablet line with no dose text prints nothing
 * here (the quantity still shows beside the code). Old lines without a
 * form keep the old behaviour (only tablet lines had a quantity before
 * v2.2.22, so they are tablet lines). Shared by the table rows and the
 * overflow block below, so the quantity is never lost to truncation:
 * when the cell is too narrow the full text lands in FULL DOSE DETAILS,
 * like any other over-long dose.
 */
export function algRxDoseText(m: ALGRxItem): string {
  const dose = String(m.dose ?? '');
  const qty = algNum(m.qty);
  if (!(qty > 0)) return dose;
  const form = typeof m.form === 'string' ? m.form : undefined;
  if (form !== undefined && form !== 'Tablet') return dose;
  return dose ? `${dose} (${qty})` : `${qty} Tablets`;
}

/**
 * The dispensed-quantity suffix for the medicine cell (v2.2.32, item 2):
 * a non-tablet line with qty > 1 prints " × 2" next to the code (or the
 * name, when names print), so the dispensed quantity is visible without
 * ever looking like part of the dose. Tablet lines keep their pack count
 * in the dose ("1 Tablet (20)") and get no suffix; lines without a form
 * keep the old tablet behaviour.
 */
export function algRxQtySuffix(m: ALGRxItem): string {
  const qty = algNum(m.qty);
  if (!(qty > 1)) return '';
  const form = typeof m.form === 'string' ? m.form : undefined;
  if (form === undefined || form === 'Tablet') return '';
  return ` × ${qty}`;
}

export function algRxRows(v: ALGRxView, from = 0): ALGRxRow[] {
  const showPrice = v.rx.showPrice !== false;
  const layout = algRxLayoutForView(v);
  const has = (k: ALGRxMedColKey) => layout.cols.some(c => c.key === k);
  const ur = algRxViewLanguage(v) === 'ur';
  // v2.2.18 (P2): truncate in JS with a real '…' — html2canvas ignores the CSS
  // ellipsis, so without this the PDF hard-clips mid-letter. The medicine name
  // is 10.5px bold, the other cells 10px regular. Urdu cells are 12px
  // (Nastaleeq needs room) and Urdu text is measured in Nastaleeq (ur=true);
  // the Latin medicine name is still measured in Arial.
  const nameW = algRxColAvail(layout, 'medicine'), potW = algRxColAvail(layout, 'potency');
  const doseW = algRxColAvail(layout, 'dose'), freqW = algRxColAvail(layout, 'freq');
  const namePx = ur ? 12 : 10.5, cellPx = ur ? 12 : 10;
  return v.rx.medicines.map((m, i) => {
    const name = String(m.name ?? '');
    const label = v.hideNames ? (m.code || '—') : name;
    const freq = ur ? algRxFreqTextUrdu(m) : algRxFreqText(m);
    const dose = ur ? algRxDoseTextUrdu(m) : algRxDoseText(m);
    // v2.2.23 (item 1): a syrup line prints its SIZE in the POTENCY column.
    const pot = m.form === 'Syrup' ? String(m.size ?? '') : String(m.potency ?? '');
    // v2.2.32 (item 2): the dispensed quantity rides next to the code/name
    // ("NAH-1132 × 2"). The name is ellipsized to the width LEFT after the
    // suffix, so a long name can never truncate the suffix away; the suffix
    // is Latin, so in the Urdu (RTL) row it gets the .lat wrap (like the
    // potency) so the bidi algorithm cannot reorder "× 2" around the code.
    const suffix = algRxQtySuffix(m);
    const nameHtml = suffix
      ? `${algEsc(algEllipsize(label, Math.max(0, nameW - algTextWidthPx(suffix, namePx, true)), namePx, true))}${algEsc(suffix)}`
      : algEsc(algEllipsize(label, nameW, namePx, true));
    const nameCell = ur && suffix ? `<span class="lat">${nameHtml}</span>` : nameHtml;
    // v2.2.24 (item 5): the potency/size is Latin ("30C", "120ml") — in the
    // Urdu (RTL) row it gets the .lat wrap so the bidi algorithm cannot
    // reorder it, and it is measured as Latin (Arial), not Nastaleeq. The
    // dose/frequency cells are Urdu and stay as they are.
    const potHtml = ur ? `<span class="lat">${algEsc(algEllipsize(pot, potW, cellPx))}</span>` : algEsc(algEllipsize(pot, potW, cellPx, false, ur));
    return { price: Number(m.price) || 0, html: `<tr><td>${from + i + 1}</td><td class="med-name"><b>${nameCell}</b></td>` +
      (has('potency') ? `<td>${potHtml}</td>` : '') +
      (has('dose') ? `<td>${algEsc(algEllipsize(dose, doseW, cellPx, false, ur))}</td>` : '') +
      (has('freq') ? `<td>${algEsc(algEllipsize(freq, freqW, cellPx, false, ur))}</td>` : '') +
      (showPrice ? `<td class="r${ur ? ' lat' : ''}">${algRxMoney(m.price)}</td>` : '') + '</tr>' };
  });
}

/**
 * Full dose/frequency text for the rows that cannot fit in the one-line table
 * cells (v2.2.18, C2/P1). A custom frequency like "every 6 hours on alternate
 * days" is 207px in a 116px FREQUENCY column — it used to be clipped and appear
 * nowhere in full on the document. Those rows are now printed in full below the
 * table, so nothing clinical is ever silently lost; the table rows themselves
 * stay one line (with '…' showing something was cut). Empty when every row fits.
 * Respects the print toggles and the codes-only privacy mode.
 */
export function algRxOverflowDetails(v: ALGRxView): string {
  const layout = algRxLayoutForView(v);
  const has = (k: ALGRxMedColKey) => layout.cols.some(c => c.key === k);
  const ur = algRxViewLanguage(v) === 'ur';
  const cellPx = ur ? 12 : 10;
  const doseW = algRxColAvail(layout, 'dose'), freqW = algRxColAvail(layout, 'freq');
  const lines: string[] = [];
  v.rx.medicines.forEach((m, i) => {
    const dose = ur ? algRxDoseTextUrdu(m) : algRxDoseText(m);
    const freq = ur ? algRxFreqTextUrdu(m) : algRxFreqText(m);
    const doseOver = has('dose') && dose !== '' && !algTextFits(dose, doseW, cellPx, false, ur);
    const freqOver = has('freq') && freq !== '' && !algTextFits(freq, freqW, cellPx, false, ur);
    // E2: an over-long medicine name also prints in full here — the table
    // cell ellipsizes it, and a truncated name must never be the only copy.
    const label0 = v.hideNames ? (m.code || '—') : String(m.name ?? '');
    const nameOver = label0 !== '' && !algTextFits(label0 + algRxQtySuffix(m), algRxColAvail(layout, 'medicine'), ur ? 12 : 10.5, true);
    if (!doseOver && !freqOver && !nameOver) return;
    const label = v.hideNames ? (m.code || '—') : String(m.name ?? '');
    const detail = [dose, freq].filter(Boolean).join(ur ? '، ' : ', ');
    lines.push(`<div>${i + 1}. <b>${algEsc(label)}${algEsc(algRxQtySuffix(m))}</b> — ${algEsc(detail)}</div>`);
  });
  if (lines.length === 0) return '';
  const head = ur ? ALG_RX_UR_LABELS.fullDoseDetails : 'FULL DOSE DETAILS';
  return `<div class="det-h">${head}</div><div class="det-t">${lines.join('')}</div>`;
}

export function algRxHeader(v: ALGRxView): string {
  const c = v.clinic;
  const rp = rpOf(v);
  const ur = algRxViewLanguage(v) === 'ur';
  const name = ur ? c.nameUr : c.name;
  const doctor = ur ? c.doctorUr : c.doctor;
  const regLine = rp.regNo && c.regNo ? `<div class="sub">${ur ? ALG_RX_UR_LABELS.regNo : 'Registration No:'} ${ur ? `<span class="lat">${algEsc(c.regNo)}</span>` : algEsc(c.regNo)}</div>` : '';
  const sub = rp.degreeLine ? (ur ? [c.degreeUr, c.titleUr] : [c.degree, c.title]).filter(Boolean).map(algEsc).join(' &middot; ') : '';
  const logoCell = rp.logo && v.logo ? `<td style="width:96px;vertical-align:middle"><img src="${algEsc(v.logo)}" style="width:84px" alt="logo"></td>` : '';
  const textCell =
    '<td style="vertical-align:middle;padding-left:4px">' +
      `<div class="green" style="font-size:${ur ? 20 : 18}px;font-weight:bold">${algEsc(name)}</div>` +
      `<div style="font-size:${ur ? 14 : 13}px;font-weight:bold;margin-top:5px">${algEsc(doctor)}</div>` +
      (sub ? `<div class="sub">${sub}</div>` : '') + regLine +
    '</td>';
  // v2.2.24 (item 5): the logo stays LEFT in the Urdu prescription too
  // (his explicit call) — in RTL the LAST table cell renders leftmost, so
  // the logo cell goes after the text cell in Urdu, before it in English.
  // v2.2.31 (item 1): the .alg-rx-head class scopes the fit levels' logo
  // shrink (levels 4–6) to this table — the bill's payment table holds a
  // QR image that must never be caught by it.
  return '<table class="alg-rx-head"><tr>' + (ur ? textCell + logoCell : logoCell + textCell) + '</tr></table><div class="bar"></div>';
}

export function algRxPatientBlock(v: ALGRxView): string {
  const p = v.patient;
  const rp = rpOf(v);
  const ur = algRxViewLanguage(v) === 'ur';
  const L = ALG_RX_UR_LABELS;
  const meta = rp.patientAgeGender ? (ur
    ? [algAgeTextUrdu(p.age), algGenderTextUrdu(p.gender)].filter(Boolean).map(algEsc).join(' &middot; ')
    : [ageText(p.age), p.gender].filter(Boolean).map(algEsc).join(' &middot; ')) : '';
  const contact = rp.patientContact && p.contact ? `<span class="lbl">${ur ? L.contact : 'Contact:'}</span> <b>${ur ? `<span class="lat">${algEsc(p.contact)}</span>` : algEsc(p.contact)}</b>` : '';
  // Online visits are called out; physical is the default and needs no label.
  const visit = v.rx.visitType === 'online' ? ` <span class="lbl">&middot; ${ur ? L.visit : 'Visit:'} <b>${ur ? L.online : 'Online'}</b></span>` : '';
  // v2.2.24 (item 5): in the Urdu (RTL) block, Latin/digit values are wrapped
  // in .lat (direction: ltr, unicode-bidi: embed) — without it the bidi
  // algorithm reorders hyphenated values, so "0300-0000000" printed as
  // "0000000-0300" and "15-11-2026" as "2026-11-15". A pure Urdu name is one
  // RTL run inside the embedding, so it still renders correctly.
  const nameHtml = ur ? `<span class="lat">${algEsc(p.name)}</span>` : algEsc(p.name);
  const dateHtml = ur ? `<span class="lat">${algEsc(algRxDate(v.rx.date))}</span>` : algEsc(algRxDate(v.rx.date));
  const rxNoHtml = v.rx.rxNumber ? (ur ? `<span class="lat">${algEsc(algFormatRxNumber(v.rx.rxNumber))}</span>` : algEsc(algFormatRxNumber(v.rx.rxNumber))) : '—';
  return '<table>' +
    `<tr><td style="word-break:break-word;overflow-wrap:anywhere${ur ? ';text-align:right' : ''}"><b style="font-size:${ur ? 14 : 13}px">${nameHtml}</b>${meta ? ` <span class="lbl">&middot; ${meta}</span>` : ''}${visit}</td>` +
      `<td class="r"><span class="lbl">${ur ? L.date : 'Date:'}</span> <b>${dateHtml}</b></td></tr>` +
    `<tr><td style="padding-top:5px">${contact}</td>` +
      `<td class="r" style="padding-top:5px"><span class="lbl">${ur ? L.rxNo : 'Rx No:'}</span> <b>${rxNoHtml}</b></td></tr></table>`;
}

export const algRxSign = () => '<div class="rx-sign">&#8478;</div>';

export function algRxTableOpen(showPrice: boolean, rp: ALGRxPrintOptions = ALG_RX_PRINT_DEFAULTS, maxMoneyLen = 12, codesOnly = false, lang: ALGRxLanguage = 'en'): string {
  const layout = algRxMedLayout(rp, showPrice, maxMoneyLen, codesOnly, lang);
  const cols = layout.cols.map(c => `<col style="width:${c.width}px">`).join('');
  const L = ALG_RX_UR_LABELS;
  const head: Record<ALGRxMedColKey, string> = lang === 'ur'
    ? { '#': `<th>${L.srNo}</th>`, medicine: `<th>${L.medicine}</th>`, potency: `<th>${L.potency}</th>`, dose: `<th>${L.dose}</th>`, freq: `<th>${L.freq}</th>`, price: `<th class="r">${L.price}</th>` }
    : { '#': '<th>Sr. No.</th>', medicine: '<th>MEDICINE</th>', potency: '<th>POTENCY</th>', dose: '<th>DOSE</th>', freq: '<th>FREQUENCY</th>', price: '<th class="r">PRICE</th>' };
  return `<table class="med rx"><colgroup>${cols}</colgroup><tr>${layout.cols.map(c => head[c.key]).join('')}</tr>`;
}
/**
 * The label cells of a summary row (Discount / waived fee / Total, v2.2.23,
 * item 7): one empty cell per column before the label, and the label in the
 * last non-price column, right-aligned — so the dotted vertical separators
 * run unbroken through these rows too. A colspan would swallow the
 * separators (the mockup's Discount and Total rows have the same dotted
 * lines as the medicine rows). The label lands in the same place as the old
 * colspan cell (right-aligned at the end of the FREQUENCY column).
 */
const algRxSummaryCells = (span: number, label: string): string =>
  '<td></td>'.repeat(Math.max(0, span - 1)) + `<td class="r alg-rx-sumlbl">${label}</td>`;
/**
 * The Total label spans every column except PRICE.
 * v2.2.18 ($5): when the fee line is hidden AND the fee is charged, the total
 * includes a fee the patient cannot see — so the label says so ("Total
 * (includes consultation fee)") and the arithmetic stays explainable without
 * showing the fee amount. When the fee is waived or zero the total includes
 * no fee, so the plain label is correct and stays.
 */
export function algRxTotalRow(total: number, showPrice: boolean, rp: ALGRxPrintOptions = ALG_RX_PRINT_DEFAULTS, feeHidden = false, codesOnly = false, lang: ALGRxLanguage = 'en'): string {
  if (!showPrice) return '';
  const span = algRxMedLayout(rp, showPrice, 12, codesOnly, lang).span;
  const L = ALG_RX_UR_LABELS;
  const label = lang === 'ur'
    ? (feeHidden ? L.totalWithFee : L.total)
    : (feeHidden ? 'Total (includes consultation fee)' : 'Total');
  return `<tr class="tot">${algRxSummaryCells(span, label)}<td class="r${lang === 'ur' ? ' lat' : ''}">${algRxMoney(total)}</td></tr>`;
}
/** The Discount row under the medicine rows ("Discount (10%)" / "Discount"). Only when a discount applies and prices show. The waived fee is passed through so a percent discount is computed on what is actually charged ($2). */
export function algRxDiscountRow(discount: ALGDiscount | undefined | null, subtotal: number, showPrice: boolean, rp: ALGRxPrintOptions = ALG_RX_PRINT_DEFAULTS, waivedFee = 0, codesOnly = false, lang: ALGRxLanguage = 'en'): string {
  const amt = algDiscountAmount(discount, subtotal, waivedFee);
  if (!showPrice || amt <= 0) return '';
  const span = algRxMedLayout(rp, showPrice, 12, codesOnly, lang).span;
  const label = lang === 'ur' ? algDiscountLabelUrdu(discount) : algDiscountLabel(discount);
  return `<tr>${algRxSummaryCells(span, algEsc(label))}<td class="r${lang === 'ur' ? ' lat' : ''}">- ${algRxMoney(amt)}</td></tr>`;
}
/**
 * The consultation fee as a block BELOW the table (v2.2.28, items 7 + 12).
 * ALL fee communication happens here — the table holds medicines + Total
 * only, never a fee/discount row. Three states, from the approved mockups:
 *   charged in full: "Rs. 1,000.00 (included in total)"
 *   waived:          "Rs. 1,000.00 — Not charged"
 *   partial:         "Rs. 1,000.00" + "Fee charged: Rs. 500.00 (included in total)"
 * The partial state compares the CHARGED fee with the STANDARD fee snapshot
 * saved with the visit (the Settings default at save time); old records
 * without a snapshot print the single charged line. The heading already
 * says CONSULTATION FEE, so the first line is the amount alone (no
 * redundant "Consultation fee:" label). Same design in the Urdu Rx.
 */
export function algRxFeeBlock(v: ALGRxView): string {
  const rp = rpOf(v);
  const showPrice = v.rx.showPrice !== false;
  const fee = Math.max(0, algNum(v.rx.consultFee));
  if (!rp.feeLine || !showPrice || !(fee > 0)) return '';
  const lang = algRxViewLanguage(v);
  const ur = lang === 'ur';
  const L = ALG_RX_UR_LABELS;
  const head = ur ? L.feeBlock : 'CONSULTATION FEE';
  const money = (n: number) => (ur ? `<span class="lat">${algRxMoney(n)}</span>` : algRxMoney(n));
  if (v.rx.feeWaived) {
    return ur
      ? `<div class="h">${head}</div><div class="t">${money(fee)} — ${L.notCharged}</div>`
      : `<div class="h">${head}</div><div class="t">Fee waived — ${money(fee)} not charged and not included in the total.</div>`;
  }
  const std = v.rx.standardFee === undefined || v.rx.standardFee === null ? fee : Math.max(0, algNum(v.rx.standardFee));
  const included = ur ? L.includedInTotal : '(included in total)';
  if (std > 0 && std !== fee) {
    return `<div class="h">${head}</div><div class="t">${money(std)}<br>${ur ? L.feeCharged : 'Fee charged:'} ${money(fee)} ${included}</div>`;
  }
  return `<div class="h">${head}</div><div class="t">${money(fee)} ${included}</div>`;
}
/** The instructions block: a plain "INSTRUCTIONS" label + the text below it, like the fee block. v2.2.32 (item 3) put it in a bordered box matching the vitals box — the user had it removed in v2.2.33 (item 2: the box looked bad and the prescription overdone), so the plain presentation is back. v2.2.32 (item 4): the instruction text itself is the general homeopathic instruction by default (auto-filled when the first medicine is added; v2.2.33 item 1 migrates old saved visits to it); when the field still holds it verbatim, the Urdu prescription prints the Urdu version — like dose strings, which are stored in English and translated at print. Edited text prints exactly as typed. */
/** E7: when a percent discount lands on paisa, the printed total is rounded to whole rupees — say so, so the rows reconcile. */
export function algRxRoundingNote(v: ALGRxView): string {
  if (v.rx.showPrice === false) return '';
  const rows = (v.rx.medicines || []).map(m => ({ html: '', price: Number(m.price) || 0 }));
  const subtotal = algRxSubtotalAmount(rows, v.rx.consultFee, true, !!v.rx.feeWaived);
  const amt = algDiscountAmount(v.rx.discount, subtotal, 0);
  if (amt <= 0 || Number.isInteger(amt)) return '';
  const ur = algRxViewLanguage(v) === 'ur';
  return `<div class="sub">${ur ? 'کل رقم قریب ترین روپے تک مکمل کی گئی ہے۔' : 'Total rounded to the nearest rupee.'}</div>`;
}

export const algRxInstructions = (v: ALGRxView): string => {
  if (!rpOf(v).instructions) return '';
  const text = v.rx.instructions?.trim();
  if (!text) return '';
  const ur = algRxViewLanguage(v) === 'ur';
  const shown = ur && text === ALG_RX_GENERAL_INSTRUCTIONS ? ALG_RX_UR_LABELS.generalInstructions : text;
  const head = ur ? ALG_RX_UR_LABELS.instructions : 'INSTRUCTIONS';
  return `<div class="h">${head}</div><div class="t">${algEsc(shown)}</div>`;
};
/** The diagnosis block's HTML (heading + text). `headAttr` lets the above-the-medicines placement flatten the heading margin (the .h rule's 18px top margin belongs to the below-table blocks, not to the two-column row). Only when the Settings toggle is on — the approved template has no space for it by default. v2.2.31 (items 2–3): the heading is the standard abbreviation "Dx" (like ℞ for the prescription) in BOTH languages, and the paragraph is JUSTIFIED (the .diag-t class) instead of left-aligned with a ragged right edge. v2.2.32: the Dx is STYLED like the ℞ sign (the .dx-sign class — same large bold dark-green serif treatment), not a small .h label. */
const algRxDiagnosisHtml = (v: ALGRxView, headAttr = ''): string => (rpOf(v).diagnosis && v.rx.diagnosis?.trim() ? `<div class="dx-sign"${headAttr}>Dx</div><div class="t diag-t">${algEsc(v.rx.diagnosis)}</div>` : '');
export const algRxDiagnosis = (v: ALGRxView): string => algRxDiagnosisHtml(v);

/**
 * The vitals side column (v2.2.28, item 2): the approved "clinical table"
 * style — a thin bordered box with a centred VITALS heading and one row per
 * RECORDED vital only (a visit that recorded BP and sugar prints exactly
 * those two), each with its unit. Empty when the vitals toggle is off or
 * nothing was recorded. Labels and units stay Latin in both languages (as
 * doctors write them); in the Urdu (RTL) box the Latin runs are wrapped in
 * .lat so the bidi algorithm cannot reorder "120/80 mmHg" or "98.6 °F".
 */
export function algRxVitals(v: ALGRxView): string {
  if (!rpOf(v).vitals) return '';
  const ur = algRxViewLanguage(v) === 'ur';
  const recorded = ALG_VITALS.filter(vt => String(v.rx.vitals?.[vt.key] ?? '').trim() !== '');
  if (recorded.length === 0) return '';
  const head = ur ? ALG_RX_UR_LABELS.vitals : 'VITALS';
  const rows = recorded.map(vt => {
    const val = String(v.rx.vitals![vt.key]).trim();
    const label = ur ? `<span class="lat lbl">${algEsc(vt.label)}</span>` : `<span class="lbl">${algEsc(vt.label)}</span>`;
    const value = ur
      ? `<span class="lat"><b>${algEsc(val)}</b> <span class="lbl">${algEsc(vt.unit)}</span></span>`
      : `<span><b>${algEsc(val)}</b> <span class="lbl">${algEsc(vt.unit)}</span></span>`;
    return `<div class="v-row">${label}${value}</div>`;
  }).join('');
  return `<div class="vitals-box"><div class="vitals-head"><div class="h" style="margin-top:0">${head}</div></div>${rows}</div>`;
}

/**
 * The diagnosis + vitals row ABOVE the medicines (v2.2.28, item 1): the
 * diagnosis moved here from the bottom of the page, with the vitals box
 * beside it in a narrow side column (diagnosis 70% / vitals ~30%, the
 * approved mockup's proportions — the narrow column is what keeps the
 * label–value gap small). Diagnosis alone prints full width; vitals alone
 * keep their side-column position with an empty diagnosis cell; neither
 * prints nothing at all. In the Urdu (RTL) page the cells mirror —
 * diagnosis right, vitals left — like the rest of the template.
 */
export function algRxDiagVitals(v: ALGRxView): string {
  const diag = algRxDiagnosisHtml(v, ' style="margin-top:0"');
  const vitals = algRxVitals(v);
  if (!diag && !vitals) return '';
  // v2.2.31 (item 1): the diagnosis-only row uses the .diag-block class
  // (not an inline margin) so the fit levels can tighten its spacing.
  if (!vitals) return `<div class="diag-block">${diag}</div>`;
  if (!diag) return `<table class="diag-vitals"><tr><td style="width:70%"></td><td style="vertical-align:top">${vitals}</td></tr></table>`;
  return `<table class="diag-vitals"><tr><td class="diag-cell" style="width:70%;vertical-align:top;padding-right:16px">${diag}</td><td style="vertical-align:top">${vitals}</td></tr></table>`;
}

export function algRxBottom(v: ALGRxView, pageNote = ''): string {
  const c = v.clinic;
  const rp = rpOf(v);
  const ur = algRxViewLanguage(v) === 'ur';
  const L = ALG_RX_UR_LABELS;
  const foot = rp.footer ? (ur
    ? [c.footerLine1Ur ? `<i>${algEsc(c.footerLine1Ur)}</i>` : '', c.footerLine2Ur ? `<b>${algEsc(c.footerLine2Ur)}</b>` : '']
    : [c.footerLine1 ? `<i>${algEsc(c.footerLine1)}</i>` : '', c.footerLine2 ? `<b>${algEsc(c.footerLine2)}</b>` : '']).filter(Boolean).join('<br>') : '';
  const addr = rp.addressLine ? (ur
    ? [c.addressUr ? algEsc(c.addressUr) : '', c.phone ? `${L.phone} <span class="lat">${algEsc(c.phone)}</span>` : '']
    : [c.address ? algEsc(c.address) : '', c.phone ? `Ph: ${algEsc(c.phone)}` : '']).filter(Boolean).join(' &nbsp;&middot;&nbsp; ') : '';
  const fu = rp.followup && v.rx.followup ? `<span class="fu">${ur ? L.followup : 'Follow-up:'} ${ur ? `<span class="lat">${algEsc(algRxDate(v.rx.followup))}</span>` : algEsc(algRxDate(v.rx.followup))}</span>` : '';
  return '<div class="bottom"><table><tr>' +
    `<td style="vertical-align:bottom">${fu}${pageNote ? `<div class="sub">${algEsc(pageNote)}</div>` : ''}</td>` +
    `<td class="r" style="vertical-align:bottom;font-size:9.5px;color:#555;line-height:1.5">${foot}</td></tr></table>` +
    (addr ? `<div class="addr">${addr}</div>` : '') + '</div>';
}

/** One complete page for short prescriptions (the usual case). Longer ones are split by ALGRxPdf.
 *  Order (v2.2.28): header → patient → diagnosis + vitals → ℞ → medicines → discount → TOTAL,
 *  then the consultation fee as a block BELOW the table. The table holds medicines + Total only —
 *  the waived fee is gone from the table (its state lives in the fee block) and the diagnosis
 *  moved up from the bottom. */
/**
 * Paid / balance-due rows under the Total (E1). Only when the caller knows
 * the paid amount and prices show. Overpayment prints as credit, never as a
 * negative balance.
 */
export function algRxPaidRows(v: ALGRxView, total: number): string {
  const sp = v.rx.showPrice !== false;
  if (!sp || v.paidAmount === undefined || v.paidAmount === null) return '';
  const paid = Math.max(0, algNum(v.paidAmount));
  const rp = rpOf(v); const lang = algRxViewLanguage(v); const ur = lang === 'ur'; const L = ALG_RX_UR_LABELS;
  const span = algRxMedLayout(rp, sp, 12, !!v.hideNames, lang).span;
  const money = (n: number) => algRxMoney(n);
  const row = (label: string, amount: string) =>
    `<tr>${algRxSummaryCells(span, algEsc(label))}<td class="r${ur ? ' lat' : ''}">${amount}</td></tr>`;
  if (paid <= 0) return row(ur ? L.balanceDue : 'Balance due', money(total));
  const due = total - paid;
  if (due > 0) return row(ur ? L.paid : 'Paid', money(paid)) + row(ur ? L.balanceDue : 'Balance due', money(due));
  if (due < 0) return row(ur ? L.paid : 'Paid', money(paid)) + row(ur ? L.credit : 'Credit (extra paid)', money(-due));
  return row(ur ? L.paidInFull : 'Paid in full', money(paid));
}

export function algRxSinglePage(v: ALGRxView): string {
  const rows = algRxRows(v); const sp = v.rx.showPrice !== false;
  const rp = rpOf(v);
  const lang = algRxViewLanguage(v);
  const subtotal = algRxSubtotalAmount(rows, v.rx.consultFee, sp, !!v.rx.feeWaived);
  const total = algGrandTotal(subtotal, v.rx.discount, 0);
  // $5: the total hides the fee only when the fee line is off AND the fee is charged.
  const feeHidden = !rp.feeLine && (Number(v.rx.consultFee) || 0) > 0 && !v.rx.feeWaived;
  const codesOnly = !!v.hideNames;
  return algRxHeader(v) + algRxPatientBlock(v) + algRxDiagVitals(v) + algRxSign() + algRxTableOpen(sp, rp, algRxMaxMoneyLenForView(v), codesOnly, lang) + rows.map(r => r.html).join('') + algRxDiscountRow(v.rx.discount, subtotal, sp, rp, 0, codesOnly, lang) + algRxTotalRow(total, sp, rp, feeHidden, codesOnly, lang) + algRxPaidRows(v, total) + '</table>' +
    algRxOverflowDetails(v) + algRxRoundingNote(v) + algRxFeeBlock(v) + algRxInstructions(v) + algRxBottom(v);
}
