import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { algMigrateLegacy, algNormalizeAny, algTopUpPerTabletPrices } from '../services/ALGMigration';
import { algLoadDb, ALG_LEGACY_KEY, ALG_STORAGE_KEY } from '../services/ALGStorage';
import { algDiffDb, algEmptySyncState, algMarkAllDirty, algSyncNow, type ALGRemoteRow } from '../services/ALGSyncService';
import { ALG_DEFAULT_PER_TABLET_PRICE, ALG_DEFAULT_TABLET_QTY, ALG_TABLET_PACK_SIZE, ALG_RX_GENERAL_INSTRUCTIONS, algDefaultInstructions, algDefaultPerTabletPrice, algDefaultSingleVariants, algDoseDefaultForForm, algDoseSuggestionsForForm, algFilterMedicinesByForm, algFormVariants, algMedicineForms, algPerTabletPrice, algPrescribableCompounds, algSaveMedicine, algSplitCompounds, algTabletLineTotal } from '../services/ALGMedicineService';
import { algMasoodPerTabletOptions } from '../services/ALGMasoodPrices';
import { algBlankRx, algDivideTotal, algInputTotal, algSaveRx, algValidateRx } from '../services/ALGPrescriptionService';
import { algRxDoseText } from '../services/ALGRxTemplate';
import { algApplyRxTemplate, algSaveRxTemplate } from '../services/ALGRxTemplateService';
import { ALG_RX_DRAFT_KEY, algClearRxDraft, algDraftMatches, algLoadRxDraft, algParseRxDraft, algRxInputHasContent, algSaveRxDraft } from '../services/ALGRxDraft';
import { ALG_DIET_LOGO_HEIGHT_PX, ALG_DIET_MIN_SCALE, algDietDateText } from '../services/ALGDietPdf';
import type { ALGCompound, ALGMedicine, ALGRxItem } from '../types/ALGTypes';

class FakeStorage implements Storage {
  private map = new Map<string, string>();
  length = 0;
  clear() { this.map.clear(); }
  getItem(k: string) { return this.map.get(k) ?? null; }
  key(i: number) { return [...this.map.keys()][i] ?? null; }
  removeItem(k: string) { this.map.delete(k); }
  setItem(k: string, v: string) { this.map.set(k, v); }
}

const med = (name: string, form: string, code = 'NAH-999'): ALGMedicine => ({
  id: `m-${name}`, name, potency: '', price: 450, form, category: '', active: true,
  priceVariants: algDefaultSingleVariants(), code,
});

const base = algMigrateLegacy({
  counters: { patient: 1, rx: 0 },
  patients: [{ id: 'p_1', patientCode: 'NHC-101', name: 'Ali', contact: '0300', age: '30', gender: 'Male' }],
  medicines: [{ name: 'Arnica Montana', price: 200 }],
}).db;

describe('v2.2.20 (1) — dosage-form filter', () => {
  const list = [med('A Drops', 'Drops', 'NAH-101'), med('B Tablet', 'Tablet', 'NAH-102'), med('C Powder', 'Powder', 'NAH-103'), med('D Drops Too', 'Drops', 'NAH-104')];
  it('offers the standard forms always, plus any other form in use', () => {
    expect(algMedicineForms(list)).toEqual(['Drops', 'Syrup', 'Tablet', 'Powder']);
    expect(algMedicineForms([...list, med('E Odd', 'Globules', 'NAH-105')])).toEqual(['Drops', 'Syrup', 'Tablet', 'Powder', 'Globules']);
  });
  it('filters by the medicine form; All shows everything', () => {
    expect(algFilterMedicinesByForm(list, 'All')).toHaveLength(4);
    expect(algFilterMedicinesByForm(list, 'Drops').map(m => m.name)).toEqual(['A Drops', 'D Drops Too']);
    expect(algFilterMedicinesByForm(list, 'Tablet').map(m => m.name)).toEqual(['B Tablet']);
    expect(algFilterMedicinesByForm(list, 'Syrup')).toHaveLength(0);
  });
  it('combines with the name/code search', () => {
    const q = 'drops';
    const searched = list.filter(m => m.name.toLowerCase().includes(q) || m.code.toLowerCase().includes(q));
    expect(algFilterMedicinesByForm(searched, 'Drops').map(m => m.name)).toEqual(['A Drops', 'D Drops Too']);
    expect(algFilterMedicinesByForm(searched, 'Tablet')).toHaveLength(0);
  });
  it('the Medicines page renders the filter chips above the Single remedies list', () => {
    const src = readFileSync('src/features/ALGMedicines.tsx', 'utf8');
    expect(src).toContain('alg-chips');
    expect(src).toContain('Filter by dosage form');
    expect(src).toContain("formFilter === f ? 'is-on' : ''");
  });
});

