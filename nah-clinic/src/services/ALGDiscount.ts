import type { ALGDiscount } from '../types/ALGTypes';
import { algNum } from '../utils/ALGUtils';

/*
 * Discount math — the ONE rule, used by every total in the app (New Visit form,
 * prescription PDF, bill PDF, patient profile, reports, finance).
 *   subtotal    = medicines + consultation fee
 *   discount    = flat Rs value, or a percentage of what is actually CHARGED
 *                 (v2.2.18: never of a waived fee — a discount applies only to
 *                 money actually charged, so the percent base is the subtotal
 *                 minus any waived fee)
 *   waived fee  = the consultation fee again, when the visit was not charged
 *                 (the fee still prints; it is taken off as a discount row so
 *                 the patient can see the fee exists but was not charged)
 *   grand total = subtotal − discount − waived fee, rounded to whole rupees
 *                 (v2.2.18: a bill must be payable in cash at its displayed
 *                 amount — no more Rs 1,399.50 totals), never below zero
 * Flat is clamped at the charged amount and percent at 100%, so a discount can
 * never make a total negative — even on old or imported data that skipped validation.
 */

/** Row label when the consultation fee was waived: it prints as a discount, not as a missing fee. */
export const ALG_WAIVED_FEE_LABEL = 'Discount — consultation fee not charged';

/** The fee amount taken off when the consultation was not charged. 0 when charged, or when there is no fee. Old records have no flag, so nothing is waived. */
export function algWaivedFeeAmount(feeWaived: boolean | undefined | null, consultFee: number): number {
  return feeWaived ? Math.max(0, algNum(consultFee)) : 0;
}

/** Normalises any saved discount. Old records have none (= no discount); bad values become harmless. */
export function algResolveDiscount(d?: ALGDiscount | null): ALGDiscount {
  if (!d) return { type: 'flat', value: 0 };
  const value = Math.max(0, algNum(d.value));
  if (d.type === 'percent') return { type: 'percent', value: Math.min(100, value) };
  return { type: 'flat', value };
}

/** A consultation fee as charged: legacy/imported records can carry a negative fee, which must never reduce the bill — the Rx/bill templates already clamp it, and every billed total must match ($6). */
export function algChargeableFee(consultFee: number): number {
  return Math.max(0, algNum(consultFee));
}

/**
 * The discount amount in Rs for a given subtotal. 0 when there is no discount.
 * v2.2.18 ($2): the discount is computed on what is actually charged — the
 * subtotal minus any waived fee. A percent discount never discounts money that
 * was never charged (medicines 1,000 + fee 500 waived + 10% → Rs 100, not Rs 150).
 * Callers that know the waived fee must pass it; callers without one pass 0.
 */
export function algDiscountAmount(d: ALGDiscount | undefined | null, subtotal: number, waivedFee = 0): number {
  const r = algResolveDiscount(d);
  const sub = Math.max(0, algNum(subtotal));
  const charged = Math.max(0, sub - Math.max(0, algNum(waivedFee)));
  if (r.value <= 0 || charged <= 0) return 0;
  if (r.type === 'percent') return Math.min(charged, (charged * r.value) / 100);
  return Math.min(charged, r.value);
}

/**
 * Grand total after discount and any waived consultation fee. Never negative.
 * v2.2.18 ($3): rounded to whole rupees — a bill must be payable in cash at its
 * displayed amount (medicines 1,055 + fee 500, 10% off → Rs 1,400, not Rs 1,399.50).
 * The discount row itself keeps its paisa; only the payable total is rounded.
 */
export function algGrandTotal(subtotal: number, d?: ALGDiscount | null, waivedFee = 0): number {
  const sub = Math.max(0, algNum(subtotal));
  const waived = Math.max(0, algNum(waivedFee));
  return Math.max(0, Math.round(sub - algDiscountAmount(d, sub, waived) - waived));
}

/** "Discount (10%)" for a percentage, plain "Discount" for a flat amount. */
export function algDiscountLabel(d: ALGDiscount | undefined | null): string {
  const r = algResolveDiscount(d);
  return r.type === 'percent' ? `Discount (${r.value}%)` : 'Discount';
}
