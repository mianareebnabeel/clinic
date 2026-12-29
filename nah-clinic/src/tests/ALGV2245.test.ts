import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { algEmptyDb } from '../services/ALGMigration';
import {
  algBulkPriceChange, algBulkPricePreview, algBulkPriceVariants, algSetCompoundActive, algSetMedicineActive,
  type ALGBulkPriceSelection,
} from '../services/ALGMedicineService';
import { algBuildMedicineChartPdf } from '../services/ALGPdfService';
import { ALG_APP_VERSION } from '../services/ALGBackupService';
import type { ALGCompound, ALGDb, ALGMedicine } from '../types/ALGTypes';

const src = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const pdfText = (doc: { output: (type: 'arraybuffer') => ArrayBuffer }): string =>
  Buffer.from(doc.output('arraybuffer')).toString('latin1');

const medOf = (over: Partial<ALGMedicine> = {}): ALGMedicine => ({
  id: 'm1', name: 'Berberis Vulgaris', potency: 'Q', price: 450, form: 'Drops', category: '', active: true, code: 'NAH-101',
  priceVariants: [
    { id: 'pv1', form: 'Drops', qty: 10, unit: 'ml', price: 450 },
    { id: 'pv2', form: 'Drops', qty: 5, unit: 'ml', price: 250 },
    { id: 'pv3', form: 'Tablet', qty: '15/21', unit: 'tablets', price: 200 },
    { id: 'pv4', form: 'Drops', qty: 30, unit: 'ml', price: 1550 },
  ],
  stockQty: 0, reorderLevel: 0,
  ...over,
});
const cpdOf = (over: Partial<ALGCompound> = {}): ALGCompound => ({
  id: 'c1', name: 'Kidney Combination', components: [
    { id: 'cc1', medName: 'Berberis Vulgaris', qty: '', potency: 'Q' },
    { id: 'cc2', medName: 'Cantharis', qty: '', potency: '200' },
  ],
  dose: '', freq: '3x daily', timing: '', duration: '', route: 'Oral', instructions: '',
  priceVariants: [{ id: 'pv9', form: 'Bottle', qty: 1, unit: 'unit', price: 450 }],
  createdAt: '', updatedAt: '', code: 'NAH-201', stockQty: 0, reorderLevel: 0, active: true,
  ...over,
});
const dbOf = (over: Partial<ALGDb> = {}): ALGDb => ({ ...algEmptyDb(), ...over });
const sel = (itemType: 'single' | 'compound', id: string): ALGBulkPriceSelection => ({ itemType, id });

