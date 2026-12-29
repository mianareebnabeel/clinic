import type { ALGCompound, ALGDb, ALGMedicine, ALGPriceVariant, ALGRxItem } from '../types/ALGTypes';
import { algNextComboCode, algNextSingleCode } from './ALGMedicineCodes';
import { algCompareName, algGenId, algNum } from '../utils/ALGUtils';

export const ALG_FORMS = ['Drops', 'Syrup', 'Tablet', 'Powder'];

/** Standard homeopathic potencies offered as a dropdown for Drops (in the visit builder and the medicine editor). */
export const ALG_POTENCIES = ['Q', '6', '12', '30', '200', '1M', '10M', 'CM'];

/** Standard syrup bottle sizes (v2.2.23, item 1): syrups have a SIZE, not a potency. Free text is also accepted — these are the common Pakistani bottle sizes offered as suggestions. */
export const ALG_SYRUP_SIZES = ['60ml', '120ml', '240ml'];

/** Nominal tablets in one pack (v2.2.20): the Rs 200 tablet pack ÷ 20 = Rs 10 per tablet. */
export const ALG_TABLET_PACK_SIZE = 20;
/** Default price of one tablet (v2.2.20): the standard Rs 200 tablet pack ÷ the nominal 20-tablet pack size. */
export const ALG_DEFAULT_PER_TABLET_PRICE = 10;
/** Default tablet quantity on a new prescription line (v2.2.20): one pack. */
export const ALG_DEFAULT_TABLET_QTY = 20;

/** Default prices for a single remedy (clinic's standard rates): 10ml Drops Rs 450, 5ml Drops Rs 250, Tablets (15/21) Rs 200, 30ml Drops Rs 1550 (Rs 1500 until 2026-11-13, when the clinic confirmed 1550 — v2.2.23). */
export function algDefaultSingleVariants(): ALGPriceVariant[] {
  const v = (form: string, qty: number | string, unit: string, price: number): ALGPriceVariant =>
    ({ id: algGenId('pv'), form, qty, unit, price });
  return [v('Drops', 10, 'ml', 450), v('Drops', 5, 'ml', 250), v('Tablet', '15/21', 'tablets', 200), v('Drops', 30, 'ml', 1550)];
}

/** The OLD standard set, with the 30ml bottle at Rs 1500 (v2.2.23: the clinic confirmed Rs 1550 on 2026-11-13). Used ONLY to recognise untouched standard variants so the normalize step can upgrade them — a medicine whose variants match this set exactly never had a price typed by hand. */
export const ALG_OLD_STANDARD_DROPS_30ML_PRICE = 1500;
export function algIsOldStandardDropsSet(list: ALGPriceVariant[]): boolean {
  if (!Array.isArray(list) || list.length !== 4) return false;
  const key = (v: ALGPriceVariant) => `${v.form}|${v.qty}|${v.unit}|${algNum(v.price)}`;
  const have = new Set(list.map(key));
  return ['Drops|10|ml|450', 'Drops|5|ml|250', 'Tablet|15/21|tablets|200', 'Drops|30|ml|1500'].every(k => have.has(k));
}
/** Returns a copy of the list with the old-standard 30ml Drops price upgraded to Rs 1550, or undefined when the list is not the untouched old standard set. */
export function algUpgradeOldStandardDrops30ml(list: ALGPriceVariant[]): ALGPriceVariant[] | undefined {
  if (!algIsOldStandardDropsSet(list)) return undefined;
  return list.map(v => (v.form === 'Drops' && algNum(v.qty) === 30 && v.unit === 'ml' ? { ...v, price: 1550 } : { ...v }));
}

/**
 * The sizes + prices a form auto-fills when it is picked in the Add-medicine
 * form (v2.2.20 cascade): the user used to change the form in 3 places. Drops
 * get the three standard drop sizes; Tablet gets the standard tablet pack;
 * Syrup and Powder have no standard clinic price, so they get one row to fill
 * in. Only used while the form is still auto-filling (a new medicine whose
 * variants were never edited by hand) — any manual edit switches it off.
 */
export function algFormVariants(form: string): ALGPriceVariant[] {
  const v = (f: string, qty: number | string, unit: string, price: number): ALGPriceVariant =>
    ({ id: algGenId('pv'), form: f, qty, unit, price });
  // v2.2.23 (item 8): Drops get the FULL standard set — the three drop sizes
  // PLUS the Tablet 15/21 pack (drops are also dispensed on tablets). Before,
  // the cascade gave only the three drop sizes, so the tablet option never
  // appeared for a newly added drops medicine.
  if (form === 'Drops') return algDefaultSingleVariants();
  if (form === 'Tablet') return [v('Tablet', '15/21', 'tablets', 200)];
  if (form === 'Syrup') return [v('Syrup', 1, 'bottle', 0)];
  if (form === 'Powder') return [v('Powder', 1, 'unit', 0)];
  return [v(form, 1, 'unit', 0)];
}