describe('v2.2.20 (2) — compact medicine cards on mobile', () => {
  it('the singles table uses the compact-rows class', () => {
    const src = readFileSync('src/features/ALGMedicines.tsx', 'utf8');
    expect(src).toContain('alg-table alg-cardrows alg-compact-rows');
  });
  it('the compact CSS lays each medicine out on 2 lines with no per-field label rows', () => {
    const css = readFileSync('src/styles/ALGMobile.css', 'utf8');
    expect(css).toContain('alg-compact-rows');
    // No stacked label rows: the data-label ::before labels are hidden…
    expect(css).toContain('alg-compact-rows td[data-label]::before { display: none; }');
    // …except potency, which keeps a small INLINE label (a bare "—" would be cryptic).
    expect(css).toContain('Potency ');
    // Flex layout: code + name on line 1 (name grows to fill it), form · price · potency + Edit on line 2.
    expect(css).toContain('alg-compact-rows tr { display: flex; flex-wrap: wrap;');
    expect(css).toContain('td.alg-c-name { order: 2; flex: 1 1 auto;');
    // A zero-height full-width break forces line 1 to be exactly code · name
    // at any card width (a % basis on the name broke in the narrower builder card).
    expect(css).toContain("alg-compact-rows tr::after { content: ''; order: 3; flex: 1 1 100%; height: 0; }");
    expect(css).toContain('td.alg-c-act { order: 9; margin-left: auto; }');
  });
  it('the header actions sit side-by-side on a phone', () => {
    const src = readFileSync('src/features/ALGMedicines.tsx', 'utf8');
    expect(src).toContain('alg-row alg-head-actions');
    const css = readFileSync('src/styles/ALGMobile.css', 'utf8');
    expect(css).toContain('.alg-head-actions { flex: 1 1 100%; flex-wrap: nowrap; }');
    expect(css).toContain('.alg-head-actions .alg-btn { flex: 1 1 0; white-space: nowrap;');
  });
});

describe('v2.2.20 (3) — Masood combinations get their own tab', () => {
  const fresh = algNormalizeAny(algMigrateLegacy({}).db).db; // fresh install, normalized: 102 seeded HR combos, no user-made ones
  it('splits user-made from Masood combinations', () => {
    const { userMade, masood } = algSplitCompounds(fresh.compounds);
    expect(masood).toHaveLength(102);
    expect(masood.every(c => c.source === 'masood')).toBe(true);
    expect(userMade).toHaveLength(0);
    const mine: ALGCompound = { id: 'c-x', name: 'My Combo', components: [], dose: '', freq: '', timing: '', duration: '', route: '', instructions: '', priceVariants: [], createdAt: '', updatedAt: '', code: 'NAH-400' };
    const mixed = algSplitCompounds([...fresh.compounds, mine]);
    expect(mixed.userMade.map(c => c.name)).toEqual(['My Combo']);
    expect(mixed.masood).toHaveLength(102);
  });
  it('the visit builder still offers BOTH user-made and Masood combinations', () => {
    const offered = algPrescribableCompounds(fresh);
    expect(offered.length).toBeGreaterThanOrEqual(102);
    expect(offered.some(c => c.source === 'masood')).toBe(true);
  });
  it('the Medicines page has a separate Masood combinations tab and counts only user-made ones under My combinations', () => {
    const src = readFileSync('src/features/ALGMedicines.tsx', 'utf8');
    expect(src).toContain("mode === 'hr'");
    expect(src).toContain('Masood combinations ({masood.length})');
    expect(src).toContain('My combinations ({userMade.length})');
  });
});

describe('v2.2.20 (4) — add-medicine form cascade', () => {
  it('Drops auto-fills the four standard sizes (incl. the tablet pack — drops are also dispensed on tablets)', () => {
    const v = algFormVariants('Drops');
    expect(v.map(x => `${x.form} ${x.qty}${x.unit} · Rs ${x.price}`)).toEqual(['Drops 10ml · Rs 450', 'Drops 5ml · Rs 250', 'Tablet 15/21tablets · Rs 200', 'Drops 30ml · Rs 1550']);
  });
  it('Tablet auto-fills the standard tablet pack', () => {
    const v = algFormVariants('Tablet');
    expect(v).toHaveLength(1);
    expect(v[0]).toMatchObject({ form: 'Tablet', qty: '15/21', unit: 'tablets', price: 200 });
  });
  it('Syrup and Powder (no standard clinic price) get one row to fill in', () => {
    expect(algFormVariants('Syrup')).toMatchObject([{ form: 'Syrup', price: 0 }]);
    expect(algFormVariants('Powder')).toMatchObject([{ form: 'Powder', price: 0 }]);
  });
  it('the form only auto-fills while the sizes were never edited by hand', () => {
    const src = readFileSync('src/features/ALGMedicines.tsx', 'utf8');
    expect(src).toContain('autoVariants');
    expect(src).toContain('algFormVariants(form)');
    // Any manual size edit switches auto-fill off…
    expect(src).toContain('setAutoVariants(false)');
    // …and the cascade only runs while it is on.
    expect(src).toContain('if (autoVariants) {');
  });
  it('a per-tablet price saves with the medicine and a negative one is rejected', () => {
    const db2 = algSaveMedicine(base, { name: 'New Tab Med', potency: '', form: 'Tablet', category: '', active: true, priceVariants: algFormVariants('Tablet'), perTabletPrice: 12 });
    expect(db2.medicines.find(m => m.name === 'New Tab Med')?.perTabletPrice).toBe(12);
    expect(() => algSaveMedicine(base, { name: 'Bad', potency: '', form: 'Tablet', category: '', active: true, priceVariants: algFormVariants('Tablet'), perTabletPrice: -5 })).toThrow('Price per tablet cannot be negative.');
  });
});

