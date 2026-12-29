import type { ALGDb, ALGDiscount, ALGPrescription, ALGRxItem, ALGVisitType } from '../types/ALGTypes';
import { algGenId, algNum, algToday } from '../utils/ALGUtils';
import { algGrandTotal, algResolveDiscount, algWaivedFeeAmount } from './ALGDiscount';
import { algLineDefaultUnitPrice, algLineTotal } from './ALGMedicineService';
import { algParseRxNumber } from './ALGMigration';
import { algIsValidDate } from '../utils/ALGValidate';

/** The clinic's fixed consultation fee: pre-filled on every new prescription (still editable per visit). Kept as the fallback when no default is saved in Settings (v2.2.19, m31). */
export const ALG_DEFAULT_CONSULT_FEE = 500;

/**
 * Dose-frequency presets for the visit builder. The first seven are the original
 * options (old records store these strings); the rest cover weekly / alternate-day
 * / fortnightly / monthly dosing. Anything else is typed free-text via the Custom
 * option — the stored value is always the plain string, so old records are never
 * rewritten. 'Once daily' is the 1x-daily preset (same meaning, kept for the old records).
 */
export const ALG_FREQUENCIES = [
  'Once daily', '2x daily', '3x daily', '4x daily', 'Every 2 hours', 'At bedtime', 'As needed',
  'Once a week', 'Twice a week', 'Every 2nd day', 'Every 3rd day', '2 doses in 3 days',
  'Once every 2 weeks', 'Once a month',
];
/** The picker entry that switches to a free-text frequency input. Never stored as a frequency itself. */
export const ALG_FREQ_CUSTOM = 'Custom…';

/** Dose timings offered in the builder and the line editor (the empty entry is the "Timing" placeholder — no timing recorded). */
export const ALG_TIMINGS = ['', 'Before meal', 'After meal', 'Empty stomach', 'With water'];

/**
 * Timing options for a select holding `current` (v2.2.50, item 4): a stored
 * timing outside the standard list (typed by hand, or filled by the
 * assistant with different casing) is prepended so the select always SHOWS
 * the line's real timing instead of falling back to the placeholder.
 */
export function algTimingOptions(current: string): string[] {
  return current && !ALG_TIMINGS.includes(current) ? [current, ...ALG_TIMINGS] : ALG_TIMINGS;
}

/** Old records have no visit type — they are physical visits. */
export function algVisitType(r: { visitType?: string | null }): ALGVisitType {
  return r.visitType === 'online' ? 'online' : 'physical';
}

export interface ALGRxInput {
  patientId: string; date: string; visitType: ALGVisitType;
  complaint: string; symptoms: string; history: string; diagnosis: string; instructions: string;
  vitals: { bp: string; pulse: string; temp: string; weight: string; spo2: string; sugar: string };
  items: ALGRxItem[]; consultFee: number; followup: string; discount: ALGDiscount; feeWaived: boolean;
  hideNames: boolean; showPrice: boolean; paidNow: number; paymentMethod: string;
}

/**
 * The visit vitals, in display order (v2.2.28, items 2–4): the label and unit
 * printed on the prescription's vitals box and shown in the New Visit input
 * labels. Sugar is not a classic vital sign, but the clinic records it with
 * the vitals (it is a sugar clinic) — the user approved it in the box.
 * Only vitals with a recorded value print; the rest are skipped.
 */
export const ALG_VITALS: { key: keyof ALGRxInput['vitals']; label: string; unit: string }[] = [
  { key: 'bp', label: 'BP', unit: 'mmHg' },
  { key: 'pulse', label: 'Pulse', unit: 'bpm' },
  { key: 'temp', label: 'Temp', unit: '°F' },
  { key: 'weight', label: 'Weight', unit: 'kg' },
  { key: 'spo2', label: 'SpO2', unit: '%' },
  { key: 'sugar', label: 'Sugar', unit: 'mg/dL' },
];