/**
 * The standard variants for a NEW user-made combination (v2.2.23, item 8c):
 * one bottle at the standard drops price (Rs 450 for a 10ml bottle) — set
 * automatically, editable like any other price. Before, a new combination
 * started with a Rs 0 placeholder row that had to be priced by hand.
 */
export function algDefaultCompoundVariants(): ALGPriceVariant[] {
  return [{ id: algGenId('pv'), form: 'Bottle', qty: 1, unit: 'unit', price: 450 }];
}

/**
 * v2.2.20 — the prescription builder's Dose field follows the picked variant's
 * form, so it never shows another form's unit (a tablet line used to keep
 * "5 Drops"). The dose is per-dose; the total number of tablets dispensed is
 * the quantity input (see algTabletLineTotal).
 * v2.2.23 (item 6): 'Bottle' maps to the drops dose — a combination is
 * dispensed from a bottle, so picking one must reset the dose to "5 Drops",
 * never keep a stale "1 Tablet" from the previous line.
 */
export const ALG_DOSE_DEFAULTS: Record<string, string> = { Drops: '5 Drops', Tablet: '1 Tablet', Syrup: '1 Tea Spoon', Powder: '1 Powder', Bottle: '5 Drops' };
export function algDoseDefaultForForm(form: string | undefined): string | undefined {
  if (!form) return undefined;
  return ALG_DOSE_DEFAULTS[form];
}

/** Dose suggestions per form for the builder's Dose field (v2.2.20; custom dropdown since v2.2.50). A bottle (combination) suggests drops doses (v2.2.23, item 6). v2.2.31 (item 6): syrup doses are SPOONS, not millilitres — a patient measures a syrup with a spoon, and "5 ml" meant nothing at the bedside. v2.2.50 (item 5): drops list carries 5/10/15/20 first (the clinic's working doses), then 2/3. */
export function algDoseSuggestionsForForm(form: string | undefined): string[] {
  if (form === 'Drops' || form === 'Bottle') return ['5 Drops', '10 Drops', '15 Drops', '20 Drops', '2 Drops', '3 Drops'];
  if (form === 'Tablet') return ['1 Tablet', '2 Tablets'];
  if (form === 'Syrup') return ['1 Tea Spoon', '2 Tea Spoons', '1 Table Spoon', '1/2 Tea Spoon'];
  if (form === 'Powder') return ['1 Powder', '1 tsp', '2 tsp'];
  return [];
}

/** v2.2.23 (item 6): the form the builder dose follows for a pick. A
 * combination's variant is a Bottle, which maps to the drops dose ("5
 * Drops") — so picking a combination after a tablet line resets the dose
 * instead of keeping a stale "1 Tablet". The compound's FIRST variant counts
 * even before a size is explicitly picked: a compound usually has exactly
 * one Bottle variant, and the picked variant is undefined until the user
 * chooses a size — so without the first-variant fallback the dose form was
 * undefined on a fresh combination pick and the reset never fired. */
export function algBuilderDoseForm(kind: 'single' | 'compound', pickedVariantForm: string | undefined, firstVariantForm: string | undefined, chosenForm: string | undefined): string | undefined {
  if (kind === 'single') return chosenForm;
  const f = pickedVariantForm ?? firstVariantForm;
  if (f === 'Bottle') return 'Drops';
  return algDoseDefaultForForm(f) ? f : undefined;
}

/** v2.2.23 (item 8b): the size a prescription line carries. A syrup line
 * carries the typed size; a drops line carries the picked size ("10 ml")
 * so the choice is visible on the added line, not just in the size
 * dropdown. Anything else carries no size. */
export function algRxLineSize(kind: 'single' | 'compound', isSyrup: boolean, size: string, pickedVariant: ALGPriceVariant | undefined): string | undefined {
  if (kind !== 'single') return undefined;
  if (isSyrup) return size.trim() || undefined;
  if (pickedVariant?.form === 'Drops') return `${pickedVariant.qty} ${pickedVariant.unit}`;
  return undefined;
}

/**
 * Finds the medicine or compound a prescription line came from (v2.2.55,
 * B1/B2): by permanent code first; without a code match, by name AND form
 * (Alfalfa Drops and Alfalfa Syrup are different medicines — the old
 * code-or-name find returned whichever same-name record came first, so a
 * syrup line re-priced from the drops record). A bare name matches only
 * when it is unambiguous. No match means "keep the line's stored price".
 */