describe('v2.2.20 (5) — prescription draft persistence', () => {
  const draftInput = { ...algBlankRx('p_1'), complaint: 'High sugar', items: [{ itemType: 'single', name: 'Syzygium Jambolanum', code: 'NAH-120', dose: '10 Drops', freq: '3x daily', price: 1500 } as ALGRxItem] };
  it('saves and restores a draft (survives navigation away + back, and reload — the key is plain localStorage)', () => {
    const s = new FakeStorage();
    algSaveRxDraft(s, 'p_1', '', draftInput);
    expect(s.getItem(ALG_RX_DRAFT_KEY)).toBeTruthy();
    const loaded = algLoadRxDraft(s);
    expect(loaded?.patientId).toBe('p_1');
    expect(loaded?.input.complaint).toBe('High sugar');
    expect(loaded?.input.items).toHaveLength(1);
    // A "reload" is just another load from the same storage.
    expect(algLoadRxDraft(s)?.input.items[0].name).toBe('Syzygium Jambolanum');
  });
  it('a blank form is not a draft (nothing to restore, no stale restore notice)', () => {
    expect(algRxInputHasContent(algBlankRx('p_1'))).toBe(false);
    expect(algRxInputHasContent(draftInput)).toBe(true);
    const s = new FakeStorage();
    algSaveRxDraft(s, 'p_1', '', algBlankRx('p_1'));
    expect(s.getItem(ALG_RX_DRAFT_KEY)).toBeNull();
  });
  it('clear removes the draft (save success + Discard both call it)', () => {
    const s = new FakeStorage();
    algSaveRxDraft(s, 'p_1', '', draftInput);
    algClearRxDraft(s);
    expect(algLoadRxDraft(s)).toBeNull();
  });
  it('a malformed draft never breaks the form', () => {
    expect(algParseRxDraft('not json')).toBeNull();
    expect(algParseRxDraft('{"input": "nope"}')).toBeNull();
    expect(algParseRxDraft('{"input": {"items": "nope"}}')).toBeNull();
    const s = new FakeStorage();
    s.setItem(ALG_RX_DRAFT_KEY, '{broken');
    expect(algLoadRxDraft(s)).toBeNull();
  });
  it('a draft only restores into the visit it belongs to', () => {
    const d = { patientId: 'p_1', editRxId: '', savedAt: new Date().toISOString(), input: draftInput };
    expect(algDraftMatches(d, 'p_1')).toBe(true);            // same patient, new visit
    expect(algDraftMatches(d, 'p_2')).toBe(false);           // a different patient's visit
    expect(algDraftMatches(d)).toBe(true);                   // opened from the dashboard — the draft's patient comes back with it
    expect(algDraftMatches({ ...d, editRxId: 'rx_9' }, 'p_1', 'rx_9')).toBe(true);  // same prescription, edit
    expect(algDraftMatches({ ...d, editRxId: 'rx_9' }, 'p_1', 'rx_8')).toBe(false); // a different prescription
    expect(algDraftMatches({ ...d, editRxId: 'rx_9' }, 'p_1')).toBe(false);          // an edit draft never restores into a new visit
    expect(algDraftMatches(null, 'p_1')).toBe(false);
  });
  it('the New Visit form no longer reports unsaved-changes dirtiness (the draft replaces the confirm)', () => {
    const src = readFileSync('src/features/ALGNewVisit.tsx', 'utf8');
    expect(src).not.toContain('algSetFormDirty');
    expect(src).not.toContain('algClearFormDirty');
    expect(src).toContain('algSaveRxDraft');
    expect(src).toContain('Clear form');
  });
});