/** A blank visit. `defaultFee` is the consultation fee from Settings when saved (v2.2.19, m31); otherwise the Rs 500 fallback. */
export function algBlankRx(patientId = '', defaultFee = ALG_DEFAULT_CONSULT_FEE): ALGRxInput {
  return { patientId, date: algToday(), visitType: 'physical', complaint: '', symptoms: '', history: '', diagnosis: '', instructions: '',
    vitals: { bp: '', pulse: '', temp: '', weight: '', spo2: '', sugar: '' }, items: [], consultFee: defaultFee, followup: '', discount: { type: 'flat', value: 0 }, feeWaived: false,
    hideNames: false, showPrice: true, paidNow: 0, paymentMethod: 'Cash' };
}

export function algItemsTotal(items: ALGRxItem[]): number { return items.reduce((s, i) => s + algNum(i.price), 0); }

/**
 * Moves one prescription line up or down in the builder's list (v2.2.31,
 * item 7): the doctor reorders the medicines as they are added, and the
 * printed prescription numbers them in this order (Sr. No. is positional).
 * Returns a NEW array; the input is untouched. Moving the first line up or
 * the last line down (or an out-of-range index) returns the list unchanged.
 * Pure — unit-tested without a DOM.
 */
export function algMoveRxItem(items: ALGRxItem[], index: number, dir: -1 | 1): ALGRxItem[] {
  const j = index + dir;
  if (index < 0 || index >= items.length || j < 0 || j >= items.length) return items;
  const next = [...items];
  [next[index], next[j]] = [next[j], next[index]];
  return next;
}

/**
 * Edits one prescription line IN PLACE (v2.2.36, item 1): the builder's
 * Edit option changes a line's dose, frequency, timing, quantity or
 * potency/size without removing and re-adding it. Only the fields in the
 * patch change; the line keeps its position (and its name, code and form).
 * A quantity change re-prices the line (qty × unit price, whole rupees);
 * the unit price itself is edited inline in the builder table, not here.
 * Old lines without qty/unit read as 1 × the line price, exactly as the
 * builder table displays them. An out-of-range index returns the list
 * unchanged.
 */
export interface ALGRxItemPatch { dose?: string; freq?: string; timing?: string; qty?: number; potency?: string; size?: string; unitPrice?: number }
export function algEditRxItem(items: ALGRxItem[], index: number, patch: ALGRxItemPatch): ALGRxItem[] {
  if (index < 0 || index >= items.length) return items;
  return items.map((it, k) => {
    if (k !== index) return it;
    const next: ALGRxItem = { ...it };
    if (patch.dose !== undefined) next.dose = patch.dose;
    if (patch.freq !== undefined) next.freq = patch.freq;
    if (patch.timing !== undefined) next.timing = patch.timing;
    if (patch.potency !== undefined) next.potency = patch.potency;
    if (patch.size !== undefined) {
      if (patch.size) next.size = patch.size;
      else delete next.size;
    }
    // v2.2.50 (item 4): a size change carries the new variant's unit price,
    // so qty and unit price re-price together (qty × unit = total, as the
    // builder table shows). A qty-only patch keeps the old behaviour (the
    // current unit price, old lines reading as 1 × the line price).
    if (patch.qty !== undefined || patch.unitPrice !== undefined) {
      const q = Math.max(1, Math.round(algNum(patch.qty !== undefined ? patch.qty : it.qty) || 1));
      // Old lines may carry qty without unitPrice: the unit is price/qty,
      // not the whole line price (B12 — editing qty used to multiply wrongly).
      const oldQty = Math.max(1, Math.round(algNum(it.qty) || 1));
      const unit = patch.unitPrice !== undefined ? Math.max(0, algNum(patch.unitPrice))
        : (it.unitPrice !== undefined && it.unitPrice !== null ? algNum(it.unitPrice) : algNum(it.price) / oldQty);
      next.qty = q;
      next.unitPrice = unit;
      next.price = algLineTotal(q, unit);
    }
    return next;
  });
}
/** Pre-discount sum: medicines + consultation fee. */
export function algInputSubtotal(i: ALGRxInput): number { return algItemsTotal(i.items) + Math.max(0, algNum(i.consultFee)); }
/** Grand total after discount and any waived consultation fee — the amount the patient actually owes. */
export function algInputTotal(i: ALGRxInput): number { return algGrandTotal(algInputSubtotal(i), i.discount, algWaivedFeeAmount(i.feeWaived, i.consultFee)); }