describe('v2.2.45 — bulk price change: Set price applies to the picked variant only', () => {
  it('changes only the picked variant on every selected medicine; other variants and unselected medicines are untouched', () => {
    const db = dbOf({
      medicines: [
        medOf({ id: 'm1' }),
        medOf({ id: 'm2', name: 'Nux Vomica', code: 'NAH-102' }),
        medOf({ id: 'm3', name: 'Sulphur', code: 'NAH-103' }),
      ],
    });
    const r = algBulkPriceChange(db, [sel('single', 'm1'), sel('single', 'm2')], { kind: 'set', form: 'Drops', qty: 10, unit: 'ml', price: 500 });
    expect(r.affected).toBe(2); expect(r.skipped).toBe(0);
    const m1 = r.db.medicines.find(m => m.id === 'm1')!;
    expect(m1.priceVariants.find(v => v.qty === 10)?.price).toBe(500);
    expect(m1.priceVariants.find(v => v.qty === 5)?.price).toBe(250);
    expect(m1.priceVariants.find(v => v.qty === 30)?.price).toBe(1550);
    expect(m1.priceVariants.find(v => v.form === 'Tablet')?.price).toBe(200);
    // The top-level price is the first variant's price — it follows the change.
    expect(m1.price).toBe(500);
    const m3 = r.db.medicines.find(m => m.id === 'm3')!;
    expect(m3.priceVariants.find(v => v.qty === 10)?.price).toBe(450);
    expect(m3.price).toBe(450);
  });

  it('skips selected medicines that do not have the picked variant — and never invents one for them', () => {
    const db = dbOf({
      medicines: [
        medOf({ id: 'm1' }),
        // A syrup with no Drops variant at all.
        medOf({ id: 'm2', name: 'Ashoka Syrup', code: 'NAH-104', form: 'Syrup', potency: '', priceVariants: [{ id: 'pv5', form: 'Syrup', qty: 120, unit: 'ml', price: 400 }] }),
      ],
    });
    const r = algBulkPriceChange(db, [sel('single', 'm1'), sel('single', 'm2')], { kind: 'set', form: 'Drops', qty: 10, unit: 'ml', price: 500 });
    expect(r.affected).toBe(1); expect(r.skipped).toBe(1);
    const m2 = r.db.medicines.find(m => m.id === 'm2')!;
    expect(m2.priceVariants).toHaveLength(1);
    expect(m2.priceVariants[0].price).toBe(400);
  });

  it('sets a combination bottle price too (Inventory selects singles AND combinations)', () => {
    const db = dbOf({ compounds: [cpdOf({ id: 'c1' })] });
    const r = algBulkPriceChange(db, [sel('compound', 'c1')], { kind: 'set', form: 'Bottle', qty: 1, unit: 'unit', price: 600 });
    expect(r.affected).toBe(1);
    expect(r.db.compounds[0].priceVariants[0].price).toBe(600);
    expect(r.db.compounds[0].updatedAt).toBeTruthy();
  });

  it('refuses Rs 0 and negative prices, and an empty selection', () => {
    const db = dbOf({ medicines: [medOf({ id: 'm1' })] });
    expect(() => algBulkPriceChange(db, [sel('single', 'm1')], { kind: 'set', form: 'Drops', qty: 10, unit: 'ml', price: 0 })).toThrow('above Rs 0');
    expect(() => algBulkPriceChange(db, [sel('single', 'm1')], { kind: 'set', form: 'Drops', qty: 10, unit: 'ml', price: -50 })).toThrow('above Rs 0');
    expect(() => algBulkPriceChange(db, [], { kind: 'set', form: 'Drops', qty: 10, unit: 'ml', price: 500 })).toThrow('Select at least one');
  });

  it('rounds a fractional price to whole rupees', () => {
    const db = dbOf({ medicines: [medOf({ id: 'm1' })] });
    const r = algBulkPriceChange(db, [sel('single', 'm1')], { kind: 'set', form: 'Drops', qty: 10, unit: 'ml', price: 499.6 });
    expect(r.db.medicines[0].priceVariants.find(v => v.qty === 10)?.price).toBe(500);
  });
});