export function algLineSource(db: ALGDb, item: ALGRxItem): { variants: ALGPriceVariant[]; medicine?: ALGMedicine } | undefined {
  const code = String(item.code ?? '').trim();
  const name = String(item.name ?? '').trim().toLowerCase();
  const form = typeof item.form === 'string' ? item.form : undefined;
  if (item.itemType === 'compound') {
    const byCode = code ? db.compounds.find(x => x.code === code) : undefined;
    if (byCode) return { variants: byCode.priceVariants ?? [] };
    const named = db.compounds.filter(x => x.name.trim().toLowerCase() === name);
    const c = named.length === 1 ? named[0] : undefined;
    return c ? { variants: c.priceVariants ?? [] } : undefined;
  }
  const byCode = code ? db.medicines.find(x => x.code === code) : undefined;
  if (byCode) return { variants: byCode.priceVariants ?? [], medicine: byCode };
  const named = db.medicines.filter(x => x.name.trim().toLowerCase() === name);
  const m = form ? named.find(x => String(x.form || '') === form)
    : named.length === 1 ? named[0] : undefined;
  return m ? { variants: m.priceVariants ?? [], medicine: m } : undefined;
}

/**
 * The variant a line's size/form names (v2.2.55, B1): size label first
 * ("30 ml", "120ml" vs a 120 ml variant), then the line's form, never just
 * "the first variant" when the line says which size it is.
 */
export function algVariantForLine(variants: ALGPriceVariant[], item: { form?: unknown; size?: unknown }): ALGPriceVariant | undefined {
  const form = typeof item.form === 'string' ? item.form : undefined;
  const size = String(item.size ?? '').trim().toLowerCase().replace(/\s+/g, '');
  const ofForm = form ? variants.filter(v => v.form === form) : variants;
  if (size) {
    const bySize = (ofForm.length ? ofForm : variants).find(v =>
      `${v.qty}${v.unit}`.toLowerCase().replace(/\s+/g, '') === size
      || `${v.qty} ${v.unit}`.trim().toLowerCase() === String(item.size).trim().toLowerCase());
    if (bySize) return bySize;
  }
  return ofForm[0] ?? variants[0];
}

/** The size label a variant gives a line — the same "10 ml" text algRxLineSize stores. */
export function algVariantSizeLabel(v: ALGPriceVariant): string { return `${v.qty} ${v.unit}`; }

export interface ALGLineSizeOption { variantId: string; size: string; price: number }

/**
 * Size choices for editing a line (v2.2.50, item 4): the variants of the
 * line's own form — Drops variants for a drops single, Bottle variants for
 * a compound — smallest first, so 10 ml can become 30 ml in Edit instead of
 * remove-and-re-add. Tablet and powder lines carry no size (the quantity
 * covers them) and syrups keep their free-text size, so those return [].
 * A line whose medicine/compound no longer exists also returns [].
 */
export function algLineSizeOptions(db: ALGDb, item: ALGRxItem): ALGLineSizeOption[] {
  const src = algLineSource(db, item);
  if (!src) return [];
  const form = item.itemType === 'compound' ? 'Bottle' : item.form;
  if (form !== 'Drops' && form !== 'Bottle') return [];
  const seen = new Set<string>();
  return src.variants
    .filter(v => v.form === form)
    .map(v => ({ variantId: v.id, size: algVariantSizeLabel(v), price: Math.max(0, algNum(v.price)), qtyNum: algNum(v.qty) }))
    .filter(o => (seen.has(o.size) ? false : (seen.add(o.size), true)))
    .sort((a, b) => a.qtyNum - b.qtyNum)
    .map(({ variantId, size, price }) => ({ variantId, size, price }));
}

/**
 * The default unit price a line resets to (v2.2.50, item 3 — Reset
 * prices): a tablet line's per-tablet price; otherwise the price of the
 * variant the line's size names; failing that, the variant priced at the
 * line's current unit price (the variant it was priced from — reset is a
 * no-op for an untouched line); failing that, the first variant of the
 * line's form (for drops that is the clinic's standard 10 ml). Undefined
 * when the line's medicine/compound or a matching variant cannot be
 * resolved — the caller keeps the line's current price then.
 */