describe('v2.2.20 (6) — diet plan: bigger logo + the date', () => {
  it('the logo is 72px (was 48px) and the one-page readability floor is unchanged', () => {
    expect(ALG_DIET_LOGO_HEIGHT_PX).toBe(72);
    expect(ALG_DIET_MIN_SCALE).toBe(0.7);
    const src = readFileSync('src/services/ALGDietPdf.ts', 'utf8');
    expect(src).toContain('height:${ALG_DIET_LOGO_HEIGHT_PX}px');
  });
  it('the date prints day-first, and an empty date falls back to today (never blank)', () => {
    expect(algDietDateText('2026-11-13')).toBe('13-11-2026');
    expect(algDietDateText('13-11-2026')).toBe('13-11-2026');
    const t = new Date();
    const today = `${String(t.getDate()).padStart(2, '0')}-${String(t.getMonth() + 1).padStart(2, '0')}-${t.getFullYear()}`;
    expect(algDietDateText('')).toBe(today);
    expect(algDietDateText(undefined)).toBe(today);
    expect(algDietDateText('garbage')).toBe(today);
  });
  it('the template preview passes today as the date (the empty-Date root cause)', () => {
    const src = readFileSync('src/features/ALGDietPlans.tsx', 'utf8');
    expect(src).toContain('startDate={algToday()}');
  });
});

describe('v2.2.20 (7) — per-tablet pricing', () => {
  it('the default is Rs 10 = the Rs 200 tablet pack ÷ the nominal 20-tablet pack size', () => {
    expect(ALG_TABLET_PACK_SIZE).toBe(20);
    expect(ALG_DEFAULT_PER_TABLET_PRICE).toBe(10);
    expect(ALG_DEFAULT_TABLET_QTY).toBe(20);
    expect(algDefaultPerTabletPrice(algDefaultSingleVariants())).toBe(10);
  });
  it('a non-standard pack price derives proportionally; no Tablet variant means no per-tablet price', () => {
    expect(algDefaultPerTabletPrice([{ id: 'x', form: 'Tablet', qty: '15/21', unit: 'tablets', price: 400 }])).toBe(20);
    expect(algDefaultPerTabletPrice([{ id: 'x', form: 'Drops', qty: 10, unit: 'ml', price: 450 }])).toBeUndefined();
  });
  it('a stored per-tablet price wins over the derived one', () => {
    const m = med('X', 'Tablet');
    expect(algPerTabletPrice(m)).toBe(10); // derived from the standard pack
    expect(algPerTabletPrice({ ...m, perTabletPrice: 15 })).toBe(15);
  });
  it('the top-up fills the Rs 10 default only where no per-tablet price exists — never overwriting', () => {
    const db = algNormalizeAny({ dbVersion: 6, patients: [], prescriptions: [], medicines: [
      { id: 'a', name: 'Set Price', form: 'Tablet', priceVariants: [{ id: 'v1', form: 'Tablet', qty: '15/21', unit: 'tablets', price: 200 }], perTabletPrice: 25, code: 'NAH-900' },
      { id: 'b', name: 'Unset Price', form: 'Tablet', priceVariants: [{ id: 'v2', form: 'Tablet', qty: '15/21', unit: 'tablets', price: 200 }], code: 'NAH-901' },
      { id: 'c', name: 'Drops Only', form: 'Drops', priceVariants: [{ id: 'v3', form: 'Drops', qty: 10, unit: 'ml', price: 450 }], code: 'NAH-902' },
    ], compounds: [], visits: [], payments: [], counters: { patient: 0, rx: 0, singleCode: 902, comboCode: 200 } }).db;
    expect(db.medicines.find(m => m.id === 'a')?.perTabletPrice).toBe(25); // untouched
    expect(db.medicines.find(m => m.id === 'b')?.perTabletPrice).toBe(10); // filled
    expect(db.medicines.find(m => m.id === 'c')?.perTabletPrice).toBeUndefined(); // no Tablet variant
    // Idempotent: a second run changes nothing.
    const again = algTopUpPerTabletPrices(JSON.parse(JSON.stringify(db)));
    expect(again.medicines.find(m => m.id === 'b')?.perTabletPrice).toBe(10);
  });
  it('a fresh install seeds every default remedy with the Rs 10 per-tablet price', () => {
    const fresh = algMigrateLegacy({}).db;
    expect(fresh.medicines.length).toBe(1027);
    expect(fresh.medicines.every(m => m.perTabletPrice === 10)).toBe(true);
  });
  it('quantity × unit math: 20 tablets × Rs 10 = Rs 200', () => {
    expect(algTabletLineTotal(20, 10)).toBe(200);
    expect(algTabletLineTotal(30, 10)).toBe(300);
    expect(algTabletLineTotal(7, 12.5)).toBe(88); // rounded to whole rupees
  });
  it('the Rx price dropdown offers per-tablet prices: clinic first, then Masood per-unit (cost)', () => {
    // Ammon Benzoicum: Masood Q 3X | 20GM at Rs 260 → Rs 13 per unit.
    const opts = algMasoodPerTabletOptions('Ammon Benzoicum', 10);
    expect(opts[0]).toEqual({ label: 'Clinic price — Rs 10 per tablet', value: 10 });
    expect(opts).toContainEqual({ label: 'Masood Q 3X | 20GM (cost) — Rs 13 per unit', value: 13 });
    // Acetanilidum has only a liquid Masood price (Q 120ML) — no per-tablet equivalent is invented.
    expect(algMasoodPerTabletOptions('Acetanilidum', 10)).toEqual([{ label: 'Clinic price — Rs 10 per tablet', value: 10 }]);
  });
  it('validation: a tablet line needs a whole number of tablets (≥1) and a non-negative per-tablet price', () => {
    const withItems = (items: ALGRxItem[]) => algValidateRx(base, { ...algBlankRx('p_1'), items });
    expect(withItems([{ itemType: 'single', name: 'X', qty: 20, unitPrice: 10, price: 200 }])).toEqual({});
    expect(withItems([{ itemType: 'single', name: 'X', qty: 0, unitPrice: 10, price: 0 }]).items).toMatch(/whole number/);
    expect(withItems([{ itemType: 'single', name: 'X', qty: 2.5, unitPrice: 10, price: 25 }]).items).toMatch(/whole number/);
    expect(withItems([{ itemType: 'single', name: 'X', qty: 20, unitPrice: -5, price: 200 }]).items).toMatch(/Unit price cannot be negative/); // v2.2.22: generalised — every line is quantity-priced now
  });
  it('the printed Rx shows the quantity in the dose area', () => {
    expect(algRxDoseText({ itemType: 'single', name: 'X', dose: '2 Tablets', qty: 20, unitPrice: 10, price: 200 })).toBe('2 Tablets (20)');
    expect(algRxDoseText({ itemType: 'single', name: 'X', dose: '', qty: 20, unitPrice: 10, price: 200 })).toBe('20 Tablets');
    expect(algRxDoseText({ itemType: 'single', name: 'X', dose: '5 Drops', price: 450 })).toBe('5 Drops'); // drops unchanged
  });
  it('divide splits a total across quantity lines exactly (it works on line totals)', () => {
    const items: ALGRxItem[] = [
      { itemType: 'single', name: 'Tab A', qty: 20, unitPrice: 10, price: 200 },
      { itemType: 'single', name: 'Tab B', qty: 30, unitPrice: 10, price: 300 },
      { itemType: 'single', name: 'Drops C', price: 450 },
    ];
    const r = algDivideTotal(items, 1000);
    expect(r.error).toBeUndefined();
    expect(r.items.reduce((s, i) => s + (i.price ?? 0), 0)).toBe(1000);
    expect(r.items[0].qty).toBe(20); // the quantity survives the divide
  });
  it('discount and totals work on quantity-based line totals', () => {
    const input = { ...algBlankRx('p_1'), items: [{ itemType: 'single', name: 'Tab A', qty: 20, unitPrice: 10, price: 200 } as ALGRxItem], discount: { type: 'percent' as const, value: 10 } };
    // Subtotal 200 + fee 500 = 700; 10% off = 630.
    expect(algInputTotal(input)).toBe(630);
  });
  it('saving a visit keeps qty/unitPrice on the line', () => {
    const { rx } = algSaveRx(base, { ...algBlankRx('p_1'), items: [{ itemType: 'single', name: 'Tab A', code: 'NAH-101', qty: 20, unitPrice: 10, price: 200 }] });
    expect(rx.medicines[0]).toMatchObject({ qty: 20, unitPrice: 10, price: 200 });
  });
  it('templates carry qty/unitPrice and re-price from the CURRENT per-tablet price on apply', () => {
    const db2 = algSaveRxTemplate(base, 'Tab protocol', [{ itemType: 'single', name: 'Arnica Montana', code: base.medicines[0].code, qty: 20, unitPrice: 10, price: 200 }]);
    const t = db2.rxTemplates[0];
    expect(t.items[0]).toMatchObject({ qty: 20, unitPrice: 10 });
    // The medicine's per-tablet price is now Rs 15 — applying re-prices the line to 20 × 15.
    const db3 = { ...db2, medicines: db2.medicines.map(m => ({ ...m, perTabletPrice: 15 })) };
    const applied = algApplyRxTemplate(db3, t);
    expect(applied[0]).toMatchObject({ qty: 20, unitPrice: 15, price: 300 });
  });
});