describe('v2.2.45 — bulk price change: Increase by % touches every variant, whole rupees', () => {
  it('raises all variants of all selected medicines and rounds to whole rupees', () => {
    const db = dbOf({
      medicines: [
        medOf({ id: 'm1' }),
        // 333 + 10% = 366.3 → 366 (rounds, never a paisa price).
        medOf({ id: 'm2', name: 'Odd Price', code: 'NAH-105', priceVariants: [{ id: 'pv6', form: 'Drops', qty: 10, unit: 'ml', price: 333 }] }),
      ],
    });
    const r = algBulkPriceChange(db, [sel('single', 'm1'), sel('single', 'm2')], { kind: 'percent', percent: 10 });
    expect(r.affected).toBe(2); expect(r.skipped).toBe(0);
    const m1 = r.db.medicines.find(m => m.id === 'm1')!;
    expect(m1.priceVariants.map(v => v.price)).toEqual([495, 275, 220, 1705]);
    expect(m1.price).toBe(495);
    expect(r.db.medicines.find(m => m.id === 'm2')!.priceVariants[0].price).toBe(366);
  });

  it('scales a stored per-tablet price by the same percentage (an unset one is derived from the pack anyway)', () => {
    const db = dbOf({ medicines: [medOf({ id: 'm1', perTabletPrice: 10 })] });
    const r = algBulkPriceChange(db, [sel('single', 'm1')], { kind: 'percent', percent: 10 });
    expect(r.db.medicines[0].perTabletPrice).toBe(11);
    const db2 = dbOf({ medicines: [medOf({ id: 'm1' })] });
    const r2 = algBulkPriceChange(db2, [sel('single', 'm1')], { kind: 'percent', percent: 10 });
    expect(r2.db.medicines[0].perTabletPrice).toBeUndefined();
  });

  it('leaves Rs 0 variants at Rs 0 (a percentage of nothing is nothing) and refuses a percentage of 0 or less', () => {
    const db = dbOf({ medicines: [medOf({ id: 'm1', priceVariants: [{ id: 'pv7', form: 'Syrup', qty: 1, unit: 'bottle', price: 0 }] })] });
    const r = algBulkPriceChange(db, [sel('single', 'm1')], { kind: 'percent', percent: 10 });
    expect(r.affected).toBe(0); expect(r.skipped).toBe(1);
    expect(r.db.medicines[0].priceVariants[0].price).toBe(0);
    expect(() => algBulkPriceChange(db, [sel('single', 'm1')], { kind: 'percent', percent: 0 })).toThrow('above 0');
    expect(() => algBulkPriceChange(db, [sel('single', 'm1')], { kind: 'percent', percent: -5 })).toThrow('above 0');
  });
});

describe('v2.2.45 — bulk price change: preview + variant list (the confirm step)', () => {
  it('the preview counts affected/skipped and shows example conversions', () => {
    const db = dbOf({
      medicines: [
        medOf({ id: 'm1' }),
        medOf({ id: 'm2', name: 'Ashoka Syrup', code: 'NAH-104', form: 'Syrup', potency: '', priceVariants: [{ id: 'pv5', form: 'Syrup', qty: 120, unit: 'ml', price: 400 }] }),
      ],
    });
    const p = algBulkPricePreview(db, [sel('single', 'm1'), sel('single', 'm2')], { kind: 'set', form: 'Drops', qty: 10, unit: 'ml', price: 500 });
    expect(p.selected).toBe(2); expect(p.affected).toBe(1); expect(p.skipped).toBe(1);
    expect(p.examples).toHaveLength(1);
    expect(p.examples[0].name).toBe('Berberis Vulgaris');
    expect(p.examples[0].from).toContain('Rs 450');
    expect(p.examples[0].to).toBe('Rs 500');
    const p2 = algBulkPricePreview(db, [sel('single', 'm1')], { kind: 'percent', percent: 10 });
    expect(p2.affected).toBe(1);
    expect(p2.examples[0].to).toBe('Rs 495');
  });

  it('the variant list is distinct, counted, and sorted (Drops first, smaller sizes first)', () => {
    const db = dbOf({
      medicines: [
        medOf({ id: 'm1' }),
        medOf({ id: 'm2', name: 'Nux Vomica', code: 'NAH-102' }),
        medOf({ id: 'm3', name: 'Ashoka Syrup', code: 'NAH-104', form: 'Syrup', potency: '', priceVariants: [{ id: 'pv5', form: 'Syrup', qty: 120, unit: 'ml', price: 400 }] }),
      ],
      compounds: [cpdOf({ id: 'c1' })],
    });
    const list = algBulkPriceVariants(db, [sel('single', 'm1'), sel('single', 'm2'), sel('single', 'm3'), sel('compound', 'c1')]);
    // Drops 5/10/30 (on 2), Tablet (on 2), Syrup (on 1), Bottle (on 1).
    expect(list.map(v => `${v.label} (${v.count})`)).toEqual([
      'Drops · 5 ml (2)', 'Drops · 10 ml (2)', 'Drops · 30 ml (2)',
      'Tablet · 15/21 tablets (2)', 'Syrup · 120 ml (1)', 'Bottle · 1 unit (1)',
    ]);
  });

  it('the change never mutates the input db', () => {
    const db = dbOf({ medicines: [medOf({ id: 'm1' })] });
    const before = JSON.stringify(db);
    algBulkPriceChange(db, [sel('single', 'm1')], { kind: 'percent', percent: 10 });
    expect(JSON.stringify(db)).toBe(before);
  });
});