/**
 * Divides a flat medicines total across the added lines, proportionally to each line's current price
 * (normally its default variant price). Whole rupees; the last line takes the rounding remainder so the
 * lines sum to EXACTLY the entered total. Lines priced at 0 split equally; a single medicine gets the
 * whole amount. Returns an error instead of items when there is nothing to divide or the total is not
 * above zero. The divided per-line prices are what gets saved — the flat total itself is not stored.
 */
const algRoundTo = (v: number, step: number) => Math.round(v / step) * step;

/** Exact proportional split (whole rupees, last line takes the remainder) — used for tiny totals and as a safety fallback. */
function algDivideExact(shares: number[], t: number): number[] {
  const prices: number[] = [];
  let acc = 0;
  for (let k = 0; k < shares.length - 1; k++) { const p = Math.floor(shares[k]); prices.push(p); acc += p; }
  prices.push(Math.max(0, t - acc));
  return prices;
}

/**
 * Splits the entered medicines total across the added lines, in proportion to each line's current price,
 * with clean rounded amounts: the first line rounds to the nearest 100, middle lines to the nearest 50,
 * and the last line takes the exact remainder so the lines always sum to the entered total.
 * No line ends up negative or zero when the total allows otherwise; totals under Rs 100 keep the exact split.
 * v2.2.19 (m12): zero-weight lines get Rs 0 in EVERY position — the old code gave the LAST line the
 * rounding remainder even when its weight was 0 (weights [1,2,0] with total 100 left Rs 1 on the last
 * line). The split runs over the positive-weight lines only; a single positive line gets the whole total.
 * All-zero weights still split equally (documented behaviour).
 */
export function algDivideTotal(items: ALGRxItem[], total: number): { items: ALGRxItem[]; error?: string } {
  const t = Math.round(algNum(total));
  if (t <= 0) return { items, error: 'Enter a total amount above zero.' };
  if (items.length === 0) return { items, error: 'Add medicines first.' };
  // v2.2.50 (item 2): a divided price must carry its unit price with it —
  // the builder shows "qty × Rs unit = total", and divide used to change
  // only the total, leaving the ORIGINAL unit price on screen ("1 × Rs 500
  // = Rs 800"). The unit price is the divided price ÷ qty (4 decimals max,
  // so algLineTotal(qty, unit) still reproduces the price exactly).
  const withPrice = (it: ALGRxItem, price: number): ALGRxItem => {
    const q = Math.min(100000, Math.max(1, Math.round(algNum(it.qty) || 1)));
    // Enough decimals that qty x unit reproduces the price exactly even at
    // extreme quantities (B12 invariant); verified before returning.
    let unit = price / q;
    for (const dp of [4, 6, 8, 10]) {
      unit = Math.round((price / q) * 10 ** dp) / 10 ** dp;
      if (algLineTotal(q, unit) === price) break;
    }
    return { ...it, qty: q, price, unitPrice: unit };
  };
  if (items.length === 1) return { items: [withPrice(items[0], t)] };
  const weights = items.map(i => Math.max(0, algNum(i.price)));
  const sum = weights.reduce((s, w) => s + w, 0);
  // The lines the total actually splits over: positive-weight lines when any
  // exist, otherwise all lines equally (the all-zero case).
  const active = sum > 0 ? weights.map((w, k) => (w > 0 ? k : -1)).filter(k => k >= 0) : items.map((_, k) => k);
  if (active.length === 1) return { items: items.map((it, k) => withPrice(it, k === active[0] ? t : 0)) };
  const shares = sum > 0 ? active.map(k => (t * weights[k]) / sum) : active.map(() => t / active.length);
  const exact = algDivideExact(shares, t);
  const assign = (vals: number[]) => {
    const prices = new Array(items.length).fill(0);
    vals.forEach((v, j) => { prices[active[j]] = v; });
    return { items: items.map((it, k) => withPrice(it, prices[k])) };
  };
  if (t < 100) return assign(exact);
  const n = shares.length;
  const prices: number[] = new Array(n).fill(0);
  prices[0] = shares[0] > 0 ? Math.max(100, algRoundTo(shares[0], 100)) : 0;
  for (let k = 1; k < n - 1; k++) prices[k] = shares[k] > 0 ? Math.max(50, algRoundTo(shares[k], 50)) : 0;
  let last = t - prices.slice(0, n - 1).reduce((s, p) => s + p, 0);
  // The last line must stay at least Rs 50: first shrink the first line by 100s (never below 100),
  // then the middle lines by 50s (never below 50). If that still cannot work, keep the exact split.
  while (last < 50 && prices[0] > 100) { prices[0] -= 100; last += 100; }
  for (let k = n - 2; k >= 1 && last < 50; k--) {
    while (last < 50 && prices[k] > 50) { prices[k] -= 50; last += 50; }
  }
  if (last < 50) return assign(exact);
  prices[n - 1] = last;
  return assign(prices);
}

