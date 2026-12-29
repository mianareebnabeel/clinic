import QRCode from 'qrcode';
import type { ALGClinicSettings, ALGPatient, ALGPaymentSettings, ALGPrescription } from '../types/ALGTypes';
import { algChargeableFee, algDiscountAmount, algDiscountLabel, algGrandTotal, algWaivedFeeAmount } from './ALGDiscount';
import { algFooterForDoc } from './ALGClinicInfo';
import { algNum, algFormatRxNumber } from '../utils/ALGUtils';
import { ALG_RX_CSS, algEllipsize, algEsc, algRxDate, algRxHeader, algRxMoney, type ALGRxView } from './ALGRxTemplate';

/*
 * The clinic bill: same A5 approach and branding as the prescription (same CSS, same clinic header),
 * but a money document, not a clinical one — itemised medicines, consultation fee, total, and payment details.
 * Prices always show on a bill. Medicine names show unless the codes-only privacy mode is on (same flag as the
 * prescription) — a bill that named the medicines would defeat the privacy mode, since it goes to the same patient.
 */

export const ALG_BILL_CSS = ALG_RX_CSS + `
  .alg-rx .bill-title { font-size: 20px; font-weight: bold; color: #14432c; letter-spacing: 2px; margin: 6px 0 2px; }
  /* v2.2.30 (item 2): breathing space between the Date line and the table — the
     date used to sit immediately above the table header with no gap at all. 10px
     eats 10px of the 14px slack a 6-item bill has (see m20 below), so a routine
     6-item bill still fits one A5 page — verified headless, see ALGV2230. */
  .alg-rx .med.bill { margin-top: 10px; }
  /* v2.2.19 (m20): 76px, not 110px — the taller QR pushed the payment block of a routine 6-item bill onto a near-empty page 2. Measured headless: with the logo a 6-item bill fits with a 14px margin (it spilled by 8px at 110px). The code is low-density (a short account number), so 76px — about 20mm printed — still scans easily at close range. */
  .alg-rx .pay-qr { width: 76px; height: auto; border: 1px solid #ddd; padding: 4px; background: #fff; }
  /* v2.2.31 (item 1): the bill's fit-to-page density levels — the same
     0–6 levels as the prescription (see ALG_RX_CSS). The bill's rows are
     taller than the prescription's (11px padding at 12.5px), so the
     levels tighten them hardest: level 3 rows are 4px padding at 11.5px
     (about 22px a row, still readable). The QR shrinks with the levels
     (76 → 56px, still ~15mm printed — scannable at close range). The
     shared rules (.h margins, .bar, .t) come from the base fit rules
     above, since the bill includes ALG_RX_CSS. Measured headless: level
     3 fits a 12-item bill + fee + discount + waived-fee rows + the
     payment block on ONE A5 page. Levels 4–6 are insurance for longer
     bills (13+ items), using the same shared rules (logo, top padding,
     footer) — QR floor 48px (~13mm printed, low-density code, still
     scannable at close range). */
  .alg-rx.alg-fit-1 .med.bill td { padding: 8px 5px; }
  .alg-rx.alg-fit-1 .pay-qr { width: 64px; }
  .alg-rx.alg-fit-2 .med.bill td { padding: 6px 5px; font-size: 12px; }
  .alg-rx.alg-fit-2 .med.bill th { padding: 5px 5px; }
  .alg-rx.alg-fit-2 .pay-qr { width: 60px; }
  .alg-rx.alg-fit-2 .bill-title { margin: 4px 0 2px; }
  .alg-rx.alg-fit-3 .med.bill td { padding: 4px 5px; font-size: 11.5px; }
  .alg-rx.alg-fit-3 .med.bill th { padding: 4px 5px; }
  .alg-rx.alg-fit-3 .pay-qr { width: 56px; }
  .alg-rx.alg-fit-3 .med.bill { margin-top: 6px; }
  .alg-rx.alg-fit-4 .med.bill td { padding: 3px 5px; font-size: 11.5px; }
  .alg-rx.alg-fit-4 .med.bill th { padding: 3px 5px; }
  .alg-rx.alg-fit-4 .pay-qr { width: 52px; }
  .alg-rx.alg-fit-4 .med.bill { margin-top: 4px; }
  .alg-rx.alg-fit-5 .med.bill td { padding: 2px 5px; font-size: 11px; }
  .alg-rx.alg-fit-5 .med.bill th { padding: 3px 5px; }
  .alg-rx.alg-fit-5 .pay-qr { width: 48px; }
  .alg-rx.alg-fit-6 .med.bill td { padding: 2px 5px; font-size: 11px; }
  .alg-rx.alg-fit-6 .med.bill th { padding: 2px 5px; }
  .alg-rx.alg-fit-6 .pay-qr { width: 48px; }
  .alg-rx.alg-fit-6 .bill-title { margin: 2px 0; }
`;