describe('v2.2.45 — quick activate / deactivate from the row menu', () => {
  it('flips the active flag on a medicine and a combination, and touches nothing else', () => {
    const db = dbOf({ medicines: [medOf({ id: 'm1' }), medOf({ id: 'm2', name: 'Nux Vomica', code: 'NAH-102' })], compounds: [cpdOf({ id: 'c1' })] });
    const r1 = algSetMedicineActive(db, 'm1', false);
    expect(r1.medicines.find(m => m.id === 'm1')!.active).toBe(false);
    expect(r1.medicines.find(m => m.id === 'm2')!.active).toBe(true);
    expect(r1.compounds[0].active).toBe(true);
    const r2 = algSetCompoundActive(r1, 'c1', false);
    expect(r2.compounds[0].active).toBe(false);
    const r3 = algSetMedicineActive(r2, 'm1', true);
    expect(r3.medicines.find(m => m.id === 'm1')!.active).toBe(true);
  });

  it('throws on an unknown id', () => {
    const db = dbOf({ medicines: [medOf({ id: 'm1' })] });
    expect(() => algSetMedicineActive(db, 'nope', false)).toThrow('not found');
    expect(() => algSetCompoundActive(db, 'nope', false)).toThrow('not found');
  });
});

describe('v2.2.45 — medicine chart PDF: combination components carry their potencies', () => {
  it('a user-made combination shows medName + potency per component (the list already does)', () => {
    const db = dbOf({ medicines: [], compounds: [cpdOf({ id: 'c1' })] });
    const text = pdfText(algBuildMedicineChartPdf(db));
    expect(text).toContain('Berberis Vulgaris Q');
    expect(text).toContain('Cantharis 200');
  });

  it('an HR (Masood) combination is unchanged — no components, no invented potency', () => {
    const db = dbOf({ medicines: [], compounds: [cpdOf({ id: 'c2', name: 'HR-06 (KOFNOT)', code: 'NAH-206', source: 'masood', indication: 'Cough', components: [] })] });
    const text = pdfText(algBuildMedicineChartPdf(db));
    // jsPDF escapes parentheses in the content stream, so the name is
    // checked in parts.
    expect(text).toContain('HR-06');
    expect(text).toContain('KOFNOT');
    expect(text).toContain('Cough');
  });

  it('a component without a potency shows no trailing space', () => {
    const db = dbOf({ medicines: [], compounds: [cpdOf({ id: 'c3', components: [
      { id: 'cc1', medName: 'Berberis Vulgaris', qty: '', potency: '' },
      { id: 'cc2', medName: 'Cantharis', qty: '', potency: '200' },
    ] })] });
    const text = pdfText(algBuildMedicineChartPdf(db));
    expect(text).toContain('Berberis Vulgaris, Cantharis 200');
  });
});

describe('v2.2.45 — potency question (RESOLVED): combinations have NO single potency', () => {
  it('the ALGCompound type still has no potency field — only components carry potencies', () => {
    const types = src('../types/ALGTypes.ts');
    // NB: ALGCompoundComponent (a component line) DOES carry a potency —
    // the split below starts at the compound interface itself.
    const compound = types.split('export interface ALGCompound {')[1].split('export interface')[0];
    expect(compound).not.toContain('potency');
  });

  it('the patient-facing Rx still never prints component potencies (the recipe stays private)', () => {
    // The Rx template renders remedy names + codes only; component potencies
    // appear in the internal chart and the app list, never on a prescription.
    const rx = src('../services/ALGRxPdf.ts');
    expect(rx).not.toContain('components.map');
  });
});

