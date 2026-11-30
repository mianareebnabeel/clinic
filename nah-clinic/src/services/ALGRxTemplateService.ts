import type { ALGDb, ALGRxItem, ALGRxTemplate, ALGRxTemplateItem } from '../types/ALGTypes';
import { algGenId, algNum } from '../utils/ALGUtils';
import { algLineTotal, algPerTabletPrice, algTabletLineTotal } from './ALGMedicineService';

/**
 * Prescription templates (v2.2.15): a named set of prescription lines saved
 * from a visit ("Sugar protocol") and applied to a new visit with one tap.
 * Stored in db.rxTemplates and synced via the clinic_meta row.
 */

function toTemplateItem(it: ALGRxItem): ALGRxTemplateItem {
  return {
    itemType: it.itemType === 'compound' ? 'compound' : 'single',
    name: String(it.name ?? ''), code: it.code ? String(it.code) : undefined,
    potency: it.potency ? String(it.potency) : undefined,
    // v2.2.23 (item 1): a syrup line's size travels with the template, like the potency.
    ...(it.size ? { size: String(it.size) } : {}),
    dose: it.dose ? String(it.dose) : undefined,
    freq: it.freq ? String(it.freq) : undefined,
    timing: it.timing ? String(it.timing) : undefined,
    price: algNum(it.price), // fallback only — applying normally takes the current default price
    // v2.2.20: a tablet line's quantity + per-tablet price travel with the template.
    // v2.2.22 (bug 1): the form travels too — without it a template tablet line
    // would print as a non-tablet line, and re-pricing could not tell a tablet
    // line (qty × per-tablet price) from a bottle line (qty × variant price).
    ...(typeof it.form === 'string' && it.form ? { form: it.form } : {}),
    ...(it.qty !== undefined && it.qty !== null ? { qty: algNum(it.qty) } : {}),
    ...(it.unitPrice !== undefined && it.unitPrice !== null ? { unitPrice: algNum(it.unitPrice) } : {}),
  };
}

/** A template needs a name and at least one item. */
export function algSaveRxTemplate(db: ALGDb, name: string, items: ALGRxItem[], instructions = ''): ALGDb {
  const n = name.trim();
  if (!n) throw new Error('Give the template a name.');
  if (items.length === 0) throw new Error('Add at least one medicine before saving a template.');
  if (db.rxTemplates.some(t => t.name.trim().toLowerCase() === n.toLowerCase())) throw new Error('A template with this name already exists.');
  const now = new Date().toISOString();
  const t: ALGRxTemplate = { id: algGenId('tpl'), name: n, items: items.map(toTemplateItem), instructions: instructions.trim(), createdAt: now, updatedAt: now };
  return { ...db, rxTemplates: [...db.rxTemplates, t] };
}

export function algRenameRxTemplate(db: ALGDb, id: string, name: string): ALGDb {
  const n = name.trim();
  if (!n) throw new Error('Give the template a name.');
  if (db.rxTemplates.some(t => t.id !== id && t.name.trim().toLowerCase() === n.toLowerCase())) throw new Error('A template with this name already exists.');
  return { ...db, rxTemplates: db.rxTemplates.map(t => (t.id === id ? { ...t, name: n, updatedAt: new Date().toISOString() } : t)) };
}

export const algDeleteRxTemplate = (db: ALGDb, id: string): ALGDb =>
  ({ ...db, rxTemplates: db.rxTemplates.filter(t => t.id !== id) });

/**
 * Applies a template to a new visit: items + dose + frequency + potency are
 * copied in, and each line's price comes from the CURRENT medicine defaults
 * (the medicine or combination is found by code, then by name). A line whose
 * medicine is no longer on file keeps the price stored with the template, so
 * nothing is lost — the user can still edit every line afterwards.
 */
export function algApplyRxTemplate(db: ALGDb, template: ALGRxTemplate): ALGRxItem[] {
  return template.items.map(it => {
    let price = it.price;
    let qty = it.qty;
    let unitPrice = it.unitPrice;
    const form = typeof (it as { form?: unknown }).form === 'string' ? (it as { form: string }).form : undefined;
    if (it.itemType === 'compound') {
      const c = db.compounds.find(x => (it.code && x.code === it.code) || x.name.toLowerCase() === it.name.toLowerCase());
      if (c) {
        const unit = c.priceVariants[0]?.price ?? c.priceVariants.reduce((s, v) => s + algNum(v.price), 0) / Math.max(1, c.priceVariants.length);
        // v2.2.22 (bug 1): a compound line with a quantity re-prices per bottle.
        if (qty !== undefined && qty !== null && algNum(qty) > 0) { unitPrice = algNum(unit); price = algLineTotal(algNum(qty), algNum(unit)); }
        else price = unit;
      }
    } else {
      const m = db.medicines.find(x => (it.code && x.code === it.code) || x.name.toLowerCase() === it.name.toLowerCase());
      if (m) {
        // v2.2.20: a tablet line re-prices from the CURRENT per-tablet price
        // (qty × current rate), like the other lines re-price from current
        // defaults. A medicine with no per-tablet price keeps the stored
        // template price and quantity.
        // v2.2.22 (bug 1): the per-tablet re-price is for TABLET lines only
        // — a bottle line with a quantity (2 bottles of drops) re-prices
        // from the current variant price, never the per-tablet rate (a
        // drops medicine's Rs 10 tablet rate would price 2 bottles at
        // Rs 20). Old template items without a form keep the old rule:
        // only tablet lines had a quantity before v2.2.22.
        if (qty !== undefined && qty !== null && algNum(qty) > 0 && (form === undefined || form === 'Tablet')) {
          const current = algPerTabletPrice(m);
          if (current !== undefined) { unitPrice = current; price = algTabletLineTotal(algNum(qty), current); }
        } else if (qty !== undefined && qty !== null && algNum(qty) > 0) {
          const unit = m.priceVariants[0]?.price ?? algNum(m.price);
          unitPrice = algNum(unit); price = algLineTotal(algNum(qty), algNum(unit));
        } else {
          price = m.priceVariants[0]?.price ?? algNum(m.price);
        }
      }
    }
    return { itemType: it.itemType, name: it.name, code: it.code, potency: it.potency ?? '', dose: it.dose ?? '', freq: it.freq ?? '', timing: it.timing ?? '', price,
      ...(form ? { form } : {}),
      ...(it.size ? { size: it.size } : {}),
      ...(qty !== undefined && qty !== null ? { qty: algNum(qty) } : {}),
      ...(unitPrice !== undefined && unitPrice !== null ? { unitPrice: algNum(unitPrice) } : {}) };
  });
}