export function algLineDefaultUnitPrice(db: ALGDb, item: ALGRxItem): number | undefined {
  const src = algLineSource(db, item);
  if (!src) return undefined;
  // An old line without a form keeps the per-tablet rule when the resolved
  // medicine is a tablet (the source is unambiguous by then).
  const effectiveForm = item.form ?? src.medicine?.form;
  if (item.itemType !== 'compound' && effectiveForm === 'Tablet' && src.medicine) return algPerTabletPrice(src.medicine);
  // Old template/visit lines carry no form: only tablet lines had a quantity
  // with a small per-tablet unit price, so that shape keeps the per-tablet
  // rule even when the medicine's own form is Drops.
  if (item.itemType !== 'compound' && item.form === undefined && src.medicine
    && algNum(src.medicine.perTabletPrice) > 0
    && algNum(item.qty) > 1 && item.unitPrice !== undefined && item.unitPrice !== null
    && algNum(item.unitPrice) > 0
    && src.variants.every(v => algNum(item.unitPrice) < algNum(v.price))) {
    return algPerTabletPrice(src.medicine);
  }
  const form = item.itemType === 'compound' ? 'Bottle' : item.form;
  const ofForm = src.variants.filter(v => v.form === form);
  const size = String(item.size ?? '').trim();
  const bySize = size ? algVariantForLine(ofForm.length ? ofForm : src.variants, { size }) : undefined;
  const unit = item.unitPrice !== undefined && item.unitPrice !== null ? algNum(item.unitPrice) : undefined;
  const byPrice = unit !== undefined ? ofForm.find(v => algNum(v.price) === unit) : undefined;
  // Size wins over price: a 30 ml line resets to the 30 ml price even when
  // its current unit price happens to equal another size's price (B2).
  const v = (size ? bySize : undefined) ?? byPrice ?? ofForm[0]
    ?? (form === undefined ? algVariantForLine(src.variants, item) : undefined);
  return v ? Math.max(0, algNum(v.price)) : undefined;
}

/**
 * The general homeopathic instruction (v2.2.32, item 4) — the DEFAULT
 * instruction text for every prescription, regardless of form. It replaces
 * the old per-form suggestions (one line per form, e.g. a "little water"
 * line for Drops), which the user had removed: only this line is the
 * instruction now. The field stays editable per visit;
 * whatever is in it prints. The Urdu prescription prints the Urdu version
 * (ALG_RX_UR_LABELS.generalInstructions) when the field still holds this
 * text verbatim — see algRxInstructions.
 */
export const ALG_RX_GENERAL_INSTRUCTIONS = 'Take medicine half an hour before or after meals. Avoid coffee, tea, mint and strong-smelling substances.';

/**
 * The default instruction text for a new visit (v2.2.32, item 4): the
 * general homeopathic instruction, for every form. The builder fills it
 * in when the first medicine is added and Instructions is still empty.
 * Always editable; never overwrites typed text.
 */
export function algDefaultInstructions(): string {
  return ALG_RX_GENERAL_INSTRUCTIONS;
}

/**
 * What the Medicines list shows in the Potency column for one medicine
 * (v2.2.23, items 1–2): a syrup shows its SIZE ("120ml", label "Size") —
 * syrups have no potency; any other form shows its potency only when one
 * was entered. Returns null when there is nothing to show, so the list
 * never prints a bare "POTENCY —" label.
 */
export function algMedicineListPotency(m: Pick<ALGMedicine, 'form' | 'potency' | 'size'>): { label: string; value: string } | null {
  if (m.form === 'Syrup') {
    const size = String(m.size ?? '').trim();
    return size ? { label: 'Size', value: size } : null;
  }
  const pot = String(m.potency ?? '').trim();
  return pot ? { label: 'Potency', value: pot } : null;
}

/**
 * The per-tablet price a medicine's variants imply (v2.2.20): the Tablet
 * variant's price ÷ the nominal pack size. The standard Rs 200 pack gives
 * Rs 10; a medicine whose tablet pack costs Rs 400 gives Rs 20. Undefined
 * when the medicine has no priced Tablet variant.
 */
export function algDefaultPerTabletPrice(variants: ALGPriceVariant[]): number | undefined {
  const t = variants.find(v => v.form === 'Tablet');
  if (!t || !(algNum(t.price) > 0)) return undefined;
  return Math.round(algNum(t.price) / ALG_TABLET_PACK_SIZE);
}

/**
 * A medicine's per-tablet price (v2.2.20): the stored value when set, else
 * the price its Tablet variant implies (Rs 10 for the standard pack).
 * Undefined when the medicine has no per-tablet price and no Tablet variant.
 */
export function algPerTabletPrice(m: ALGMedicine): number | undefined {
  const stored = algNum(m.perTabletPrice);
  if (stored > 0) return stored;
  return algDefaultPerTabletPrice(m.priceVariants ?? []);
}

/** Line total for a quantity-priced line (v2.2.22): quantity × unit price, whole rupees. Tablets use the per-tablet price; drops/syrup/powder/compounds use the variant (bottle) price. */
export function algLineTotal(qty: number, unitPrice: number): number {
  return Math.round(Math.max(0, algNum(qty)) * Math.max(0, algNum(unitPrice)));
}

/** Line total for a tablet line (v2.2.20): quantity × per-tablet price, whole rupees. */
export function algTabletLineTotal(qty: number, unitPrice: number): number {
  return algLineTotal(qty, unitPrice);
}

