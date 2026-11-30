import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { algMigrateLegacy, algNormalizeAny } from '../services/ALGMigration';
import {
  algFormVariants, algLineTotal, algMedicinePickerLabel, algSaveMedicine, algValidateMedicine,
} from '../services/ALGMedicineService';
import { algRxDoseText } from '../services/ALGRxTemplate';
import { algApplyRxTemplate, algSaveRxTemplate } from '../services/ALGRxTemplateService';
import type { ALGDb, ALGRxItem, ALGRxTemplate } from '../types/ALGTypes';

const seeded = (): ALGDb => algNormalizeAny(algMigrateLegacy({}).db).db;
const src = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');

describe('v2.2.22 bug 1 — every Rx line shows qty × unit = total', () => {
  it('algLineTotal multiplies quantity by unit price in whole rupees', () => {
    expect(algLineTotal(2, 450)).toBe(900);
    expect(algLineTotal(1, 0)).toBe(0);
    expect(algLineTotal(3, 33.4)).toBe(100);
  });

  it('a Rs 0 size is rejected — the Syrup/Powder cascade no longer sails through', () => {
    const db = seeded();
    const input = { name: 'QaTest Syrup', potency: '', form: 'Syrup', category: '', active: true, priceVariants: algFormVariants('Syrup') };
    expect(algFormVariants('Syrup')[0].price).toBe(0); // the cascade still fills Rs 0…
    expect(algValidateMedicine(db, input)).toBe('Enter a price above Rs 0 for every size — a Rs 0 size prints with no price on prescriptions.');
    expect(() => algSaveMedicine(db, input)).toThrow('Enter a price above Rs 0');
  });

  it('a syrup with a real price saves fine', () => {
    const db = seeded();
    const out = algSaveMedicine(db, { name: 'QaTest Syrup', potency: '', form: 'Syrup', category: '', active: true, priceVariants: [{ id: 'v1', form: 'Syrup', qty: 1, unit: 'bottle', price: 600 }] });
    expect(out.medicines.find(m => m.name === 'QaTest Syrup')?.priceVariants[0].price).toBe(600);
  });

  it('the builder renders ONE qty × unit = total display for every line (no tablet-only branch)', () => {
    const nv = src('../features/ALGNewVisit.tsx');
    expect(nv).not.toContain('it.qty !== undefined && it.qty !== null ? (');
    expect(nv).toContain("const q = it.qty ?? 1;");
    expect(nv).toContain("const u = it.unitPrice ?? algNum(it.price);");
    expect(nv).toContain('<span>× Rs</span>');
    expect(nv).toContain('aria-label="Quantity"'); // the non-tablet pre-add quantity input
    expect(nv).toContain("algLineTotal(q, unit)"); // non-tablet add() prices by qty × unit
  });

  it('the medicine form no longer has a tap-through "save anyway?" confirm for Rs 0', () => {
    const med = src('../features/ALGMedicines.tsx');
    // MedForm is defined before CpdForm: the medicine save must not have a
    // confirm (the combination form's own confirm is out of scope here).
    const medForm = med.split('function CpdForm')[0];
    expect(medForm).not.toContain('save anyway?');
    expect(med).toContain('requirePrices'); // the price field is flagged in place instead
    expect(src('../styles/ALGVisit.css')).toContain('.alg-price-missing');
  });
});

describe('v2.2.22 bug 1 — the printed dose text is form-aware', () => {
  const line = (over: Partial<ALGRxItem>): ALGRxItem => ({ itemType: 'single', name: 'X', price: 0, ...over });
  it('tablet lines keep the old text', () => {
    expect(algRxDoseText(line({ dose: '2 Tablets', qty: 20, form: 'Tablet' }))).toBe('2 Tablets (20)');
    expect(algRxDoseText(line({ dose: '', qty: 20, form: 'Tablet' }))).toBe('20 Tablets');
  });
  it('a single bottle prints as just the dose', () => {
    expect(algRxDoseText(line({ dose: '5 ml', qty: 1, form: 'Syrup' }))).toBe('5 ml');
    expect(algRxDoseText(line({ dose: '5 Drops', qty: 1, form: 'Drops' }))).toBe('5 Drops');
  });
  it('more than one bottle prints just the dose, never "Tablets" (v2.2.32, item 2: the quantity moved next to the code — "(×2)" in the dose read as a doubled dose)', () => {
    expect(algRxDoseText(line({ dose: '5 ml', qty: 2, form: 'Syrup' }))).toBe('5 ml');
    expect(algRxDoseText(line({ dose: '', qty: 2, form: 'Syrup' }))).toBe('');
  });
  it('old lines without a form keep the old behaviour (only tablet lines had a quantity)', () => {
    expect(algRxDoseText(line({ dose: '2 Tablets', qty: 20 }))).toBe('2 Tablets (20)');
  });
});