/**
 * Resets every line to its default price (v2.2.50, item 3): each line's
 * unit price goes back to its variant's price (per-tablet price for tablet
 * lines) and the line total follows (qty × unit). A line whose medicine or
 * variant cannot be resolved keeps its current price untouched. Returns a
 * NEW array; the input is untouched. Pure — unit-tested without a DOM.
 */
export function algResetLinePrices(db: ALGDb, items: ALGRxItem[]): ALGRxItem[] {
  return items.map(it => {
    const unit = algLineDefaultUnitPrice(db, it);
    if (unit === undefined) return it;
    const q = Math.max(1, Math.round(algNum(it.qty) || 1));
    return { ...it, qty: q, unitPrice: unit, price: algLineTotal(q, unit) };
  });
}

export function algRxToInput(db: ALGDb, rx: ALGPrescription): ALGRxInput {
  // v2.2.18 ($7): paidNow is the TOTAL paid for this visit — the auto payment
  // from the visit form PLUS any fixed (non-auto) payments recorded on the
  // patient profile. The edit form's Paid/Balance line reads paidNow, so an
  // auto-only figure showed Paid Rs 0 on a visit that was already half paid.
  // algSaveRx subtracts the fixed payments back out before writing the auto
  // payment, so saving an untouched edit changes nothing.
  const paid = db.payments.filter(p => p.rxId === rx.id).reduce((s, p) => s + p.amount, 0);
  const v = rx.vitals || {};
  return { patientId: rx.patientId, date: rx.date, visitType: algVisitType(rx), complaint: rx.complaint || '', symptoms: rx.symptoms || '', history: rx.history || '',
    diagnosis: rx.diagnosis || '', instructions: rx.instructions || '',
    vitals: { bp: v.bp || '', pulse: v.pulse || '', temp: v.temp || '', weight: v.weight || '', spo2: v.spo2 || '', sugar: v.sugar || '' },
    items: rx.medicines, consultFee: rx.consultFee, followup: rx.followup || '', discount: algResolveDiscount(rx.discount), feeWaived: !!rx.feeWaived, hideNames: !!rx.hideNames, showPrice: rx.showPrice !== false,
    paidNow: paid, paymentMethod: rx.paymentMethod || 'Cash' };
}

