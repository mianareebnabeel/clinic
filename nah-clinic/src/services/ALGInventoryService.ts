import type { ALGDb, ALGStockMovement } from '../types/ALGTypes';
import type { ALGSlice } from './ALGDashboardService'; // type-only: no runtime cycle with the dashboard service
import { algCompareName, algGenId, algNum, algToday } from '../utils/ALGUtils';
import { algIsValidDate } from '../utils/ALGValidate';

/**
 * Inventory (Phase 11, Priority 2): manual stock only.
 * Homeopathic units differ between remedies, so dispensing a prescription NEVER changes stock.
 * Stock only changes here, by hand, with a reason and a date.
 */

export type ALGStockItemType = 'single' | 'compound';

export interface ALGStockItem {
  itemType: ALGStockItemType; id: string; code: string; name: string; detail: string;
  stockQty: number; reorderLevel: number; active: boolean;
  /** 'in-stock' | 'low' | 'out' | 'untracked' (never counted: qty 0 and no reorder level set) */
  status: 'in-stock' | 'low' | 'out' | 'untracked';
}

export const ALG_STOCK_REASONS = ['Purchase', 'Dispensed', 'Damaged', 'Expired', 'Count correction', 'Returned', 'Other'];

const statusOf = (qty: number, level: number): ALGStockItem['status'] =>
  qty <= 0 ? (level > 0 ? 'out' : 'untracked') : (level > 0 && qty <= level ? 'low' : 'in-stock');

/** Every medicine and combination, with its current stock level. Sorted by name. */
export function algStockItems(db: ALGDb): ALGStockItem[] {
  const singles: ALGStockItem[] = db.medicines.map(m => {
    const qty = algNum(m.stockQty), level = algNum(m.reorderLevel);
    // v2.2.23 (item 8a): a drops medicine shows its sizes + prices here, so
    // the standard options are visible in inventory too ("5ml · Rs 250 ·
    // 10ml · Rs 450 · 30ml · Rs 1550 · 15/21 tablets · Rs 200"). A syrup
    // shows its size instead of a potency; other forms keep potency · form.
    const detail = m.form === 'Drops' && (m.priceVariants ?? []).length > 1
      ? (m.priceVariants ?? []).map(v => `${v.qty}${v.unit} · Rs ${algNum(v.price)}`).join(' · ')
      : [m.form === 'Syrup' ? (m.size || '') : m.potency, m.form].filter(Boolean).join(' · ');
    return { itemType: 'single', id: m.id, code: m.code, name: m.name, detail, stockQty: qty, reorderLevel: level, active: m.active, status: statusOf(qty, level) };
  });
  const combos: ALGStockItem[] = db.compounds.map(c => {
    const qty = algNum(c.stockQty), level = algNum(c.reorderLevel);
    return { itemType: 'compound', id: c.id, code: c.code, name: c.name, detail: 'Combination', stockQty: qty, reorderLevel: level, active: c.active !== false, status: statusOf(qty, level) };
  });
  return [...singles, ...combos].sort(algCompareName);
}

/** Items that need ordering: a reorder level is set and stock has fallen to it (or run out). */
export function algLowStockItems(db: ALGDb): ALGStockItem[] {
  return algStockItems(db).filter(i => i.reorderLevel > 0 && i.stockQty <= i.reorderLevel);
}

export function algInventorySlices(db: ALGDb): ALGSlice[] {
  const items = algStockItems(db);
  const n = (s: ALGStockItem['status']) => items.filter(i => i.status === s).length;
  return [
    { label: 'In stock', value: n('in-stock'), color: 'var(--alg-c-green)' },
    { label: 'Low stock', value: n('low'), color: 'var(--alg-c-gold)' },
    { label: 'Out of stock', value: n('out'), color: 'var(--alg-c-red)' },
    { label: 'Not counted yet', value: n('untracked'), color: 'var(--alg-c-grey2)' },
  ];
}

/** Sets the counted stock and reorder level for one item. Throws on negative values. */
export function algSetStock(db: ALGDb, itemType: ALGStockItemType, itemId: string, stockQty: number, reorderLevel: number): ALGDb {
  const qty = algNum(stockQty), level = algNum(reorderLevel);
  if (qty < 0 || level < 0) throw new Error('Stock and reorder level cannot be negative.');
  if (qty > 1000000 || level > 1000000) throw new Error('Stock quantity looks too large — please check the number.');
  if (itemType === 'single') {
    if (!db.medicines.some(m => m.id === itemId)) throw new Error('Medicine not found.');
    return { ...db, medicines: db.medicines.map(m => (m.id === itemId ? { ...m, stockQty: qty, reorderLevel: level } : m)) };
  }
  if (!db.compounds.some(c => c.id === itemId)) throw new Error('Combination not found.');
  return { ...db, compounds: db.compounds.map(c => (c.id === itemId ? { ...c, stockQty: qty, reorderLevel: level } : c)) };
}

export interface ALGStockMovementInput { itemType: ALGStockItemType; itemId: string; direction: 'in' | 'out'; qty: number; date: string; reason: string; note: string }

/** Records a manual stock in/out and updates the item's stock. Taking out more than is in stock is refused. */
export function algRecordMovement(db: ALGDb, input: ALGStockMovementInput): ALGDb {
  const qty = algNum(input.qty);
  if (qty <= 0) throw new Error('Enter a quantity greater than zero.');
  if (qty > 1000000) throw new Error('Quantity looks too large — please check the number.');
  if (!input.date) throw new Error('Enter the date.');
  if (!algIsValidDate(input.date)) throw new Error('Enter a real date.');
  const items = algStockItems(db);
  const item = items.find(i => i.itemType === input.itemType && i.id === input.itemId);
  if (!item) throw new Error('Item not found.');
  const next = input.direction === 'in' ? item.stockQty + qty : item.stockQty - qty;
  if (next < 0) throw new Error(`Only ${item.stockQty} in stock — cannot take out ${qty}.`);
  const movement: ALGStockMovement = {
    id: algGenId('sm'), itemType: input.itemType, itemId: input.itemId, direction: input.direction, qty,
    date: input.date, reason: input.reason.trim() || 'Other', note: input.note.trim(), createdAt: new Date().toISOString(),
  };
  const moved = algSetStock(db, input.itemType, input.itemId, next, item.reorderLevel);
  return { ...moved, stockMovements: [...(moved.stockMovements || []), movement] };
}

/** Most recent movements first; optionally for one item only. */
export function algStockMovements(db: ALGDb, itemId?: string): ALGStockMovement[] {
  const list = (db.stockMovements || []).filter(m => !itemId || m.itemId === itemId);
  // Movements are appended in the order they were recorded, so the index breaks ties
  // when two were recorded within the same millisecond.
  return list.map((m, i) => ({ m, i }))
    .sort((a, b) => b.m.date.localeCompare(a.m.date) || b.m.createdAt.localeCompare(a.m.createdAt) || b.i - a.i)
    .map(x => x.m);
}

export const algBlankMovement = (): ALGStockMovementInput => ({ itemType: 'single', itemId: '', direction: 'in', qty: 1, date: algToday(), reason: 'Purchase', note: '' });