/** Clinic payment account, pre-filled from the clinic's own details (editable in Settings → Payment details). */
export const ALG_PAYMENT_DEFAULTS: ALGPaymentSettings = { title: 'Muhammad Nabeel Ashraf', number: '0300 4686692', label: 'JazzCash', qrImage: '' };

/** Merges saved payment details over the clinic defaults. Clearing a field in Settings leaves it blank on the bill. */
export function algResolvePayment(saved?: Partial<ALGPaymentSettings>): ALGPaymentSettings {
  return {
    title: typeof saved?.title === 'string' ? saved.title : ALG_PAYMENT_DEFAULTS.title,
    number: typeof saved?.number === 'string' ? saved.number : ALG_PAYMENT_DEFAULTS.number,
    label: typeof saved?.label === 'string' ? saved.label : ALG_PAYMENT_DEFAULTS.label,
    qrImage: typeof saved?.qrImage === 'string' ? saved.qrImage : ALG_PAYMENT_DEFAULTS.qrImage,
  };
}

export interface ALGBillView {
  clinic: ALGClinicSettings; logo: string; patient: ALGPatient; rx: ALGPrescription;
  payment: ALGPaymentSettings;
  /** QR image as a data URL (uploaded image wins, otherwise auto-generated from the account number). Empty when there is nothing to encode. */
  qr: string;
  /** True = print medicine codes instead of names (codes-only privacy mode). Defaults to the prescription's own flag. */
  hideNames?: boolean;
  /** Amount already paid against this bill (E1). Absent = unknown. */
  paidAmount?: number;
}

/** The privacy choice for this bill: an explicit per-bill choice wins, otherwise the prescription's saved flag. */
const hideOf = (v: ALGBillView): boolean => v.hideNames ?? !!v.rx.hideNames;

/**
 * The QR for the bill, generated in the app with no network. An uploaded QR image wins;
 * otherwise the account number itself is encoded so the patient can scan it to pay.
 * Returns '' when there is no account number and no uploaded image — never throws.
 */
export async function algBillQr(payment: ALGPaymentSettings): Promise<string> {
  const uploaded = payment.qrImage.trim();
  if (uploaded) return uploaded;
  const number = payment.number.trim();
  if (!number) return '';
  try {
    return await QRCode.toDataURL(number, { errorCorrectionLevel: 'M', margin: 1, width: 512 });
  } catch {
    return '';
  }
}

/**
 * Bill total: medicines + consultation fee, minus any discount — the same rule
 * as the prescription total and the on-screen totals.
 * v2.2.18 ($6): computed from the clamped subtotal here instead of delegating
 * to algRxBilled, which still uses the raw (possibly negative) legacy fee — so
 * the bill can no longer disagree with the prescription on imported data.
 */
export function algBillTotal(rx: ALGPrescription): number {
  return algGrandTotal(algBillSubtotal(rx), rx.discount, algWaivedFeeAmount(rx.feeWaived, rx.consultFee));
}

/** Pre-discount sum on the bill: medicines + consultation fee (clamped at 0 — $6). */
export function algBillSubtotal(rx: ALGPrescription): number {
  return (rx.medicines || []).reduce((s, m) => s + algNum(m.price), 0) + algChargeableFee(algNum(rx.consultFee));
}

const rxViewOf = (v: ALGBillView): ALGRxView => ({ clinic: v.clinic, logo: v.logo, patient: v.patient, rx: v.rx, hideNames: hideOf(v) });

export function algBillHead(v: ALGBillView): string {
  const visit = v.rx.visitType === 'online' ? 'Online' : 'Physical';
  return algRxHeader(rxViewOf(v)) +
    `<div class="bill-title">BILL</div>` +
    '<table>' +
    `<tr><td style="word-break:break-word;overflow-wrap:anywhere"><b style="font-size:13px">${algEsc(v.patient.name)}</b> <span class="lbl">&middot; Visit: ${visit}</span></td>` +
    `<td class="r"><span class="lbl">Bill No:</span> <b>${v.rx.rxNumber ? algEsc(algFormatRxNumber(v.rx.rxNumber)) : '—'}</b></td></tr>` +
    `<tr><td style="padding-top:5px"><span class="lbl">Date:</span> <b>${algEsc(algRxDate(v.rx.date))}</b></td><td class="r"></td></tr></table>`;
}

export interface ALGBillRow { html: string; price: number }

/** PRICE column width from the longest money string that must fit (money must never truncate). */
export function algBillPriceColWidth(maxMoneyLen: number): number {
  return Math.min(120, Math.max(84, Math.ceil(maxMoneyLen * 6.0) + 12));
}