/**
 * The label a medicine gets in pickers (v2.2.22, bug 2): code · name · form.
 * Syrup and drops can share a name (Alfalfa as drops AND as syrup), so the
 * form is part of the label everywhere a medicine is picked — the visit
 * builder and the combination editor — or two same-name medicines are
 * indistinguishable. The Medicines list already shows the form on each row.
 */
export function algMedicinePickerLabel(m: Pick<ALGMedicine, 'code' | 'name' | 'form'>): string {
  return `${m.code} · ${m.name}${m.form ? ` · ${m.form}` : ''}`;
}

/** True when a medicine still has the old untouched placeholder variant (qty 1, 'unit', Rs 0) — safe to upgrade to the default prices. */
export function algIsPlaceholderVariants(list: ALGPriceVariant[]): boolean {
  return list.length === 1 && algNum(list[0].price) === 0 &&
    (list[0].qty === 1 || list[0].qty === '1') && (list[0].unit === 'unit' || list[0].unit === '');
}

export interface ALGMedicineInput { name: string; potency: string; form: string; category: string; active: boolean; priceVariants: ALGPriceVariant[]; perTabletPrice?: number; /** Bottle size for syrups (v2.2.23, item 1): e.g. "120ml". Syrups have a size, not a potency. */ size?: string }
/**
 * `brand` is true ONLY when editing a seeded brand combination (source 'masood'):
 * the manufacturer lists no ingredients, so the ≥2-components rule does not apply
 * and the (empty) components list is kept as-is. New user-made combinations can
 * never set it — the Medicines form only passes it for an existing brand combo.
 */
export interface ALGCompoundInput { name: string; components: { medName: string; qty: string; potency?: string }[]; priceVariants: ALGPriceVariant[]; active?: boolean; brand?: boolean }

/** Combinations the visit builder may prescribe: active ones, seeded brand combos included. */
export function algPrescribableCompounds(db: ALGDb): ALGCompound[] {
  return db.compounds.filter(c => c.active !== false).sort(algCompareName);
}

/**
 * Dosage-form filter options (v2.2.20): the clinic's standard forms (Drops,
 * Syrup, Tablet, Powder) always, plus any other form actually in use on the
 * medicines list. The standards are always shown even when no medicine uses
 * one yet — all 1,027 seeded remedies are Drops until their form is changed,
 * and a filter that only appears after forms are assigned would never be
 * found. 'All' is the UI's no-filter choice, not a form.
 */
export function algMedicineForms(medicines: ALGMedicine[]): string[] {
  const present = new Set(medicines.map(m => String(m.form || '').trim()).filter(Boolean));
  const extras = [...present].filter(f => !ALG_FORMS.includes(f)).sort((a, b) => a.localeCompare(b));
  return [...ALG_FORMS, ...extras];
}

/** The medicines list filtered to one dosage form ('All' = no filter), combined with the name/code search in the UI. */
export function algFilterMedicinesByForm(medicines: ALGMedicine[], form: string): ALGMedicine[] {
  if (!form || form === 'All') return medicines;
  return medicines.filter(m => String(m.form || '') === form);
}

/**
 * Splits the combinations list for the Medicines tabs (v2.2.20): "My
 * combinations" shows ONLY user-made combinations; the seeded Dr. Masood HR
 * products (source 'masood') get their own tab. The visit builder still
 * offers both (algPrescribableCompounds is unchanged).
 */
export function algSplitCompounds(compounds: ALGCompound[]): { userMade: ALGCompound[]; masood: ALGCompound[] } {
  return {
    userMade: compounds.filter(c => c.source !== 'masood'),
    masood: compounds.filter(c => c.source === 'masood'),
  };
}

