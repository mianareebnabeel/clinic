import { describe, expect, it } from 'vitest';
import { algMigrateLegacy, algNormalizeAny } from '../services/ALGMigration';
import { algSaveCompound, algSaveMedicine } from '../services/ALGMedicineService';
import { algInventorySlices, algLowStockItems, algRecordMovement, algSetStock, algStockItems, algStockMovements } from '../services/ALGInventoryService';
import { algDashStats, algInventorySlices as algDashInventorySlices } from '../services/ALGDashboardService';

const base = algMigrateLegacy({
  counters: { patient: 0, rx: 0 },
  medicines: [{ name: 'Arnica Montana', price: 200 }, { name: 'Belladonna', price: 150 }, { name: 'Nux Vomica', price: 100 }],
  compounds: [{ id: 'c1', name: 'Cough Mix', components: [{ medName: 'Belladonna', qty: '10' }] }],
}).db;

const stocked = () => {
  let d = algSetStock(base, 'single', base.medicines[0].id, 10, 5);   // Arnica: in stock
  d = algSetStock(d, 'single', base.medicines[1].id, 3, 5);            // Belladonna: low
  d = algSetStock(d, 'single', base.medicines[2].id, 0, 5);            // Nux: out of stock
  return d;                                                            // Cough Mix: never counted
};

describe('inventory stock levels', () => {
  it('migrated and new items start with stock 0 and reorder level 0 (not counted yet)', () => {
    expect(base.medicines.every(m => m.stockQty === 0 && m.reorderLevel === 0)).toBe(true);
    expect(base.compounds[0].stockQty).toBe(0);
    const d = algSaveMedicine(base, { name: 'Zincum', potency: '', form: 'Drops', category: '', active: true, priceVariants: [] });
    expect(d.medicines.find(m => m.name === 'Zincum')).toMatchObject({ stockQty: 0, reorderLevel: 0 });
    const c = algSaveCompound(base, { name: 'Fever Mix', components: [{ medName: 'Arnica Montana', qty: '5' }, { medName: 'Belladonna', qty: '5' }], priceVariants: [] });
    expect(c.compounds.find(x => x.name === 'Fever Mix')).toMatchObject({ stockQty: 0, reorderLevel: 0 });
  });
  it('v4 saved data keeps everything and gains empty stock fields', () => {
    const v4 = JSON.parse(JSON.stringify({ ...base, dbVersion: 4 }));
    v4.medicines.forEach((m: Record<string, unknown>) => { delete m.stockQty; delete m.reorderLevel; });
    delete v4.stockMovements;
    const old = algNormalizeAny(v4).db;
    expect(old.dbVersion).toBe(6);
    expect(old.patients).toEqual(base.patients);
    // The original medicines keep their exact codes (the top-up only ADDS missing defaults after them).
    base.medicines.forEach(b => expect(old.medicines.find(m => m.name === b.name)?.code).toBe(b.code));
    expect(old.medicines.every(m => m.stockQty === 0 && m.reorderLevel === 0)).toBe(true);
    expect(old.stockMovements).toEqual([]);
  });
  it('classifies in-stock, low, out and not-counted items', () => {
    const items = algStockItems(stocked());
    const byName = Object.fromEntries(items.map(i => [i.name, i.status]));
    expect(byName).toMatchObject({ 'Arnica Montana': 'in-stock', Belladonna: 'low', 'Nux Vomica': 'out', 'Cough Mix': 'untracked' });
  });
  it('low-stock list only includes items with a reorder level set', () => {
    expect(algLowStockItems(stocked()).map(i => i.name).sort()).toEqual(['Belladonna', 'Nux Vomica']);
    expect(algLowStockItems(base)).toEqual([]); // nothing has a reorder level yet
  });
  it('dashboard slices and the "New items required" count agree', () => {
    const d = stocked();
    expect(algInventorySlices(d).map(s => s.value)).toEqual([1, 1, 1, 1]);
    expect(algDashInventorySlices(d)).toEqual(algInventorySlices(d));
    expect(algDashStats(d, '2026-11-12').lowStock).toBe(2);
  });
  it('set stock refuses negative values and unknown items', () => {
    expect(() => algSetStock(base, 'single', base.medicines[0].id, -1, 0)).toThrow();
    expect(() => algSetStock(base, 'single', base.medicines[0].id, 1, -2)).toThrow();
    expect(() => algSetStock(base, 'single', 'nope', 1, 0)).toThrow();
  });
});

describe('manual stock movements', () => {
  it('stock in adds and stock out subtracts, with a recorded movement', () => {
    let d = algSetStock(base, 'single', base.medicines[0].id, 10, 5);
    d = algRecordMovement(d, { itemType: 'single', itemId: base.medicines[0].id, direction: 'in', qty: 5, date: '2026-11-12', reason: 'Purchase', note: 'Supplier A' });
    expect(d.medicines[0].stockQty).toBe(15);
    d = algRecordMovement(d, { itemType: 'single', itemId: base.medicines[0].id, direction: 'out', qty: 4, date: '2026-11-12', reason: 'Dispensed', note: '' });
    expect(d.medicines[0].stockQty).toBe(11);
    expect(d.stockMovements).toHaveLength(2);
    expect(algStockMovements(d)[0]).toMatchObject({ direction: 'out', qty: 4, reason: 'Dispensed' });
    expect(algStockMovements(d, base.medicines[1].id)).toHaveLength(0);
  });
  it('cannot take out more than is in stock, and refuses zero quantities', () => {
    const d = algSetStock(base, 'single', base.medicines[0].id, 2, 0);
    expect(() => algRecordMovement(d, { itemType: 'single', itemId: base.medicines[0].id, direction: 'out', qty: 3, date: '2026-11-12', reason: 'Dispensed', note: '' })).toThrow(/Only 2 in stock/);
    expect(() => algRecordMovement(d, { itemType: 'single', itemId: base.medicines[0].id, direction: 'in', qty: 0, date: '2026-11-12', reason: 'Purchase', note: '' })).toThrow();
  });
  it('movements also work for combinations', () => {
    const d = algRecordMovement(base, { itemType: 'compound', itemId: 'c1', direction: 'in', qty: 6, date: '2026-11-12', reason: 'Purchase', note: '' });
    expect(d.compounds[0].stockQty).toBe(6);
  });
});