describe('v2.2.22 bug 1 — templates re-price by form and carry the form', () => {
  // A medicine with BOTH a Drops variant (Rs 450) and a Tablet variant
  // (Rs 200 pack, Rs 10 per tablet): before the fix, applying a template
  // drops line with qty 2 would re-price it at 2 × Rs 10 = Rs 20.
  const dbWith = () => algSaveMedicine(seeded(), {
    name: 'QaTest Dual', potency: '', form: 'Drops', category: '', active: true,
    priceVariants: [
      { id: 'v1', form: 'Drops', qty: 10, unit: 'ml', price: 450 },
      { id: 'v2', form: 'Tablet', qty: 1, unit: 'pack', price: 200 },
    ],
    perTabletPrice: 10,
  });
  const tpl = (items: ALGRxTemplate['items']): ALGRxTemplate => ({ id: 't1', name: 'T', items, instructions: '', createdAt: '', updatedAt: '' });

  it('a bottle line re-prices from the current variant price, not the per-tablet rate', () => {
    const db = dbWith();
    const code = db.medicines.find(m => m.name === 'QaTest Dual')!.code;
    const out = algApplyRxTemplate(db, tpl([{ itemType: 'single', name: 'QaTest Dual', code, dose: '5 Drops', form: 'Drops', qty: 2, unitPrice: 450, price: 900 }]));
    expect(out[0].price).toBe(900);
    expect(out[0].unitPrice).toBe(450);
    expect(out[0].form).toBe('Drops');
  });

  it('a tablet line still re-prices from the current per-tablet price', () => {
    const db = dbWith();
    const med = db.medicines.find(m => m.name === 'QaTest Dual')!;
    const db2 = algSaveMedicine(db, { name: med.name, potency: '', form: 'Drops', category: '', active: true, priceVariants: med.priceVariants, perTabletPrice: 12 }, med.id);
    const out = algApplyRxTemplate(db2, tpl([{ itemType: 'single', name: 'QaTest Dual', code: med.code, dose: '2 Tablets', form: 'Tablet', qty: 20, unitPrice: 10, price: 200 }]));
    expect(out[0].price).toBe(240); // 20 × the current Rs 12
    expect(out[0].unitPrice).toBe(12);
  });

  it('an old template item without a form keeps the per-tablet rule', () => {
    const db = dbWith();
    const code = db.medicines.find(m => m.name === 'QaTest Dual')!.code;
    const out = algApplyRxTemplate(db, tpl([{ itemType: 'single', name: 'QaTest Dual', code, dose: '2 Tablets', qty: 20, unitPrice: 10, price: 200 }]));
    expect(out[0].price).toBe(200);
  });

  it('saving a template carries the form through', () => {
    const db = seeded();
    const saved = algSaveRxTemplate(db, 'QaTpl', [{ itemType: 'single', name: 'A', dose: '5 ml', form: 'Syrup', qty: 2, unitPrice: 600, price: 1200 }]);
    expect(saved.rxTemplates[0].items[0].form).toBe('Syrup');
  });
});

describe('v2.2.22 bug 2 — same name in a different form is a different medicine', () => {
  const input = (form: string) => ({ name: 'QaTest Alfalfa', potency: '', form, category: '', active: true, priceVariants: [{ id: 'v1', form, qty: 1, unit: 'bottle', price: 500 }] });

  it('saves the same name as Drops, Syrup and Powder — each with its own code', () => {
    let db = seeded();
    db = algSaveMedicine(db, input('Drops'));
    db = algSaveMedicine(db, input('Syrup'));
    db = algSaveMedicine(db, input('Powder'));
    const rows = db.medicines.filter(m => m.name === 'QaTest Alfalfa');
    expect(rows).toHaveLength(3);
    expect(new Set(rows.map(m => m.code)).size).toBe(3);
    expect(new Set(rows.map(m => m.id)).size).toBe(3);
  });

  it('still rejects the same name in the SAME form (case-insensitive)', () => {
    let db = seeded();
    db = algSaveMedicine(db, input('Syrup'));
    expect(() => algSaveMedicine(db, input('Syrup'))).toThrow('A medicine with this name already exists in this form.');
    expect(() => algSaveMedicine(db, { ...input('Syrup'), name: 'qatest alfalfa' })).toThrow('already exists in this form');
  });

  it('editing a medicine still works (the record itself is not a duplicate)', () => {
    let db = seeded();
    db = algSaveMedicine(db, input('Syrup'));
    const med = db.medicines.find(m => m.name === 'QaTest Alfalfa')!;
    expect(() => algSaveMedicine(db, { ...input('Syrup'), potency: '30C' }, med.id)).not.toThrow();
  });

  it('the picker label carries the form', () => {
    expect(algMedicinePickerLabel({ code: 'NAH-1128', name: 'Alfalfa Syrup', form: 'Syrup' })).toBe('NAH-1128 · Alfalfa Syrup · Syrup');
    expect(algMedicinePickerLabel({ code: 'NAH-101', name: 'Alfalfa', form: 'Drops' })).toBe('NAH-101 · Alfalfa · Drops');
  });

  it('the form is visible wherever medicines are picked or listed', () => {
    const nv = src('../features/ALGNewVisit.tsx');
    expect(nv).toContain('algMedicinePickerLabel'); // builder picker
    const med = src('../features/ALGMedicines.tsx');
    expect(med).toContain('algMedicinePickerLabel'); // combination component picker
    expect(med).toContain('data-label="Form"'); // medicines list Form column
  });
});