function cleanVariants(v: ALGPriceVariant[], form: string): ALGPriceVariant[] {
  // A new single remedy with no prices entered gets the clinic's default rates; combinations ('Bottle') keep one Rs 0 row to fill in.
  const list = v.length ? v : (form === 'Bottle' ? [{ id: algGenId('pv'), form, qty: 1, unit: 'unit', price: 0 }] : algDefaultSingleVariants());
  return list.map(x => ({ ...x, id: x.id || algGenId('pv'), price: Math.round(algNum(x.price)) }));
}
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export function algValidateMedicine(db: ALGDb, i: ALGMedicineInput, editingId?: string): string | undefined {
  if (!i.name.trim()) return 'Enter the medicine name.';
  // v2.2.22 (bug 2): the same name in a DIFFERENT form is a different
  // medicine (Alfalfa as drops AND as syrup) — only the same name in the
  // SAME form is a duplicate.
  if (db.medicines.some(m => m.id !== editingId && same(m.name, i.name) && String(m.form || '') === String(i.form || ''))) return 'A medicine with this name already exists in this form.';
  // v2.2.22 (bug 1): a Rs 0 size prints with no price on prescriptions — the
  // old "save anyway?" confirm was too easy to tap through, and the Syrup /
  // Powder cascade fills Rs 0 by default (no standard clinic price exists
  // for them, and none is invented here). Every size needs a real price.
  if (i.priceVariants.some(v => algNum(v.price) <= 0)) return 'Enter a price above Rs 0 for every size — a Rs 0 size prints with no price on prescriptions.';
  if (i.priceVariants.some(v => !Number.isInteger(algNum(v.price)))) return 'Prices must be in whole rupees (no paisa).';
  if (i.priceVariants.some(v => algNum(v.price) > 10000000)) return 'A price looks too large — please check the amount.';
  if (i.perTabletPrice !== undefined && algNum(i.perTabletPrice) < 0) return 'Price per tablet cannot be negative.';
  if (i.perTabletPrice !== undefined && algNum(i.perTabletPrice) > 0 && !Number.isInteger(algNum(i.perTabletPrice))) return 'Price per tablet must be in whole rupees.';
}

/** New medicines get the next code. Editing never touches `code`. */
export function algSaveMedicine(db: ALGDb, i: ALGMedicineInput, editingId?: string): ALGDb {
  const err = algValidateMedicine(db, i, editingId); if (err) throw new Error(err);
  const pv = cleanVariants(i.priceVariants, i.form);
  // v2.2.23 (item 1): the size is kept only for syrups — a syrup has a size
  // instead of a potency, so switching a medicine away from Syrup clears it.
  const size = i.form === 'Syrup' ? (i.size ?? '').trim() : '';
  const perTablet = i.perTabletPrice !== undefined && algNum(i.perTabletPrice) > 0 ? algNum(i.perTabletPrice) : undefined;
  if (editingId) {
    // Ghost edit guard (B12): never report success for a record that is gone.
    if (!db.medicines.some(m => m.id === editingId)) throw new Error('This medicine no longer exists. It may have been deleted on another device.');
    return { ...db, medicines: db.medicines.map(m => (m.id === editingId ? { ...m, name: i.name.trim(), potency: i.potency, form: i.form, category: i.category, active: i.active, priceVariants: pv, price: pv[0].price, size, ...(perTablet !== undefined ? { perTabletPrice: perTablet } : {}) } : m)) };
  }
  const counters = { ...db.counters };
  const code = algNextSingleCode({ ...db, counters });
  const med: ALGMedicine = { id: algGenId('m'), name: i.name.trim(), potency: i.potency, form: i.form, category: i.category, active: i.active, priceVariants: pv, price: pv[0].price, code, size, stockQty: 0, reorderLevel: 0, ...(perTablet !== undefined ? { perTabletPrice: perTablet } : {}) };
  return { ...db, counters, medicines: [...db.medicines, med] };
}

export function algValidateCompound(db: ALGDb, i: ALGCompoundInput, editingId?: string): string | undefined {
  if (!i.name.trim()) return 'Enter the combination name.';
  if (db.compounds.some(c => c.id !== editingId && same(c.name, i.name))) return 'A combination with this name already exists.';
  // Seeded brand combinations (Dr. Masood HR) have no listed ingredients — the
  // ≥2-components rule is relaxed ONLY for them. User-made combinations still need two.
  if (!i.brand && i.components.filter(c => c.medName).length < 2) return 'A combination needs at least two medicines.';
  // v2.2.55 (B10): a combination priced Rs 0 prints with no price, exactly
  // like a single remedy — refused at save, whole rupees only.
  if (i.priceVariants.length > 0 && i.priceVariants.some(v => algNum(v.price) <= 0)) return 'Enter a price above Rs 0 for every size — a Rs 0 size prints with no price on prescriptions.';
  if (i.priceVariants.some(v => !Number.isInteger(algNum(v.price)))) return 'Prices must be in whole rupees (no paisa).';
  if (i.priceVariants.some(v => algNum(v.price) > 10000000)) return 'A price looks too large — please check the amount.';
}