export function algBillRows(v: ALGBillView): ALGBillRow[] {
  const hide = hideOf(v);
  // v2.2.18 (P2): truncate long item names in JS with a real '…' — html2canvas
  // ignores the CSS ellipsis, so without this the PDF hard-clips mid-letter.
  // The bill's cells are 12.5px with 5px side padding; the item name is bold.
  const itemW = 469 - 30 - algBillPriceColWidth(algBillMaxMoneyLen(v)) - 10;
  return v.rx.medicines.map((m, i) => {
    // Same rule as the prescription: codes-only prints the code, otherwise the name alone.
    const label = hide ? (m.code || '—') : String(m.name ?? '');
    return {
      price: Number(m.price) || 0,
      html: `<tr><td>${i + 1}</td><td><b>${algEsc(algEllipsize(label, itemW, 12.5, true))}</b></td><td class="r">${algRxMoney(m.price)}</td></tr>`,
    };
  });
}

export const algBillTableOpen = (maxMoneyLen = 12): string => {
  // Fixed layout like the prescription (v2.2.16): the PRICE column is wide enough for the longest money
  // string, so a big total can never wrap ("Rs." over "950.00"); long item names truncate with ellipsis.
  // The # column is 30px (v2.2.34 — was 22px, which fits ONE digit only:
  // at the bill's 12.5px font a digit plus padding does not fit in 16px,
  // and "10" needs ~23px. The PDF download never showed it — html2canvas
  // measures text differently — but the real print path ellipsized rows
  // 10+ to "1...". 30px fits two digits with margin, funded from ITEM.)
  const priceW = algBillPriceColWidth(maxMoneyLen);
  const itemW = 469 - 30 - priceW;
  return `<table class="med bill"><colgroup><col style="width:30px"><col style="width:${itemW}px"><col style="width:${priceW}px"></colgroup><tr><th>#</th><th>ITEM</th><th class="r">PRICE</th></tr>`;
};

/** The longest money string on this bill (item prices + grand total + the "- Rs. …" discount rows), so the PRICE column never truncates. */
export function algBillMaxMoneyLen(v: ALGBillView): number {
  const neg = (n: number) => (n > 0 ? algRxMoney(n).length + 2 : 0); // "- Rs. 1,083.00" is 2 chars longer than "Rs. 1,083.00"
  const waived = algWaivedFeeAmount(v.rx.feeWaived, v.rx.consultFee);
  return Math.max(0, ...(v.rx.medicines || []).map(m => algRxMoney(Number(m.price) || 0).length), algRxMoney(algBillTotal(v.rx)).length,
    neg(algDiscountAmount(v.rx.discount, algBillSubtotal(v.rx), waived)), neg(waived));
}

export const algBillFeeRow = (v: ALGBillView): string =>
  (Number(v.rx.consultFee) || 0) > 0
    ? `<tr><td></td><td>Consultation fee${v.rx.feeWaived ? ' (waived)' : ''}</td><td class="r">${algRxMoney(v.rx.consultFee)}</td></tr>`
    : '';

/** The Discount row ("Discount (10%)" / "Discount"). Only when a discount applies. The percent is computed on what is actually charged ($2) — the waived fee is passed through. */
export const algBillDiscountRow = (v: ALGBillView): string => {
  const amt = algDiscountAmount(v.rx.discount, algBillSubtotal(v.rx), algWaivedFeeAmount(v.rx.feeWaived, v.rx.consultFee));
  return amt > 0 ? `<tr><td></td><td>${algEsc(algDiscountLabel(v.rx.discount))}</td><td class="r">- ${algRxMoney(amt)}</td></tr>` : '';
};

/** The waived-fee row ("Discount — consultation fee not charged"). Only when the fee was waived and is above zero. */
export const algBillWaivedFeeRow = (v: ALGBillView): string => {
  const amt = algWaivedFeeAmount(v.rx.feeWaived, v.rx.consultFee);
  return amt > 0 ? `<tr><td></td><td>Less: consultation fee waived (not charged)</td><td class="r">- ${algRxMoney(amt)}</td></tr>` : '';
};

export const algBillTotalRow = (total: number): string =>
  // v2.2.23 (item 7): one cell per column (not a colspan) so the dotted
  // separators run through the Total row too, like the prescription.
  `<tr class="tot"><td></td><td class="r">Total</td><td class="r">${algRxMoney(total)}</td></tr>`;