export function algValidateRx(db: ALGDb, i: ALGRxInput, editingRxId?: string): Record<string, string> {
  const e: Record<string, string> = {};
  if (!db.patients.some(p => p.id === i.patientId)) e.patientId = 'Choose a patient.';
  if (!i.date) e.date = 'Choose the visit date.';
  else if (!algIsValidDate(i.date)) e.date = 'Enter a real visit date.';
  if (i.followup && !algIsValidDate(i.followup)) e.followup = 'Enter a real follow-up date.';
  if (algNum(i.consultFee) < 0) e.consultFee = 'Fee cannot be negative.';
  if (algNum(i.discount.value) < 0) e.discount = 'Discount cannot be negative.';
  else if (i.discount.type === 'percent' && algNum(i.discount.value) > 100) e.discount = 'Percent discount cannot be more than 100%.';
  // A flat discount above the subtotal is not an error: it is clamped at the subtotal (grand total 0, never negative).
  // A visit needs clinical content — the default consultation fee alone is not a visit.
  if (i.items.length === 0 && !i.complaint.trim() && !i.diagnosis.trim()) {
    e.items = 'Add a medicine, or write a complaint/diagnosis.';
  }
  // v2.2.18 ($1): a negative line price silently reduced the bill (fee, discount
  // and paidNow already had negative checks — item prices were the only money
  // field without one). Reject it like the fee check above.
  if (i.items.some(it => algNum(it.price) < 0)) e.items = 'A medicine price cannot be negative.';
  // v2.2.20: a tablet line needs a whole number of tablets (at least 1) and a
  // non-negative per-tablet price. The line total itself is checked above.
  // v2.2.22 (bug 1): every line is quantity-priced now (tablets per tablet,
  // the rest per bottle/unit) — the same rule covers all of them.
  if (i.items.some(it => it.qty !== undefined && it.qty !== null && (!Number.isInteger(algNum(it.qty)) || algNum(it.qty) < 1 || algNum(it.qty) > 100000))) e.items = 'Quantity must be a whole number between 1 and 100,000.';
  else if (i.items.some(it => it.unitPrice !== undefined && it.unitPrice !== null && algNum(it.unitPrice) < 0)) e.items = 'Unit price cannot be negative.';
  const fixed = editingRxId ? db.payments.filter(p => p.rxId === editingRxId && !p.auto).reduce((s, p) => s + p.amount, 0) : 0;
  // v2.2.18 ($7): on the edit form paidNow is the TOTAL paid (auto + fixed), so
  // it is compared against the total directly — the old paidNow + fixed check
  // double-counted the fixed payments. It also cannot drop below the fixed
  // payments: those were recorded on the patient profile and cannot be
  // un-recorded from this screen.
  if (algNum(i.paidNow) < 0) e.paidNow = 'Amount cannot be negative.';
  else if (algNum(i.paidNow) > 10000000) e.paidNow = 'Paid amount looks too large — please check the amount.';
  else if (algNum(i.paidNow) < fixed) e.paidNow = 'Paid amount cannot be less than payments already recorded.';
  // Paid now may exceed the total: the excess is change to return, and only the total is recorded as paid (the auto payment is clamped below).
  return e;
}

/**
 * Saves a visit. Pass `existingRxId` to UPDATE the same prescription (used by the double-click guard and by Edit);
 * without it a new prescription + visit are created. Intentional duplicates use algDuplicateRx instead.
 */