export function algSaveCompound(db: ALGDb, i: ALGCompoundInput, editingId?: string): ALGDb {
  const err = algValidateCompound(db, i, editingId); if (err) throw new Error(err);
  const pv = cleanVariants(i.priceVariants, 'Bottle');
  const components = i.components.filter(c => c.medName).map(c => ({ id: algGenId('cc'), medName: c.medName, qty: c.qty, potency: c.potency || '' }));
  const now = new Date().toISOString();
  if (editingId) {
    if (!db.compounds.some(c => c.id === editingId)) throw new Error('This combination no longer exists. It may have been deleted on another device.');
    // A brand combination keeps its (empty) components list and its source/indication:
    // editing one only ever changes its name, price or active flag.
    return { ...db, compounds: db.compounds.map(c => (c.id === editingId
      ? { ...c, name: i.name.trim(), ...(i.brand ? {} : { components }), priceVariants: pv, updatedAt: now, active: i.active ?? c.active ?? true } : c)) };
  }
  const counters = { ...db.counters };
  const code = algNextComboCode({ ...db, counters });
  const c: ALGCompound = { id: algGenId('c'), name: i.name.trim(), components, dose: '', freq: '3x daily', timing: '', duration: '', route: 'Oral', instructions: '', priceVariants: pv, createdAt: now, updatedAt: now, code, stockQty: 0, reorderLevel: 0, active: i.active ?? true };
  return { ...db, counters, compounds: [...db.compounds, c] };
}

/**
 * Bulk price change (v2.2.45, item 1): one click changes the default prices
 * (Rs 200 / 450 / …) across selected medicines. Two modes:
 * - 'set': one price variant (form + size) gets a NEW price on every selected
 *   medicine that HAS that variant. Medicines without it are skipped, never
 *   given a variant they never had.
 * - 'percent': EVERY price variant of every selected medicine rises by the
 *   percentage, rounded to whole rupees (the money rule — whole-rupee
 *   totals). A stored per-tablet price rises by the same percentage, so the
 *   tablet lines stay in step with the pack price; an unset one is derived
 *   from the Tablet variant anyway and needs no change.
 * Rs 0 / negative prices are refused (the v2.2.22 rule), as is a percentage
 * of 0 or less. The change goes through onChange like any other edit, so
 * the shell's diff marks the changed records dirty and they sync.
 */
export interface ALGBulkPriceSelection { itemType: 'single' | 'compound'; id: string }
export type ALGBulkPriceChange =
  | { kind: 'set'; form: string; qty: number | string; unit: string; price: number }
  | { kind: 'percent'; percent: number };
export interface ALGBulkPriceResult { db: ALGDb; affected: number; skipped: number }

/** A price variant's identity: form + size + unit. `qty` may be a number (10) or a string ('15/21'), so it compares as text. */
export const algVariantKey = (v: Pick<ALGPriceVariant, 'form' | 'qty' | 'unit'>): string =>
  `${v.form}|${String(v.qty)}|${v.unit}`;
export const algVariantLabel = (v: Pick<ALGPriceVariant, 'form' | 'qty' | 'unit'>): string =>
  `${v.form} · ${v.qty} ${v.unit}`;

/** The distinct price variants across the selected items, with how many selected items carry each — the Set-price picker lists these, so the user only ever picks a variant that exists on their selection. */
export function algBulkPriceVariants(db: ALGDb, selection: ALGBulkPriceSelection[]): { form: string; qty: number | string; unit: string; label: string; count: number }[] {
  const byKey = new Map<string, { form: string; qty: number | string; unit: string; label: string; count: number }>();
  for (const s of selection) {
    const list = s.itemType === 'single'
      ? db.medicines.find(m => m.id === s.id)?.priceVariants
      : db.compounds.find(c => c.id === s.id)?.priceVariants;
    // One count per item per variant — an item with two identical variant rows still counts once.
    const seen = new Set<string>();
    for (const v of list ?? []) {
      const key = algVariantKey(v);
      if (seen.has(key)) continue;
      seen.add(key);
      const row = byKey.get(key);
      if (row) row.count += 1;
      else byKey.set(key, { form: v.form, qty: v.qty, unit: v.unit, label: algVariantLabel(v), count: 1 });
    }
  }
  // Drops first, then the rest alphabetically; within a form, smaller sizes first (numeric qty sorts numerically, '15/21' last).
  const formRank = (f: string) => (f === 'Drops' ? 0 : f === 'Tablet' ? 1 : f === 'Syrup' ? 2 : f === 'Powder' ? 3 : 4);
  const qtyRank = (q: number | string) => { const n = Number(q); return Number.isFinite(n) ? n : 1e9; };
  return [...byKey.values()].sort((a, b) => formRank(a.form) - formRank(b.form) || qtyRank(a.qty) - qtyRank(b.qty) || a.label.localeCompare(b.label));
}

function algBulkPriceOfVariant(price: number, change: ALGBulkPriceChange, variant: ALGPriceVariant): number | undefined {
  if (change.kind === 'set') {
    if (algVariantKey(variant) !== `${change.form}|${String(change.qty)}|${change.unit}`) return undefined;
    return Math.round(algNum(change.price));
  }
  // A Rs 0 variant stays Rs 0 — a percentage of nothing is nothing, and no price is invented.
  if (!(algNum(price) > 0)) return undefined;
  return Math.round(algNum(price) * (1 + change.percent / 100));
}