/** Paid / balance-due rows under the bill Total (E1); overpayment is credit. */
export function algBillPaidRows(v: ALGBillView): string {
  if (v.paidAmount === undefined || v.paidAmount === null) return '';
  const total = algBillTotal(v.rx);
  const paid = Math.max(0, algNum(v.paidAmount));
  const row = (label: string, n: number) => `<tr><td></td><td class="r">${label}</td><td class="r">${algRxMoney(n)}</td></tr>`;
  if (paid <= 0) return row('Balance due', total);
  const due = total - paid;
  if (due > 0) return row('Paid', paid) + row('Balance due', due);
  if (due < 0) return row('Paid', paid) + row('Credit (extra paid)', -due);
  return row('Paid in full', paid);
}

/** E2: full item names that ellipsized in the bill table. */
export function algBillOverflowDetails(v: ALGBillView): string {
  const hide = hideOf(v);
  const itemW = 469 - 30 - algBillPriceColWidth(algBillMaxMoneyLen(v)) - 10;
  const lines: string[] = [];
  v.rx.medicines.forEach((m, i) => {
    const label = hide ? (m.code || '—') : String(m.name ?? '');
    if (label && algEllipsize(label, itemW, 12.5, true) !== label) {
      lines.push(`<div>${i + 1}. <b>${algEsc(label)}</b></div>`);
    }
  });
  return lines.length ? `<div class="det-h">FULL ITEM NAMES</div><div class="det-t">${lines.join('')}</div>` : '';
}

export function algBillPaymentSection(v: ALGBillView): string {
  const p = v.payment;
  const lines = [
    p.title.trim() ? `<b>${algEsc(p.title.trim())}</b>` : '',
    p.number.trim() ? `Account number: <b>${algEsc(p.number.trim())}</b>` : '',
    p.label.trim() ? algEsc(p.label.trim()) : '',
  ].filter(Boolean);
  if (lines.length === 0) {
    // E11: no internal setup text on a patient document.
    return '';
  }
  const qrCell = v.qr ? `<td class="r" style="vertical-align:top"><img class="pay-qr" src="${algEsc(v.qr)}" alt="Payment QR code"></td>` : '';
  const total = algBillTotal(v.rx);
  const paid = v.paidAmount === undefined || v.paidAmount === null ? 0 : Math.max(0, algNum(v.paidAmount));
  const settled = v.paidAmount !== undefined && v.paidAmount !== null && paid >= total;
  // E1: a settled bill must not ask for payment. E12: a WhatsApp QR is a
  // contact code, not a payment code — label it honestly.
  const whats = /whats\s?app/i.test(p.label) || /wa\.me|whatsapp/i.test(p.number);
  const qrNote = !v.qr ? '' : settled
    ? '<div class="sub">Paid in full — no payment due.</div>'
    : whats
      ? '<div class="sub">Scan the QR code to message on WhatsApp.</div>'
      : '<div class="sub">Scan the QR code to pay.</div>';
  return '<div class="h">PAYMENT</div><table><tr><td style="vertical-align:top;line-height:1.7">' + lines.join('<br>') + '</td>' + qrCell + '</tr></table>' + qrNote;
}

export function algBillBottom(v: ALGBillView, pageNote = ''): string {
  const c = v.clinic;
  // The bill is not a prescription: the footer line says "bill" (a custom footer without the word is untouched).
  const line1 = algFooterForDoc(c.footerLine1, 'bill');
  const foot = [line1 ? `<i>${algEsc(line1)}</i>` : '', c.footerLine2 ? `<b>${algEsc(c.footerLine2)}</b>` : ''].filter(Boolean).join('<br>');
  const addr = [c.address ? algEsc(c.address) : '', c.phone ? `Ph: ${algEsc(c.phone)}` : ''].filter(Boolean).join(' &nbsp;&middot;&nbsp; ');
  return '<div class="bottom"><table><tr>' +
    `<td style="vertical-align:bottom">${pageNote ? `<div class="sub">${algEsc(pageNote)}</div>` : ''}</td>` +
    `<td class="r" style="vertical-align:bottom;font-size:9.5px;color:#555;line-height:1.5">${foot}</td></tr></table>` +
    (addr ? `<div class="addr">${addr}</div>` : '') + '</div>';
}

/** One complete page for short bills (the usual case). Longer ones are split by ALGBillPdf.
 *  Totals order: items → consultation fee → discount → waived-fee (when waived) → TOTAL last. */
export function algBillSinglePage(v: ALGBillView): string {
  const rows = algBillRows(v);
  const total = algBillTotal(v.rx);
  return algBillHead(v) + algBillTableOpen(algBillMaxMoneyLen(v)) + rows.map(r => r.html).join('') + algBillFeeRow(v) + algBillDiscountRow(v) + algBillWaivedFeeRow(v) + algBillTotalRow(total) + algBillPaidRows(v) + '</table>' + algBillOverflowDetails(v) +
    algBillPaymentSection(v) + algBillBottom(v);
}