/** Minimal in-memory Supabase stand-in: tables are Maps of id -> row (same shape as the v2.2.13 sync tests). */
function fakeClient(tables: Record<string, Map<string, ALGRemoteRow>>) {
  const qb = (table: string) => {
    let minTs: string | undefined;
    const api: any = {
      select: () => api,
      order: () => api,
      gte: (_col: string, v: string) => { minTs = v; return api; },
      range: async (from: number, to: number) => {
        const rows = [...(tables[table]?.values() ?? [])]
          .filter(r => !minTs || r.updated_at >= minTs)
          .sort((a, b) => a.updated_at.localeCompare(b.updated_at));
        return { data: rows.slice(from, to + 1), error: null };
      },
      upsert: async (rows: { id: string; data: unknown; updated_at: string; deleted: boolean }[]) => {
        const t = tables[table] ?? (tables[table] = new Map());
        rows.forEach(r => t.set(r.id, r));
        return { error: null };
      },
    };
    return api;
  };
  return { from: (table: string) => qb(table) } as any;
}

describe('v2.2.20 (m8) — migrated legacy records auto-push on first sync', () => {
  // A v1-shaped legacy file: one patient, one paid prescription (a visit +
  // a payment are derived from it), one medicine, one combination.
  // The prescription carries CUSTOM instructions: v2.2.33's instruction
  // migration rewrites empty/old instructions during normalize, so an
  // instruction-less fixture would no longer be identical before/after
  // normalize and the gap test below would stop proving the gap.
  const legacy = {
    patients: [{ id: 'p_1', patientCode: 'PT-0001', name: 'Ali', age: '42', contact: '0300' }],
    prescriptions: [{ id: 'r1', rxNumber: 'RX-00001', patientId: 'p_1', date: '2026-11-01', consultFee: 500, paymentStatus: 'Paid', instructions: 'Avoid cold drinks.', medicines: [{ itemType: 'single', name: 'Nux Vomica', price: 450 }] }],
    medicines: [{ id: 'm_legacy', name: 'Legacy Remedy', price: 300 }],
    compounds: [{ id: 'c_legacy', name: 'Legacy Combo', components: [{ medName: 'Nux Vomica', qty: '5', potency: '30' }, { medName: 'Sulphur', qty: '5', potency: '200' }] }],
  };
  const migrate = () => {
    const s = new FakeStorage();
    s.setItem(ALG_LEGACY_KEY, JSON.stringify(legacy));
    return { storage: s, loaded: algLoadDb(s) };
  };

  it('a legacy load runs the migration and persists the migrated db', () => {
    const { loaded, storage } = migrate();
    expect(loaded.report).toBeDefined(); // the signal the boot effect keys on
    expect(loaded.db.patients).toHaveLength(1);
    expect(loaded.db.prescriptions).toHaveLength(1);
    expect(loaded.db.visits).toHaveLength(1);   // derived from the prescription
    expect(loaded.db.payments).toHaveLength(1); // Paid → a payment is derived
    expect(loaded.db.medicines.some(m => m.id === 'm_legacy')).toBe(true);
    expect(loaded.db.compounds.some(c => c.id === 'c_legacy')).toBe(true);
    expect(storage.getItem(ALG_STORAGE_KEY)).not.toBeNull();
  });

  it('the plain boot diff would NOT mark the migrated records dirty (the gap this fixes)', () => {
    const { loaded } = migrate();
    // The migrated records are identical before/after normalize, so a diff
    // of storedDb vs the loaded db sees no change in them. (The fixture
    // prescription carries custom instructions, untouched by normalize —
    // a prescription with empty/old instructions IS changed by the v2.2.33
    // migration and the plain diff does mark that one; see ALGV2233.)
    const state = algDiffDb(loaded.storedDb!, loaded.db, '2026-11-13T00:00:00.000Z', algEmptySyncState());
    expect(state.dirty.patients?.['p_1']).toBeUndefined();
    expect(state.dirty.prescriptions?.['r1']).toBeUndefined();
    expect(state.dirty.medicines?.['m_legacy']).toBeUndefined();
  });

  it('the legacy boot path marks ALL migrated records dirty', () => {
    const { loaded } = migrate();
    const state = algMarkAllDirty(loaded.db, algEmptySyncState(), '2026-11-13T00:00:00.000Z');
    expect(state.dirty.patients?.['p_1']).toEqual({ at: '2026-11-13T00:00:00.000Z', deleted: false });
    expect(state.dirty.prescriptions?.['r1']).toBeDefined();
    expect(state.dirty.visits && Object.keys(state.dirty.visits)).toHaveLength(1);
    expect(state.dirty.payments && Object.keys(state.dirty.payments)).toHaveLength(1);
    expect(state.dirty.medicines?.['m_legacy']).toBeDefined();
    expect(state.dirty.compounds?.['c_legacy']).toBeDefined();
    expect(state.metaDirtyAt).toBe('2026-11-13T00:00:00.000Z');
  });

  it('a simulated first sync (device already synced once — the case the gap bit) pushes the migrated records to the cloud', async () => {
    const mem = new FakeStorage();
    vi.stubGlobal('localStorage', mem);
    try {
      const { loaded } = migrate();
      // everSynced: the first-sync branches in algSyncNow do NOT run, so
      // without the boot marking the push would carry nothing.
      const state = { ...algMarkAllDirty(loaded.db, algEmptySyncState(), '2026-11-13T00:00:00.000Z'), everSynced: true };
      const tables: Record<string, Map<string, ALGRemoteRow>> = {};
      const result = await algSyncNow(fakeClient(tables), loaded.db, state);
      expect(result.adopted).toBe(false);
      expect(result.pushed).toBeGreaterThanOrEqual(4);
      expect(tables.clinic_patients?.get('p_1')?.data).toMatchObject({ name: 'Ali' });
      expect(tables.clinic_prescriptions?.has('r1')).toBe(true);
      expect(tables.clinic_visits?.size).toBe(1);
      expect(tables.clinic_payments?.size).toBe(1);
      expect(tables.clinic_medicines?.has('m_legacy')).toBe(true);
      expect(tables.clinic_compounds?.has('c_legacy')).toBe(true);
      // The push clears the dirty entries it confirmed.
      expect(result.state.dirty.patients?.['p_1']).toBeUndefined();
      expect(result.state.dirty.prescriptions?.['r1']).toBeUndefined();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('the app uses mark-all-dirty (not the plain diff) on the legacy boot path', () => {
    const src = readFileSync('src/ALGApp.tsx', 'utf8');
    expect(src).toContain('initial.report');
    expect(src).toContain('algMarkAllDirty(dbRef.current, syncStateRef.current');
  });
});

describe('v2.2.20 (8) — form-aware dose in the builder', () => {
  it('defaults the dose per form: Drops / Tablet / Syrup / Powder / Bottle', () => {
    expect(algDoseDefaultForForm('Drops')).toBe('5 Drops');
    expect(algDoseDefaultForForm('Tablet')).toBe('1 Tablet');
    expect(algDoseDefaultForForm('Syrup')).toBe('1 Tea Spoon'); // v2.2.31 (item 6): syrup doses are spoons now
    expect(algDoseDefaultForForm('Powder')).toBe('1 Powder');
    // v2.2.23 (item 6): a Bottle (combination) takes the drops dose, so
    // picking one after a tablet line resets the dose to "5 Drops".
    expect(algDoseDefaultForForm('Bottle')).toBe('5 Drops');
  });
  it('returns no default for an unknown form or no form', () => {
    expect(algDoseDefaultForForm('Gel')).toBeUndefined();
    expect(algDoseDefaultForForm(undefined)).toBeUndefined();
  });
  it('never mixes units: each form default names only its own unit', () => {
    expect(algDoseDefaultForForm('Tablet')).not.toMatch(/drop/i);
    expect(algDoseDefaultForForm('Drops')).not.toMatch(/tablet/i);
    expect(algDoseDefaultForForm('Syrup')).not.toMatch(/drop|tablet/i);
    expect(algDoseDefaultForForm('Powder')).not.toMatch(/drop|tablet|ml/i);
  });
  it('offers dose suggestions per form, all in that form\'s unit', () => {
    expect(algDoseSuggestionsForForm('Drops')).toContain('5 Drops');
    expect(algDoseSuggestionsForForm('Tablet')).toContain('1 Tablet');
    expect(algDoseSuggestionsForForm('Syrup')).toContain('1 Tea Spoon'); // v2.2.31 (item 6): spoons, not ml
    expect(algDoseSuggestionsForForm('Powder')).toContain('1 Powder');
    // v2.2.23 (item 6): a Bottle suggests drops doses, like Drops.
    expect(algDoseSuggestionsForForm('Bottle')).toContain('5 Drops');
    expect(algDoseSuggestionsForForm('Bottle')).not.toContain('1 Tablet');
  });
  it('the builder tracks which form the dose belongs to and resets it on a form change', () => {
    const src = readFileSync('src/features/ALGNewVisit.tsx', 'utf8');
    expect(src).toContain('doseForForm');
    expect(src).toContain('algDoseDefaultForForm(doseForm)');
    // v2.2.50 (item 5): the datalist became the full-list suggestion
    // dropdown fed by algDoseSuggest(doseForm).
    expect(src).toContain('algDoseSuggest(doseForm)');
    expect(src).not.toContain('alg-dose-opts');
  });
});

describe('v2.2.20 (9) — compact patients list + compact builder items', () => {
  it('patients render one line per patient: code · name · phone', () => {
    const src = readFileSync('src/features/ALGPatients.tsx', 'utf8');
    expect(src).toContain('alg-compact-rows alg-compact-oneline');
    expect(src).toContain('alg-c-code');
    expect(src).toContain('alg-c-name');
    expect(src).toContain('alg-c-sub');
    // Visits / last visit / due move to the profile (tap to open).
    expect(src).toContain('alg-c-hide');
    expect(src).toContain('onOpen(p.id)');
  });
  it('one-line rows never wrap and the name ellipsises', () => {
    const css = readFileSync('src/styles/ALGMobile.css', 'utf8');
    expect(css).toContain('alg-compact-oneline tr { flex-wrap: nowrap; }');
    expect(css).toContain('text-overflow: ellipsis');
    expect(css).toContain('alg-c-hide { display: none; }');
  });
  it('the builder\'s added-items list uses the same compact rows', () => {
    const src = readFileSync('src/features/ALGNewVisit.tsx', 'utf8');
    expect(src).toContain('alg-table alg-mini alg-cardrows alg-compact-rows');
    expect(src).toContain('alg-c-details');
    expect(src).toContain('alg-c-price');
    expect(src).toContain('alg-c-act');
  });
  it('price inputs in the items table keep their narrow width in compact rows', () => {
    // The old stacked cardrows layout stretched price inputs full-width via
    // `table.alg-cardrows td .alg-price { width: 100% }` — that rule beat the
    // narrow widths (specificity 0,2,2 vs 0,2,0) and the unit price took its
    // own line, growing the row to 229px. Compact rows are excluded from it.
    const mobile = readFileSync('src/styles/ALGMobile.css', 'utf8');
    expect(mobile).toContain('table.alg-cardrows:not(.alg-compact-rows) td .alg-price { width: 100%; }');
    const css = readFileSync('src/styles/ALGVisit.css', 'utf8');
    expect(css).toContain('.alg-table .alg-price { width: 6rem;');
    expect(css).toContain('.alg-tabline .alg-price { width: 4.5rem; }');
  });
  it('compact rows are class-based, not column-position based', () => {
    const css = readFileSync('src/styles/ALGMobile.css', 'utf8');
    expect(css).toContain('td.alg-c-code');
    expect(css).toContain('td.alg-c-name');
    expect(css).toContain('td.alg-c-sub');
    expect(css).not.toContain('nth-child(1)');
  });
});

describe('v2.2.20 (10) — form picker in the builder', () => {
  it('the builder has a Form select that filters the medicine list by form', () => {
    const src = readFileSync('src/features/ALGNewVisit.tsx', 'utf8');
    expect(src).toContain('aria-label="Form"');
    expect(src).toContain('algFilterMedicinesByForm(db.medicines');
    expect(src).toContain('formPick');
  });
  it('picking Tablet shows only tablet medicines', () => {
    const meds = [
      { name: 'Arnica', form: 'Drops' },
      { name: 'Calc Phos', form: 'Tablet' },
      { name: 'Ferrum Phos', form: 'Tablet' },
    ] as ALGMedicine[];
    expect(algFilterMedicinesByForm(meds, 'Tablet').map(m => m.name)).toEqual(['Calc Phos', 'Ferrum Phos']);
    expect(algFilterMedicinesByForm(meds, 'Syrup')).toEqual([]);
    expect(algFilterMedicinesByForm(meds, 'All')).toHaveLength(3);
  });
});

describe('v2.2.20 (11) — instructions default (revised v2.2.32, item 4: the per-form suggestions are gone)', () => {
  it('the default instruction is the general homeopathic instruction, for every form', () => {
    expect(ALG_RX_GENERAL_INSTRUCTIONS).toBe('Take medicine half an hour before or after meals. Avoid coffee, tea, mint and strong-smelling substances.');
    expect(algDefaultInstructions()).toBe(ALG_RX_GENERAL_INSTRUCTIONS);
  });
  it('the builder fills empty Instructions with the general instruction when the first medicine is added', () => {
    const src = readFileSync('src/features/ALGNewVisit.tsx', 'utf8');
    expect(src).toContain('onAddForm');
    expect(src).toContain('algDefaultInstructions()');
    expect(src).toContain('!f.instructions.trim()');
    expect(src).toContain('f.items.length === 0');
  });
  it('no per-form suggestion text survives anywhere in the app source', () => {
    const src = readFileSync('src/services/ALGMedicineService.ts', 'utf8');
    expect(src).not.toContain('Take in a little water.');
    expect(src).not.toContain('Take with water.');
    expect(src).not.toContain('Shake well before use.');
    expect(src).not.toContain('algInstructionSuggestionForForm');
  });
});

describe('v2.2.20 (12) — polish: variant dropdown + theme toggle', () => {
  it('the size/price dropdown spans 2 columns (full width on mobile) so the full variant text shows', () => {
    const src = readFileSync('src/features/ALGNewVisit.tsx', 'utf8');
    expect(src).toContain('className="alg-b-variant"');
    const css = readFileSync('src/styles/ALGVisit.css', 'utf8');
    expect(css).toContain('.alg-b-variant { grid-column: span 2;');
    expect(css).toContain('.alg-b-variant { grid-column: 1 / -1; }');
  });
  it('the theme toggle lives in the sidebar on phones and in the top bar on desktop', () => {
    const src = readFileSync('src/components/ALGLayout.tsx', 'utf8');
    expect(src).toContain('alg-nav alg-nav-theme');
    expect(src).toContain('Light mode');
    expect(src).toContain('Dark mode');
    const appCss = readFileSync('src/styles/ALGApp.css', 'utf8');
    expect(appCss).toContain('.alg-nav-theme { display: none; }');
    expect(appCss).toContain('.alg-nav-theme { display: flex; }');
    const loginCss = readFileSync('src/styles/ALGLogin.css', 'utf8');
    expect(loginCss).toContain('.alg-top .alg-theme { display: none; }');
  });
});