export function algBulkPriceChange(db: ALGDb, selection: ALGBulkPriceSelection[], change: ALGBulkPriceChange): ALGBulkPriceResult {
  if (change.kind === 'set' && !(Math.round(algNum(change.price)) > 0)) throw new Error('Enter a price above Rs 0.');
  if (change.kind === 'percent' && !(Number.isFinite(change.percent) && change.percent > 0)) throw new Error('Enter a percentage above 0.');
  if (selection.length === 0) throw new Error('Select at least one medicine first.');
  let affected = 0; let skipped = 0;
  const now = new Date().toISOString();
  const applyTo = (list: ALGPriceVariant[]): { variants: ALGPriceVariant[]; changed: boolean } => {
    let changed = false;
    const variants = list.map(v => {
      const next = algBulkPriceOfVariant(v.price, change, v);
      if (next === undefined || next === algNum(v.price)) return v;
      changed = true;
      return { ...v, price: next };
    });
    return { variants, changed };
  };
  const singles = new Set(selection.filter(s => s.itemType === 'single').map(s => s.id));
  const compounds = new Set(selection.filter(s => s.itemType === 'compound').map(s => s.id));
  const medicines = db.medicines.map(m => {
    if (!singles.has(m.id)) return m;
    const { variants, changed } = applyTo(m.priceVariants ?? []);
    if (!changed) { skipped += 1; return m; }
    affected += 1;
    // The top-level price is the first variant's price (algSaveMedicine keeps them in step).
    const next: ALGMedicine = { ...m, priceVariants: variants, price: variants[0] ? algNum(variants[0].price) : algNum(m.price) };
    if (change.kind === 'percent' && algNum(m.perTabletPrice) > 0) {
      next.perTabletPrice = Math.max(1, Math.round(algNum(m.perTabletPrice) * (1 + change.percent / 100)));
    }
    return next;
  });
  const compoundsOut = db.compounds.map(c => {
    if (!compounds.has(c.id)) return c;
    const { variants, changed } = applyTo(c.priceVariants ?? []);
    if (!changed) { skipped += 1; return c; }
    affected += 1;
    return { ...c, priceVariants: variants, updatedAt: now };
  });
  return { db: { ...db, medicines, compounds: compoundsOut }, affected, skipped };
}

/**
 * What the confirm step shows BEFORE anything is applied: how many selected
 * items the change actually reaches, how many it skips (Set-price on a size
 * they don't have), and up to three example conversions so the effect is
 * visible — e.g. "Berberis Vulgaris · Drops 10 ml: Rs 450 → Rs 500".
 */
export interface ALGBulkPricePreview { selected: number; affected: number; skipped: number; examples: { name: string; from: string; to: string }[] }
export function algBulkPricePreview(db: ALGDb, selection: ALGBulkPriceSelection[], change: ALGBulkPriceChange): ALGBulkPricePreview {
  const examples: ALGBulkPricePreview['examples'] = [];
  let affected = 0; let skipped = 0;
  for (const s of selection) {
    const rec = s.itemType === 'single' ? db.medicines.find(m => m.id === s.id) : db.compounds.find(c => c.id === s.id);
    if (!rec) { skipped += 1; continue; }
    const first = (rec.priceVariants ?? []).map(v => ({ v, next: algBulkPriceOfVariant(v.price, change, v) }))
      .find(x => x.next !== undefined && x.next !== algNum(x.v.price));
    if (!first) { skipped += 1; continue; }
    affected += 1;
    if (examples.length < 3) {
      examples.push({
        name: rec.name,
        from: `${algVariantLabel(first.v)}: Rs ${algNum(first.v.price)}`,
        to: change.kind === 'set' ? `Rs ${Math.round(algNum(change.price))}` : `Rs ${first.next}`,
      });
    }
  }
  return { selected: selection.length, affected, skipped, examples };
}

/**
 * Quick activate / deactivate from the row menu (v2.2.45, item 2): a plain
 * flag flip, NOT a full save — algSaveMedicine would re-run the price
 * validation and refuse to touch an old record that still carries a Rs 0
 * variant. Deactivated medicines stay on file, just unprescribable.
 */
export function algSetMedicineActive(db: ALGDb, id: string, active: boolean): ALGDb {
  if (!db.medicines.some(m => m.id === id)) throw new Error('Medicine not found.');
  return { ...db, medicines: db.medicines.map(m => (m.id === id ? { ...m, active } : m)) };
}
export function algSetCompoundActive(db: ALGDb, id: string, active: boolean): ALGDb {
  if (!db.compounds.some(c => c.id === id)) throw new Error('Combination not found.');
  return { ...db, compounds: db.compounds.map(c => (c.id === id ? { ...c, active } : c)) };
}