describe('v2.2.45 — Rx Actions redesign + ⋮ menus are in the markup', () => {
  it('Rx Actions has Print + Download as the primaries and the secondary actions in one More actions menu', () => {
    const f = src('../features/ALGRxActions.tsx');
    expect(f).toContain('alg-rx-primary');
    expect(f).toContain('⋯ More actions');
    expect(f).toContain('Print Rx + bill');
    expect(f).toContain('Download Rx + bill');
    expect(f).toContain('Generate bill');
    expect(f).toContain('Send Rx on WhatsApp');
    expect(f).toContain('Send bill on WhatsApp');
    expect(f).toContain("'Share'");
    expect(f).toContain('Show / hide details');
    // The old four-group button grid is gone (the "Download PDF" wording
    // survives only in the print-failure hint, which still names the
    // Download button correctly).
    expect(f).not.toContain('alg-agroups');
    expect(f).not.toContain('>Download PDF</button>');
    // The print-time choices stay VISIBLE above the buttons (not in the menu).
    expect(f).toContain('Show codes only');
    expect(f).toContain('Prescription language');
    // The paper-size picker still opens from Print.
    expect(f).toContain("setPrintPick('print')");
    expect(f).toContain("setPrintPick('doublePrint')");
  });

  it('Inventory has the bulk price dialog + selection + the ⋮ menu', () => {
    const f = src('../features/ALGInventory.tsx');
    expect(f).toContain('Change prices');
    expect(f).toContain('BulkPriceDialog');
    expect(f).toContain('Select all matching items');
    expect(f).toContain('ALGRowMenu');
    expect(f).toContain('Stock in');
    expect(f).toContain('Stock out');
    expect(f).toContain('Set stock & reorder level');
    expect(f).toContain('Change price');
    // The old three per-row buttons are gone (their names survive only in
    // a comment explaining the move).
    expect(f).not.toContain('>Record in</button>');
    expect(f).not.toContain('>Record out</button>');
    expect(f).not.toContain('>Set stock</button>');
  });

  it('Medicines, Combinations, Templates and Appointments use the ⋮ menu', () => {
    const meds = src('../features/ALGMedicines.tsx');
    expect(meds).toContain('ALGRowMenu');
    expect(meds).toContain('Deactivate');
    const appts = src('../features/ALGAppointments.tsx');
    expect(appts).toContain('ALGRowMenu');
    expect(appts).toContain('Start visit');
    expect(appts).toContain('Delete');
    // The status select stays inline on Appointments (a quick control, not a button).
    expect(appts).toContain('aria-label={`Status for');
  });

  it('Patients has no per-row buttons to move — the row itself opens the profile', () => {
    const f = src('../features/ALGPatients.tsx');
    expect(f).not.toContain('ALGRowMenu');
    expect(f).not.toContain('alg-rowbtn');
  });
});

describe('v2.2.45 — version pins', () => {
  it('the app version constant is 2.2.45', () => { expect(ALG_APP_VERSION).toBe('2.2.54'); });
  it('package.json and the manifest agree on 2.2.45 / versionCode 47', () => {
    expect(JSON.parse(src('../../package.json')).version).toBe('2.2.54');
    const xml = src('../../../nahc-android/app/src/main/AndroidManifest.xml');
    expect(xml).toContain('android:versionCode="56"');
    expect(xml).toContain('android:versionName="2.2.54"');
  });
  it('the service-worker cache name is bumped to v2.2.45', () => {
    expect(src('../../public/sw.js')).toContain('nahc-clinic-v2.2.54');
  });
});