export function algSaveRx(db: ALGDb, i: ALGRxInput, existingRxId?: string): { db: ALGDb; rx: ALGPrescription } {
  const errors = algValidateRx(db, i, existingRxId);
  if (Object.keys(errors).length) throw new Error(Object.values(errors)[0]);
  // v2.2.19 (m14): round every line price and the fee to whole rupees BEFORE
  // the total is computed — typed paisa (e.g. 100.40) made the displayed rows
  // sum to a different amount than the displayed (whole-rupee) total. The
  // discount row keeps its paisa by design (v2.2.18): it is computed, not
  // typed, and prints with decimals so the arithmetic stays visible.
  const medicines = i.items.map(it => ({ ...it, price: Math.round(algNum(it.price)) }));
  const consultFee = Math.round(algNum(i.consultFee));
  const total = algInputTotal({ ...i, items: medicines, consultFee });
  const prev = existingRxId ? db.prescriptions.find(r => r.id === existingRxId) : undefined;
  if (existingRxId && !prev) throw new Error('Prescription not found.');

  const counters = { ...db.counters };
  let rxNumber = prev?.rxNumber;
  // v2.2.18 (D2 defence-in-depth): normalize makes counters finite after every
  // load, but never trust the stored value here — a non-finite counter would
  // mint RX-00NaN. Fall back to the highest Rx number actually in use.
  if (!prev) {
    if (!Number.isFinite(counters.rx)) counters.rx = Math.max(0, ...db.prescriptions.map(r => algParseRxNumber(r.rxNumber) ?? 0));
    counters.rx += 1; rxNumber = 'RX-' + String(counters.rx).padStart(4, '0');
  }
  const rxId = prev?.id ?? algGenId('rx');
  const visitId = prev?.visitId ?? algGenId('v');
  const fixedPaid = db.payments.filter(p => p.rxId === rxId && !p.auto).reduce((s, p) => s + p.amount, 0);
  // v2.2.18 ($7): paidNow is the TOTAL paid (auto + fixed) on the edit form, so
  // the auto payment is only the part above the fixed payments — writing the
  // whole paidNow as the auto payment would double-count the fixed ones.
  // On a new visit fixedPaid is 0 and this is exactly the old behaviour.
  // v2.2.19 (m14): whole rupees, clamped at the remaining balance — a
  // fractional paidNow (typed paisa) rounding up must never overpay the bill.
  const autoPaid = Math.min(Math.round(Math.max(0, algNum(i.paidNow) - fixedPaid)), Math.max(0, total - fixedPaid));
  const paid = fixedPaid + autoPaid;

  const rx: ALGPrescription = {
    ...(prev || {}), id: rxId, rxNumber: rxNumber!, patientId: i.patientId, visitId, date: i.date, createdAt: prev?.createdAt || new Date().toISOString(),
    complaint: i.complaint, symptoms: i.symptoms, history: i.history, diagnosis: i.diagnosis, instructions: i.instructions,
    vitals: i.vitals, medicines, consultFee, followup: i.followup, visitType: i.visitType, discount: algResolveDiscount(i.discount), feeWaived: !!i.feeWaived,
    // v2.2.28 (item 12): snapshot the standard fee (the Settings default at
    // save time) alongside the charged fee — when they differ the
    // prescription shows both lines. A snapshot, not a live lookup, so an
    // old Rx reprinted after the default changes still shows the fee that
    // applied then. Re-saving re-snapshots (the visit is being re-priced).
    standardFee: Math.round(algNum(db.settings?.defaultConsultFee ?? ALG_DEFAULT_CONSULT_FEE)),
    followupStatus: i.followup ? (prev?.followup === i.followup ? prev.followupStatus ?? 'Pending' : 'Pending') : null,
    hideNames: i.hideNames, showPrice: i.showPrice, paymentMethod: i.paymentMethod,
    // v2.2.19 (m13): a zero-total visit is Paid (nothing is owed) — it used
    // to be stored 'Unpaid' while the dashboard donut counted it Paid.
    paymentStatus: total <= 0 || paid >= total ? 'Paid' : paid > 0 ? 'Partial' : 'Unpaid', paidAmount: paid,
  };
  const prescriptions = prev ? db.prescriptions.map(r => (r.id === rxId ? rx : r)) : [...db.prescriptions, rx];
  const visits = prev && db.visits.some(v => v.id === visitId)
    ? db.visits.map(v => (v.id === visitId ? { ...v, date: i.date, patientId: i.patientId, visitType: i.visitType, rxId } : v))
    : [...db.visits.filter(v => v.rxId !== rxId), { id: visitId, patientId: i.patientId, date: i.date, rxId, createdAt: prev?.createdAt || new Date().toISOString(), visitType: i.visitType }];
  const payments = db.payments.filter(p => !(p.rxId === rxId && p.auto));
  if (autoPaid > 0) payments.push({ id: algGenId('pay'), patientId: i.patientId, rxId, date: i.date, amount: autoPaid, method: i.paymentMethod, note: '', auto: true });
  return { db: { ...db, counters, prescriptions, visits, payments }, rx };
}

/** Intentional duplicate: a brand-new prescription/visit dated today with the same clinical content and no payments. */
export function algDuplicateRx(db: ALGDb, rxId: string): { db: ALGDb; rx: ALGPrescription } {
  const src = db.prescriptions.find(r => r.id === rxId);
  if (!src) throw new Error('Prescription not found.');
  const input = { ...algRxToInput(db, src), date: algToday(), followup: '', paidNow: 0 };
  return algSaveRx(db, input);
}
